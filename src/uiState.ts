// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Read-only projections of the app data for the browser panels.
 *
 * The browser half of the plugin cannot read the file system. It asks the host for one JSON
 * document instead. This module builds that document from the same files that the tools read. It
 * starts no subagent, writes no file, and changes no parameters version.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import { SPLIT_EVAL_DIRECTORY } from "./constants.js";
import { latestVersion } from "./config.js";
import { readJsonFile } from "./files.js";
import { bestCheckpoint, listCheckpoints, readSplitLosses } from "./optimizer.js";
import { STAGE_TIME_LIMIT_SETTINGS } from "./timeLimits.js";
import type { Split, StageId } from "./types.js";

/** One stage of one session, with the elapsed time and the configured limit. */
export interface UiStageState {
  readonly id: StageId;
  readonly label: string;
  readonly status: string;
  readonly attempts: number;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly seconds: number;
  readonly limitSeconds: number;
}

/** One loss value of one split, ordered by its creation time. */
export interface UiLossPoint {
  readonly sessionId: string;
  readonly split: Split;
  readonly configVersion: number;
  readonly loss: number;
  readonly at: string;
}

/** One parameters version. */
export interface UiCheckpoint {
  readonly version: number;
  readonly kind: string;
  readonly trainingLoss: number | null;
  readonly validationLoss: number | null;
  readonly at: string;
}

/** One file that a session wrote. The browser can copy the path. */
export interface UiArtifact {
  readonly label: string;
  readonly path: string;
  readonly bytes: number;
}

/** One session, as the panels show it. */
export interface UiSession {
  readonly sessionId: string;
  readonly topic: string;
  readonly status: string;
  readonly paperFileName: string;
  readonly workspace: string;
  readonly updatedAt: string;
  readonly currentStage: string;
  readonly stages: readonly UiStageState[];
  readonly artifacts: readonly UiArtifact[];
}

/** One evolution plan that waits for a backward pass. */
export interface UiPendingPlan {
  readonly sessionId: string;
  readonly topic: string;
  readonly baseVersion: number | null;
  readonly loss: number | null;
  readonly proposedChanges: readonly string[];
}

/** The number of scored sessions in each split. */
export interface UiSplitCounts {
  readonly pending: number;
  readonly applied: number;
  readonly validated: number;
  readonly tested: number;
}

/** One metric of one scorecard. */
export interface UiMetric {
  readonly name: string;
  readonly value: number;
  readonly target: number;
  readonly unit: string;
  readonly ok: boolean;
  readonly detail: string;
}

/** The deterministic audit of one scored session. */
export interface UiScorecard {
  readonly sessionId: string;
  readonly split: string;
  readonly ok: boolean;
  readonly generatedAt: string;
  readonly metrics: readonly UiMetric[];
}

/** The complete state that the browser panels read in one request. */
export interface UiState {
  readonly appData: string;
  readonly generatedAt: string;
  readonly parametersVersion: number;
  readonly bestVersion: number | null;
  readonly bestValidationLoss: number | null;
  readonly lastLoss: Readonly<Record<Split, number | null>>;
  readonly losses: readonly UiLossPoint[];
  readonly checkpoints: readonly UiCheckpoint[];
  readonly splits: UiSplitCounts;
  readonly pending: readonly UiPendingPlan[];
  readonly sessions: readonly UiSession[];
  readonly running: UiSession | null;
  readonly scorecards: readonly UiScorecard[];
}

/** The stage labels, in pipeline order. */
const STAGE_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  STAGE_TIME_LIMIT_SETTINGS.map((setting) => [setting.stage, setting.label]),
);

/** The order of the stage sequence that the progress strip shows. */
const STAGE_ORDER: readonly StageId[] = STAGE_TIME_LIMIT_SETTINGS.map((setting) => setting.stage);

/** The four evaluation directories, keyed by the split name that the panels show. */
const EVAL_DIRECTORIES: readonly { readonly split: string; readonly directory: string }[] = [
  { split: "pending", directory: "pending" },
  { split: "applied", directory: "applied" },
  { split: "validated", directory: "validated" },
  { split: "tested", directory: "tested" },
];

/** Return the names of the subdirectories of one directory, sorted. A missing directory is empty. */
async function listDirectoryNames(directory: string): Promise<string[]> {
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

/** Read one string field of a JSON record. */
function textField(source: Record<string, unknown> | undefined, key: string): string {
  const value = source?.[key];
  return typeof value === "string" ? value : "";
}

/** Read one number field of a JSON record. */
function numberField(source: Record<string, unknown> | undefined, key: string): number | null {
  const value = source?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Return the elapsed seconds between two ISO timestamps. An empty end time uses the clock. */
function elapsedSeconds(startedAt: string, finishedAt: string): number {
  if (startedAt === "") {
    return 0;
  }
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) {
    return 0;
  }
  const end = finishedAt === "" ? Date.now() : Date.parse(finishedAt);
  if (Number.isNaN(end)) {
    return 0;
  }
  return Math.max(0, Math.round((end - start) / 1000));
}

/** Build the stage list of one session from its run state or its session record. */
function stageStates(
  record: Record<string, unknown> | undefined,
  limits: Readonly<Partial<Record<StageId, number>>>,
  fallback: readonly { readonly stage: string; readonly status: string; readonly summary: string }[],
): UiStageState[] {
  const rawStages = record?.["stages"];
  const stages = new Map<string, Record<string, unknown>>();
  if (typeof rawStages === "object" && rawStages !== null && !Array.isArray(rawStages)) {
    for (const [key, value] of Object.entries(rawStages as Record<string, unknown>)) {
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        stages.set(key, value as Record<string, unknown>);
      }
    }
  }
  const known = new Map<string, { status: string; summary: string }>();
  for (const entry of fallback) {
    known.set(entry.stage, { status: entry.status, summary: entry.summary });
  }
  const ids =
    stages.size > 0 ? STAGE_ORDER.filter((id) => stages.has(id)) : STAGE_ORDER;
  return ids.map((id) => {
    const stage = stages.get(id);
    const summary = known.get(id);
    const startedAt = textField(stage, "startedAt");
    const finishedAt = textField(stage, "finishedAt");
    return {
      id,
      label: STAGE_LABELS[id] ?? id,
      status: textField(stage, "status") || summary?.status || "pending",
      attempts: numberField(stage, "attempts") ?? 0,
      startedAt,
      finishedAt,
      seconds: elapsedSeconds(startedAt, finishedAt),
      limitSeconds: limits[id] ?? 0,
    };
  });
}

/** Return the files that one session wrote and that exist now. */
async function sessionArtifacts(
  evaluationDirectory: string,
  workspace: string,
): Promise<UiArtifact[]> {
  const candidates: { label: string; file: string }[] = [
    { label: "scores.md", file: path.join(evaluationDirectory, "scores.md") },
    { label: "scores.json", file: path.join(evaluationDirectory, "scores.json") },
    { label: "loss.json", file: path.join(evaluationDirectory, "loss.json") },
    { label: "evals.json", file: path.join(evaluationDirectory, "evals.json") },
    {
      label: "reproduction report",
      file: path.join(workspace, "reproduction", "report", "report.typ"),
    },
    {
      label: "innovation report",
      file: path.join(workspace, "innovation", "report", "report.typ"),
    },
  ];
  const artifacts: UiArtifact[] = [];
  for (const candidate of candidates) {
    try {
      const stats = await fs.stat(candidate.file);
      artifacts.push({ label: candidate.label, path: candidate.file, bytes: stats.size });
    } catch {
      continue;
    }
  }
  return artifacts;
}

/** Read one session directory. A directory without a session record is skipped. */
async function readSession(
  directory: string,
  limits: Readonly<Partial<Record<StageId, number>>>,
): Promise<UiSession | undefined> {
  const record = await readJsonFile<Record<string, unknown>>(path.join(directory, "session.json"));
  if (record === undefined) {
    return undefined;
  }
  const run = await readJsonFile<Record<string, unknown>>(path.join(directory, "state.json"));
  const rawStages = record["stages"];
  const fallback: { stage: string; status: string; summary: string }[] = [];
  if (Array.isArray(rawStages)) {
    for (const entry of rawStages) {
      if (typeof entry === "object" && entry !== null && !Array.isArray(entry)) {
        const value = entry as Record<string, unknown>;
        fallback.push({
          stage: textField(value, "stage"),
          status: textField(value, "status"),
          summary: textField(value, "summary"),
        });
      }
    }
  }
  const sessionId = textField(record, "sessionId") || path.basename(directory);
  const workspace = textField(record, "workspace");
  const evaluationDirectory = textField(record, "evaluationDirectory");
  return {
    sessionId,
    topic: textField(record, "topic"),
    status: textField(run, "status") || textField(record, "status"),
    paperFileName: textField(record, "paperFileName"),
    workspace,
    updatedAt: textField(run, "updatedAt") || textField(record, "updatedAt"),
    currentStage: textField(run, "currentStage"),
    stages: stageStates(run, limits, fallback),
    artifacts: await sessionArtifacts(evaluationDirectory, workspace),
  };
}

/** Read one pending evolution plan. */
async function readPendingPlan(directory: string): Promise<UiPendingPlan | undefined> {
  const plan = await readJsonFile<Record<string, unknown>>(path.join(directory, "plan.json"));
  if (plan === undefined) {
    return undefined;
  }
  const session = await readJsonFile<Record<string, unknown>>(path.join(directory, "session.json"));
  const proposed = session?.["proposedChanges"];
  const proposedChanges: string[] = [];
  if (Array.isArray(proposed)) {
    for (const change of proposed) {
      proposedChanges.push(typeof change === "string" ? change : JSON.stringify(change));
    }
  }
  return {
    sessionId: textField(session, "sessionId") || textField(plan, "sessionId") || path.basename(directory),
    topic: textField(session, "topic") || textField(plan, "topic"),
    baseVersion: numberField(plan, "baseVersion") ?? numberField(session, "baseVersion"),
    loss: numberField(session, "loss") ?? numberField(plan, "loss"),
    proposedChanges,
  };
}

/** Read one scorecard. */
async function readScorecard(
  directory: string,
  split: string,
): Promise<UiScorecard | undefined> {
  const raw = await readJsonFile<Record<string, unknown>>(path.join(directory, "scores.json"));
  if (raw === undefined) {
    return undefined;
  }
  const rawMetrics = raw["metrics"];
  const metrics: UiMetric[] = [];
  if (Array.isArray(rawMetrics)) {
    for (const entry of rawMetrics) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        continue;
      }
      const value = entry as Record<string, unknown>;
      metrics.push({
        name: textField(value, "name"),
        value: numberField(value, "value") ?? 0,
        target: numberField(value, "target") ?? 0,
        unit: textField(value, "unit"),
        ok: value["ok"] === true,
        detail: textField(value, "detail"),
      });
    }
  }
  return {
    sessionId: textField(raw, "sessionId") || path.basename(directory),
    split,
    ok: raw["ok"] === true,
    generatedAt: textField(raw, "generatedAt"),
    metrics,
  };
}

/**
 * Read the complete state that the browser panels show.
 *
 * `limits` holds the effective seconds of each stage. The caller reads it from the settings
 * service, so the progress strip compares a stage with the limit that this machine uses.
 */
export async function readUiState(
  appData: string,
  limits: Readonly<Partial<Record<StageId, number>>> = {},
): Promise<UiState> {
  const parametersVersion = Math.max(0, await latestVersion(path.join(appData, "configs_rw")));
  const checkpoints = await listCheckpoints(appData);
  const best = bestCheckpoint(checkpoints);

  const losses: UiLossPoint[] = [];
  const lastLoss: Record<Split, number | null> = { train: null, validation: null, test: null };
  for (const split of ["train", "validation", "test"] as const) {
    const records = await readSplitLosses(appData, split);
    for (const record of records) {
      losses.push({
        sessionId: record.sessionId,
        split,
        configVersion: record.configVersion,
        loss: record.loss,
        at: record.at,
      });
    }
    lastLoss[split] = records.length === 0 ? null : records[records.length - 1].loss;
  }
  losses.sort((left, right) => left.at.localeCompare(right.at));

  const sessions: UiSession[] = [];
  for (const entry of await listDirectoryNames(path.join(appData, "sessions"))) {
    const session = await readSession(path.join(appData, "sessions", entry), limits);
    if (session === undefined) {
      continue;
    }
    sessions.push(session);
  }
  sessions.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));

  const pending: UiPendingPlan[] = [];
  for (const entry of await listDirectoryNames(path.join(appData, "evolutions", "pending"))) {
    const plan = await readPendingPlan(path.join(appData, "evolutions", "pending", entry));
    if (plan !== undefined) {
      pending.push(plan);
    }
  }

  const scorecards: UiScorecard[] = [];
  const splits: Record<string, number> = {};
  for (const entry of EVAL_DIRECTORIES) {
    const directory = path.join(appData, "evals", entry.directory);
    const sessionDirectories = await listDirectoryNames(directory);
    splits[entry.split] = sessionDirectories.length;
    for (const sessionDirectory of sessionDirectories) {
      const scorecard = await readScorecard(path.join(directory, sessionDirectory), entry.split);
      if (scorecard !== undefined) {
        scorecards.push(scorecard);
      }
    }
  }
  scorecards.sort((left, right) => left.generatedAt.localeCompare(right.generatedAt));

  const running = sessions.find((session) => session.status === "running") ?? null;
  return {
    appData,
    generatedAt: new Date().toISOString(),
    parametersVersion,
    bestVersion: best?.version ?? null,
    bestValidationLoss: best?.validationLoss ?? null,
    lastLoss,
    losses,
    checkpoints: checkpoints.map((checkpoint) => ({
      version: checkpoint.version,
      kind: checkpoint.kind,
      trainingLoss: checkpoint.trainingLoss,
      validationLoss: checkpoint.validationLoss,
      at: checkpoint.at,
    })),
    splits: {
      pending: splits["pending"] ?? 0,
      applied: splits["applied"] ?? 0,
      validated: splits["validated"] ?? 0,
      tested: splits["tested"] ?? 0,
    },
    pending,
    sessions,
    running,
    scorecards: scorecards.slice(-12),
  };
}
