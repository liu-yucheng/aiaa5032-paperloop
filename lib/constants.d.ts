/** Aggregate of identifiers, defaults, and prompt fragments. */
import type { InterventionKind, ScaleMode, Split, PaperLoopConfig, PromptStatement, RsiConfig, SamplingLimits, SamplingParameters, StageDefinition, StageId, SubagentConfig, SubagentName, TaskDefinition } from "./types.js";
export declare const PLUGIN_NAME = "dsh-aiaa5032-paperloop";
export declare const PLUGIN_VERSION = "0.26.1";
export declare const CONFIG_SCHEMA_VERSION = 3;
export declare const STATE_SCHEMA_VERSION = 3;
/** The schema version of one loss record. */
export declare const LOSS_RECORD_SCHEMA_VERSION = 5;
export declare const DEFAULT_APP_DATA_DIRECTORY = ".dsh-aiaa5032-paperloop";
/** The name prefix of the temporary root of one session. One session keeps one such root. */
export declare const TEMPORARY_ROOT_PREFIX = "paperloop-";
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
/** The command that imports and applies one app-data ZIP file or directory. */
export declare const IMPORT_APPDATA_COMMAND_NAME = "paperloop_import_appdata";
/** The command that exports the app data to one ZIP file in the current workspace. */
export declare const EXPORT_APPDATA_COMMAND_NAME = "paperloop_export_appdata";
/** The command that resumes an interrupted or stopped session. */
export declare const RESUME_COMMAND_NAME = "paperloop_resume";
/** The three data splits. A training loop names each split by its purpose. */
export declare const SPLIT_IDS: readonly Split[];
/** The name and the purpose of the command of one split. */
export interface SplitCommandSpec {
    readonly name: string;
    readonly command: string;
    readonly description: string;
}
/** The evaluation directory of each split, relative to `evals/`. */
export declare const SPLIT_EVAL_DIRECTORY: Readonly<Record<Split, string>>;
/** The command of each split. */
export declare const SPLIT_COMMAND_SPEC: Readonly<Record<Split, SplitCommandSpec>>;
/** The command that runs each split. */
export declare const SPLIT_COMMAND: Readonly<Record<Split, string>>;
/** The file that holds the loss of one paper in one split. */
/**
 * The name of the file that keeps an otherwise empty ledger directory in the seed.
 *
 * Git does not track an empty directory. The default app data therefore holds one placeholder
 * file in each ledger directory, so a fresh app data shows the four splits and the four plan
 * folders before the first pass writes a session.
 */
export declare const PLACEHOLDER_FILE_NAME = "__placeholder__";
/** The four ledger directory names of the evaluation tree and of the evolution tree. */
export declare const LEDGER_DIRECTORY_NAMES: readonly ["pending", "applied", "validated", "tested"];
/** The directory names that hold the readings and the plans, both keyed by split. */
export declare const LEDGER_ROOT_DIRECTORY_NAMES: readonly ["evals", "evolutions"];
/**
 * The three app-data directories that stay empty until the first pass writes into them.
 *
 * The help cache, the session records, and the per-session history keep one placeholder file in
 * the seed, so a fresh app data shows the whole tree.
 */
export declare const APP_DATA_HOME_DIRECTORY_NAMES: readonly ["help", "history", "sessions"];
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
/** The number of consecutive applied plans without a measured effect that ends a stall. */
export declare const DEFAULT_STALL_STREAK_LIMIT = 2;
/** The file that records whether one applied plan moved its target metric. */
export declare const EFFECTS_FILE_NAME = "effects.json";
/** The file that records the applied plan of one gradient. */
export declare const APPLIED_PLAN_FILE_NAME = "applied.json";
/** The default number of consecutive worse validation passes that trigger a rollback. */
export declare const DEFAULT_VALIDATION_ROLLBACK_STREAK = 3;
/** A stage deliverable that a validator checks by name. */
export declare const MINIMAL_RUN_FILE_NAME = "minimal_run.json";
/** The manifest of one Coder stage. */
export declare const RUN_MANIFEST_FILE_NAME = "run_manifest.json";
/** The declaration of the task set that one paper workspace expects. */
export declare const TASK_SET_FILE_NAME = "task-set.json";
/** The manifest field that names the primary metric of one run. */
export declare const METRIC_KEY_FIELD_NAME = "metric_key";
/** The decision file of the exploration loop. */
export declare const DECISION_FILE_NAME = "decision.json";
/** The directions file of the exploration loop. */
export declare const DIRECTIONS_FILE_NAME = "directions.md";
/** The directory that holds the code instructions of the exploration loop. */
export declare const INSTRUCTIONS_DIRECTORY_NAME = "instructions";
/** The directory that holds the figure and the animation files of one report. */
export declare const ASSETS_DIRECTORY_NAME = "assets";
/** The index of the figure and the animation files of one report. */
export declare const ASSET_INDEX_FILE_NAME = "assets.json";
/** The default language specification of one pass. */
export declare const DEFAULT_LANGUAGE_SPEC = "ASD-STE100 non-strict mode with academic US English fallback";
/** The language specification of every file under the app data. */
export declare const APP_DATA_LANGUAGE_SPEC = "ASD-STE100 non-strict mode with academic US English fallback";
/** The dependency manifest of a Python project. */
export declare const PYPROJECT_FILE_NAME = "pyproject.toml";
/** The directory that holds the one Python environment of a paper workspace. */
export declare const RUNTIME_DIRECTORY_NAME = "runtime";
/** The name of the one shared virtual environment of a paper workspace. */
export declare const RUNTIME_ENVIRONMENT_NAME = ".venv";
/** The machine-readable record of one runtime preparation. */
export declare const RUNTIME_RECORD_FILE_NAME = "runtime.json";
/** The lock file of the shared dependency manifest. */
export declare const RUNTIME_LOCK_FILE_NAME = "uv.lock";
/** The smallest Python version that the shared runtime declares. */
export declare const DEFAULT_RUNTIME_REQUIRES_PYTHON = ">=3.11";
/** The name of the project that the shared runtime declares. */
export declare const DEFAULT_RUNTIME_PROJECT_NAME = "paperloop-runtime";
/** The shell of one runtime activation script. */
export declare const RUNTIME_ACTIVATION_SHELLS: readonly ["powershell", "shell", "command"];
/** The shell of one runtime activation script. */
export type RuntimeActivationShell = (typeof RUNTIME_ACTIVATION_SHELLS)[number];
/** The file name of one runtime activation script, by shell. */
export declare const RUNTIME_ACTIVATION_FILE_NAMES: Readonly<Record<RuntimeActivationShell, string>>;
/** The directory that holds the persistent download cache of the plugin. */
export declare const SHARED_CACHE_DIRECTORY_NAME = "cache";
/** The thin launcher of the original code. */
export declare const MAIN_SCRIPT_FILE_NAME = "main.py";
/** The notes of the Runtime stage. */
export declare const RUNTIME_NOTES_FILE_NAME = "RUNTIME_NOTES.md";
/** The machine-readable record of the self-evaluation. */
export declare const EVALS_FILE_NAME = "evals.json";
/** The human-readable record of the self-evaluation. */
export declare const EVALS_MARKDOWN_FILE_NAME = "evals.md";
/** The file that records the active running time of each subagent of one session. */
export declare const EFFORT_FILE_NAME = "effort.json";
/** The file that states the evolution of one parameters version. */
export declare const EVOLUTION_NOTES_FILE_NAME = "EVOLUTION.md";
/** The file name of the evolution plan that one session publishes. */
export declare const EVOLUTION_PLAN_FILE_NAME = "plan.json";
/** The file that holds the read-only constitution of one subagent. */
export declare const CONSTITUTION_FILE_NAME = "constitution.json";
/** The directory of the read-only loss definition. */
export declare const LOSS_DEFINITION_DIRECTORY_NAME = "loss";
/** The file that holds the level-1 and level-3 loss definitions. */
export declare const LOSS_DEFINITION_FILE_NAME = "definitions.json";
/** The file that holds the configuration of one subagent. */
export declare const SUBAGENT_CONFIG_FILE_NAME = "config.json";
/** The file that holds the append-only prompt statements of one subagent. */
export declare const PROMPTS_FILE_NAME = "prompts.json";
/** The file that holds the loss weights of one level. */
export declare const LOSS_WEIGHT_FILE_NAME = "loss-weights.json";
/** The file that holds the measured three levels of one reading. */
export declare const LEVELS_FILE_NAME = "levels.json";
/** The identifier of every OpenAI sampling parameter, in report order. */
/** The default value of every OpenAI sampling parameter. */
export declare const DEFAULT_SAMPLING_PARAMETERS: SamplingParameters;
/** The default accepted range and step of every OpenAI sampling parameter. */
export declare const DEFAULT_SAMPLING_LIMITS: SamplingLimits;
/** The largest number of statements that one subagent may append over its whole life. */
export declare const DEFAULT_MAX_PROMPT_APPEND_COUNT = 12;
/** The largest accepted change of one level-2 loss weight in one parameters version. */
export declare const DEFAULT_LOSS_WEIGHT_MAX_STEP = 0.05;
/** The largest accepted change of one level-1 loss weight in one parameters version. */
export declare const DEFAULT_LEVEL_ONE_MAX_STEP = 0.025;
/** The two aspects of the short-run loss of one subagent, in report order. */
export declare const SHORT_RUN_ASPECT_IDS: readonly string[];
/** The identifier of the aspect that measures the prompt volume of one subagent. */
export declare const PROMPT_MATURITY_ASPECT_ID = "prompt_maturity";
/** The identifier of the aspect that measures the read-write configuration adjustments. */
export declare const CONFIGS_MATURITY_ASPECT_ID = "configs_maturity";
/** The smallest weight of the short-run loss, which the schedule never goes below. */
export declare const SHORT_RUN_LOSS_FLOOR = 0.5;
/** The largest weight of the short-run loss, which the schedule never goes above. */
export declare const SHORT_RUN_LOSS_CEILING = 0.95;
/** The weight of the short-run loss of the first shot. */
export declare const SHORT_RUN_LOSS_INITIAL = 0.95;
/** The factor that one shot applies to the weight of the short-run loss. */
export declare const SHORT_RUN_LOSS_DECAY_MULTIPLIER = 0.9;
/** The default weight of each short-run aspect inside the short-run loss. */
export declare const DEFAULT_SHORT_RUN_ASPECT_WEIGHTS: Readonly<Record<string, number>>;
/** The number of appended statements that earns the whole prompt maturity of one subagent. */
export declare const PROMPT_MATURITY_STATEMENT_TARGET = 12;
/** The number of prompt bytes that earns the whole prompt maturity of one subagent. */
export declare const PROMPT_MATURITY_BYTE_TARGET = 4000;
/** The number of parameters versions above the seed that earns the whole configs maturity. */
export declare const CONFIGS_MATURITY_VERSION_TARGET = 3;
/** The number of changed configuration items that earns the whole configs maturity. */
export declare const CONFIGS_MATURITY_ITEM_TARGET = 12;
/** The seed prompt statements of one subagent. */
export declare function defaultPromptStatements(name: SubagentName): PromptStatement[];
export declare const SAMPLING_PARAMETER_IDS: readonly ["temperature", "topP", "presencePenalty", "frequencyPenalty", "maxTokens", "n", "seed", "logprobs", "topLogprobs"];
/** The gradient of one forward pass. */
export declare const GRADIENT_FILE_NAME = "gradient.json";
/** The standalone HTML page of one report. */
export declare const REPORT_HTML_FILE_NAME = "report.html";
/** The file name extension of one exploration instruction page. */
export declare const INSTRUCTION_PAGE_EXTENSION = ".html";
/** The smallest accepted size of one standalone HTML page in bytes. */
export declare const REPORT_MINIMUM_BYTES = 2048;
/** The default natural language font of one standalone HTML page. */
export declare const REPORT_BODY_FONT = "Cambria";
/** The default code font of one standalone HTML page. */
export declare const REPORT_CODE_FONT = "Cascadia Mono";
/** The default math font of one standalone HTML page. */
export declare const REPORT_MATH_FONT = "XITS";
/** The entry page of a documentation website. */
export declare const DOCS_ENTRY_FILE_NAME = "index.html";
/** The fingerprint of the reproduction code. */
export declare const REPRODUCTION_FINGERPRINT_FILE_NAME = "reproduction_fingerprint.json";
/** The maximum length of the direction statement that ends a reproduction report. */
export declare const DIRECTION_TAIL_CHARACTERS = 6000;
export declare const STAGE_IDS: readonly StageId[];
/** The seven stages of a forward pass. Only the backward pass runs the last stage. */
export declare const FORWARD_STAGE_IDS: readonly StageId[];
/** The stages that one exploration round runs again. */
export declare const EXPLORATION_STAGE_IDS: readonly StageId[];
/** The five tasks of the course project and the stages that each task owns. */
export declare const TASKS: readonly TaskDefinition[];
export declare const SUBAGENT_NAMES: readonly SubagentName[];
export declare const SUBAGENT_TITLES: Readonly<Record<SubagentName, string>>;
/**
 * The reference wall clock of one forward, validation, or test pass, in seconds.
 *
 * The value is a plan and a bookmark for the dashboard. No pass stops at this value, because
 * no limit stops a subagent. A human interrupts a subagent that runs for too long.
 */
export declare const FORWARD_PASS_SECONDS = 1080;
/** The reference wall clock of one backward pass, in seconds. */
export declare const BACKWARD_PASS_SECONDS = 180;
/**
 * The default reference time limit of each stage, in seconds.
 *
 * The value is the former hard limit of the stage. The plugin writes the value into the prompt
 * as a bookmark and records an overrun when a stage passes it. No limit stops a stage, because a
 * subagent may run as long as it needs to. A human interrupts a subagent that runs for too long.
 */
export declare const DEFAULT_STAGE_TIME_LIMITS: Readonly<Record<StageId, number>>;
/** The time limit of each scale mode, in seconds. Zero means no limit. */
export declare const DEFAULT_SCALE_SECONDS: Readonly<Record<ScaleMode, number>>;
/** The default number of exploration rounds. */
export declare const DEFAULT_MAX_EXPLORATION_ROUNDS = 3;
/** The default shared time budget of every exploration round, in seconds. */
export declare const DEFAULT_EXPLORATION_BUDGET_SECONDS = 240;
/**
 * The reference wall-clock factor of a split.
 *
 * A forward pass shows the whole `FORWARD_PASS_SECONDS` figure. A validation pass and a test
 * pass show a shorter figure, because neither writes a gradient and neither applies a
 * parameters version. No figure stops a pass.
 */
export declare const SPLIT_DEADLINE_FACTORS: Readonly<Record<Split, number>>;
export declare const SCALE_FLAGS: {
    minimal: string;
    reduced: string;
    full: string;
};
/**
 * The number of repair passes that one stage attempt may receive.
 *
 * A repair pass continues the same subagent session with the validation rules that the
 * plugin found missing. A repair pass is not an attempt and it costs no retry.
 */
export declare const MAX_REPAIR_PASSES = 1;
/** The image limit of one report. */
export declare const HELP_DIRECTORY_NAME = "help";
/** The exploration round count as it appears in a help page. */
export declare const MAX_EXPLORATION_ROUND_TEXT = "three exploration";
/** The maximum width of one report figure in pixels. */
export declare const ASSET_IMAGE_MAX_WIDTH = 3840;
/** The maximum height of one report figure in pixels. */
export declare const ASSET_IMAGE_MAX_HEIGHT = 2160;
/** The maximum width of one report animation in pixels. */
export declare const ASSET_ANIMATION_MAX_WIDTH = 1920;
/** The maximum height of one report animation in pixels. */
export declare const ASSET_ANIMATION_MAX_HEIGHT = 1080;
/** The maximum duration of one report animation in seconds. */
export declare const ASSET_ANIMATION_MAX_SECONDS = 10;
/** The maximum frame rate of one report animation in frames per second. */
export declare const ASSET_ANIMATION_MAX_FPS = 15;
export declare const STAGES: readonly StageDefinition[];
export declare const STAGE_BY_ID: {
    [k: string]: StageDefinition;
};
export declare const STAGE_INDEX: {
    [k: string]: number;
};
export declare const INTERVENTION_WEIGHTS: Readonly<Record<InterventionKind, number>>;
export declare const INTERVENTION_LABELS: Readonly<Record<InterventionKind, string>>;
/**
 * The network latency of the machine profile that the shipped time limits describe.
 *
 * The shipped soft limits describe one machine with a 15 millisecond round trip and an
 * inference speed of 200 tokens per second. A slower machine gets a longer limit and a faster
 * machine gets a shorter limit.
 */
export declare const DEFAULT_LATENCY_ANCHOR_MILLISECONDS = 15;
/** The inference speed of the machine profile that the shipped time limits describe. */
export declare const DEFAULT_TOKENS_PER_SECOND_ANCHOR = 200;
/** The factor change per unit of relative latency change. */
export declare const DEFAULT_LATENCY_SENSITIVITY = 0.5;
/** The factor change per unit of relative inference speed change. */
export declare const DEFAULT_TOKENS_PER_SECOND_SENSITIVITY = 0.5;
/** The largest setup credit that one stage attempt may claim, in seconds. */
export declare const DEFAULT_SETUP_CREDIT_SECONDS = 600;
/** The smallest accepted factor of one soft time limit. */
export declare const MINIMUM_TIME_LIMIT_FACTOR = 0.5;
/** The largest accepted factor of one soft time limit. */
export declare const MAXIMUM_TIME_LIMIT_FACTOR = 4;
/** The number of items that the shrinkage estimate of one paired change counts as no change. */
export declare const DEFAULT_LEARNING_PRIOR_ITEMS = 2;
/**
 * The noise floor of one loss reading when the split holds no repeated reading.
 *
 * The value is 0.05. The published run of one validation paper moved from 0.22 to 0.26 at an
 * unchanged evaluator configuration, so one reading of one paper carries at least 0.04 of
 * run-to-run noise. A smaller floor would call that noise a learning effect.
 */
export declare const DEFAULT_LEARNING_NOISE_FLOOR = 0.05;
/** The smallest number of paired items that can support a stable verdict. */
export declare const DEFAULT_LEARNING_MINIMUM_PAIRS = 2;
/** The two-sided normal quantile of a 95 percent confidence interval. */
export declare const DEFAULT_LEARNING_CONFIDENCE_QUANTILE = 1.96;
export declare const DEFAULT_RSI_CONFIG: RsiConfig;
export declare const DEFAULT_PAPERLOOP_CONFIG: PaperLoopConfig;
/** Return the built-in configuration of one subagent. */
export declare function defaultSubagentConfig(name: SubagentName): SubagentConfig;
/** The language rule of every report and every code comment. */
export declare const NATURAL_LANGUAGE_RULES: string;
/** The general code rules that apply to every language. */
export declare const CODE_STYLE_RULES: string;
export declare const PYTHON_STYLE_RULES: string;
/** The rule that makes one environment manager and one device set mandatory. */
export declare const ENVIRONMENT_RULES: string;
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
/** The unified code layout of one Coder stage. */
export declare const CODER_LAYOUT_RULES: string;
/** The copy rule of the reproduced code. */
export declare const CODER_COPY_RULES: string;
/** The module reuse rules of the Coder subagent. */
export declare const CODER_LIBRARY_RULES: string;
/** The documentation website rules of the Coder subagent. */
export declare const CODER_DOCUMENTATION_RULES: string;
/** The exploration loop rules of the Researcher and the Coder. */
export declare const EXPLORATION_RULES: string;
export declare const EVALUATION_RECORD_RULES: string;
/** The format rules of a standalone HTML report page. */
export declare const REPORT_PAGE_RULES: string;
/** The content rules that separate the report from the paper result. */
export declare const REPORT_CONTENT_RULES: string;
/** The rules of the research tree visualization in each report page. */
export declare const RESEARCH_TREE_RULES: string;
/**
 * The best-effort write boundary of a subagent.
 *
 * The plugin names three roots as the default place of each file write: the app data directory,
 * the current workspace, and the paper workspace of the pass. The session temporary root is the
 * one accepted exception, because a virtual environment and a tool cache must leave the paper
 * workspace. The plugin does not block a write outside the roots. A subagent keeps a write
 * inside the roots by default, and it reports each deliberate exception, so a human can review
 * the exception after the pass.
 */
export declare const WRITE_BOUNDARY_RULES: string;
export declare const TEMPORARY_FILE_RULES: string;
/** The rule that keeps a stage away from a command that the host policy blocks. */
export declare const HOST_COMMAND_RULES: string;
export declare const INTEGRITY_RULES: string;
export declare const OUTPUT_CONTRACT: string;
export declare const LOSS_RULES: string;
export declare const FEEDBACK_RULES: string;
export declare const CORE_PROMPT: string;
