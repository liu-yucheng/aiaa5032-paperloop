import type { Agent, PluginContext } from "./dsh.js";
import type { PaperLoopLayout } from "./paths.js";
import type { ExplorationDecision, FeedbackRecord, PaperLoopConfig, ParsedStageResult, RunResult, RunState, RsiConfig, StageDefinition, StageId, StageRecord } from "./types.js";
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
    /**
     * The wall-clock budget of this pass, in minutes.
     *
     * A missing value uses `paperloop.maxRunMinutes`. A validation pass and a test pass pass a
     * shorter budget, because neither writes a gradient.
     */
    readonly deadlineMinutes?: number;
}
/** Create the initial record map for a new session. */
export declare function initialStageRecords(): Record<StageId, StageRecord>;
/** Build a fresh session state. */
export declare function createRunState(layout: PaperLoopLayout, paper: string, repo: string, topic: string, paperFileName: string, language: string): Promise<RunState>;
/** Read the session state. Return undefined when the file is absent or invalid. */
export declare function readRunState(layout: PaperLoopLayout): Promise<RunState | undefined>;
/** Save the session state. */
export declare function saveRunState(layout: PaperLoopLayout, state: RunState): Promise<void>;
/** Read the exploration decision. Return undefined when the file is absent. */
export declare function readExplorationDecision(layout: PaperLoopLayout): Promise<ExplorationDecision | undefined>;
/** Run a list of stages for one session. */
export declare class PaperLoopRunner {
    private readonly options;
    private readonly startedMilliseconds;
    private initialConfigVersion;
    private explorationRound;
    private explorationMilliseconds;
    private explorationStopped;
    constructor(options: RunnerOptions);
    /** Execute the given stages in order and return the pass summary. */
    run(stages: readonly StageDefinition[]): Promise<RunResult>;
    private markSkipped;
    private skipExplorationStages;
    /** Return the wall-clock budget of this pass, in minutes. */
    private deadlineMinutes;
    private isBeyondDeadline;
    private runStage;
    private validateStage;
    private previousStages;
    private attemptNotes;
    private recordIntervention;
    private writeHistory;
    private log;
}
/** Tell whether a stage belongs to the exploration round. */
export declare function isExplorationStage(id: StageId): boolean;
/** Compute the fingerprint of the reproduction code tree. */
export declare function reproductionFingerprint(directory: string): Promise<string>;
/** Report a changed reproduction code tree after an earlier stage wrote it. */
export declare function reproductionChanges(layout: PaperLoopLayout): Promise<string[]>;
/** Parse the fenced JSON block or the structured result of a stage. */
export declare function parseStageResult(structured: unknown, text: string): ParsedStageResult;
/** Return true when self-evolution is requested without self-evaluation. */
export declare function evolutionNeedsEvaluation(rsi: RsiConfig): boolean;
