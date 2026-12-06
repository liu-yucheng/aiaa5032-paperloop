import type { Split } from "./types.js";
/**
 * The aspects that the 0.24.3 and 0.24.5 releases corrected, and that a recalculation measures again.
 *
 * The recalculation of a delivered session corrects these aspects only. A delivered copy may prune
 * an artifact, such as an environment directory, and a fresh reading of a pruned artifact would be
 * a zero that the original session did not have. A recalculation measures an aspect here again
 * when it changes in a release, and it keeps every other stored reading.
 */
export declare const RECALCULATED_ASPECTS: readonly string[];
/** How a recalculation ended for one stored session. */
export type RecomputeStatus = "recomputed" | "no-workspace" | "no-record";
/** The inputs of one recalculation run. */
export interface RecomputeOptions {
    /** The app-data directory. */
    readonly appData: string;
    /** The session identifiers to recalculate. The default is every stored session. */
    readonly sessionIds?: readonly string[];
    /**
     * The root directory that holds the workspace of each session as `<root>/<sessionId>`.
     *
     * A delivered app-data directory names the workspace of its build machine, so a copy on another
     * machine cannot read the artifacts. This option, and a search below the app-data directory,
     * resolve the workspace of the copy.
     */
    readonly workspaceRoot?: string;
    /** The clock of the recalculation. The default is the current time. */
    readonly at?: string;
    /** The aspects to measure again. The default is `RECALCULATED_ASPECTS`. */
    readonly aspects?: readonly string[];
    /** Report the change and write no record. */
    readonly dryRun?: boolean;
}
/** One measured aspect before and after the recalculation. */
export interface RecomputeAspectChange {
    readonly subagent: string;
    readonly aspect: string;
    /** The stored quality, or undefined when the stored record holds no such aspect. */
    readonly before?: number;
    readonly after: number;
    readonly detail: string;
}
/** The outcome of one recalculated session. */
export interface RecomputeOutcome {
    readonly sessionId: string;
    readonly split: Split;
    readonly directory: string;
    /** The stored level-1 loss. */
    readonly before: number;
    /** The recalculated level-1 loss. */
    readonly after: number;
    readonly aspects: readonly RecomputeAspectChange[];
    /** The aspects whose measured quality moved. */
    readonly changed: readonly RecomputeAspectChange[];
    /** The parameters version whose checkpoint holds the corrected training loss. */
    readonly checkpoint?: string;
    /** How the recalculation ended. */
    readonly status: RecomputeStatus;
    /** The resolved workspace, when a recalculation ran. */
    readonly workspace?: string;
    /** The workspace that the state file of the session records. */
    readonly recorded?: string;
}
/**
 * Recalculate the stored loss record of every selected session.
 *
 * The run measures every session before it writes one record, because the stored change of a
 * session names the loss of a reference session. It then applies the corrected reference loss and
 * writes `levels.json` and `loss.json`.
 *
 * @param options The inputs of the run.
 * @returns The outcome of every recalculated session.
 */
export declare function recomputeLosses(options: RecomputeOptions): Promise<readonly RecomputeOutcome[]>;
