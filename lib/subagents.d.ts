import type { Agent, AgentOptions, PluginContext, SubagentProvider, SubagentResult } from "./dsh.js";
import type { PaperLoopLayout } from "./paths.js";
import type { PaperLoopConfig, StageDefinition, SubagentConfig, SubagentRunOutcome } from "./types.js";
export interface StageSubagentSpec {
    readonly ctx: PluginContext;
    readonly parent: Agent;
    readonly stage: StageDefinition;
    readonly config: SubagentConfig;
    readonly paperloop: PaperLoopConfig;
    readonly layout: PaperLoopLayout;
    readonly prompt: string;
    readonly timeLimitSeconds: number;
    readonly signal: AbortSignal;
    /**
     * The subagent session that this attempt continues.
     *
     * An empty string starts a new child. The function offers the earlier session to the
     * provider first, and it starts a new child when the provider refuses the session.
     */
    readonly resumeChildId?: string;
    /** Optional disposable working directory for a read-only replay prompt. */
    readonly cwd?: string;
}
/** Start one stage subagent and wait for its bounded result. */
export declare function runStageSubagent(spec: StageSubagentSpec): Promise<SubagentRunOutcome>;
/** Run a prompt through a disposable subagent and return its text. */
export declare function runPromptSubagent(ctx: PluginContext, parent: Agent, label: string, prompt: string, timeoutSeconds: number, signal: AbortSignal): Promise<string>;
/** Select the configured provider or the first provider that fits a worker. */
export declare function selectProvider(service: NonNullable<PluginContext["subagents"]>, requested: string): SubagentProvider;
/** Build the optional LLM overrides of one subagent configuration. */
export declare function buildAgentOptions(config: SubagentConfig): AgentOptions | undefined;
/** Extract all visible text from a subagent result. */
export declare function extractFinalText(result: SubagentResult): string;
/** Return true when the provider can return a validated JSON object. */
export declare function supportsStructuredOutput(provider: SubagentProvider): boolean;
