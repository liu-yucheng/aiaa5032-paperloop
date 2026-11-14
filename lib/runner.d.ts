import type { Agent, PluginContext } from "./dsh.js";
import type { PaperLoopLayout } from "./paths.js";
import type { FeedbackRecord, PaperLoopConfig, ParsedStageResult, RunResult, RunState, RsiConfig, StageDefinition, StageId, StageRecord } from "./types.js";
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
    /** Human feedback that the evaluator must address in this pass. */
    readonly feedback?: readonly FeedbackRecord[];
}
/** Create the initial record map for a new session. */
export declare function initialStageRecords(): Record<StageId, StageRecord>;
/** Build a fresh session state. */
export declare function createRunState(layout: PaperLoopLayout, paper: string, repo: string, language: "en" | "zh", topic: string, paperFileName: string): Promise<RunState>;
/** Read the session state. Return undefined when the file is absent or invalid. */
export declare function readRunState(layout: PaperLoopLayout): Promise<RunState | undefined>;
/** Save the session state. */
export declare function saveRunState(layout: PaperLoopLayout, state: RunState): Promise<void>;
/** Run a list of stages for one session. */
export declare class PaperLoopRunner {
    private readonly options;
    private readonly startedMilliseconds;
    private initialConfigVersion;
    constructor(options: RunnerOptions);
    /** Execute the given stages in order and return the pass summary. */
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
/** Return true when self-evolution is requested without self-evaluation. */
export declare function evolutionNeedsEvaluation(rsi: RsiConfig): boolean;
