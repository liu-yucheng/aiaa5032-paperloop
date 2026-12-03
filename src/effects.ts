// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The measured effect of each applied parameters change.
 *
 * A plan states the metric that each change intends to move and the direction of the
 * intended move. This module reads that statement, keeps the value of the metric before
 * the change, and measures the value after the next pass of the same split. The evaluator
 * and the Evolver read the table, so a change that moved nothing is visible as a fact and
 * not as a claim.
 */

import path from "node:path";

import {
  APPLIED_PLAN_FILE_NAME,
  EFFECTS_FILE_NAME,
  SPLIT_EVAL_DIRECTORY,
  STATE_SCHEMA_VERSION,
} from "./constants.js";
import type {
  AppliedChangeRecord,
  AppliedPlanRecord,
  EffectRecord,
  LossRecord,
  Scorecard,
  Split,
} from "./types.js";
import { ensureDir, pathExists, readJsonFile, writeJsonFile } from "./files.js";
import { readLossRecord } from "./optimizer.js";
import { isRecord } from "./errors.js";

/** The metrics that a plan may name as a target. */
export const TARGET_METRIC_IDS: readonly string[] = [
  "research_verified_comparison_rate",
  "task_completion_rate",
  "human_intervention_burden",
  "delegation_completion_cost_minutes",
  "output_parity_percent",
  "report_render_rate",
  "asset_validity_rate",
  "soft_limit_overruns",
  "hard_limit_stops",
];

/** The direction that improves each metric. */
export const METRIC_DIRECTIONS: Readonly<Record<string, "up" | "down">> = {
  research_verified_comparison_rate: "up",
  task_completion_rate: "up",
  human_intervention_burden: "down",
  delegation_completion_cost_minutes: "down",
  output_parity_percent: "up",
  report_render_rate: "up",
  asset_validity_rate: "up",
  soft_limit_overruns: "down",
  hard_limit_stops: "down",
};

/** One scorecard together with the split and the version that produced it. */
export interface ScorecardSample {
  readonly researchPairKey?: string;
  readonly split: Split;
  readonly sessionId: string;
  readonly configVersion: number | null;
  readonly generatedAt: string;
  readonly metrics: ReadonlyMap<string, number>;
}

/** Return true when a value is one of the target metric identifiers. */
export function isTargetMetric(value: string): boolean {
  return TARGET_METRIC_IDS.includes(value);
}

/** Read the scorecards of every split under one app data directory. */
export async function readScorecards(appData: string): Promise<ScorecardSample[]> {
  const samples: ScorecardSample[] = [];
  for (const split of ["train", "validation", "test"] as const) {
    const root = path.join(appData, "evals", SPLIT_EVAL_DIRECTORY[split]);
    for (const name of await listDirectories(root)) {
      const directory = path.join(root, name);
      const raw = await readJsonFile<Scorecard & { configVersion?: number; researchPairKey?: string }>(
        path.join(directory, "scores.json"),
      );
      if (raw === undefined || !Array.isArray(raw.metrics)) {
        continue;
      }
      const metrics = new Map<string, number>();
      for (const metric of raw.metrics) {
        if (typeof metric?.name === "string" && typeof metric?.value === "number") {
          metrics.set(metric.name, metric.value);
        }
      }
      samples.push({
        researchPairKey: raw.researchPairKey,
        split,
        sessionId: typeof raw.sessionId === "string" ? raw.sessionId : name,
        configVersion:
          typeof raw.configVersion === "number" ? raw.configVersion : await versionOf(directory),
        generatedAt: typeof raw.generatedAt === "string" ? raw.generatedAt : "",
        metrics,
      });
    }
  }
  return samples;
}

/** Return the mean value of one metric over the latest passes of one split. */
export async function metricAverage(
  appData: string,
  metric: string,
  split: Split,
  limit = 3,
): Promise<number | null> {
  const samples = (await readScorecards(appData))
    .filter((sample) => sample.split === split && sample.metrics.has(metric))
    .sort((left, right) => left.generatedAt.localeCompare(right.generatedAt))
    .slice(-limit);
  if (samples.length === 0) {
    return null;
  }
  const total = samples.reduce((sum, sample) => sum + (sample.metrics.get(metric) ?? 0), 0);
  return round(total / samples.length, 4);
}

/** Append one applied plan to the app data record. */
export async function appendAppliedPlan(
  appData: string,
  plan: AppliedPlanRecord,
): Promise<void> {
  const file = path.join(appData, APPLIED_PLAN_FILE_NAME);
  const existing = await readJsonFile<unknown>(file);
  const list = Array.isArray(existing) ? existing : [];
  list.push(plan);
  await ensureDir(appData);
  await writeJsonFile(file, list);
}

/** Read the applied plans of one app data directory. */
export async function readAppliedPlans(appData: string): Promise<AppliedPlanRecord[]> {
  return readRecordList<AppliedPlanRecord>(path.join(appData, APPLIED_PLAN_FILE_NAME));
}

/** Read the measured effects of one app data directory. */
export async function readEffects(appData: string): Promise<EffectRecord[]> {
  return readRecordList<EffectRecord>(path.join(appData, EFFECTS_FILE_NAME));
}

/**
 * Write one pending effect for each change of one applied plan.
 *
 * The effect holds the value of the target metric before the change. The value after the
 * change stays null until a pass of the same split runs on the new parameters version.
 */
export async function appendPendingEffects(
  appData: string,
  plan: AppliedPlanRecord,
  split: Split,
): Promise<EffectRecord[]> {
  const records: EffectRecord[] = [];
  for (const change of plan.changes) {
    if (!isTargetMetric(change.targetMetric)) {
      continue;
    }
    records.push({
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId: plan.sessionId,
      split,
      configVersion: plan.configVersion,
      subagent: change.subagent,
      targetMetric: change.targetMetric,
      researchPairKey: change.researchPairKey,
      expectedDirection: change.expectedDirection,
      expectedChange: change.expectedChange,
      before: change.before,
      after: null,
      delta: null,
      matched: false,
      at: new Date().toISOString(),
    });
  }
  if (records.length === 0) {
    return records;
  }
  const existing = await readEffects(appData);
  await ensureDir(appData);
  await writeJsonFile(path.join(appData, EFFECTS_FILE_NAME), [...existing, ...records]);
  return records;
}

/**
 * Fill the value after each pending effect that the new parameters version affects.
 *
 * An effect becomes measurable when the split that it targets holds a scorecard of a
 * version at or above the version that the change produced. The pass writes the measured
 * value and states whether the metric moved in the intended direction.
 */
export async function resolvePendingEffects(
  appData: string,
  split: Split,
  configVersion: number,
): Promise<EffectRecord[]> {
  const effects = await readEffects(appData);
  if (effects.length === 0) {
    return [];
  }
  const samples = await readScorecards(appData);
  const measurable = new Set(
    samples
      .filter((sample) => sample.split === split)
      .filter((sample) => (sample.configVersion ?? 0) >= configVersion)
      .flatMap((sample) => [...sample.metrics.keys()]),
  );
  const resolved: EffectRecord[] = [];
  const updated = effects.map((effect) => {
    if (effect.after !== null || effect.split !== split) {
      return effect;
    }
    if (effect.configVersion > configVersion || !measurable.has(effect.targetMetric)) {
      return effect;
    }
    const paired = effect.targetMetric === "research_verified_comparison_rate";
    const candidates = paired ? samples.filter(sample => sample.configVersion === effect.configVersion &&
      sample.split === split && sample.researchPairKey && sample.researchPairKey === effect.researchPairKey &&
      sample.metrics.has(effect.targetMetric) && sample.sessionId !== effect.sessionId)
      .sort((left, right) => left.generatedAt.localeCompare(right.generatedAt)).slice(0, 1) : samples;
    const values = candidates
      .filter((sample) => sample.split === split)
      .filter((sample) => (sample.configVersion ?? 0) >= effect.configVersion)
      .map((sample) => sample.metrics.get(effect.targetMetric))
      .filter((value): value is number => typeof value === "number");
    if (values.length === 0) {
      return effect;
    }
    const after = round(values.reduce((sum, value) => sum + value, 0) / values.length, 4);
    const delta = effect.before === null ? null : round(after - effect.before, 4);
    const magnitude = delta === null ? 0 : Math.abs(delta);
    const matched =
      delta !== null &&
      magnitude >= Math.abs(effect.expectedChange) &&
      Math.sign(delta) === (effect.expectedDirection === "up" ? 1 : -1);
    const record: EffectRecord = {
      ...effect,
      ...(paired ? { afterSessionId: candidates[0].sessionId } : {}),
      after,
      delta,
      matched,
      at: new Date().toISOString(),
    };
    resolved.push(record);
    return record;
  });
  if (resolved.length > 0) {
    await writeJsonFile(path.join(appData, EFFECTS_FILE_NAME), updated);
  }
  return resolved;
}

/** Render the effect table as one short line for each effect. */
export function formatEffects(effects: readonly EffectRecord[]): string {
  if (effects.length === 0) {
    return "No measured effect exists yet.";
  }
  return effects
    .map((effect) => {
      const before = effect.before === null ? "none" : effect.before.toFixed(3);
      const after = effect.after === null ? "pending" : effect.after.toFixed(3);
      const delta = effect.delta === null ? "pending" : effect.delta.toFixed(3);
      const verdict = effect.after === null ? "unmeasured" : effect.matched ? "matched" : "missed";
      return (
        `${effect.subagent} changed ${effect.targetMetric} ` +
        `(${effect.expectedDirection} by ${effect.expectedChange}): ` +
        `before ${before}, after ${after}, delta ${delta}, ${verdict}.`
      );
    })
    .join("\n");
}

/** Convert one plan change record to a typed change. */
export async function readPlanChange(
  appData: string,
  change: unknown,
  source?: { sessionId: string; baseVersion: number },
): Promise<AppliedChangeRecord | undefined> {
  if (!isRecord(change)) {
    return undefined;
  }
  const targetMetric = typeof change["target_metric"] === "string" ? change["target_metric"] : "";
  if (!isTargetMetric(targetMetric)) {
    return undefined;
  }
  const rawDirection = change["expected_direction"];
  const expectedDirection =
    rawDirection === "up" || rawDirection === "down"
      ? rawDirection
      : METRIC_DIRECTIONS[targetMetric];
  const expectedChange =
    typeof change["expected_change"] === "number" && Number.isFinite(change["expected_change"])
      ? change["expected_change"]
      : 1;
  let before: number | null;
  let researchPairKey: string | undefined;
  if (targetMetric === "research_verified_comparison_rate") {
    if (change["subagent"] !== "researcher" || !source || expectedDirection !== "up" ||
        !(expectedChange > 0 && expectedChange <= 1)) return undefined;
    const baseline = (await readScorecards(appData)).find(sample => sample.split === "train" &&
      sample.sessionId === source.sessionId && sample.configVersion === source.baseVersion);
    before = baseline?.metrics.get(targetMetric) ?? null;
    researchPairKey = baseline?.researchPairKey;
    if (before === null || !researchPairKey) return undefined;
  } else {
    before = await metricAverage(appData, targetMetric, "train");
  }
  return {
    subagent: typeof change["subagent"] === "string" ? change["subagent"] : "",
    change: typeof change["change"] === "string" ? change["change"] : "",
    targetMetric,
    researchPairKey,
    expectedDirection,
    expectedChange,
    before,
  };
}

/** Round one number. */
function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Read the version number of a session record. */
async function versionOf(directory: string): Promise<number | null> {
  const raw = await readJsonFile<Record<string, unknown>>(path.join(directory, "run.json"));
  if (raw === undefined) {
    return null;
  }
  const version = raw["configVersion"];
  return typeof version === "number" ? version : null;
}

/** Read a JSON array of records. */
async function readRecordList<T>(file: string): Promise<T[]> {
  if (!(await pathExists(file))) {
    return [];
  }
  const value = await readJsonFile<unknown>(file);
  return Array.isArray(value) ? (value as T[]) : [];
}

/** List the subdirectories of one directory. */
async function listDirectories(directory: string): Promise<string[]> {
  const { promises: fs } = await import("node:fs");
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

/**
 * Build the learning evidence lines for one session.
 *
 * The lines hold the loss breakdown of the last pass and the measured effect of each
 * earlier change. The Evaluator and the Evolver read the lines, so a claim of improvement
 * must match a measured number.
 */
export async function learningEvidence(
  appData: string,
  sessionId: string,
  stallLimit: number,
  split?: Split,
): Promise<string[]> {
  const lines: string[] = [];
  const loss = await readSessionLoss(appData, sessionId);
  if (loss !== undefined) {
    const tasks = loss.tasks
      .map((task) => `${task.task}:${task.unsupported ? "unsupported" : task.loss.toFixed(3)}`)
      .join(" ");
    const aspects = Object.entries(loss.aspectMeans)
      .map(([aspect, value]) => `${aspect} ${value.toFixed(2)}`)
      .join(", ");
    lines.push(
      `- The last pass lost ${loss.loss.toFixed(3)} on the ${loss.split} split.`,
      loss.tasks.length === 0
        ? "- The loss record holds no per-task part, because an earlier release wrote it."
        : `- Loss by task: ${tasks}. Spread ${loss.spread.toFixed(3)}.`,
      aspects === "" ? "- No aspect carried a score." : `- Mean aspect score: ${aspects}.`,
    );
    const weakest = Object.entries(loss.aspectMeans).sort((left, right) => left[1] - right[1])[0];
    if (weakest !== undefined) {
      lines.push(
        `- The weakest aspect is ${weakest[0]} at ${weakest[1].toFixed(2)} of 5, so a change ` +
          "that raises it lowers the loss most.",
      );
    }
  } else {
    lines.push("- No loss record exists for this session yet.");
  }
  const effects = (await readEffects(appData)).filter(effect => !split || effect.split === split);
  if (effects.length === 0) {
    lines.push("- No earlier change has a measured effect yet.");
  } else {
    lines.push("- Measured effects of earlier changes:");
    for (const effect of effects.slice(-12)) {
      lines.push(`  - ${formatEffect(effect)}`);
    }
    const missed = effects.filter((effect) => effect.after !== null && !effect.matched);
    const repeated = repeatedMisses(effects);
    if (missed.length > 0) {
      lines.push(
        `- ${missed.length} measured change(s) missed the intended direction or the intended ` +
          "size. Revert a missed change or choose a different lever. Do not repeat it.",
      );
    }
    if (repeated >= stallLimit) {
      lines.push(
        `- The same lever missed ${repeated} times in a row, which is the stall limit ` +
          `${stallLimit}. Propose one change to a subagent prompt or asset that no earlier ` +
          "plan proposed, and state the metric that it should move.",
      );
    }
  }
  return lines;
}

/**
 * Read the newest loss record of one session.
 *
 * A session keeps its loss in the evaluation directory of its split, and a backward pass
 * moves that directory to `evals/applied`. The reader asks every split directory, so the
 * learning evidence names the loss of the last pass and not only the loss of a session
 * that still waits for its backward pass.
 *
 * @param appData - the app-data directory.
 * @param sessionId - the session identifier.
 * @returns the newest loss record, or undefined when no pass scored the session.
 */
async function readSessionLoss(
  appData: string,
  sessionId: string,
): Promise<LossRecord | undefined> {
  const records: LossRecord[] = [];
  const names = [...Object.values(SPLIT_EVAL_DIRECTORY), "applied"];
  for (const name of names) {
    const record = await readLossRecord(path.join(appData, "evals", name, sessionId));
    if (record !== undefined) {
      records.push(record);
    }
  }
  if (records.length === 0) {
    return undefined;
  }
  records.sort((left, right) => left.at.localeCompare(right.at));
  return records[records.length - 1];
}

/** Render one effect as one line. */
export function formatEffect(effect: EffectRecord): string {
  const before = effect.before === null ? "none" : effect.before.toFixed(3);
  const after = effect.after === null ? "pending" : effect.after.toFixed(3);
  const delta = effect.delta === null ? "pending" : effect.delta.toFixed(3);
  const verdict = effect.after === null ? "unmeasured" : effect.matched ? "matched" : "missed";
  return (
    `${effect.subagent} changed ${effect.targetMetric} on the ${effect.split} split ` +
    `(expected ${effect.expectedDirection} by ${effect.expectedChange}): before ${before}, ` +
    `after ${after}, delta ${delta}, ${verdict}.`
  );
}

/** Count the longest run of missed effects that name the same metric. */
function repeatedMisses(effects: readonly EffectRecord[]): number {
  let longest = 0;
  let current = 0;
  let previous = "";
  for (const effect of effects) {
    if (effect.after === null) {
      continue;
    }
    if (!effect.matched && effect.targetMetric === previous) {
      current += 1;
    } else if (!effect.matched) {
      current = 1;
    } else {
      current = 0;
    }
    previous = effect.matched ? "" : effect.targetMetric;
    longest = Math.max(longest, current);
  }
  return longest;
}
