import type { PaperLoopLayout } from "./paths.js";
import type { Intervention, PaperLoopConfig, RsiConfig, StageDefinition, StageRecord, SubagentConfig, SubagentName } from "./types.js";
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
    readonly repository: string;
    readonly previousStages: readonly StageRecord[];
    readonly interventions: readonly Intervention[];
    readonly extraNotes: readonly string[];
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
