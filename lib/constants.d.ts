/** Stable identifiers, defaults, and prompt fragments. */
import type { InterventionKind, PaperLoopConfig, RsiConfig, ScaleMode, Split, StageDefinition, StageId, SubagentConfig, SubagentName } from "./types.js";
export declare const PLUGIN_NAME = "dsh-aiaa5032-paperloop";
export declare const PLUGIN_VERSION = "0.10.0";
export declare const CONFIG_SCHEMA_VERSION = 2;
export declare const STATE_SCHEMA_VERSION = 2;
export declare const DEFAULT_APP_DATA_DIRECTORY = ".dsh-aiaa5032-paperloop";
export declare const SETTINGS_NAMESPACE = "aiaa5032-paperloop";
export declare const SETTINGS_ROUTE_PREFIX = "/api/dsh-aiaa5032-paperloop-settings";
/** The command that starts any pass of the training loop. */
export declare const COMMAND_NAME = "paperloop";
export declare const FORWARD_COMMAND_NAME = "paperloop_forward";
export declare const BACKWARD_COMMAND_NAME = "paperloop_backward";
export declare const VALIDATE_COMMAND_NAME = "paperloop_validate";
export declare const TEST_COMMAND_NAME = "paperloop_test";
/** The command that injects human feedback into a pending gradient. */
export declare const FEEDBACK_COMMAND_NAME = "paperloop_feedback";
/** The command that prints the help manual. */
export declare const HELP_COMMAND_NAME = "paperloop_help";
/** The command that deletes the app data and restores the packaged seed. */
export declare const CLEAR_APPDATA_COMMAND_NAME = "paperloop_clear_appdata";
/** The three data splits. A training loop names each split by its purpose. */
export declare const SPLIT_IDS: readonly Split[];
/** The evaluation directory of each split, relative to `evals/`. */
export declare const SPLIT_EVAL_DIRECTORY: Readonly<Record<Split, string>>;
/** The name and the purpose of the command of one split. */
export interface SplitCommandSpec {
    readonly name: string;
    readonly command: string;
    readonly description: string;
}
/** The command of each split. */
export declare const SPLIT_COMMAND_SPEC: Readonly<Record<Split, SplitCommandSpec>>;
/** The command that runs each split. */
export declare const SPLIT_COMMAND: Readonly<Record<Split, string>>;
/** The file that holds the loss of one paper in one split. */
export declare const LOSS_FILE_NAME = "loss.json";
/** The file that holds the parameters metadata of one version. */
export declare const CHECKPOINT_FILE_NAME = "CHECKPOINT.json";
/** The file that holds the validation decisions of one app data directory. */
export declare const VALIDATION_HISTORY_FILE_NAME = "decisions.json";
/** The file that holds the test reports of one app data directory. */
export declare const TEST_HISTORY_FILE_NAME = "reports.json";
/** The file that holds the human feedback of one session. */
export declare const FEEDBACK_FILE_NAME = "feedback.json";
/** A validation pass accepts a change that is no worse than this. */
export declare const VALIDATION_TOLERANCE = 0.02;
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
/** The general code rules that apply to every language. */
export declare const CODE_STYLE_RULES: string;
export declare const PYTHON_STYLE_RULES: string;
export declare const SCALE_RULES: string;
/**
 * The programming languages that a Coder subagent supports.
 *
 * This set covers more than 93 percent of the academic papers that publish a
 * code repository.
 */
export declare const CODER_LANGUAGES: readonly string[];
/** The source file extensions that a Coder subagent may write. */
export declare const CODER_SOURCE_EXTENSIONS: readonly string[];
/**
 * Return true when the file name has an extension that a Coder subagent may write.
 *
 * @param filePath The file path or the file name to test.
 * @returns True when the lower-case extension is in `CODER_SOURCE_EXTENSIONS`.
 */
export declare function isCoderSourcePath(filePath: string): boolean;
/** The language scope of the Coder subagent. */
export declare const CODER_LANGUAGE_RULES: string;
/** The module reuse rules of the Coder subagent. */
export declare const CODER_LIBRARY_RULES: string;
/** The documentation website rules of the Coder subagent. */
export declare const CODER_DOCUMENTATION_RULES: string;
export declare const EVALUATION_RECORD_RULES: string;
export declare const TYPST_FORMAT_RULES: string;
export declare const TEMPORARY_FILE_RULES: string;
export declare const INTEGRITY_RULES: string;
export declare const OUTPUT_CONTRACT: string;
export declare const LOSS_RULES: string;
export declare const FEEDBACK_RULES: string;
export declare const CORE_PROMPT: string;
export declare const DEFAULT_RUBRICS: {
    id: string;
    name: string;
    scale: string;
    definition: string;
    target: number;
}[];
export declare const REPORT_RELATIVE_PATHS: Readonly<Record<"reproduction_report" | "innovation_report", string>>;
