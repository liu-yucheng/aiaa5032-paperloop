import type { PaperLoopLayout } from "./paths.js";
import type { FeedbackRecord, Intervention, PaperLoopConfig, RsiConfig, StageDefinition, Split, StageRecord, SubagentConfig, SubagentName } from "./types.js";
export interface StagePromptInput {
    readonly stage: StageDefinition;
    readonly config: SubagentConfig;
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
}
/** Render the full prompt for one stage attempt. */
export declare function renderStagePrompt(input: StagePromptInput): string;
/** Render the human-readable prompt file of one configuration revision. */
export declare function renderSubagentConfigMarkdown(config: SubagentConfig): string;
/** Return the system prompt section that the plugin adds to the host agent. */
export declare function renderSystemPromptSection(): string;
/** Render the app-data README that explains the layout and the controls. */
export declare function renderAppReadme(layout: PaperLoopLayout, rsi: RsiConfig, paperloop: PaperLoopConfig): string;
/** Names used by the evolver prompt to refer to the five configurations. */
export declare const SUBAGENT_CONFIG_ORDER: readonly SubagentName[];
