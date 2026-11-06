/** Seven-stage orchestration with bounded retries and durable state. */
import type { Agent, PluginContext } from "./dsh.js";
import type { PaperLoopLayout } from "./paths.js";
import type { PaperLoopConfig, ParsedStageResult, RunResult, RunState, RsiConfig, StageDefinition, StageId, StageRecord } from "./types.js";
export interface RunnerOptions {
    readonly ctx: PluginContext;
    readonly agent: Agent;
    readonly layout: PaperLoopLayout;
    readonly rsi: RsiConfig;
    readonly paperloop: PaperLoopConfig;
    readonly state: RunState;
    readonly signal: AbortSignal;
    readonly force: boolean;
    /** Settings overrides for the stage time limits, in seconds. */
    readonly timeLimitOverrides?: Partial<Record<StageId, number>>;
}
/** Create the initial record map for a new run. */
export declare function initialStageRecords(): Record<StageId, StageRecord>;
/** Build a fresh run state. */
export declare function createRunState(layout: PaperLoopLayout, paper: string, repo: string, language: string): Promise<RunState>;
/** Read the current run state. Return undefined when the file is absent or invalid. */
export declare function readRunState(layout: PaperLoopLayout): Promise<RunState | undefined>;
/** Save the current run state. */
export declare function saveRunState(layout: PaperLoopLayout, state: RunState): Promise<void>;
/** Run the paper loop for a list of stages. */
export declare class PaperLoopRunner {
    private readonly options;
    private readonly startedMs;
    constructor(options: RunnerOptions);
    /** Execute the given stages in order and return the run summary. */
    run(stages: readonly StageDefinition[]): Promise<RunResult>;
    private isBeyondDeadline;
    private runStage;
    private validateStage;
    private previousStages;
    private attemptNotes;
    private recordIntervention;
    private writeHistory;
    private log;
}
/** Parse the fenced JSON block or the structured result of a stage. */
export declare function parseStageResult(structured: unknown, text: string): ParsedStageResult;
/** Return the number of stages that are not skipped or pending. */
export declare function isRunFinished(state: RunState): boolean;
/** Return true when self-evolution is requested without self-evaluation. */
export declare function evolutionNeedsEvaluation(rsi: RsiConfig): boolean;
