import type { PaperLoopLayout } from "./paths.js";
import type { PromptStatement, SubagentName } from "./types.js";
/** The prompt additions observed for one subagent in one accepted revision. */
export interface EvaluationPromptUpdate {
    readonly subagent: SubagentName;
    readonly beforeGrowth: number;
    readonly afterGrowth: number;
    readonly addedStatements: readonly PromptStatement[];
    readonly prefixPreserved: boolean;
}
/** An application record, separate from the evaluation of the pre-update artifacts. */
export interface EvaluationUpdateRecord {
    readonly schemaVersion: 1;
    readonly sessionId: string;
    readonly parentVersion: number;
    readonly configVersion: number;
    readonly proposedChangeCount: number;
    readonly appliedStatementCount: number;
    readonly subagents: readonly EvaluationPromptUpdate[];
    /** No later experiment or model execution is inferred from a saved prompt addition. */
    readonly subsequentTaskMeasured: false;
    readonly at: string;
}
/**
 * Save the accepted prompt additions without overwriting the pre-update evaluation or loss.
 *
 * @param layout The layout before the native pending records move to applied.
 * @param parentVersion The configuration that produced the evaluated artifacts.
 * @param configVersion The accepted configuration after the update.
 * @returns The record written beside evals.json.
 */
export declare function recordEvaluationUpdates(layout: PaperLoopLayout, parentVersion: number, configVersion: number): Promise<EvaluationUpdateRecord>;
