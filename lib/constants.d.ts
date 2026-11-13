/** Stable identifiers, defaults, and prompt fragments. */
import type { InterventionKind, PaperLoopConfig, RsiConfig, ScaleMode, StageDefinition, StageId, SubagentConfig, SubagentName } from "./types.js";
export declare const PLUGIN_NAME = "dsh-aiaa5032-paperloop";
export declare const PLUGIN_VERSION = "0.6.0";
export declare const CONFIG_SCHEMA_VERSION = 2;
export declare const STATE_SCHEMA_VERSION = 2;
export declare const DEFAULT_APP_DATA_DIRECTORY = ".dsh-aiaa5032-paperloop";
export declare const SETTINGS_NAMESPACE = "aiaa5032-paperloop";
export declare const SETTINGS_ROUTE_PREFIX = "/api/dsh-aiaa5032-paperloop-settings";
/** The command that starts a forward pass or a backward pass. */
export declare const COMMAND_NAME = "paperloop";
export declare const FORWARD_COMMAND_NAME = "paperloop_forward";
export declare const BACKWARD_COMMAND_NAME = "paperloop_backward";
export declare const STAGE_IDS: readonly StageId[];
/** The six stages of a forward pass. */
export declare const FORWARD_STAGE_IDS: readonly StageId[];
export declare const SUBAGENT_NAMES: readonly SubagentName[];
export declare const SUBAGENT_TITLES: Readonly<Record<SubagentName, string>>;
/** The default time limit of each stage, in seconds. The total is 28 minutes. */
export declare const DEFAULT_STAGE_TIME_LIMITS: Readonly<Record<StageId, number>>;
/** The time limit of each scale mode, in seconds. Zero means no limit. */
export declare const DEFAULT_SCALE_SECONDS: Readonly<Record<ScaleMode, number>>;
export declare const SCALE_FLAGS: Readonly<Record<ScaleMode, string>>;
export declare const STAGES: readonly StageDefinition[];
export declare const STAGE_BY_ID: Readonly<Record<StageId, StageDefinition>>;
export declare const STAGE_INDEX: Readonly<Record<StageId, number>>;
export declare const INTERVENTION_WEIGHTS: Readonly<Record<InterventionKind, number>>;
export declare const INTERVENTION_LABELS: Readonly<Record<InterventionKind, string>>;
export declare const DEFAULT_RSI_CONFIG: RsiConfig;
export declare const DEFAULT_PAPERLOOP_CONFIG: PaperLoopConfig;
/** Return the built-in configuration of one subagent. */
export declare function defaultSubagentConfig(name: SubagentName): SubagentConfig;
export declare const NATURAL_LANGUAGE_RULES: string;
export declare const PYTHON_STYLE_RULES: string;
export declare const SCALE_RULES: string;
export declare const EVALUATION_RECORD_RULES: string;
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
export declare const REPORT_RELATIVE_PATHS: Readonly<Record<"reproduction_report" | "innovation_report", string>>;
