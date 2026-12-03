import type { PaperLoopLayout } from "./paths.js";
import type { EvaluatorWeights } from "./weights.js";
import type { FeedbackRecord, Intervention, PaperLoopConfig, RsiConfig, StageDefinition, Split, StageId, StageInterruption, StageRecord, SubagentConfig, SubagentConstitution, SubagentName, TimeLimitEvent } from "./types.js";
/** The point where a manual resume continues a session. */
export interface StageResumeInfo {
    readonly stage: StageId;
    /** The subagent session of the stopped attempt. An empty string means none. */
    readonly childId: string;
    /** The subagent provider of the stopped attempt. An empty string means none. */
    readonly provider: string;
    /** The cause of the stop: a manual interrupt or an automatic failure. */
    readonly interruption: StageInterruption;
    /** The human message of the resume. */
    readonly reason: string;
}
export interface StagePromptInput {
    /** Opt-in one-shot rules; absent or false preserves the default stage policy. */
    readonly evaluatorOneShotEnabled?: boolean;
    /** The rubric lines of this stage. Absent when the caller references no rubric. */
    readonly rubricLines?: readonly string[];
    readonly stage: StageDefinition;
    readonly config: SubagentConfig;
    /** The read-only constitution of the subagent that runs the stage. */
    readonly constitution?: SubagentConstitution;
    readonly rsi: RsiConfig;
    readonly paperloop: PaperLoopConfig;
    readonly layout: PaperLoopLayout;
    readonly sessionId: string;
    readonly configVersion: number;
    /** The configuration revision that the Evolver writes. */
    readonly nextConfigVersion: number;
    readonly attempt: number;
    readonly maxAttempts: number;
    /** Resolved stage time limit, in seconds. */
    readonly timeLimitSeconds: number;
    readonly paper: string;
    /** The data split of the pass. The split changes no stage contract. */
    readonly split: Split;
    /** The human feedback that this pass must address. */
    readonly feedback: readonly FeedbackRecord[];
    readonly repository: string;
    readonly previousStages: readonly StageRecord[];
    readonly interventions: readonly Intervention[];
    readonly extraNotes: readonly string[];
    /** The 1-based exploration round that this attempt belongs to. */
    readonly explorationRound?: number;
    /** The language specification of the files under the paper workspace. */
    readonly language: string;
    /** The resume point of this attempt. Absent during a normal attempt. */
    readonly resume?: StageResumeInfo;
    /** The hard time limit, in seconds. The default is twice the soft limit. */
    readonly hardTimeLimitSeconds?: number;
    /** The recorded time limit events of this session. */
    readonly timeLimitEvents?: readonly TimeLimitEvent[];
    /** The measured loss breakdown and effect table, for the evaluation stages. */
    readonly learning?: readonly string[];
    /** The repair pass of this attempt. Absent during a normal attempt. */
    readonly repair?: StageRepairInfo;
}
/** The rules that one repair pass must satisfy. */
export interface StageRepairInfo {
    /** The 1-based repair pass number. */
    readonly pass: number;
    /** The validation rules that the plugin found missing. */
    readonly missing: readonly string[];
}
/** Render the full prompt for one stage attempt. */
export declare function renderStagePrompt(input: StagePromptInput): string;
/** Render the human-readable prompt file of one configuration revision. */
export declare function renderSubagentConfigMarkdown(config: SubagentConfig): string;
/** Return the system prompt section that the plugin adds to the host agent. */
export declare function renderSystemPromptSection(): string;
/** Render the app-data README that explains the layout and the controls. */
export declare function renderAppReadme(layout: PaperLoopLayout, rsi: RsiConfig, paperloop: PaperLoopConfig, weights?: EvaluatorWeights): string;
/** Names used by the evolver prompt to refer to the five configurations. */
export declare const SUBAGENT_CONFIG_ORDER: readonly SubagentName[];
