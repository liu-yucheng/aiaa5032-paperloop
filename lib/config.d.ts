import type { PaperLoopLayout } from "./paths.js";
import type { PaperLoopConfig, RsiConfig, SubagentConfig, SubagentName } from "./types.js";
export interface ConfigLoadResult<T> {
    readonly value: T;
    readonly warnings: readonly string[];
    readonly source: "file" | "default";
}
/** Load the selected `configs_ro/v<N>/rsi.json`. Invalid fields fall back to the default value. */
export declare function loadRsiConfig(layout: PaperLoopLayout): Promise<ConfigLoadResult<RsiConfig>>;
/** Load the selected `configs_ro/v<N>/paperloop.json`. */
export declare function loadPaperLoopConfig(layout: PaperLoopLayout): Promise<ConfigLoadResult<PaperLoopConfig>>;
/** Validate an RSI object and return one message per problem. */
export declare function validateRsiConfig(value: unknown): string[];
/** Normalize an RSI object. Every invalid field falls back to the default. */
export declare function normalizeRsiConfig(value: unknown): ConfigLoadResult<RsiConfig>;
/** Validate a PaperLoop object and return one message per problem. */
export declare function validatePaperLoopConfig(value: unknown): string[];
/** Normalize a PaperLoop object. */
export declare function normalizePaperLoopConfig(value: unknown): ConfigLoadResult<PaperLoopConfig>;
/** Validate one subagent configuration. */
export declare function validateSubagentConfig(name: SubagentName, value: unknown): string[];
/** Normalize one subagent configuration. */
export declare function normalizeSubagentConfig(name: SubagentName, value: unknown): {
    readonly value: SubagentConfig;
    readonly warnings: readonly string[];
};
/** Return the highest `vN` number below a directory. Return 0 when none exists. */
export declare function latestVersion(directory: string): Promise<number>;
/** Return the next version number below a directory. */
export declare function nextVersion(directory: string): Promise<number>;
/** Load one subagent configuration from the latest revision that contains it. */
export declare function loadSubagentConfig(layout: PaperLoopLayout, name: SubagentName): Promise<{
    readonly value: SubagentConfig;
    readonly warnings: readonly string[];
}>;
/**
 * Load one subagent configuration from exactly one parameters version.
 *
 * @param layout The app-data layout.
 * @param name The subagent name.
 * @param version The parameters version number. Version 0 is the packaged seed.
 * @returns The configuration, or undefined when that version holds no file for the subagent.
 */
export declare function readSubagentConfigAtVersion(layout: PaperLoopLayout, name: SubagentName, version: number): Promise<SubagentConfig | undefined>;
/** Load all five subagent configurations. */
export declare function loadAllSubagentConfigs(layout: PaperLoopLayout): Promise<{
    readonly configs: Record<SubagentName, SubagentConfig>;
    readonly warnings: string[];
}>;
/** Write one subagent configuration and a readable prompt file into a revision. */
export declare function writeSubagentConfigRevision(revisionDirectory: string, config: SubagentConfig, promptMarkdown: string): Promise<void>;
/** Throw when a configuration file cannot be read. */
export declare function requireRsiConfig(layout: PaperLoopLayout): Promise<RsiConfig>;
/** The smallest accepted maximum weight step. */
export declare const MIN_MAX_WEIGHT_STEP = 0.001;
/** The largest accepted maximum weight step. */
export declare const MAX_MAX_WEIGHT_STEP = 0.5;
/** Round one time length to milliseconds, so every stored value is one float in seconds. */
export declare function roundSeconds(seconds: number): number;
