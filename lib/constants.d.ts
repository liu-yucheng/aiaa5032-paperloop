/** Stable identifiers, defaults, and prompt fragments. */
import type { InterventionKind, PaperLoopConfig, RsiConfig, StageDefinition, StageId, SubagentConfig, SubagentName } from "./types.js";
export declare const PLUGIN_NAME = "dsh-aiaa5032-paperloop";
export declare const PLUGIN_VERSION = "0.1.0";
export declare const CONFIG_SCHEMA_VERSION = 1;
export declare const STATE_SCHEMA_VERSION = 1;
export declare const APP_DATA_DIRECTORY_NAME = ".dsh-aiaa5032-paperloop";
export declare const WORKSPACE_DIRECTORY_NAME = "workspace";
export declare const SETTINGS_NAMESPACE = "aiaa5032-paperloop";
export declare const SETTINGS_ROUTE_PREFIX = "/api/dsh-aiaa5032-paperloop-settings";
export declare const STAGE_IDS: readonly StageId[];
export declare const SUBAGENT_NAMES: readonly SubagentName[];
export declare const SUBAGENT_TITLES: Readonly<Record<SubagentName, string>>;
/**
 * Default time limit of each stage, in seconds.
 *
 * The plugin settings page can override each value. The value in
 * configs_ro/v<N>/rsi.json is the fallback default for the run.
 */
export declare const DEFAULT_STAGE_TIME_LIMITS: Readonly<Record<StageId, number>>;
export declare const STAGES: readonly StageDefinition[];
export declare const STAGE_BY_ID: Readonly<Record<StageId, StageDefinition>>;
export declare const STAGE_INDEX: Readonly<Record<StageId, number>>;
export declare const INTERVENTION_WEIGHTS: Readonly<Record<InterventionKind, number>>;
export declare const INTERVENTION_LABELS: Readonly<Record<InterventionKind, string>>;
export declare const DEFAULT_RSI_CONFIG: RsiConfig;
export declare const DEFAULT_PAPERLOOP_CONFIG: PaperLoopConfig;
export declare function defaultSubagentConfig(name: SubagentName): SubagentConfig;
export declare const NATURAL_LANGUAGE_RULES: string;
export declare const PYTHON_STYLE_RULES: string;
export declare const TYPST_FORMAT_RULES: string;
export declare const TEMPORARY_FILE_RULES: string;
export declare const INTEGRITY_RULES: string;
export declare const OUTPUT_CONTRACT: string;
export declare const CORE_PROMPT: string;
export declare const DEFAULT_RUBRICS: {
    id: string;
    name: string;
    scale: string;
    definition: string;
    target: number;
}[];
export declare const REPORT_RELATIVE_PATHS: Readonly<Record<"reprod_report" | "innov_report", string>>;
