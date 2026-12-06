// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Read-only projections of the app data for the browser panels.
 *
 * The browser half of the plugin cannot read the file system. It asks the host for one JSON
 * document instead. This module builds that document from the same files that the tools read. It
 * starts no subagent, writes no file, and changes no parameters version.
 *
 * The document holds four views of the training loop:
 * - the live pass: the stage that runs now, its elapsed time, and its time limit;
 * - the loss history: one point for each pass, with the per-task breakdown of the last pass;
 * - the backward passes: each version that a gradient produced, with the change that it applied;
 * - the measured effect: the metric value before and after each applied change.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import {
  APPLIED_PLAN_FILE_NAME,
  BACKWARD_PASS_SECONDS,
  EFFECTS_FILE_NAME,
  FORWARD_PASS_SECONDS,
  LOSS_FILE_NAME,
  SPLIT_DEADLINE_FACTORS,
  SPLIT_EVAL_DIRECTORY,
} from "./constants.js";
import { latestVersion } from "./config.js";
import { readJsonFile } from "./files.js";
import { bestCheckpoint, listCheckpoints, readSplitLosses } from "./optimizer.js";
import { STAGE_TIME_LIMIT_SETTINGS } from "./timeLimits.js";
import type { Split, StageId } from "./types.js";

/** The poll interval of the browser panels, in seconds. The panels refresh at least this often. */
export const UI_REFRESH_SECONDS = 5;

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
  /** The share of the stage time limit that the stage used, from zero to one. */
  readonly progress: number;
}

/** One loss value of one split, ordered by its creation time. */
export interface UiLossPoint {
  readonly sessionId: string;
  readonly split: Split;
  readonly configVersion: number;
  readonly loss: number;
  readonly at: string;
}

/** The loss of one task inside one pass. */
export interface UiTaskLoss {
  readonly task: number;
  readonly loss: number;
  readonly unsupported: boolean;
}

/** The loss of one pass, split into the part that each task contributes. */
export interface UiLossBreakdown {
  readonly sessionId: string;
  readonly split: Split;
  readonly configVersion: number;
  readonly loss: number;
  readonly spread: number;
  readonly scoredTasks: number;
  readonly tasks: readonly UiTaskLoss[];
  readonly aspectMeans: Readonly<Record<string, number>>;
  readonly at: string;
}

/** One level-2 loss of one subagent inside one reading. */
export interface UiLevelTwo {
  readonly subagent: string;
  readonly loss: number;
  /** The change from the reference version. Absent when no reference exists. */
  readonly delta?: number;
  readonly verdict?: string;
}

/** The three loss levels of one pass. */
export interface UiLevelLoss {
  readonly sessionId: string;
  readonly split: Split;
  readonly configVersion: number;
  /** The level-1 loss: the loss of the whole agentic system. */
  readonly levelOne: number;
  /** The change of the level-1 loss from the reference version. */
  readonly delta?: number;
  readonly verdict?: string;
  readonly levelTwo: readonly UiLevelTwo[];
  /** The number of statements that each subagent appended over its whole life. */
  readonly promptGrowth: Readonly<Record<string, number>>;
  readonly at: string;
}

/** One parameters version. */
export interface UiCheckpoint {
  readonly version: number;
  readonly kind: string;
  readonly parent: number | null;
  readonly sessionId: string;
  readonly trainingLoss: number | null;
  readonly validationLoss: number | null;
  readonly at: string;
}

/** One backward pass: the version that a gradient produced. */
export interface UiBackwardPass {
  readonly sessionId: string;
  readonly fromVersion: number | null;
  readonly toVersion: number;
  readonly trainingLoss: number | null;
  readonly at: string;
  /** The changes that the pass applied, one short line for each. */
  readonly changes: readonly string[];
}

/** One measured effect of one applied change. */
export interface UiEffect {
  readonly sessionId: string;
  readonly split: string;
  readonly subagent: string;
  readonly targetMetric: string;
  readonly expectedDirection: string;
  readonly expectedChange: number;
  readonly before: number | null;
  readonly after: number | null;
  readonly delta: number | null;
  readonly matched: boolean;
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
  readonly split: string;
  readonly status: string;
  readonly paperFileName: string;
  readonly workspace: string;
  readonly updatedAt: string;
  readonly currentStage: string;
  /** The elapsed seconds of the whole pass, from its first stage record to now. */
  readonly elapsedSeconds: number;
  /** The wall clock budget of the pass, in seconds. */
  readonly deadlineSeconds: number;
  readonly stages: readonly UiStageState[];
  readonly artifacts: readonly UiArtifact[];
}

/** One pass that runs now or waits for a resume. */
export interface UiLivePass {
  readonly sessionId: string;
  readonly split: string;
  readonly status: string;
  readonly currentStage: string;
  readonly currentStageLabel: string;
  readonly stageSeconds: number;
  readonly stageLimitSeconds: number;
  readonly stageProgress: number;
  readonly elapsedSeconds: number;
  readonly deadlineSeconds: number;
  readonly passProgress: number;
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
  readonly refreshSeconds: number;
  readonly parametersVersion: number;
  readonly bestVersion: number | null;
  readonly bestValidationLoss: number | null;
  readonly lastLoss: Readonly<Record<Split, number | null>>;
  readonly losses: readonly UiLossPoint[];
  readonly breakdowns: readonly UiLossBreakdown[];
  /** The three loss levels of each pass, oldest first. */
  readonly levels: readonly UiLevelLoss[];
  readonly checkpoints: readonly UiCheckpoint[];
  readonly backwardPasses: readonly UiBackwardPass[];
  readonly effects: readonly UiEffect[];
  readonly splits: UiSplitCounts;
  readonly pending: readonly UiPendingPlan[];
  readonly sessions: readonly UiSession[];
  readonly running: UiSession | null;
  readonly live: readonly UiLivePass[];
  readonly scorecards: readonly UiScorecard[];
  readonly stageOrder: readonly UiStageState[];
  readonly stallLimit: number;
}

/** The stage labels, in pipeline order. */
const STAGE_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  STAGE_TIME_LIMIT_SETTINGS.map((setting) => [setting.stage, setting.label]),
);

/** The order of the stage sequence that the progress strip shows. */
const STAGE_ORDER: readonly StageId[] = STAGE_TIME_LIMIT_SETTINGS.map((setting) => setting.stage);

/** The four evaluation directories, keyed by the split directory that holds them. */
const EVAL_DIRECTORIES: readonly string[] = ["pending", "applied", "validated", "tested"];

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

/** Return a share from zero to one. A zero denominator returns zero. */
function share(value: number, total: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, value / total));
}

/** Return the split name of one evaluation directory path. */
function splitOf(evaluationDirectory: string): Split {
  const normalized = evaluationDirectory.split(path.sep).join("/");
  for (const split of ["validation", "test"] as const) {
    if (normalized.includes(`/evals/${SPLIT_EVAL_DIRECTORY[split]}/`)) {
      return split;
    }
  }
  return "train";
}

/** Return the wall clock budget of one split, in seconds. */
function passSeconds(split: Split): number {
  return Math.round(FORWARD_PASS_SECONDS * SPLIT_DEADLINE_FACTORS[split]);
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
  const ids = stages.size > 0 ? STAGE_ORDER.filter((id) => stages.has(id)) : STAGE_ORDER;
  return ids.map((id) => {
    const stage = stages.get(id);
    const summary = known.get(id);
    const startedAt = textField(stage, "startedAt");
    const finishedAt = textField(stage, "finishedAt");
    const limitSeconds = limits[id] ?? 0;
    const seconds = elapsedSeconds(startedAt, finishedAt);
    return {
      id,
      label: STAGE_LABELS[id] ?? id,
      status: textField(stage, "status") || summary?.status || "pending",
      attempts: numberField(stage, "attempts") ?? 0,
      startedAt,
      finishedAt,
      seconds,
      limitSeconds,
      progress: share(seconds, limitSeconds),
    };
  });
}

/** Return the files that one session wrote and that exist now. */
async function sessionArtifacts(
  evaluationDirectory: string,
  workspace: string,
): Promise<UiArtifact[]> {
  const candidates: { label: string; file: string }[] = [
    {
      label: "Researcher learning report",
      file: path.join(evaluationDirectory, "researcher-learning", "report.html"),
    },
    {
      label: "Researcher learning trial",
      file: path.join(evaluationDirectory, "researcher-learning", "trial.json"),
    },
    {
      label: "Researcher prompt revision",
      file: path.join(evaluationDirectory, "researcher-learning", "publication.json"),
    },
    ...[0, 1, 2, 3].map(round => ({
      label: `Researcher review · round ${round}`,
      file: path.join(evaluationDirectory, "researcher-learning", `round_${round}.json`),
    })),
    { label: "scores.md", file: path.join(evaluationDirectory, "scores.md") },
    { label: "scores.json", file: path.join(evaluationDirectory, "scores.json") },
    { label: "loss.json", file: path.join(evaluationDirectory, LOSS_FILE_NAME) },
    { label: "evals.json", file: path.join(evaluationDirectory, "evals.json") },
    {
      label: "reproduction report",
      file: path.join(workspace, "reproduction", "report", "report.html"),
    },
    {
      label: "innovation report",
      file: path.join(workspace, "innovation", "report", "report.html"),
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
  const split = splitOf(evaluationDirectory);
  const stages = stageStates(run, limits, fallback);
  const firstStart = stages.map((stage) => stage.startedAt).find((value) => value !== "") ?? "";
  return {
    sessionId,
    topic: textField(record, "topic"),
    split,
    status: textField(run, "status") || textField(record, "status"),
    paperFileName: textField(record, "paperFileName"),
    workspace,
    updatedAt: textField(run, "updatedAt") || textField(record, "updatedAt"),
    currentStage: textField(run, "currentStage"),
    elapsedSeconds: elapsedSeconds(firstStart, ""),
    deadlineSeconds: passSeconds(split),
    stages,
    artifacts: await sessionArtifacts(evaluationDirectory, workspace),
  };
}

/** Build the live pass view of one session. */
function livePass(session: UiSession): UiLivePass {
  const active =
    session.stages.find((stage) => stage.status === "running") ??
    session.stages.find((stage) => stage.status === "pending") ??
    session.stages[session.stages.length - 1];
  return {
    sessionId: session.sessionId,
    split: session.split,
    status: session.status,
    currentStage: active === undefined ? "" : active.id,
    currentStageLabel: active === undefined ? "" : active.label,
    stageSeconds: active === undefined ? 0 : active.seconds,
    stageLimitSeconds: active === undefined ? 0 : active.limitSeconds,
    stageProgress: active === undefined ? 0 : active.progress,
    elapsedSeconds: session.elapsedSeconds,
    deadlineSeconds: session.deadlineSeconds,
    passProgress: share(session.elapsedSeconds, session.deadlineSeconds),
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
    sessionId:
      textField(session, "sessionId") || textField(plan, "sessionId") || path.basename(directory),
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

/** Read one loss record and keep the part that the panels draw. */
async function readBreakdown(
  directory: string,
  split: Split,
): Promise<UiLossBreakdown | undefined> {
  const raw = await readJsonFile<Record<string, unknown>>(
    path.join(directory, LOSS_FILE_NAME),
  );
  if (raw === undefined) {
    return undefined;
  }
  const tasks: UiTaskLoss[] = [];
  const rawTasks = raw["tasks"];
  if (Array.isArray(rawTasks)) {
    for (const entry of rawTasks) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        continue;
      }
      const value = entry as Record<string, unknown>;
      const task = numberField(value, "task");
      const loss = numberField(value, "loss");
      if (task === null || loss === null) {
        continue;
      }
      tasks.push({ task, loss, unsupported: value["unsupported"] === true });
    }
  }
  const aspectMeans: Record<string, number> = {};
  const rawMeans = raw["aspectMeans"];
  if (typeof rawMeans === "object" && rawMeans !== null && !Array.isArray(rawMeans)) {
    for (const [aspect, value] of Object.entries(rawMeans as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        aspectMeans[aspect] = value;
      }
    }
  }
  return {
    sessionId: textField(raw, "sessionId") || path.basename(directory),
    split,
    configVersion: numberField(raw, "configVersion") ?? 0,
    loss: numberField(raw, "loss") ?? 0,
    spread: numberField(raw, "spread") ?? 0,
    scoredTasks: numberField(raw, "scoredTasks") ?? tasks.filter((task) => !task.unsupported).length,
    tasks,
    aspectMeans,
    at: textField(raw, "at"),
  };
}

/** Read the measured effects of the app data directory. */
async function readEffectList(appData: string): Promise<UiEffect[]> {
  const raw = await readJsonFile<unknown>(path.join(appData, EFFECTS_FILE_NAME));
  if (!Array.isArray(raw)) {
    return [];
  }
  const effects: UiEffect[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      continue;
    }
    const value = entry as Record<string, unknown>;
    effects.push({
      sessionId: textField(value, "sessionId"),
      split: textField(value, "split"),
      subagent: textField(value, "subagent"),
      targetMetric: textField(value, "targetMetric"),
      expectedDirection: textField(value, "expectedDirection"),
      expectedChange: numberField(value, "expectedChange") ?? 0,
      before: numberField(value, "before"),
      after: numberField(value, "after"),
      delta: numberField(value, "delta"),
      matched: value["matched"] === true,
      at: textField(value, "at"),
    });
  }
  return effects;
}

/** Read the applied plans and reduce each one to the changes that it wrote. */
async function readAppliedChanges(appData: string): Promise<Map<number, string[]>> {
  const changes = new Map<number, string[]>();
  const raw = await readJsonFile<unknown>(path.join(appData, APPLIED_PLAN_FILE_NAME));
  if (!Array.isArray(raw)) {
    return changes;
  }
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      continue;
    }
    const value = entry as Record<string, unknown>;
    const configVersion = numberField(value, "configVersion");
    if (configVersion === null) {
      continue;
    }
    const lines: string[] = [];
    const rawChanges = value["changes"];
    if (Array.isArray(rawChanges)) {
      for (const change of rawChanges) {
        if (typeof change !== "object" || change === null || Array.isArray(change)) {
          continue;
        }
        const item = change as Record<string, unknown>;
        lines.push(
          `${textField(item, "subagent")}: ${textField(item, "change")} ` +
            `(${textField(item, "targetMetric")} ${textField(item, "expectedDirection")} by ` +
            `${numberField(item, "expectedChange") ?? 0})`,
        );
      }
    }
    changes.set(configVersion, lines);
  }
  return changes;
}

/**
 * Read the complete state that the browser panels show.
 *
 * `limits` holds the effective seconds of each stage. The caller reads it from the settings
 * service, so the progress strip compares a stage with the limit that this machine uses.
 * `stallLimit` is the number of consecutive missed changes that counts as a stall.
 */
export async function readUiState(
  appData: string,
  limits: Readonly<Partial<Record<StageId, number>>> = {},
  stallLimit = 2,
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

  const levels: UiLevelLoss[] = [];
  for (const split of ["train", "validation", "test"] as const) {
    for (const record of await readSplitLosses(appData, split)) {
      if (record.levels === undefined) {
        continue;
      }
      levels.push({
        sessionId: record.sessionId,
        split,
        configVersion: record.configVersion,
        levelOne: record.levels.levelOne.loss,
        ...(record.levels.levelOne.delta === undefined
          ? {}
          : { delta: record.levels.levelOne.delta }),
        ...(record.levels.levelOne.verdict === undefined
          ? {}
          : { verdict: record.levels.levelOne.verdict }),
        levelTwo: record.levels.levelTwo.map((entry) => ({
          subagent: entry.subagent,
          loss: entry.loss,
          ...(entry.delta === undefined ? {} : { delta: entry.delta }),
          ...(entry.verdict === undefined ? {} : { verdict: entry.verdict }),
        })),
        promptGrowth: { ...record.levels.promptGrowth },
        at: record.at,
      });
    }
  }
  levels.sort((left, right) => left.at.localeCompare(right.at));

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
  const breakdowns: UiLossBreakdown[] = [];
  const splits: Record<string, number> = {};
  for (const splitDirectory of EVAL_DIRECTORIES) {
    const directory = path.join(appData, "evals", splitDirectory);
    const sessionDirectories = await listDirectoryNames(directory);
    splits[splitDirectory] = sessionDirectories.length;
    for (const sessionDirectory of sessionDirectories) {
      const entry = path.join(directory, sessionDirectory);
      const scorecard = await readScorecard(entry, splitDirectory);
      if (scorecard !== undefined) {
        scorecards.push(scorecard);
      }
      const split = splitOf(entry);
      const breakdown = await readBreakdown(entry, split);
      if (breakdown !== undefined) {
        breakdowns.push(breakdown);
      }
    }
  }
  scorecards.sort((left, right) => left.generatedAt.localeCompare(right.generatedAt));
  breakdowns.sort((left, right) => left.at.localeCompare(right.at));

  const effects = await readEffectList(appData);
  const appliedChanges = await readAppliedChanges(appData);
  const backwardPasses: UiBackwardPass[] = checkpoints
    .filter((checkpoint) => checkpoint.kind === "gradient")
    .map((checkpoint) => ({
      sessionId: checkpoint.sessionId,
      fromVersion: checkpoint.parent,
      toVersion: checkpoint.version,
      trainingLoss: checkpoint.trainingLoss,
      at: checkpoint.at,
      changes: appliedChanges.get(checkpoint.version) ?? [],
    }));

  const running = sessions.find((session) => session.status === "running") ?? null;
  const live = sessions
    .filter((session) => session.status === "running" || session.status === "pending")
    .map(livePass);
  return {
    appData,
    generatedAt: new Date().toISOString(),
    refreshSeconds: UI_REFRESH_SECONDS,
    parametersVersion,
    bestVersion: best?.version ?? null,
    bestValidationLoss: best?.validationLoss ?? null,
    lastLoss,
    losses,
    levels,
    breakdowns: breakdowns.slice(-9),
    checkpoints: checkpoints.map((checkpoint) => ({
      version: checkpoint.version,
      kind: checkpoint.kind,
      parent: checkpoint.parent,
      sessionId: checkpoint.sessionId,
      trainingLoss: checkpoint.trainingLoss,
      validationLoss: checkpoint.validationLoss,
      at: checkpoint.at,
    })),
    backwardPasses,
    effects: effects.slice(-40),
    splits: {
      pending: splits["pending"] ?? 0,
      applied: splits["applied"] ?? 0,
      validated: splits["validated"] ?? 0,
      tested: splits["tested"] ?? 0,
    },
    pending,
    sessions,
    running,
    live,
    scorecards: scorecards.slice(-12),
    stageOrder: STAGE_ORDER.map((id) => ({
      id,
      label: STAGE_LABELS[id] ?? id,
      status: "pending",
      attempts: 0,
      startedAt: "",
      finishedAt: "",
      seconds: 0,
      limitSeconds: limits[id] ?? 0,
      progress: 0,
    })),
    stallLimit,
  };
}

/** Return the backward budget in seconds, for the panels that show a backward pass. */
export function backwardBudgetSeconds(): number {
  return BACKWARD_PASS_SECONDS;
}
