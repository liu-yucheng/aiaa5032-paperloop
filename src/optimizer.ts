// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The loss, the parameter checkpoints, and the split loss history.
 *
 * The three records of the training loop are the loss, the gradient, and the
 * parameters version. The evaluator writes the gradient. This module writes the
 * loss and the parameters metadata. A subagent must not write either one.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import { latestVersion } from "./config.js";
import {
  CHECKPOINT_FILE_NAME,
  DEFAULT_VALIDATION_ROLLBACK_STREAK,
  FEEDBACK_FILE_NAME,
  LOSS_FILE_NAME,
  SPLIT_EVAL_DIRECTORY,
  STATE_SCHEMA_VERSION,
  TEST_HISTORY_FILE_NAME,
  VALIDATION_HISTORY_FILE_NAME,
  VALIDATION_TOLERANCE,
} from "./constants.js";
import { TASKS } from "./constants.js";
import { isRecord } from "./errors.js";
import { QUALITY_ASPECT_IDS } from "./evaluation.js";
import { DEFAULT_EVALUATOR_WEIGHTS, scoreTaskAspects } from "./weights.js";
import type { EvaluatorWeights } from "./weights.js";
import { ensureDir, pathExists, readJsonFile, writeJsonFile } from "./files.js";
import { normalizeRollbackStreak } from "./rollbackPolicy.js";
import type {
  CheckpointRecord,
  FeedbackRecord,
  LossRecord,
  Split,
  TestReport,
  TestVerdict,
  ValidationDecision,
  ValidationReport,
} from "./types.js";

/** The result of one loss computation. */
export interface LossComputation {
  /** The mean task loss. Zero is perfect and one is the worst result. */
  readonly loss: number;
  readonly scoredTasks: number;
  readonly unsupportedTasks: readonly number[];
}


/**
 * Compute the scalar loss of one evaluation record.
 *
 * Each task record carries five aspect scores: completion, correctness, depth,
 * presentation, and reproducibility. The score of a task uses the weights of the active
 * Evaluator configuration, so one weak aspect lowers the score of the whole task and the
 * loss stays distinguishable between two close runs. A task contributes `1 - score / 5`.
 * A task without five valid aspect scores contributes the maximum loss of 1.0. The loss
 * is the mean of the five contributions, so it stays between 0 and 1.
 *
 * @param document The parsed `evals.json`.
 * @param weights The score weights of the active parameters version.
 * @returns The loss, the number of scored tasks, and the tasks without a score.
 */
export function computeLoss(
  document: unknown,
  weights: EvaluatorWeights = DEFAULT_EVALUATOR_WEIGHTS,
): LossComputation {
  const scoresByTask = new Map<number, number>();
  if (isRecord(document) && Array.isArray(document["tasks"])) {
    for (const raw of document["tasks"]) {
      if (!isRecord(raw)) {
        continue;
      }
      const task = raw["task"];
      const score = taskScore(raw["quality"], weights);
      if (typeof task !== "number" || score === undefined) {
        continue;
      }
      scoresByTask.set(task, score);
    }
  }
  const unsupportedTasks: number[] = [];
  let total = 0;
  for (const task of TASKS) {
    const score = scoresByTask.get(task.number);
    if (score === undefined) {
      unsupportedTasks.push(task.number);
      total += 1;
      continue;
    }
    total += 1 - Math.min(5, Math.max(0, score)) / 5;
  }
  return {
    loss: round(total / TASKS.length, 4),
    scoredTasks: TASKS.length - unsupportedTasks.length,
    unsupportedTasks,
  };
}

/**
 * Reduce the five aspect scores of one task to one score from 0 to 5.
 *
 * @param value The raw `quality` field of one task record.
 * @param weights The score weights of the active parameters version.
 * @returns The weighted score, or undefined when the field is incomplete.
 */
export function taskScore(
  value: unknown,
  weights: EvaluatorWeights = DEFAULT_EVALUATOR_WEIGHTS,
): number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const aspects: number[] = [];
  for (const aspect of QUALITY_ASPECT_IDS) {
    const score = value[aspect];
    if (typeof score !== "number" || !Number.isFinite(score)) {
      return undefined;
    }
    aspects.push(Math.min(5, Math.max(0, score)));
  }
  return scoreTaskAspects(aspects, weights);
}

/** Return the mean of the values that are numbers. */
export function meanLoss(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null);
  if (present.length === 0) {
    return null;
  }
  return round(present.reduce((sum, value) => sum + value, 0) / present.length, 4);
}

/** Return the loss file of one evaluation directory. */
export function lossPath(directory: string): string {
  return path.join(directory, LOSS_FILE_NAME);
}

/** Read the loss record of one evaluation directory. */
export async function readLossRecord(directory: string): Promise<LossRecord | undefined> {
  const value = await readJsonFile<LossRecord>(lossPath(directory));
  if (value === undefined || typeof value["loss"] !== "number") {
    return undefined;
  }
  return value;
}

/** Write the loss record of one evaluation directory. */
export async function writeLossRecord(
  directory: string,
  record: LossRecord,
): Promise<void> {
  await writeJsonFile(lossPath(directory), record);
}

/** Return the feedback file of one evaluation directory. */
export function feedbackPath(directory: string): string {
  return path.join(directory, FEEDBACK_FILE_NAME);
}

/** Read the human feedback records of one evaluation directory, oldest first. */
export async function readFeedbackRecords(directory: string): Promise<FeedbackRecord[]> {
  const value = await readJsonFile<unknown>(feedbackPath(directory));
  if (!Array.isArray(value)) {
    return [];
  }
  const records: FeedbackRecord[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry["id"] !== "string" || typeof entry["text"] !== "string") {
      continue;
    }
    records.push(entry as unknown as FeedbackRecord);
  }
  return records;
}

/** Append one human feedback record and return the stored record. */
export async function appendFeedback(
  directory: string,
  sessionId: string,
  text: string,
): Promise<FeedbackRecord> {
  const records = await readFeedbackRecords(directory);
  const record: FeedbackRecord = {
    schemaVersion: STATE_SCHEMA_VERSION,
    id: `fb${String(records.length + 1).padStart(3, "0")}`,
    sessionId,
    text,
    at: new Date().toISOString(),
  };
  await writeJsonFile(feedbackPath(directory), [...records, record]);
  return record;
}

/** Read every loss record of one split, oldest first. */
export async function readSplitLosses(
  appData: string,
  split: Split,
): Promise<LossRecord[]> {
  const directory = path.join(appData, "evals", SPLIT_EVAL_DIRECTORY[split]);
  const entries = await listDirectories(directory);
  const records: LossRecord[] = [];
  for (const entry of entries) {
    const record = await readLossRecord(path.join(directory, entry));
    if (record !== undefined) {
      records.push(record);
    }
  }
  return records.sort((left, right) => left.at.localeCompare(right.at));
}

/** Return the mean loss of every record from a lower parameters version. */
export function lossBeforeVersion(
  records: readonly LossRecord[],
  configVersion: number,
): number | null {
  return meanLoss(
    records
      .filter((record) => record.configVersion < configVersion)
      .map((record) => record.loss),
  );
}

/** Return the mean loss of the lowest recorded parameters version. */
export function baselineLoss(records: readonly LossRecord[]): number | null {
  if (records.length === 0) {
    return null;
  }
  const lowest = Math.min(...records.map((record) => record.configVersion));
  return meanLoss(
    records
      .filter((record) => record.configVersion === lowest)
      .map((record) => record.loss),
  );
}

/** Return the checkpoint file of one parameters version. */
export function checkpointPath(appData: string, version: number): string {
  return path.join(appData, "configs_rw", `v${version}`, CHECKPOINT_FILE_NAME);
}

/** Read the checkpoint of one parameters version. */
export async function readCheckpoint(
  appData: string,
  version: number,
): Promise<CheckpointRecord | undefined> {
  const value = await readJsonFile<CheckpointRecord>(checkpointPath(appData, version));
  if (value !== undefined && typeof value["version"] === "number") {
    return value;
  }
  if (!(await pathExists(path.join(appData, "configs_rw", `v${version}`)))) {
    return undefined;
  }
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    version,
    parent: version === 0 ? null : version - 1,
    kind: version === 0 ? "seed" : "manual",
    sessionId: "",
    trainingLoss: null,
    validationLoss: null,
    note: "This version has no checkpoint file. The plugin inferred it.",
    at: "",
  };
}

/** Read every checkpoint, lowest version first. */
export async function listCheckpoints(appData: string): Promise<CheckpointRecord[]> {
  const root = path.join(appData, "configs_rw");
  const checkpoints: CheckpointRecord[] = [];
  for (const entry of await listDirectories(root)) {
    const match = /^v(\d+)$/.exec(entry);
    if (match === null) {
      continue;
    }
    const record = await readCheckpoint(appData, Number(match[1]));
    if (record !== undefined) {
      checkpoints.push(record);
    }
  }
  return checkpoints.sort((left, right) => left.version - right.version);
}

/** Write the checkpoint of one parameters version. */
export async function writeCheckpoint(
  appData: string,
  record: CheckpointRecord,
): Promise<void> {
  await writeJsonFile(checkpointPath(appData, record.version), record);
}

/** Write the checkpoint of the seed version when it is absent. */
export async function ensureSeedCheckpoint(appData: string): Promise<void> {
  const file = checkpointPath(appData, 0);
  if (await pathExists(file)) {
    return;
  }
  await writeCheckpoint(appData, {
    schemaVersion: STATE_SCHEMA_VERSION,
    version: 0,
    parent: null,
    kind: "seed",
    sessionId: "",
    trainingLoss: null,
    validationLoss: null,
    note: "The packaged default parameters.",
    at: new Date().toISOString(),
  });
}

/** Record the parameters version that a backward pass wrote. */
export async function writeGradientCheckpoint(
  appData: string,
  version: number,
  parent: number,
  sessionId: string,
  trainingLoss: number | null,
): Promise<void> {
  await writeCheckpoint(appData, {
    schemaVersion: STATE_SCHEMA_VERSION,
    version,
    parent,
    kind: "gradient",
    sessionId,
    trainingLoss,
    validationLoss: null,
    note: `The gradient of session ${sessionId}.`,
    at: new Date().toISOString(),
  });
}

/** Store the mean validation loss of one parameters version. */
export async function recordValidationLoss(
  appData: string,
  version: number,
  loss: number,
): Promise<void> {
  const record = await readCheckpoint(appData, version);
  if (record === undefined) {
    return;
  }
  await writeCheckpoint(appData, { ...record, validationLoss: loss });
}

/**
 * Copy one parameters version to the next version number.
 *
 * The copy keeps the history. The plugin never deletes a version, so a later
 * pass can still compare the two.
 */
export async function rollbackParameters(
  appData: string,
  targetVersion: number,
  sessionId: string,
): Promise<number> {
  const source = path.join(appData, "configs_rw", `v${targetVersion}`);
  const version = (await latestVersion(path.join(appData, "configs_rw"))) + 1;
  const target = path.join(appData, "configs_rw", `v${version}`);
  if (!(await pathExists(source))) {
    return targetVersion;
  }
  await ensureDir(target);
  await fs.cp(source, target, {
    recursive: true,
    force: true,
    filter: (entry) => path.basename(entry) !== CHECKPOINT_FILE_NAME,
  });
  await writeCheckpoint(appData, {
    schemaVersion: STATE_SCHEMA_VERSION,
    version,
    parent: targetVersion,
    kind: "rollback",
    sessionId,
    trainingLoss: null,
    validationLoss: null,
    note: `A validation pass restored v${targetVersion}.`,
    at: new Date().toISOString(),
  });
  return version;
}

/** Return the checkpoint with the lowest validation loss. Prefer the newest tie. */
export function bestCheckpoint(
  checkpoints: readonly CheckpointRecord[],
): CheckpointRecord | undefined {
  const scored = checkpoints.filter(
    (record): record is CheckpointRecord & { validationLoss: number } =>
      typeof record.validationLoss === "number",
  );
  if (scored.length === 0) {
    return undefined;
  }
  return scored.sort(
    (left, right) =>
      left.validationLoss - right.validationLoss || right.version - left.version,
  )[0];
}

/** One scored validation pass, in chronological order. */
export interface ValidationPoint {
  /** The mean loss of the pass. */
  readonly loss: number;
  /** The decision of the pass. The current pass has no decision yet. */
  readonly decision: ValidationDecision | null;
}

/** The rollback verdict of one validation series. */
export interface ValidationVerdict {
  readonly decision: ValidationDecision;
  /** The number of consecutive validation passes that scored worse. */
  readonly worseStreak: number;
  /** The streak threshold that the verdict compared against. */
  readonly streakLimit: number;
}

/**
 * Count the validation passes that scored worse in one unbroken run.
 *
 * A pass scores worse when its loss exceeds the loss of the pass before it by
 * more than the tolerance. A rollback ends the run, because the parameters
 * return to an earlier version.
 */
export function worseValidationStreak(
  points: readonly ValidationPoint[],
  tolerance = VALIDATION_TOLERANCE,
): number {
  let streak = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    streak = current.loss > previous.loss + tolerance ? streak + 1 : 0;
    if (current.decision === "rollback") {
      streak = 0;
    }
  }
  return streak;
}

/**
 * Decide whether a validation pass keeps or rolls back the parameters.
 *
 * The parameters roll back when the loss grows worse for `streakLimit`
 * consecutive passes. The first scored pass sets the baseline. A series that is
 * shorter than two passes is also a baseline, because no pass exists to compare
 * against.
 */
export function decideValidationByStreak(
  points: readonly ValidationPoint[],
  streakLimit = DEFAULT_VALIDATION_ROLLBACK_STREAK,
  tolerance = VALIDATION_TOLERANCE,
): ValidationVerdict {
  const limit = normalizeRollbackStreak(streakLimit);
  const worseStreak = worseValidationStreak(points, tolerance);
  if (points.length < 2) {
    return { decision: "baseline", worseStreak: 0, streakLimit: limit };
  }
  return {
    decision: worseStreak >= limit ? "rollback" : "keep",
    worseStreak,
    streakLimit: limit,
  };
}

/** Decide whether a test pass improved on the earlier versions. */
export function decideTestVerdict(
  runLoss: number | null,
  previousLoss: number | null,
  tolerance = VALIDATION_TOLERANCE,
): TestVerdict {
  if (runLoss === null || previousLoss === null) {
    return "baseline";
  }
  if (runLoss < previousLoss - tolerance) {
    return "improved";
  }
  if (runLoss > previousLoss + tolerance) {
    return "regressed";
  }
  return "unchanged";
}

/** Read the validation decisions of one app data directory. */
export async function readValidationReports(appData: string): Promise<ValidationReport[]> {
  return readReportList<ValidationReport>(
    path.join(appData, "evals", "validated", VALIDATION_HISTORY_FILE_NAME),
  );
}

/** Read the test reports of one app data directory. */
export async function readTestReports(appData: string): Promise<TestReport[]> {
  return readReportList<TestReport>(
    path.join(appData, "evals", "tested", TEST_HISTORY_FILE_NAME),
  );
}

/** Append one validation decision to the split history. */
export async function appendValidationReport(
  appData: string,
  report: ValidationReport,
): Promise<void> {
  await appendReport(
    path.join(appData, "evals", "validated", VALIDATION_HISTORY_FILE_NAME),
    report,
  );
}

/** Append one test report to the split history. */
export async function appendTestReport(
  appData: string,
  report: TestReport,
): Promise<void> {
  await appendReport(path.join(appData, "evals", "tested", TEST_HISTORY_FILE_NAME), report);
}

/** Return a rounded number. */
export function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function readReportList<T>(file: string): Promise<T[]> {
  const value = await readJsonFile<unknown>(file);
  if (!Array.isArray(value)) {
    return [];
  }
  return value as T[];
}

async function appendReport(file: string, record: unknown): Promise<void> {
  const existing = await readJsonFile<unknown>(file);
  const list = Array.isArray(existing) ? existing : [];
  list.push(record);
  await writeJsonFile(file, list);
}

async function listDirectories(directory: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}
