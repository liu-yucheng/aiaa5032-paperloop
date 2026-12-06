// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Record how long each subagent runs in one session.
 *
 * The self-evaluation writes the human hours that each task needs. This module records the
 * time that each subagent spends on the same tasks, so a human can compare the two values.
 * The record holds the active seconds of each stage attempt, the setup seconds, and one total
 * for each subagent.
 *
 * @module effort
 */

import path from "node:path";

import { EVALS_FILE_NAME, STAGE_BY_ID, SUBAGENT_NAMES, EFFORT_FILE_NAME } from "./constants.js";
import { ensureDir, readJsonFile, writeJsonFile } from "./files.js";
import type { PaperLoopLayout } from "./paths.js";
import type { StageId, SubagentName } from "./types.js";

/** The schema version of the effort record. */
export const EFFORT_SCHEMA_VERSION = 1;

/** One stage attempt of one session. */
export interface EffortSample {
  /** The stage identifier. */
  readonly stage: StageId;
  /** The subagent of the stage. */
  readonly subagent: SubagentName;
  /** The exploration round, when the stage belongs to a round. */
  readonly round?: number;
  /** The 1-based attempt number of the stage. */
  readonly attempt: number;
  /** The status of the attempt: ok, retry, blocked, failed, or cancelled. */
  readonly status: string;
  /** The active seconds of the attempt, without the setup charge. */
  readonly activeSeconds: number;
  /** The setup seconds that the attempt declares and does not charge. */
  readonly setupSeconds: number;
  /** The start time of the attempt in ISO 8601 form. */
  readonly startedAt: string;
  /** The end time of the attempt in ISO 8601 form. */
  readonly endedAt: string;
}

/** The active time of one subagent in one session. */
export interface SubagentEffort {
  /** The subagent name. */
  readonly subagent: SubagentName;
  /** The sum of the active seconds of every attempt of this subagent. */
  readonly activeSeconds: number;
  /** The sum of the setup seconds of every attempt of this subagent. */
  readonly setupSeconds: number;
  /** The number of attempts of this subagent. */
  readonly attempts: number;
  /** The attempts of this subagent, in the order that they ran. */
  readonly samples: readonly EffortSample[];
}

/** The active time of the five subagents in one session. */
export interface EffortRecord {
  /** The schema version of this record. */
  readonly schemaVersion: number;
  /** The session identifier. */
  readonly sessionId: string;
  /** The time of this write in ISO 8601 form. */
  readonly updatedAt: string;
  /** The effort of each subagent, in the order of `SUBAGENT_NAMES`. */
  readonly subagents: readonly SubagentEffort[];
  /** The sum of the active seconds of the session. */
  readonly activeSeconds: number;
  /** The sum of the setup seconds of the session. */
  readonly setupSeconds: number;
  /** The number of attempts of the session. */
  readonly attempts: number;
}

/** The comparison of the active time and the human hours of one subagent. */
export interface EffortComparison {
  /** The subagent name. */
  readonly subagent: SubagentName;
  /** The active seconds of the subagent. */
  readonly activeSeconds: number;
  /** The setup seconds that the subagent declares and does not charge. */
  readonly setupSeconds: number;
  /** The number of attempts of the subagent. */
  readonly attempts: number;
  /** The human hours that the self-evaluation estimates for the tasks of this subagent. */
  readonly humanHours: number;
  /** The ratio of the human minutes to the active minutes, or null when one value is zero. */
  readonly ratio: number | null;
}

/** The human-hour estimate of one session, split by subagent. */
export interface HumanHourEstimate {
  /** The total human hours of the session. */
  readonly total: number;
  /** The human hours of each subagent. */
  readonly bySubagent: Readonly<Record<SubagentName, number>>;
}

/** Return the file that holds the effort record of one session. */
export function effortPath(layout: PaperLoopLayout, sessionId: string): string {
  return path.join(layout.sessions, sessionId, EFFORT_FILE_NAME);
}

/** Read the stored effort record of one session. */
export async function readEffort(
  layout: PaperLoopLayout,
  sessionId: string,
): Promise<EffortRecord | undefined> {
  return await readJsonFile<EffortRecord>(effortPath(layout, sessionId));
}

/**
 * Return the key of one sample.
 *
 * An attempt replaces the stored attempt of the same stage, round, attempt number, and start time,
 * so a repair pass and a retry each keep their own line.
 */
function sampleKey(sample: EffortSample): string {
  return `${sample.stage}#${sample.round ?? 0}#${sample.attempt}#${sample.startedAt}`;
}

/** Round one number to one decimal place. */
function roundSeconds(seconds: number): number {
  return Math.round(seconds * 10) / 10;
}

/** Build the per-subagent totals of one set of samples. */
function summarize(
  sessionId: string,
  updatedAt: string,
  samples: readonly EffortSample[],
): EffortRecord {
  const subagents: SubagentEffort[] = SUBAGENT_NAMES.map((subagent) => {
    const own = samples.filter((sample) => sample.subagent === subagent);
    return {
      subagent,
      activeSeconds: roundSeconds(own.reduce((sum, sample) => sum + sample.activeSeconds, 0)),
      setupSeconds: roundSeconds(own.reduce((sum, sample) => sum + sample.setupSeconds, 0)),
      attempts: own.length,
      samples: own,
    };
  });
  return {
    schemaVersion: EFFORT_SCHEMA_VERSION,
    sessionId,
    updatedAt,
    subagents,
    activeSeconds: roundSeconds(samples.reduce((sum, sample) => sum + sample.activeSeconds, 0)),
    setupSeconds: roundSeconds(samples.reduce((sum, sample) => sum + sample.setupSeconds, 0)),
    attempts: samples.length,
  };
}

/**
 * Add one sample to an effort record. The function is pure and returns the next record.
 * A sample that matches a stored stage, round, and attempt number replaces that sample.
 *
 * @param previous The stored record, or undefined for the first sample of the session.
 * @param sessionId The session identifier.
 * @param sample The sample to add.
 * @param at The time of this write in ISO 8601 form.
 * @returns The next record.
 */
export function accumulateEffort(
  previous: EffortRecord | undefined,
  sessionId: string,
  sample: EffortSample,
  at: string,
): EffortRecord {
  const stored =
    previous !== undefined && previous.sessionId === sessionId && Array.isArray(previous.subagents)
      ? previous.subagents.flatMap((entry) => (Array.isArray(entry.samples) ? entry.samples : []))
      : [];
  const key = sampleKey(sample);
  const kept = stored.filter((entry) => sampleKey(entry) !== key);
  const samples = [...kept, sample].sort((left, right) => {
    if (left.startedAt !== right.startedAt) {
      return left.startedAt < right.startedAt ? -1 : 1;
    }
    return left.stage === right.stage ? left.attempt - right.attempt : left.stage < right.stage ? -1 : 1;
  });
  return summarize(sessionId, at, samples);
}

/**
 * Add one sample to the session effort record on disk and return the written record.
 *
 * @param layout The layout of the session.
 * @param sessionId The session identifier.
 * @param sample The sample to add.
 * @returns The written record.
 */
export async function recordEffort(
  layout: PaperLoopLayout,
  sessionId: string,
  sample: EffortSample,
): Promise<EffortRecord> {
  const previous = await readEffort(layout, sessionId);
  const record = accumulateEffort(previous, sessionId, sample, new Date().toISOString());
  await ensureDir(path.join(layout.sessions, sessionId));
  await writeJsonFile(effortPath(layout, sessionId), record);
  return record;
}

/**
 * Split the human hours of one parsed `evals.json` document by subagent.
 *
 * Each task names its stage, so the function maps the hours of a task to the subagent of that
 * stage. A missing or invalid document yields the zero estimate, and the comparison then reports
 * no ratio.
 *
 * @param document The parsed `evals.json` content.
 * @returns The estimate of the session.
 */
export function humanHoursFromDocument(document: unknown): HumanHourEstimate {
  const empty: Record<SubagentName, number> = {
    runtime: 0,
    coder: 0,
    researcher: 0,
    evaluator: 0,
    evolver: 0,
  };
  if (document === null || typeof document !== "object") {
    return { total: 0, bySubagent: empty };
  }
  const tasks = (document as Record<string, unknown>)["tasks"];
  if (!Array.isArray(tasks)) {
    return { total: 0, bySubagent: empty };
  }
  const bySubagent: Record<SubagentName, number> = { ...empty };
  let total = 0;
  for (const entry of tasks) {
    if (entry === null || typeof entry !== "object") {
      continue;
    }
    const task = entry as Record<string, unknown>;
    const hours = task["humanHours"];
    if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0) {
      continue;
    }
    const stage = task["stage"];
    const subagent =
      typeof stage === "string" && stage in STAGE_BY_ID
        ? STAGE_BY_ID[stage as StageId].subagent
        : undefined;
    if (subagent === undefined) {
      continue;
    }
    bySubagent[subagent] = roundSeconds(bySubagent[subagent] + hours);
    total = roundSeconds(total + hours);
  }
  return { total, bySubagent };
}

/**
 * Read the human hours of one session from the `evals.json` file.
 *
 * @param layout The layout of the session.
 * @returns The estimate of the session.
 */
export async function readHumanHours(layout: PaperLoopLayout): Promise<HumanHourEstimate> {
  const document = await readJsonFile<unknown>(
    path.join(layout.evaluationDirectory, EVALS_FILE_NAME),
  );
  return humanHoursFromDocument(document);
}

/**
 * Compare the active time of each subagent with the human-hour estimate of its tasks.
 *
 * @param record The effort record of the session.
 * @param estimate The human-hour estimate of the session.
 * @returns One comparison for each subagent, in the order of `SUBAGENT_NAMES`.
 */
export function compareEffort(
  record: EffortRecord,
  estimate: HumanHourEstimate,
): readonly EffortComparison[] {
  return record.subagents.map((entry) => {
    const humanHours = estimate.bySubagent[entry.subagent] ?? 0;
    const humanMinutes = humanHours * 60;
    const activeMinutes = entry.activeSeconds / 60;
    const ratio =
      humanMinutes > 0 && activeMinutes > 0 ? Math.round((humanMinutes / activeMinutes) * 10) / 10 : null;
    return {
      subagent: entry.subagent,
      activeSeconds: entry.activeSeconds,
      setupSeconds: entry.setupSeconds,
      attempts: entry.attempts,
      humanHours,
      ratio,
    };
  });
}

/** Format one duration in seconds as minutes with one decimal place. */
export function formatMinutes(seconds: number): string {
  return (seconds / 60).toFixed(1);
}

/**
 * Render the effort of one session as a Markdown table.
 *
 * @param record The effort record of the session.
 * @param comparisons The comparison with the human-hour estimate.
 * @returns The Markdown block: one table of subagents and one sentence for the totals.
 */
export function renderEffortMarkdown(
  record: EffortRecord,
  comparisons: readonly EffortComparison[],
): string {
  const lines = [
    "## Active running time",
    "",
    "| Subagent | Attempts | Active minutes | Setup minutes | Human hours (estimate) | Human minutes per active minute |",
    "|---|---|---|---|---|---|",
  ];
  for (const entry of record.subagents) {
    const comparison = comparisons.find((item) => item.subagent === entry.subagent);
    const humanHours = comparison === undefined ? 0 : comparison.humanHours;
    const ratio = comparison?.ratio;
    lines.push(
      `| ${entry.subagent} | ${entry.attempts} | ${formatMinutes(entry.activeSeconds)} | ` +
        `${formatMinutes(entry.setupSeconds)} | ${humanHours.toFixed(1)} | ` +
        `${ratio === null || ratio === undefined ? "no value" : ratio.toFixed(1)} |`,
    );
  }
  lines.push("");
  lines.push(
    `The five subagents ran for ${formatMinutes(record.activeSeconds)} active minutes in ` +
      `${record.attempts} attempts, and the setup charge took ` +
      `${formatMinutes(record.setupSeconds)} minutes more. The self-evaluation estimates ` +
      `${formatHumanHourSum(comparisons)} human hours for the same tasks.`,
  );
  return lines.join("\n");
}

/** Sum the human hours of the comparisons and format the value with one decimal place. */
function formatHumanHourSum(comparisons: readonly EffortComparison[]): string {
  const total = comparisons.reduce((sum, item) => sum + item.humanHours, 0);
  return total.toFixed(1);
}
