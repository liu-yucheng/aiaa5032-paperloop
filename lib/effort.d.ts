import type { PaperLoopLayout } from "./paths.js";
import type { StageId, SubagentName } from "./types.js";
/** The schema version of the effort record. */
export declare const EFFORT_SCHEMA_VERSION = 1;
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
export declare function effortPath(layout: PaperLoopLayout, sessionId: string): string;
/** Read the stored effort record of one session. */
export declare function readEffort(layout: PaperLoopLayout, sessionId: string): Promise<EffortRecord | undefined>;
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
export declare function accumulateEffort(previous: EffortRecord | undefined, sessionId: string, sample: EffortSample, at: string): EffortRecord;
/**
 * Add one sample to the session effort record on disk and return the written record.
 *
 * @param layout The layout of the session.
 * @param sessionId The session identifier.
 * @param sample The sample to add.
 * @returns The written record.
 */
export declare function recordEffort(layout: PaperLoopLayout, sessionId: string, sample: EffortSample): Promise<EffortRecord>;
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
export declare function humanHoursFromDocument(document: unknown): HumanHourEstimate;
/**
 * Read the human hours of one session from the `evals.json` file.
 *
 * @param layout The layout of the session.
 * @returns The estimate of the session.
 */
export declare function readHumanHours(layout: PaperLoopLayout): Promise<HumanHourEstimate>;
/**
 * Compare the active time of each subagent with the human-hour estimate of its tasks.
 *
 * @param record The effort record of the session.
 * @param estimate The human-hour estimate of the session.
 * @returns One comparison for each subagent, in the order of `SUBAGENT_NAMES`.
 */
export declare function compareEffort(record: EffortRecord, estimate: HumanHourEstimate): readonly EffortComparison[];
/** Format one duration in seconds as minutes with one decimal place. */
export declare function formatMinutes(seconds: number): string;
/**
 * Render the effort of one session as a Markdown table.
 *
 * @param record The effort record of the session.
 * @param comparisons The comparison with the human-hour estimate.
 * @returns The Markdown block: one table of subagents and one sentence for the totals.
 */
export declare function renderEffortMarkdown(record: EffortRecord, comparisons: readonly EffortComparison[]): string;
