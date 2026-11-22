// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Evidence-based evaluation records for the self-evaluation stage.
 *
 * The evaluator writes three files: `evals.json`, `evals.md`, and
 * `gradient.json`. This module reads the first two and checks the task aspect
 * scores, the overall score, the human-hour estimate, and the cited evidence.
 * The plugin does not trust a score that the files do not support.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import { TASKS } from "./constants.js";
import { isRecord } from "./errors.js";
import { pathExists, readJsonFile, readTextFile } from "./files.js";
import type { PaperLoopLayout } from "./paths.js";
import { isInside } from "./paths.js";
import type { StageId } from "./types.js";

/** The schema version of the evaluation records. */
export const EVALUATION_SCHEMA_VERSION = 3;

/** The highest quality score of one task and of one aspect. */
export const MAX_QUALITY_SCORE = 5;

/**
 * The aspects that score the quality of one task deliverable.
 *
 * The plugin reduces these aspects to the loss, so an evaluator cannot hide a weak
 * aspect behind a strong mean.
 */
export const QUALITY_ASPECT_IDS = [
  "completion",
  "correctness",
  "depth",
  "presentation",
  "reproducibility",
] as const;

/** The identifier of one quality aspect. */
export type QualityAspectId = (typeof QUALITY_ASPECT_IDS)[number];

/** One sentence that states what an aspect measures. */
export const QUALITY_ASPECT_STATEMENTS: Readonly<Record<QualityAspectId, string>> = {
  completion:
    "Every artifact and every behavior that the task names exists and works end to end.",
  correctness:
    "The recorded evidence supports each claim. A test, a parity check, or a recorded " +
    "output backs the numbers. No result is invented.",
  depth:
    "The deliverable analyzes the method and the evidence. It names the gap, the limit, " +
    "and the reason, not only the outcome.",
  presentation:
    "The report page, the documentation website, and the report assets are complete, " +
    "readable, and " +
    "consistent with the recorded evidence.",
  reproducibility:
    "The commands, the seed, the versions, and the input data reproduce each recorded run " +
    "without a hidden step.",
};

/** A tolerated difference between the overall score and the aspect mean. */
export const ASPECT_CONSISTENCY_TOLERANCE = 1;

/** The aspect scores of one task deliverable. */
export type TaskQuality = Readonly<Record<QualityAspectId, number>>;

/** One file reference that supports a task score. */
export interface EvaluationEvidence {
  readonly file: string;
  readonly line?: number;
  readonly pointer?: string;
}

/** The evaluation of one task of the course project. */
export interface TaskEvaluation {
  readonly task: number;
  readonly stage: StageId;
  readonly product: string;
  /** The overall score from 0 to 5. It agrees with the aspect mean. */
  readonly qualityScore: number;
  /** The five aspect scores from 0 to 5. The loss uses these values. */
  readonly quality: TaskQuality;
  readonly criticalEvaluation: string;
  readonly humanHours: number;
  readonly humanHoursReason: string;
  readonly evidence: readonly EvaluationEvidence[];
}

/** The human-hour totals of one session. */
export interface EvaluationTotals {
  readonly humanHours: number;
  readonly humanHoursMethod: string;
}

/** The metrics that the evaluator reports from the session state. */
export interface EvaluationMetrics {
  readonly taskCompletionRate: number;
  readonly humanInterventionBurden: number;
  readonly delegationCompletionCostMinutes: number;
}

/** The evaluation document in `evals.json`. */
export interface EvaluationDocument {
  readonly schemaVersion: number;
  readonly sessionId: string;
  readonly scope: string;
  readonly tasks: readonly TaskEvaluation[];
  readonly totals: EvaluationTotals;
  readonly metrics: EvaluationMetrics;
}

/** The result of checking one evaluation document. */
export interface EvaluationValidation {
  readonly problems: readonly string[];
  readonly document?: EvaluationDocument;
}

/** One task of the course project that the evaluator scores. */
export function taskNumbers(): readonly number[] {
  return TASKS.map((task) => task.number);
}

/**
 * Check one evaluation document.
 *
 * @param value The parsed `evals.json` content.
 * @param options The expected session identifier and an evidence resolver.
 * @returns The checked document, or the problems that prevent the check.
 */
export async function validateEvaluationDocument(
  value: unknown,
  options: {
    readonly sessionId: string;
    readonly evidenceExists: (file: string) => boolean | Promise<boolean>;
  },
): Promise<EvaluationValidation> {
  const problems: string[] = [];
  if (!isRecord(value)) {
    return { problems: ["The evaluation is not an object."] };
  }
  if (value["schemaVersion"] !== EVALUATION_SCHEMA_VERSION) {
    problems.push(`The evaluation schemaVersion is not ${EVALUATION_SCHEMA_VERSION}.`);
  }
  if (value["sessionId"] !== options.sessionId) {
    problems.push("The evaluation sessionId does not match the session.");
  }
  const scope = readNonEmptyString(value["scope"]);
  if (scope === undefined) {
    problems.push("The evaluation has no scope sentence.");
  }
  const rawTasks = value["tasks"];
  if (!Array.isArray(rawTasks)) {
    return { problems: [...problems, "The evaluation has no tasks array."] };
  }
  const tasks: TaskEvaluation[] = [];
  for (const [index, raw] of rawTasks.entries()) {
    const label = `Task entry ${index + 1}`;
    if (!isRecord(raw)) {
      problems.push(`${label} is not an object.`);
      continue;
    }
    const task = typeof raw["task"] === "number" ? raw["task"] : Number.NaN;
    if (!taskNumbers().includes(task)) {
      problems.push(`${label} has an invalid task number.`);
      continue;
    }
    if (tasks.some((entry) => entry.task === task)) {
      problems.push(`${label} repeats task ${task}.`);
      continue;
    }
    const stage = raw["stage"];
    const knownStage = TASKS.find((entry) => entry.number === task)?.stages[0];
    if (typeof stage !== "string" || stage !== knownStage) {
      problems.push(`${label} must name the stage ${String(knownStage)}.`);
      continue;
    }
    const product = readNonEmptyString(raw["product"]);
    if (product === undefined) {
      problems.push(`${label} has no product description.`);
    }
    const qualityScore = raw["qualityScore"];
    if (
      typeof qualityScore !== "number" ||
      !Number.isFinite(qualityScore) ||
      qualityScore < 0 ||
      qualityScore > MAX_QUALITY_SCORE
    ) {
      problems.push(`${label} qualityScore must be a number from 0 to ${MAX_QUALITY_SCORE}.`);
      continue;
    }
    const quality = readQualityAspects(raw["quality"], label, problems);
    if (quality === undefined) {
      continue;
    }
    const aspectMean = meanAspectScore(quality);
    if (Math.abs(qualityScore - aspectMean) > ASPECT_CONSISTENCY_TOLERANCE) {
      problems.push(
        `${label} qualityScore ${qualityScore} disagrees with the aspect mean ` +
          `${aspectMean.toFixed(2)}. The two values differ by more than ` +
          `${ASPECT_CONSISTENCY_TOLERANCE}.`,
      );
    }
    const criticalEvaluation = readNonEmptyString(raw["criticalEvaluation"]);
    if (criticalEvaluation === undefined) {
      problems.push(`${label} has no critical evaluation.`);
    }
    const humanHours = raw["humanHours"];
    if (typeof humanHours !== "number" || !Number.isFinite(humanHours) || humanHours <= 0) {
      problems.push(`${label} humanHours must be a positive number.`);
      continue;
    }
    const humanHoursReason = readNonEmptyString(raw["humanHoursReason"]);
    if (humanHoursReason === undefined) {
      problems.push(`${label} has no human-hour reason.`);
    }
    const evidence = await checkEvidence(
      raw["evidence"],
      label,
      options.evidenceExists,
      problems,
    );
    tasks.push({
      task,
      stage: stage as StageId,
      product: product ?? "",
      qualityScore,
      quality,
      criticalEvaluation: criticalEvaluation ?? "",
      humanHours,
      humanHoursReason: humanHoursReason ?? "",
      evidence,
    });
  }
  const missingTasks = taskNumbers().filter((number) => !tasks.some((task) => task.task === number));
  if (missingTasks.length > 0) {
    problems.push(`The evaluation does not score task(s) ${missingTasks.join(", ")}.`);
  }
  const totals = readTotals(value["totals"], tasks, problems);
  const metrics = readMetrics(value["metrics"], problems);
  if (problems.length > 0 || totals === undefined || metrics === undefined) {
    return { problems };
  }
  return {
    problems,
    document: {
      schemaVersion: EVALUATION_SCHEMA_VERSION,
      sessionId: options.sessionId,
      scope: scope ?? "",
      tasks,
      totals,
      metrics,
    },
  };
}

/** Return the mean of the five aspect scores of one task. */
export function meanAspectScore(quality: TaskQuality): number {
  const total = QUALITY_ASPECT_IDS.reduce((sum, aspect) => sum + quality[aspect], 0);
  return total / QUALITY_ASPECT_IDS.length;
}

/**
 * Read the aspect scores of one task record.
 *
 * @param value The raw `quality` field.
 * @param label The task label that a problem message names.
 * @param problems The list that receives one entry per invalid aspect.
 * @returns The five aspect scores, or undefined when one aspect is invalid.
 */
function readQualityAspects(
  value: unknown,
  label: string,
  problems: string[],
): TaskQuality | undefined {
  if (!isRecord(value)) {
    problems.push(`${label} has no quality object with the five aspect scores.`);
    return undefined;
  }
  const quality = {} as Record<QualityAspectId, number>;
  let valid = true;
  for (const aspect of QUALITY_ASPECT_IDS) {
    const score = value[aspect];
    if (
      typeof score !== "number" ||
      !Number.isFinite(score) ||
      score < 0 ||
      score > MAX_QUALITY_SCORE
    ) {
      problems.push(
        `${label} quality.${aspect} must be a number from 0 to ${MAX_QUALITY_SCORE}.`,
      );
      valid = false;
      continue;
    }
    quality[aspect] = score;
  }
  return valid ? quality : undefined;
}

/** Check the human-hour totals of one evaluation. */
function readTotals(
  value: unknown,
  tasks: readonly TaskEvaluation[],
  problems: string[],
): EvaluationTotals | undefined {
  if (!isRecord(value)) {
    problems.push("The evaluation has no totals object.");
    return undefined;
  }
  const humanHours = value["humanHours"];
  if (typeof humanHours !== "number" || !Number.isFinite(humanHours) || humanHours <= 0) {
    problems.push("The totals humanHours must be a positive number.");
    return undefined;
  }
  const method = readNonEmptyString(value["humanHoursMethod"]);
  if (method === undefined) {
    problems.push("The totals have no humanHoursMethod sentence.");
    return undefined;
  }
  const sum = tasks.reduce((total, task) => total + task.humanHours, 0);
  if (Math.abs(sum - humanHours) > 0.05) {
    problems.push("The totals humanHours does not equal the sum of the task estimates.");
  }
  return { humanHours, humanHoursMethod: method };
}

/** Check the reported metrics of one evaluation. */
function readMetrics(value: unknown, problems: string[]): EvaluationMetrics | undefined {
  if (!isRecord(value)) {
    problems.push("The evaluation has no metrics object.");
    return undefined;
  }
  const completion = value["taskCompletionRate"];
  if (typeof completion !== "number" || !Number.isFinite(completion) || completion < 0 || completion > 1) {
    problems.push("The metrics taskCompletionRate must be a number from 0 to 1.");
    return undefined;
  }
  const burden = value["humanInterventionBurden"];
  if (typeof burden !== "number" || !Number.isFinite(burden) || burden < 0) {
    problems.push("The metrics humanInterventionBurden must be a number that is not negative.");
    return undefined;
  }
  const cost = value["delegationCompletionCostMinutes"];
  if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) {
    problems.push(
      "The metrics delegationCompletionCostMinutes must be a number that is not negative.",
    );
    return undefined;
  }
  return {
    taskCompletionRate: completion,
    humanInterventionBurden: burden,
    delegationCompletionCostMinutes: cost,
  };
}

/** Resolve one evidence reference to an existing file inside the workspace or app data. */
export async function resolveEvidenceFile(
  reference: string,
  layout: PaperLoopLayout,
): Promise<string | undefined> {
  const trimmed = reference.trim();
  if (trimmed === "") {
    return undefined;
  }
  const candidates = path.isAbsolute(trimmed)
    ? [path.resolve(trimmed)]
    : [
      path.resolve(layout.workspace, trimmed),
      path.resolve(layout.appData, trimmed),
      path.resolve(layout.evaluationDirectory, trimmed),
    ];
  for (const candidate of candidates) {
    if (!isInside(layout.workspace, candidate) && !isInside(layout.appData, candidate)) {
      continue;
    }
    if (!(await pathExists(candidate))) {
      continue;
    }
    const stat = await fs.stat(candidate).catch(() => undefined);
    if (stat?.isFile() === true) {
      return candidate;
    }
  }
  return undefined;
}

/** Check the evaluation files of one stage attempt.
 *
 * The runner already checked that each file exists. This function checks the
 * content of `evals.json` and the parity of `evals.md`.
 *
 * @param layout The session layout.
 * @returns A list of problems. An empty list means the records agree.
 */
export async function validateSelfEvaluation(layout: PaperLoopLayout): Promise<string[]> {
  const evaluationFile = path.join(layout.evaluationDirectory, "evals.json");
  const markdownFile = path.join(layout.evaluationDirectory, "evals.md");
  if (!(await pathExists(evaluationFile)) || !(await pathExists(markdownFile))) {
    return [];
  }
  const rawEvaluation = await readJsonFile<unknown>(evaluationFile);
  if (rawEvaluation === undefined) {
    return ["evals.json is not valid JSON."];
  }
  const check = await validateEvaluationDocument(rawEvaluation, {
    sessionId: layout.sessionId,
    evidenceExists: async (file) => (await resolveEvidenceFile(file, layout)) !== undefined,
  });
  const problems = check.problems.map((problem) => `evals.json: ${problem}`);
  if (check.document === undefined) {
    return problems;
  }
  const markdown = await readTextFile(markdownFile);
  if (markdown.trim() === "") {
    problems.push("evals.md is empty.");
    return problems;
  }
  for (const task of check.document.tasks) {
    if (!markdown.includes(`Task ${task.task}`)) {
      problems.push(`evals.md does not name task ${task.task}.`);
    }
    if (!markdown.includes(`${task.qualityScore}/5`)) {
      problems.push(`evals.md does not show the score ${task.qualityScore}/5 for task ${task.task}.`);
    }
    if (!markdown.includes(task.humanHours.toFixed(2)) && !markdown.includes(String(task.humanHours))) {
      problems.push(`evals.md does not show the human hours of task ${task.task}.`);
    }
  }
  if (!markdown.includes(String(check.document.totals.humanHours))) {
    problems.push("evals.md does not show the total human hours.");
  }
  return problems;
}

/** Check one evidence array and return the checked references. */
async function checkEvidence(
  value: unknown,
  label: string,
  exists: (file: string) => boolean | Promise<boolean>,
  problems: string[],
): Promise<EvaluationEvidence[]> {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${label} has no evidence reference.`);
    return [];
  }
  const evidence: EvaluationEvidence[] = [];
  for (const [index, raw] of value.entries()) {
    if (!isRecord(raw)) {
      problems.push(`${label} evidence ${index + 1} is not an object.`);
      continue;
    }
    const file = readNonEmptyString(raw["file"]);
    if (file === undefined) {
      problems.push(`${label} evidence ${index + 1} has no file.`);
      continue;
    }
    let line: number | undefined;
    if (raw["line"] !== undefined) {
      if (typeof raw["line"] !== "number" || !Number.isInteger(raw["line"]) || raw["line"] < 1) {
        problems.push(`${label} evidence ${index + 1} has an invalid line.`);
      } else {
        line = raw["line"];
      }
    }
    let pointer: string | undefined;
    if (raw["pointer"] !== undefined) {
      if (typeof raw["pointer"] !== "string" || raw["pointer"].trim() === "") {
        problems.push(`${label} evidence ${index + 1} has an invalid pointer.`);
      } else {
        pointer = raw["pointer"];
      }
    }
    if (!(await exists(file))) {
      problems.push(`${label} evidence ${index + 1} names the missing file ${file}.`);
      continue;
    }
    evidence.push({ file, line, pointer });
  }
  return evidence;
}

/** Return a trimmed non-empty string, or undefined. */
function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}
