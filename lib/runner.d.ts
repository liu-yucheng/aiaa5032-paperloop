import type { Agent, PluginContext } from "./dsh.js";
import type { PaperLoopLayout } from "./paths.js";
import { type ReferencedRubric } from "./rubrics.js";
import { type SpeedProfileInput } from "./speedProfile.js";
import type { ExplorationDecision, FeedbackRecord, PaperLoopConfig, ParsedStageResult, RunResult, RunState, RsiConfig, StageDefinition, StageId, StageInterruption, StageRecord } from "./types.js";
export interface RunnerOptions {
    /** Select the caller one-shot policy without changing the native loss schedule. */
    readonly evaluatorOneShotEnabled?: boolean;
    /** The rubric that the caller referenced for this paper. Absent when the caller names none. */
    readonly rubric?: ReferencedRubric;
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
    /**
     * The machine speed of this pass.
     *
     * A missing value uses the anchor profile, so the shipped time limits apply unchanged. A
     * session records the resolved profile in its state, so a reader can tell which limits applied.
     */
    readonly speedProfileInput?: SpeedProfileInput;
    /** Human feedback that the evaluator must address in this pass. */
    readonly feedback?: readonly FeedbackRecord[];
    /**
     * The wall-clock budget of this pass, in seconds.
     *
     * A missing value uses `FORWARD_PASS_SECONDS`. A backward pass passes
     * `BACKWARD_PASS_SECONDS`. A validation pass and a test pass pass a shorter budget, because
     * neither writes a gradient.
     */
    readonly deadlineSeconds?: number;
    /**
     * The stage that a manual resume continues.
     *
     * The runner adds a resume section to the prompt of that stage and it offers the subagent
     * session of the earlier attempt to the provider. Every later stage runs as usual.
     */
    readonly resumeFrom?: ResumePoint;
}
/** The point where a manual resume continues a session. */
export interface ResumePoint {
    readonly stage: StageId;
    /** The subagent session of the interrupted attempt. An empty string means none. */
    readonly childId: string;
    /** The subagent provider of the interrupted attempt. An empty string means none. */
    readonly provider: string;
    /** The cause of the stop: a manual interrupt or an automatic failure. */
    readonly interruption: StageInterruption;
    /** The human message that the resume prompt must carry. */
    readonly reason: string;
}
/** Create the initial record map for a new session. */
export declare function initialStageRecords(): Record<StageId, StageRecord>;
/** Build one empty stage record. */
export declare function emptyStageRecord(id: StageId): StageRecord;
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
    private readonly startedAtSeconds;
    /** The resolved machine profile that scales each soft time limit. */
    private readonly speed;
    /** The resolved time limit policy of this pass. */
    private readonly timeLimitPolicy;
    /** The setup credit that each stage has earned, in seconds. */
    private readonly setupCredits;
    private initialConfigVersion;
    private explorationRound;
    private explorationSeconds;
    private explorationStopped;
    constructor(options: RunnerOptions);
    /** Execute the given stages in order and return the pass summary. */
    run(stages: readonly StageDefinition[]): Promise<RunResult>;
    private markSkipped;
    private skipExplorationStages;
    /**
     * Return the wall-clock budget of this pass, in seconds.
     *
     * The budget describes the anchor machine, so the pass multiplies it by the same speed factor
     * that scales each stage limit. A slower machine gets a longer pass and a faster machine gets a
     * shorter pass, and the two limits stay consistent.
     */
    private deadlineSeconds;
    /**
     * Cut a stage time limit to the wall clock that the pass has left.
     *
     * The pass wall clock is a hard limit. A stage limit that is longer than the remaining
     * budget would let one stage overshoot the pass, so the smaller value wins.
     */
    private clampToDeadline;
    /** Return the wall-clock seconds that remain in this pass. */
    private remainingSeconds;
    private isBeyondDeadline;
    /**
     * Run one stage with attempts, repair passes, and the two time limits.
     *
     * A repair pass continues the same subagent session with the rules that the validator
     * found missing. A repair pass is not an attempt, so it costs no retry. A stage that
     * finishes after the soft time limit keeps its result and records one time limit event.
     * A stage that reaches the hard time limit starts one fresh attempt.
     */
    private runStage;
    /** Return the soft and the hard time limit of one stage, cut to the pass deadline. */
    private stageBudget;
    /**
     * Name each score weight that the new parameters version moves too far.
     *
     * The largest accepted change of one weight is `evaluation.maxWeightStep` in
     * `configs_ro/v<N>/rsi.json`. The plugin stops an evolution that exceeds the step, because
     * the step keeps one version inside a range that a human set.
     */
    /**
     * Report each way in which one new parameters version leaves its constitution.
     *
     * The check covers the three quantities that the Evolver may move: the prompt statements, the
     * sampling values, and the loss weights. The prompt list is append-only. A sampling value stays
     * inside its range and moves by at most its step. A loss weight moves by at most its step and
     * the weights of one level sum to one.
     *
     * @param version The new parameters version.
     * @returns One problem for each violation.
     */
    private revisionProblems;
    /**
     * Read the prompt statements of one subagent at one parameters version.
     *
     * @param version The parameters version.
     * @param name The subagent name.
     * @returns The statements, in file order.
     */
    private readStatements;
    private weightStepProblems;
    /** Return the seconds that one attempt took, rounded to one decimal place. */
    private elapsedSeconds;
    /** Append one time limit event to the session state. */
    private recordTimeLimitEvent;
    /**
     * Record one kept overrun and return its length.
     *
     * @returns The seconds that the stage spent after the soft time limit. Zero means the
     *     stage finished inside the soft limit.
     */
    private recordKeptOverrun;
    /**
     * Exclude the reported setup time from the time that one attempt charges.
     *
     * The shared runtime removes most dependency work, so a stage that still downloads reports the
     * seconds in `setup_seconds`. The plugin does not charge that time to the limit, and it raises
     * the limit of the next attempt of the same stage by the same amount, because the download is
     * now cached. The credit is capped by the policy, so a wrong report cannot remove the limit.
     */
    private chargeSetup;
    /** Return the resume point of one stage. */
    private resumePointFor;
    private validateStage;
    private previousStages;
    private attemptNotes;
    private recordIntervention;
    private writeHistory;
    private log;
}
/** Tell whether a stage belongs to the exploration round. */
export declare function isExplorationStage(id: StageId): boolean;
/** Describe the problems of a run manifest. */
export declare function manifestProblems(manifest: Record<string, unknown>, expectation: {
    readonly runs: number;
    readonly direction: boolean;
    readonly minimalSeconds: number;
}): string[];
/** Compute the fingerprint of the reproduction code tree. */
export declare function reproductionFingerprint(directory: string): Promise<string>;
/** Report a changed reproduction code tree after an earlier stage wrote it. */
export declare function reproductionChanges(layout: PaperLoopLayout): Promise<string[]>;
/** Parse the fenced JSON block or the structured result of a stage. */
export declare function parseStageResult(structured: unknown, text: string): ParsedStageResult;
/**
 * Classify the cause of a stopped attempt.
 *
 * A manual interrupt and a network failure are not human interventions. They stay resumable
 * and they add no weight to the intervention burden. Every other stop is an automatic stop.
 */
export declare function classifyStop(error: unknown, aborted: boolean): StageInterruption;
/** Tell whether one message describes a network failure. */
export declare function isNetworkFailure(message: string): boolean;
/** Return true when self-evolution is requested without self-evaluation. */
export declare function evolutionNeedsEvaluation(rsi: RsiConfig): boolean;
