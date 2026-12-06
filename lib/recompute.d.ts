import type { Split } from "./types.js";
/** The inputs of one recalculation run. */
export interface RecomputeOptions {
    /** The app-data directory. */
    readonly appData: string;
    /** The session identifiers to recalculate. The default is every stored session. */
    readonly sessionIds?: readonly string[];
    /** The clock of the recalculation. The default is the current time. */
    readonly at?: string;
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
