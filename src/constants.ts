// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Aggregate of identifiers, defaults, and prompt fragments. */

import type {
    InterventionKind,
    ScaleMode,
    Split,
    PaperLoopConfig,
    PromptStatement,
    RsiConfig,
    SamplingLimits,
    SamplingParameters,
    StageDefinition,
    StageId,
    SubagentConfig,
    SubagentName,
    TaskDefinition,
} from "./types.js";
import { DEFAULT_EVALUATOR_WEIGHTS, DEFAULT_MAX_WEIGHT_STEP } from "./weights.js";
export const PLUGIN_NAME = "dsh-aiaa5032-paperloop";
export const PLUGIN_VERSION = "0.26.2";
export const CONFIG_SCHEMA_VERSION = 3;
export const STATE_SCHEMA_VERSION = 3;
/** The schema version of one loss record. */
export const LOSS_RECORD_SCHEMA_VERSION = 5;
export const DEFAULT_APP_DATA_DIRECTORY = ".dsh-aiaa5032-paperloop";
/** The name prefix of the temporary root of one session. One session keeps one such root. */
export const TEMPORARY_ROOT_PREFIX = "paperloop-";
export const SETTINGS_NAMESPACE = "aiaa5032-paperloop";
export const SETTINGS_ROUTE_PREFIX = "/api/dsh-aiaa5032-paperloop-settings";
/** The command that starts any pass of the training loop. */
export const COMMAND_NAME = "paperloop";
export const FORWARD_COMMAND_NAME = "paperloop_forward";
export const BACKWARD_COMMAND_NAME = "paperloop_backward";
export const VALIDATE_COMMAND_NAME = "paperloop_validate";
export const TEST_COMMAND_NAME = "paperloop_test";
/** The command that injects human feedback into a pending gradient. */
export const FEEDBACK_COMMAND_NAME = "paperloop_feedback";
/** The command that prints the help manual. */
export const HELP_COMMAND_NAME = "paperloop_help";
/** The command that deletes the app data and restores the packaged seed. */
export const CLEAR_APPDATA_COMMAND_NAME = "paperloop_clear_appdata";
/** The command that imports and applies one app-data ZIP file or directory. */
export const IMPORT_APPDATA_COMMAND_NAME = "paperloop_import_appdata";
/** The command that exports the app data to one ZIP file in the current workspace. */
export const EXPORT_APPDATA_COMMAND_NAME = "paperloop_export_appdata";
/** The command that resumes an interrupted or stopped session. */
export const RESUME_COMMAND_NAME = "paperloop_resume";
/** The three data splits. A training loop names each split by its purpose. */
export const SPLIT_IDS: readonly Split[] = ["train", "validation", "test"];
/** The name and the purpose of the command of one split. */
export interface SplitCommandSpec {
    readonly name: string;
    readonly command: string;
    readonly description: string;
}
/** The evaluation directory of each split, relative to `evals/`. */
export const SPLIT_EVAL_DIRECTORY: Readonly<Record<Split, string>> = {
    train: "pending",
    validation: "validated",
    test: "tested",
};
/** The command of each split. */
export const SPLIT_COMMAND_SPEC: Readonly<Record<Split, SplitCommandSpec>> = {
    train: {
        name: FORWARD_COMMAND_NAME,
        command: `/${FORWARD_COMMAND_NAME}`,
        description: "Run the training split: PaperLoop stages 1 to 7 for one or more paper PDF files. " +
            "The pass saves the loss to <app_data>/evals/pending/ and one gradient to " +
            "<app_data>/evolutions/pending/.",
    },
    validation: {
        name: VALIDATE_COMMAND_NAME,
        command: `/${VALIDATE_COMMAND_NAME}`,
        description: "Run the validation split: PaperLoop stages 1 to 7 for one or more paper PDF files, " +
            "without a gradient. The pass saves the loss to <app_data>/evals/validated/, and it " +
            "rolls the parameters back after three consecutive worse passes by default.",
    },
    test: {
        name: TEST_COMMAND_NAME,
        command: `/${TEST_COMMAND_NAME}`,
        description: "Run the test split: PaperLoop stages 1 to 7 for one or more paper PDF files, without " +
            "a gradient. The pass saves the loss to <app_data>/evals/tested/ and reports whether " +
            "the parameters improved.",
    },
};
/** The command that runs each split. */
export const SPLIT_COMMAND: Readonly<Record<Split, string>> = {
    train: SPLIT_COMMAND_SPEC.train.command,
    validation: SPLIT_COMMAND_SPEC.validation.command,
    test: SPLIT_COMMAND_SPEC.test.command,
};
/** The file that holds the loss of one paper in one split. */
/**
 * The name of the file that keeps an otherwise empty ledger directory in the seed.
 *
 * Git does not track an empty directory. The default app data therefore holds one placeholder
 * file in each ledger directory, so a fresh app data shows the four splits and the four plan
 * folders before the first pass writes a session.
 */
export const PLACEHOLDER_FILE_NAME = "__placeholder__";

/** The four ledger directory names of the evaluation tree and of the evolution tree. */
export const LEDGER_DIRECTORY_NAMES = ["pending", "applied", "validated", "tested"] as const;

/** The directory names that hold the readings and the plans, both keyed by split. */
export const LEDGER_ROOT_DIRECTORY_NAMES = ["evals", "evolutions"] as const;

/**
 * The three app-data directories that stay empty until the first pass writes into them.
 *
 * The help cache, the session records, and the per-session history keep one placeholder file in
 * the seed, so a fresh app data shows the whole tree.
 */
export const APP_DATA_HOME_DIRECTORY_NAMES = ["help", "history", "sessions"] as const;

export const LOSS_FILE_NAME = "loss.json";
/** The file that holds the parameters metadata of one version. */
export const CHECKPOINT_FILE_NAME = "CHECKPOINT.json";
/** The file that holds the validation decisions of one app data directory. */
export const VALIDATION_HISTORY_FILE_NAME = "decisions.json";
/** The file that holds the test reports of one app data directory. */
export const TEST_HISTORY_FILE_NAME = "reports.json";
/** The file that holds the human feedback of one session. */
export const FEEDBACK_FILE_NAME = "feedback.json";
/** A validation pass accepts a change that is no worse than this. */
export const VALIDATION_TOLERANCE = 0.02;
/** The number of consecutive applied plans without a measured effect that ends a stall. */
export const DEFAULT_STALL_STREAK_LIMIT = 2;
/** The file that records whether one applied plan moved its target metric. */
export const EFFECTS_FILE_NAME = "effects.json";
/** The file that records the applied plan of one gradient. */
export const APPLIED_PLAN_FILE_NAME = "applied.json";
/** The default number of consecutive worse validation passes that trigger a rollback. */
export const DEFAULT_VALIDATION_ROLLBACK_STREAK = 3;
/** A stage deliverable that a validator checks by name. */
export const MINIMAL_RUN_FILE_NAME = "minimal_run.json";
/** The manifest of one Coder stage. */
export const RUN_MANIFEST_FILE_NAME = "run_manifest.json";
/** The declaration of the task set that one paper workspace expects. */
export const TASK_SET_FILE_NAME = "task-set.json";
/** The manifest field that names the primary metric of one run. */
export const METRIC_KEY_FIELD_NAME = "metric_key";
/** The decision file of the exploration loop. */
export const DECISION_FILE_NAME = "decision.json";
/** The directions file of the exploration loop. */
export const DIRECTIONS_FILE_NAME = "directions.md";
/** The directory that holds the code instructions of the exploration loop. */
export const INSTRUCTIONS_DIRECTORY_NAME = "instructions";
/** The directory that holds the figure and the animation files of one report. */
export const ASSETS_DIRECTORY_NAME = "assets";
/** The index of the figure and the animation files of one report. */
export const ASSET_INDEX_FILE_NAME = "assets.json";
/** The default language specification of one pass. */
export const DEFAULT_LANGUAGE_SPEC =
    "ASD-STE100 non-strict mode with academic US English fallback";
/** The language specification of every file under the app data. */
export const APP_DATA_LANGUAGE_SPEC =
    "ASD-STE100 non-strict mode with academic US English fallback";
/** The dependency manifest of a Python project. */
export const PYPROJECT_FILE_NAME = "pyproject.toml";
/** The directory that holds the one Python environment of a paper workspace. */
export const RUNTIME_DIRECTORY_NAME = "runtime";
/** The name of the one shared virtual environment of a paper workspace. */
export const RUNTIME_ENVIRONMENT_NAME = ".venv";
/** The machine-readable record of one runtime preparation. */
export const RUNTIME_RECORD_FILE_NAME = "runtime.json";
/** The lock file of the shared dependency manifest. */
export const RUNTIME_LOCK_FILE_NAME = "uv.lock";
/** The smallest Python version that the shared runtime declares. */
export const DEFAULT_RUNTIME_REQUIRES_PYTHON = ">=3.11";
/** The name of the project that the shared runtime declares. */
export const DEFAULT_RUNTIME_PROJECT_NAME = "paperloop-runtime";
/** The shell of one runtime activation script. */
export const RUNTIME_ACTIVATION_SHELLS = ["powershell", "shell", "command"] as const;
/** The shell of one runtime activation script. */
export type RuntimeActivationShell = (typeof RUNTIME_ACTIVATION_SHELLS)[number];
/** The file name of one runtime activation script, by shell. */
export const RUNTIME_ACTIVATION_FILE_NAMES: Readonly<Record<RuntimeActivationShell, string>> = {
    powershell: "activate_runtime_venv.ps1",
    shell: "activate_runtime_venv.sh",
    command: "activate_runtime_venv.cmd",
};
/** The directory that holds the persistent download cache of the plugin. */
export const SHARED_CACHE_DIRECTORY_NAME = "cache";
/** The thin launcher of the original code. */
export const MAIN_SCRIPT_FILE_NAME = "main.py";
/** The notes of the Runtime stage. */
export const RUNTIME_NOTES_FILE_NAME = "RUNTIME_NOTES.md";
/** The machine-readable record of the self-evaluation. */
export const EVALS_FILE_NAME = "evals.json";
/** The human-readable record of the self-evaluation. */
export const EVALS_MARKDOWN_FILE_NAME = "evals.md";
/** The file that records the active running time of each subagent of one session. */
export const EFFORT_FILE_NAME = "effort.json";

/** The file that states the evolution of one parameters version. */
export const EVOLUTION_NOTES_FILE_NAME = "EVOLUTION.md";
/** The file name of the evolution plan that one session publishes. */
export const EVOLUTION_PLAN_FILE_NAME = "plan.json";

/** The file that holds the read-only constitution of one subagent. */
export const CONSTITUTION_FILE_NAME = "constitution.json";

/** The directory of the read-only loss definition. */
export const LOSS_DEFINITION_DIRECTORY_NAME = "loss";

/** The file that holds the level-1 and level-3 loss definitions. */
export const LOSS_DEFINITION_FILE_NAME = "definitions.json";

/** The file that holds the configuration of one subagent. */
export const SUBAGENT_CONFIG_FILE_NAME = "config.json";

/** The file that holds the append-only prompt statements of one subagent. */
export const PROMPTS_FILE_NAME = "prompts.json";

/** The file that holds the loss weights of one level. */
export const LOSS_WEIGHT_FILE_NAME = "loss-weights.json";

/** The file that holds the measured three levels of one reading. */
export const LEVELS_FILE_NAME = "levels.json";

/** The identifier of every OpenAI sampling parameter, in report order. */
/** The default value of every OpenAI sampling parameter. */
export const DEFAULT_SAMPLING_PARAMETERS: SamplingParameters = {
    temperature: 0.2,
    topP: 1,
    presencePenalty: 0,
    frequencyPenalty: 0,
    maxTokens: 8192,
    n: 1,
    seed: 0,
    logprobs: 0,
    topLogprobs: 0,
};

/** The default accepted range and step of every OpenAI sampling parameter. */
export const DEFAULT_SAMPLING_LIMITS: SamplingLimits = {
    temperature: { minimum: 0, maximum: 2, maxStep: 0.05, integer: false },
    topP: { minimum: 0.05, maximum: 1, maxStep: 0.025, integer: false },
    presencePenalty: { minimum: -2, maximum: 2, maxStep: 0.05, integer: false },
    frequencyPenalty: { minimum: -2, maximum: 2, maxStep: 0.05, integer: false },
    maxTokens: { minimum: 1024, maximum: 65536, maxStep: 1024, integer: true },
    n: { minimum: 1, maximum: 1, maxStep: 0, integer: true },
    seed: { minimum: 0, maximum: 4294967295, maxStep: 0, integer: true },
    logprobs: { minimum: 0, maximum: 5, maxStep: 1, integer: true },
    topLogprobs: { minimum: 0, maximum: 20, maxStep: 1, integer: true },
};

/** The largest number of statements that one subagent may append over its whole life. */
export const DEFAULT_MAX_PROMPT_APPEND_COUNT = 12;

/** The largest accepted change of one level-2 loss weight in one parameters version. */
export const DEFAULT_LOSS_WEIGHT_MAX_STEP = 0.05;

/** The largest accepted change of one level-1 loss weight in one parameters version. */
export const DEFAULT_LEVEL_ONE_MAX_STEP = 0.025;

/** The two aspects of the short-run loss of one subagent, in report order. */
export const SHORT_RUN_ASPECT_IDS: readonly string[] = ["prompt_maturity", "configs_maturity"];

/** The identifier of the aspect that measures the prompt volume of one subagent. */
export const PROMPT_MATURITY_ASPECT_ID = "prompt_maturity";

/** The identifier of the aspect that measures the read-write configuration adjustments. */
export const CONFIGS_MATURITY_ASPECT_ID = "configs_maturity";

/** The smallest weight of the short-run loss, which the schedule never goes below. */
export const SHORT_RUN_LOSS_FLOOR = 0.5;

/** The largest weight of the short-run loss, which the schedule never goes above. */
export const SHORT_RUN_LOSS_CEILING = 0.95;

/** The weight of the short-run loss of the first shot. */
export const SHORT_RUN_LOSS_INITIAL = 0.95;

/** The factor that one shot applies to the weight of the short-run loss. */
export const SHORT_RUN_LOSS_DECAY_MULTIPLIER = 0.9;

/** The default weight of each short-run aspect inside the short-run loss. */
export const DEFAULT_SHORT_RUN_ASPECT_WEIGHTS: Readonly<Record<string, number>> = {
    prompt_maturity: 0.5,
    configs_maturity: 0.5,
};

/** The number of appended statements that earns the whole prompt maturity of one subagent. */
export const PROMPT_MATURITY_STATEMENT_TARGET = 12;

/** The number of prompt bytes that earns the whole prompt maturity of one subagent. */
export const PROMPT_MATURITY_BYTE_TARGET = 4_000;

/** The number of parameters versions above the seed that earns the whole configs maturity. */
export const CONFIGS_MATURITY_VERSION_TARGET = 3;

/** The number of changed configuration items that earns the whole configs maturity. */
export const CONFIGS_MATURITY_ITEM_TARGET = 12;

/** The seed prompt statements of one subagent. */
export function defaultPromptStatements(name: SubagentName): PromptStatement[] {
    const seeds: Readonly<Record<SubagentName, readonly string[]>> = {
        runtime: [
            "Declare every dependency in `runtime/pyproject.toml` and install it with `uv sync --project runtime`.",
            "Keep the shared environment at `runtime/.venv` and start every run from an activation script.",
            "Prove one minimal-scale run of the original code before the stage ends.",
        ],
        coder: [
            "Put the reusable library under `source/` and the entry script `main.py` beside it.",
            "Record every run in `run_manifest.json` with its scale flag, seconds, and artifacts.",
            "Generate `docs/index.html` from the library, and never hand-write a figure table.",
        ],
        researcher: [
            "Name at least two candidate directions before you choose one.",
            "State one measured weakness of the reproduced artifact as the reason of a direction.",
            "Write the code instruction of the next round so that the Coder can run it without a question.",
        ],
        evaluator: [
            "Score the final artifact only, and cite an existing file for every score.",
            "Measure a quantity from a file; do not estimate what a file already states.",
            "Name one weakness with a target metric, a direction, and an expected size.",
        ],
        evolver: [
            "Append a statement to `prompts.json`; never rewrite an earlier statement.",
            "Change one sampling value and one loss weight by at most the step of the constitution.",
            "State the rollback condition of every change in `EVOLUTION.md`.",
        ],
    };
    return seeds[name].map((text, index) => ({
        id: `${name}-seed-${index + 1}`,
        text,
        addedAtVersion: 0,
    }));
}

export const SAMPLING_PARAMETER_IDS = [
  "temperature",
  "topP",
  "presencePenalty",
  "frequencyPenalty",
  "maxTokens",
  "n",
  "seed",
  "logprobs",
  "topLogprobs",
] as const;
/** The gradient of one forward pass. */
export const GRADIENT_FILE_NAME = "gradient.json";
/** The standalone HTML page of one report. */
export const REPORT_HTML_FILE_NAME = "report.html";
/** The file name extension of one exploration instruction page. */
export const INSTRUCTION_PAGE_EXTENSION = ".html";
/** The smallest accepted size of one standalone HTML page in bytes. */
export const REPORT_MINIMUM_BYTES = 2048;
/** The default natural language font of one standalone HTML page. */
export const REPORT_BODY_FONT = "Cambria";
/** The default code font of one standalone HTML page. */
export const REPORT_CODE_FONT = "Cascadia Mono";
/** The default math font of one standalone HTML page. */
export const REPORT_MATH_FONT = "XITS";
/** The entry page of a documentation website. */
export const DOCS_ENTRY_FILE_NAME = "index.html";
/** The fingerprint of the reproduction code. */
export const REPRODUCTION_FINGERPRINT_FILE_NAME = "reproduction_fingerprint.json";
/** The maximum length of the direction statement that ends a reproduction report. */
export const DIRECTION_TAIL_CHARACTERS = 6000;
export const STAGE_IDS: readonly StageId[] = [
    "runtime_setup",
    "reproduction_code",
    "reproduction_report",
    "exploration_code",
    "innovation_code",
    "innovation_report",
    "self_eval",
    "self_evolve",
];
/** The seven stages of a forward pass. Only the backward pass runs the last stage. */
export const FORWARD_STAGE_IDS: readonly StageId[] = STAGE_IDS.slice(0, 7);
/** The stages that one exploration round runs again. */
export const EXPLORATION_STAGE_IDS: readonly StageId[] = [
    "exploration_code",
    "reproduction_report",
];
/** The five tasks of the course project and the stages that each task owns. */
export const TASKS: readonly TaskDefinition[] = [
    { number: 1, title: "Runtime setup", stages: ["runtime_setup"] },
    { number: 2, title: "Reproduction code", stages: ["reproduction_code"] },
    {
        number: 3,
        title: "Reproduction report and exploration",
        stages: ["reproduction_report", "exploration_code"],
    },
    { number: 4, title: "Innovation code", stages: ["innovation_code"] },
    { number: 5, title: "Innovation report", stages: ["innovation_report"] },
];
export const SUBAGENT_NAMES: readonly SubagentName[] = [
    "runtime",
    "coder",
    "researcher",
    "evaluator",
    "evolver",
];
export const SUBAGENT_TITLES: Readonly<Record<SubagentName, string>> = {
    runtime: "Runtime",
    coder: "Coder",
    researcher: "Researcher",
    evaluator: "Evaluator",
    evolver: "Evolver",
};
/**
 * The reference wall clock of one forward, validation, or test pass, in seconds.
 *
 * The value is a plan and a bookmark for the dashboard. No pass stops at this value, because
 * no limit stops a subagent. A human interrupts a subagent that runs for too long.
 */
export const FORWARD_PASS_SECONDS = 1080;
/** The reference wall clock of one backward pass, in seconds. */
export const BACKWARD_PASS_SECONDS = 180;
/**
 * The default reference time limit of each stage, in seconds.
 *
 * The value is the former hard limit of the stage. The plugin writes the value into the prompt
 * as a bookmark and records an overrun when a stage passes it. No limit stops a stage, because a
 * subagent may run as long as it needs to. A human interrupts a subagent that runs for too long.
 */
export const DEFAULT_STAGE_TIME_LIMITS: Readonly<Record<StageId, number>> = {
    runtime_setup: 240,
    reproduction_code: 360,
    reproduction_report: 180,
    exploration_code: 150,
    innovation_code: 300,
    innovation_report: 150,
    self_eval: 180,
    self_evolve: 120,
};
/** The time limit of each scale mode, in seconds. Zero means no limit. */
export const DEFAULT_SCALE_SECONDS: Readonly<Record<ScaleMode, number>> = {
    minimal: 30,
    reduced: 120,
    full: 0,
};
/** The default number of exploration rounds. */
export const DEFAULT_MAX_EXPLORATION_ROUNDS = 3;
/** The default shared time budget of every exploration round, in seconds. */
export const DEFAULT_EXPLORATION_BUDGET_SECONDS = 240;
/**
 * The reference wall-clock factor of a split.
 *
 * A forward pass shows the whole `FORWARD_PASS_SECONDS` figure. A validation pass and a test
 * pass show a shorter figure, because neither writes a gradient and neither applies a
 * parameters version. No figure stops a pass.
 */
export const SPLIT_DEADLINE_FACTORS: Readonly<Record<Split, number>> = {
    train: 1,
    validation: 0.8,
    test: 0.8,
};
export const SCALE_FLAGS = {
    minimal: "--minimal-scale",
    reduced: "--reduced-scale",
    full: "--full-scale",
};
/**
 * The number of repair passes that one stage attempt may receive.
 *
 * A repair pass continues the same subagent session with the validation rules that the
 * plugin found missing. A repair pass is not an attempt and it costs no retry.
 */
export const MAX_REPAIR_PASSES = 1;

/** The image limit of one report. */
export const HELP_DIRECTORY_NAME = "help";
/** The exploration round count as it appears in a help page. */
export const MAX_EXPLORATION_ROUND_TEXT = "three exploration";
/** The maximum width of one report figure in pixels. */
export const ASSET_IMAGE_MAX_WIDTH = 3840;
/** The maximum height of one report figure in pixels. */
export const ASSET_IMAGE_MAX_HEIGHT = 2160;
/** The maximum width of one report animation in pixels. */
export const ASSET_ANIMATION_MAX_WIDTH = 1920;
/** The maximum height of one report animation in pixels. */
export const ASSET_ANIMATION_MAX_HEIGHT = 1080;
/** The maximum duration of one report animation in seconds. */
export const ASSET_ANIMATION_MAX_SECONDS = 10;
/** The maximum frame rate of one report animation in frames per second. */
export const ASSET_ANIMATION_MAX_FPS = 15;
export const STAGES: readonly StageDefinition[] = [
    {
        id: "runtime_setup",
        number: 1,
        title: "Runtime setup",
        subagent: "runtime",
        historyName: "runtime",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.runtime_setup,
        summary:
            "Debug the original code, declare the shared runtime, add main.py, and prove one minimal run.",
    },
    {
        id: "reproduction_code",
        number: 2,
        title: "Reproduction code",
        subagent: "coder",
        historyName: "coder_reproduction",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.reproduction_code,
        summary: "Copy the debugged code into the reusable reproduction library and run it twice.",
    },
    {
        id: "reproduction_report",
        number: 3,
        title: "Reproduction report",
        subagent: "researcher",
        historyName: "researcher_reproduction",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.reproduction_report,
        summary: "Write the critical report, analyze the exploration round, and delegate the " +
            "exploration code.",
    },
    {
        id: "exploration_code",
        number: 4,
        title: "Exploration code",
        subagent: "coder",
        historyName: "coder_exploration",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.exploration_code,
        summary: "Write the exploration code for one selected direction.",
    },
    {
        id: "innovation_code",
        number: 5,
        title: "Innovation code",
        subagent: "coder",
        historyName: "coder_innovation",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.innovation_code,
        summary: "Write the innovation experiment that follows the selected direction.",
    },
    {
        id: "innovation_report",
        number: 6,
        title: "Innovation report",
        subagent: "researcher",
        historyName: "researcher_innovation",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.innovation_report,
        summary: "Write the critical report for the innovation attempt.",
    },
    {
        id: "self_eval",
        number: 7,
        title: "Self-evaluation",
        subagent: "evaluator",
        historyName: "evaluator",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.self_eval,
        summary: "Score the quality of each task product and estimate the human hours.",
    },
    {
        id: "self_evolve",
        number: 8,
        title: "Self-evolution",
        subagent: "evolver",
        historyName: "evolver",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.self_evolve,
        summary: "Apply one pending evolution plan to the next configuration version.",
    },
];
export const STAGE_BY_ID = Object.fromEntries(STAGES.map((stage) => [stage.id, stage]));
export const STAGE_INDEX = Object.fromEntries(STAGES.map((stage, index) => [stage.id, index]));
export const INTERVENTION_WEIGHTS: Readonly<Record<InterventionKind, number>> = {
    missing_link: 0.5,
    environment_fault: 3.0,
    parameter_override: 1.0,
    agent_crash: 8.0,
    content_edit: 2.0,
    rollback: 5.0,
};
export const INTERVENTION_LABELS: Readonly<Record<InterventionKind, string>> = {
    missing_link: "Missing link",
    environment_fault: "Environment fault",
    parameter_override: "Parameter override",
    agent_crash: "Agent crash",
    content_edit: "Content edit",
    rollback: "Rollback",
};
/**
 * The network latency of the machine profile that the shipped time limits describe.
 *
 * The shipped soft limits describe one machine with a 15 millisecond round trip and an
 * inference speed of 200 tokens per second. A slower machine gets a longer limit and a faster
 * machine gets a shorter limit.
 */
export const DEFAULT_LATENCY_ANCHOR_MILLISECONDS = 15;
/** The inference speed of the machine profile that the shipped time limits describe. */
export const DEFAULT_TOKENS_PER_SECOND_ANCHOR = 200;
/** The factor change per unit of relative latency change. */
export const DEFAULT_LATENCY_SENSITIVITY = 0.5;
/** The factor change per unit of relative inference speed change. */
export const DEFAULT_TOKENS_PER_SECOND_SENSITIVITY = 0.5;
/** The largest setup credit that one stage attempt may claim, in seconds. */
export const DEFAULT_SETUP_CREDIT_SECONDS = 600;
/** The smallest accepted factor of one soft time limit. */
export const MINIMUM_TIME_LIMIT_FACTOR = 0.5;
/** The largest accepted factor of one soft time limit. */
export const MAXIMUM_TIME_LIMIT_FACTOR = 4;
/** The number of items that the shrinkage estimate of one paired change counts as no change. */
export const DEFAULT_LEARNING_PRIOR_ITEMS = 2;
/**
 * The noise floor of one loss reading when the split holds no repeated reading.
 *
 * The value is 0.05. The published run of one validation paper moved from 0.22 to 0.26 at an
 * unchanged evaluator configuration, so one reading of one paper carries at least 0.04 of
 * run-to-run noise. A smaller floor would call that noise a learning effect.
 */
export const DEFAULT_LEARNING_NOISE_FLOOR = 0.05;
/** The smallest number of paired items that can support a stable verdict. */
export const DEFAULT_LEARNING_MINIMUM_PAIRS = 2;
/** The two-sided normal quantile of a 95 percent confidence interval. */
export const DEFAULT_LEARNING_CONFIDENCE_QUANTILE = 1.96;
export const DEFAULT_RSI_CONFIG: RsiConfig = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    self_evaluation_enabled: true,
    self_evolution_enabled: true,
    maxRetries: 2,
    maxExplorationRounds: DEFAULT_MAX_EXPLORATION_ROUNDS,
    explorationBudgetSeconds: DEFAULT_EXPLORATION_BUDGET_SECONDS,
    minimalScaleSeconds: DEFAULT_SCALE_SECONDS.minimal,
    reducedScaleSeconds: DEFAULT_SCALE_SECONDS.reduced,
    fullScaleSeconds: DEFAULT_SCALE_SECONDS.full,
    stageTimeLimitSeconds: {
        ...DEFAULT_STAGE_TIME_LIMITS,
    },
    timeLimits: {
        latencyAnchorMilliseconds: DEFAULT_LATENCY_ANCHOR_MILLISECONDS,
        tokensPerSecondAnchor: DEFAULT_TOKENS_PER_SECOND_ANCHOR,
        latencySensitivity: DEFAULT_LATENCY_SENSITIVITY,
        tokensPerSecondSensitivity: DEFAULT_TOKENS_PER_SECOND_SENSITIVITY,
        setupCreditSeconds: DEFAULT_SETUP_CREDIT_SECONDS,
        minimumFactor: MINIMUM_TIME_LIMIT_FACTOR,
        maximumFactor: MAXIMUM_TIME_LIMIT_FACTOR,
    },
    evaluation: {
        paperCount: 6,
        sessionCount: 3,
        maturityTarget: 0.9,
        reportRenderRateTarget: 0.95,
        assetValidityRateTarget: 0.95,
        outputParityTargetPercent: 100,
        maxWeightStep: DEFAULT_MAX_WEIGHT_STEP,
        aspectWeights: { ...DEFAULT_EVALUATOR_WEIGHTS },
        stallStreakLimit: DEFAULT_STALL_STREAK_LIMIT,
        learningPriorItems: DEFAULT_LEARNING_PRIOR_ITEMS,
        learningNoiseFloor: DEFAULT_LEARNING_NOISE_FLOOR,
        learningMinimumPairs: DEFAULT_LEARNING_MINIMUM_PAIRS,
        learningConfidenceQuantile: DEFAULT_LEARNING_CONFIDENCE_QUANTILE,
    },
};
export const DEFAULT_PAPERLOOP_CONFIG: PaperLoopConfig = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    agentProvider: "",
    language: DEFAULT_LANGUAGE_SPEC,
    validation: {
        rollbackStreak: DEFAULT_VALIDATION_ROLLBACK_STREAK,
    },
    audit: {
        runMediaScripts: false,
        maxImageWidth: ASSET_IMAGE_MAX_WIDTH,
        maxImageHeight: ASSET_IMAGE_MAX_HEIGHT,
        maxAnimationWidth: ASSET_ANIMATION_MAX_WIDTH,
        maxAnimationHeight: ASSET_ANIMATION_MAX_HEIGHT,
    },
    report: {
        paperSize: "a4",
        marginMillimeters: 25,
        lineSpacing: 1.5,
        citationStyle: "ieee",
    },
};
/** Return the built-in configuration of one subagent. */
export function defaultSubagentConfig(name: SubagentName): SubagentConfig {
    const common = {
        schemaVersion: CONFIG_SCHEMA_VERSION,
        name,
        title: SUBAGENT_TITLES[name],
        llm: {
            provider: "",
            model: "",
            reasoningEffort: "high" as const,
            maxTokens: 0,
            temperature: 0.2,
        },
        sampling: { ...DEFAULT_SAMPLING_PARAMETERS },
        promptStatements: defaultPromptStatements(name),
    };
    switch (name) {
        case "runtime":
            return {
                ...common,
                description:
                    "Debug the original code, declare the shared runtime, add main.py, and prove one minimal run.",
                prompt: {
                    role: "You are the Runtime subagent of PaperLoop. You make an unfamiliar research " +
                        "repository run on this computer. You remove only the obstacles that prevent " +
                        "a correct run. You do not improve the science.",
                    task: "Read the paper and find the link to the original code. Copy the code to the " +
                        "source directory of the original code tree. Debug the code with the smallest " +
                        "possible modification. Declare every dependency in the shared runtime " +
                        "manifest at runtime/pyproject.toml, and add main.py as the entry script of " +
                        "the original code. main.py accepts " +
                        "--minimal-scale, --reduced-scale, and --full-scale. Run main.py once at " +
                        "--minimal-scale to prove that the code runs. Write RUNTIME_NOTES.md and " +
                        "minimal_run.json. Record the exact command and the observed run time.",
                    extra: "Use uv to manage Python and every dependency. Support a CPU-only device and " +
                        "a CPU and GPU device. Prefer the CPU-only path when the code allows it. " +
                        "Finish the minimal-scale run as fast as possible. Do not run a reduced-scale " +
                        "or a full-scale experiment. The debugged code and the shared runtime " +
                        "manifest are the final product of this stage.",
                },
                skills: [
                    "python",
                    "c",
                    "cpp",
                    "r",
                    "matlab",
                    "fortran",
                    "typescript",
                    "javascript",
                    "sql",
                    "uv",
                    "environment-repair",
                    "cpu-porting",
                ],
                tools: ["bash", "read", "write", "edit", "glob", "grep"],
                memories: [
                    "The minimal run must finish within 30 seconds.",
                    "Keep each source change small and explain it in RUNTIME_NOTES.md.",
                    "Support a CPU-only device and a CPU and GPU device.",
                    "The shared runtime manifest and `main.py` are part of the deliverable.",
                ],
            };
        case "coder":
            return {
                ...common,
                description: "Write a reusable library in one of nine languages under a unified code layout, " +
                    "with a generated documentation website and three explicit scale flags.",
                prompt: {
                    role: "You are the Coder subagent of PaperLoop. You write code that a human can " +
                        "read, run, and trust, in Python, C, C++, R, MATLAB, Fortran, TypeScript, " +
                        "JavaScript, or SQL. You turn the debugged code into a reusable library that " +
                        "a human can pick up like a Plug and Play package. You publish one generated " +
                        "documentation website for that library. You prepare an experiment that a " +
                        "human can run at three scales. You do not produce a computational result.",
                    task: "Use one code layout for every task: " +
                        "`<paper_workspace>/{reproduction,exploration,innovation}/code/{source,inputs,outputs}/`. " +
                        "Put the library in `source/`, the input data in `inputs/`, the run outputs " +
                        "in `outputs/`, and the documentation website in `code/docs/`. For a " +
                        "reproduction task, copy the debugged code from the original code tree. Do " +
                        "not modify the reproduction code in a later task: copy the components that " +
                        "you need. Write one main entry script that accepts --minimal-scale, " +
                        "--reduced-scale, and --full-scale. Run the reproduction code twice at " +
                        "--minimal-scale and run the exploration code once at --minimal-scale. Do " +
                        "not run the reduced scale and do not run the full scale. Record each run " +
                        "in run_manifest.json.",
                    extra: "Supported languages: Python, C, C++, R, MATLAB, Fortran, TypeScript, " +
                        "JavaScript, and SQL. These nine languages cover more than 93 percent of the " +
                        "academic papers that publish a code repository. Use a fixed random seed. " +
                        "Maximize the module reusability of the refactored code. Generate the " +
                        "documentation website with a documentation generator; do not hand-write the " +
                        "pages unless the generator fails. Use uv to manage Python and every " +
                        "dependency. Support a CPU-only device and a CPU and GPU device. Do not run a " +
                        "full-scale experiment. Do not report a numerical result of the paper.",
                },
                skills: [
                    "python",
                    "c",
                    "cpp",
                    "r",
                    "matlab",
                    "fortran",
                    "typescript",
                    "javascript",
                    "sql",
                    "uv",
                    "refactoring",
                    "reproducibility",
                    "experiment-design",
                    "api-design",
                    "documentation-generation",
                ],
                tools: ["bash", "read", "write", "edit", "glob", "grep"],
                memories: [
                    "Use the layout `code/{source,inputs,outputs}` and put the website in `code/docs/`.",
                    "Every run uses --minimal-scale; the reduced scale and the full scale stay unused.",
                    "Readable code is part of the deliverable.",
                    "A reusable module is part of the deliverable.",
                    "`docs/index.html` is part of the deliverable.",
                    "Report the exact command, the seed, and the observed run time.",
                ],
            };
        case "researcher":
            return {
                ...common,
                description: "Write concise critical HTML reports with one bounded research " +
                    "tree, select one exploration direction, and produce one or more figures " +
                    "or animations for each report.",
                prompt: {
                    role: "You are the Researcher subagent of PaperLoop. You compare the paper claims " +
                        "with the observed evidence. You write a concise critical report about the " +
                        "computational results of the paper. You do not treat a successful command as " +
                        "proof of a correct result.",
                    task: "For the reproduction report, analyze the paper, the code, and the recorded " +
                        "runs. State what the evidence supports about the computational results of " +
                        "the paper. Do not state a computational result of the paper as reproduced; " +
                        "cite the paper result instead. Write the limitations and the future work. " +
                        "Produce figures or GIF animations with Python, put them in `assets/`, " +
                        "and embed them as base64 data URIs in one standalone `report.html` page. " +
                        "Add one research tree visualization to the page. End the page body with " +
                        "one clearly " +
                        "selected exploration direction heading. Write decision.json in the " +
                        "directions directory. For an exploration round, analyze the round, update " +
                        "decision.json, and decide whether one more round is needed. For the " +
                        "innovation report, analyze the innovation code and distinguish the " +
                        "innovation direction from the directions of the original paper.",
                    extra: "Keep every figure at or below 3840 by 2160 pixels and every " +
                        "animation at or below 1920 by 1080 pixels, 10 seconds, and 15 frames per " +
                        "second. A report holds one or more assets. Keep the research tree " +
                        "within 40 nodes, 3 children per node, and depth 3. Use a CPU-only " +
                        "device. State " +
                        "what the evidence supports and what it does not support. Run at most " +
                        "three exploration rounds.",
                },
                skills: [
                    "html-authoring",
                    "scientific-writing",
                    "critical-analysis",
                    "data-visualization",
                ],
                tools: ["bash", "read", "write", "edit", "glob", "grep"],
                memories: [
                    "Use IEEE numbered citations in square brackets.",
                    "A report must include limitations and future work.",
                    "Each report needs one or more figure or animation files in `assets/`.",
                    "Each report page holds one interactive research tree visualization.",
                    "The first retained tree node in priority order is the selected direction.",
                    "The reproduction report ends with the selected exploration direction.",
                ],
            };
        case "evaluator":
            return {
                ...common,
                description: "Score the quality of each task product and estimate the human hours.",
                prompt: {
                    role: "You are the Evaluator subagent of PaperLoop. You audit the session. You " +
                        "report evidence, not a wish. You judge each task product on its own.",
                    task: "Evaluate the five tasks of the session. Score the quality of each task " +
                        "product from 0 to 5 with a critical evaluation. Estimate the human hours " +
                        "that each task needs, and the total human hours. Give your highest possible " +
                        "underestimation. Report no completion rate and no delegation cost, because " +
                        "the plugin measures the agentic system from its own files. Cite " +
                        "evidence for each score. Write evals.json, evals.md, and gradient.json to " +
                        "the evaluation directory. The gradient proposes one configuration change for " +
                        "each subagent that the evidence supports.",
                    extra: "Use the recorded intervention events. Do not invent an event. Mark an " +
                        "uncertain score as uncertain. The gradient is a proposal, not an applied " +
                        "change. Follow the evaluation record rules in the stage prompt.",
                },
                skills: ["evaluation", "critical-analysis", "statistics", "audit"],
                tools: ["read", "write", "edit", "glob", "grep"],
                memories: [
                    "Score each task product from 0 to 5 and name the evidence.",
                    "Give the highest possible underestimation of the human hours.",
                    "HIB is a weighted sum of human intervention events.",
                    "DCC is the minutes for delegate, retrieve, verify, repair, and apply.",
                ],
                weights: DEFAULT_EVALUATOR_WEIGHTS,
            };
        case "evolver":
            return {
                ...common,
                description: "Apply one pending evolution plan to the next configuration version.",
                prompt: {
                    role: "You are the Evolver subagent of PaperLoop. You change the agent " +
                        "configuration, not the metric. You keep the integrity rules. You apply one " +
                        "pending plan during a backward pass.",
                    task: "Read the pending plan.json and session.json in the evolution directory. " +
                        "Write the next version of the five subagent configurations to configs_rw. " +
                        "Include EVOLUTION.md with the reason for each change and the expected effect.",
                    extra: "Do not change the minimal-scale limit, the reduced-scale limit, the " +
                        "exploration round limit, the stage time limit, the evaluation targets, or " +
                        "the integrity rules. A change that only makes a metric look better is " +
                        "invalid. Keep or revert is a valid decision.",
                },
                skills: ["configuration-design", "prompt-engineering", "evaluation", "risk-control"],
                tools: ["bash", "read", "write", "edit", "glob", "grep"],
                memories: [
                    "A proposal must cite the evaluation evidence that supports it.",
                    "Keep or revert is a valid decision.",
                    "Never edit configs_ro/v<N>/rsi.json.",
                ],
            };
        default:
            return assertNeverSubagent(name);
    }
}
function assertNeverSubagent(value: never): never {
    throw new Error(`Unknown subagent: ${String(value)}`);
}
/** The language rule of every report and every code comment. */
export const NATURAL_LANGUAGE_RULES = [
    "Write every report and every document in academic US English.",
    "Use ASD-STE100 non-strict mode with academic US English fallback.",
    "Write one idea in one sentence. Use one term for one concept.",
    "Do not write a report in another language. A quotation keeps its original language " +
        "inside a quotation block.",
    "In a markup source file, end each complete sentence with one line break and each " +
        "complete paragraph with two line breaks.",
    "In a rendered text, end each complete sentence with one space after the terminal " +
        "punctuation and each complete paragraph with one paragraph break.",
    "When a markup rule contradicts a rendered text rule, enforce the rendered text rule.",
    "Assume a human reader reads under intense time pressure and an agent reader checks " +
        "every detail.",
    "Prefer a bullet list over a paragraph, and an emoji-prefixed short term over a long " +
        "textual term.",
    "Use bold, italic, monospaced, underscored, and strike-through text to emphasize " +
        "important content.",
].join("\n");
/** The general code rules that apply to every language. */
export const CODE_STYLE_RULES = [
    "Readability is the first priority.",
    "Use meaningful full words for every name. Do not use an abbreviation, without " +
        "exception.",
    "Write a documentation string for every function, type, module, and constant, without " +
        "exception.",
    "In a documentation string, end each complete sentence with one line break and each " +
        "complete paragraph with two line breaks.",
    "Prefer an open-source and free monospace font for code, and render code without a " +
        "ligature.",
    "In documentation, put one complete sentence on one or more complete lines. " +
        "This rule applies to `README.md` and every other document.",
    "Use a maximum line length of 119 characters.",
    "Use line breaks to improve readability and to satisfy the line length limit.",
    "Write human-understandable, minimal, and necessary tests.",
    "Put input data in the read-only `inputs/` directory. Put output data in the " +
        "read-write `outputs/` directory. Record the tool versions and the random seed of " +
        "each reported result.",
    "Use UTF-8 and LF. End every file with a newline.",
].join("\n");
export const PYTHON_STYLE_RULES = [
    "Use the Google Python Style Guide.",
    "Use 4-space indentation.",
    "Use `snake_case` for a function and a variable.",
    "Use type hints on public functions.",
    "Use a Google-style docstring.",
    "Use `ruff` for formatting and imports.",
    "Use `pytest` with `pytest.approx` for a numeric test.",
    "Use a fixed random seed.",
    "Write all outputs under the `outputs/` directory of the task. Do not write outside it.",
].join("\n");
/** The rule that makes one environment manager and one device set mandatory. */
export const ENVIRONMENT_RULES = [
    "One paper workspace holds one shared runtime, and every code directory of the paper " +
        "workspace uses it. The runtime directory holds `pyproject.toml`, `uv.lock`, the " +
        "shared virtual environment, and the runtime record. Do not create a second virtual " +
        "environment and do not create a `pyproject.toml` in a code directory.",
    "The stage that finishes the paper deletes the shared virtual environment before it " +
        "returns, because one environment of one paper workspace costs about one gigabyte. " +
        "Delete the environment directory only, and keep `pyproject.toml`, `uv.lock`, " +
        "`runtime.json`, and each activation script. Recreate the environment with `uv sync " +
        "--project <runtime directory>` at the start of a stage when it is absent.",
    "Declare every dependency in the shared manifest with `uv add --project " +
        "<runtime directory> <package>`. Read the manifest with `uv sync --project " +
        "<runtime directory>`.",
    "Activate the shared environment with the activation script of the code directory that " +
        "you run: `source activate_runtime_venv.sh` in a POSIX shell, " +
        "`activate_runtime_venv.ps1` in PowerShell, or `activate_runtime_venv.cmd` in the " +
        "command shell. Each script lives in the code directory and names the shared " +
        "environment.",
    "Export the environment variables of the Write boundary section before the first `uv` " +
        "command. `UV_PROJECT_ENVIRONMENT` points at the shared runtime environment, and each " +
        "cache variable points at the shared cache root of the app data.",
    "Use the native package manager of another language. Record the exact command in " +
        "`run_manifest.json`.",
    "Support a CPU-only device. A code stage also supports a CPU and GPU device. Select " +
        "the device from one explicit flag or one environment variable, and fall back to the " +
        "CPU when no GPU is present.",
    "A code stage records the supported devices as `deviceSupport` with the entries `cpu` " +
        "and `cpu+gpu`. A researcher stage runs on a CPU-only device.",
    "Install `uv` from a package index, for example `pip install uv`. Do not install `uv` " +
        "with a shell script that a download pipes into a shell.",
].join("\n");
export const SCALE_RULES = [
    "Write one main entry script in the language of the refactored code.",
    "Accept --minimal-scale, --reduced-scale, and --full-scale in the main entry script. " +
        "Use --minimal-scale by default.",
    "--minimal-scale must finish as fast as possible and within 30 seconds.",
    "--reduced-scale must finish within 120 seconds. No subagent runs it.",
    "--full-scale runs the experiment as the paper specifies, at a similar scale to the " +
        "original paper code. It is a reference, not a strict requirement, and it has no " +
        "time limit. No subagent runs it.",
    "Every subagent runs experiment code at --minimal-scale only, because the reference " +
        "wall clock of a pass is 1080 seconds.",
    "The Runtime subagent runs the original entry script once at --minimal-scale.",
    "The Coder subagent runs the reproduction code and the innovation code twice, and both " +
        "runs use --minimal-scale.",
    "The Coder subagent runs the exploration code once at --minimal-scale.",
    "The minimal scale uses the same code path as the full scale, with fewer steps.",
    "When the language cannot read a command-line flag, keep `main.py` as a thin launcher " +
        "that passes the scale to the language entry point.",
    "Prove that the code runs without an error. Do not report a computational result of " +
        "the paper.",
].join("\n");
/**
 * The programming languages that a Coder subagent supports.
 *
 * This set covers more than 93 percent of the academic papers that publish a
 * code repository.
 */
export const CODER_LANGUAGES: readonly string[] = [
    "Python",
    "C",
    "C++",
    "R",
    "MATLAB",
    "Fortran",
    "TypeScript",
    "JavaScript",
    "SQL",
];
/** The source file extensions that a Coder subagent may write. */
export const CODER_SOURCE_EXTENSIONS: readonly string[] = [
    ".py",
    ".c",
    ".h",
    ".cc",
    ".cpp",
    ".cxx",
    ".hpp",
    ".hh",
    ".r",
    ".m",
    ".f90",
    ".f95",
    ".f03",
    ".f08",
    ".ts",
    ".tsx",
    ".js",
    ".mjs",
    ".cjs",
    ".sql",
];
/**
 * Return true when the file name has an extension that a Coder subagent may write.
 *
 * @param filePath The file path or the file name to test.
 * @returns True when the lower-case extension is in `CODER_SOURCE_EXTENSIONS`.
 */
export function isCoderSourcePath(filePath: string): boolean {
    const lowerCasePath = filePath.toLowerCase();
    return CODER_SOURCE_EXTENSIONS.some((extension) => lowerCasePath.endsWith(extension));
}
/** The language scope of the Coder subagent. */
export const CODER_LANGUAGE_RULES = [
    "Write the refactored code in Python, C, C++, R, MATLAB, Fortran, TypeScript, " +
        "JavaScript, or SQL.",
    "These nine languages cover more than 93 percent of the academic papers that " +
        "publish a code repository.",
    "Read the language of the original repository. Keep that language in the " +
        "refactored code.",
    "Change the language only when the original code cannot run in this environment. " +
        "State the reason in `run_manifest.json`.",
    "Follow the code style section of the selected language. When the code is Python, " +
        "the Python rules in this prompt apply.",
].join("\n");
/** The unified code layout of one Coder stage. */
export const CODER_LAYOUT_RULES = [
    "Use one code layout for every task: " +
        "`<paper_workspace>/{reproduction,exploration,innovation}/code/{source,docs,inputs,outputs}/`.",
    "Put the library and the entry script in `source/`. Put the documentation website in " +
        "`docs/`. Put the input data in `inputs/`. Put the run outputs in `outputs/`.",
    "`outputs/` is a normal read-write directory. A run writes its output there and the " +
        "output stays after the stage ends.",
    "Record the layout as `layout` with the value `source/docs/inputs/outputs` in " +
        "`run_manifest.json`.",
].join("\n");
/** The copy rule of the reproduced code. */
export const CODER_COPY_RULES = [
    "For a reproduction task, copy the debugged code from the original code tree. Keep " +
        "the behavior of that code.",
    "For an exploration or an innovation task, copy the components that you need from the " +
        "reproduction code. Do not modify the reproduction code and do not write inside the " +
        "reproduction code tree.",
    "The plugin compares a fingerprint of the reproduction code before and after each " +
        "later Coder stage. A change fails the stage.",
].join("\n");
/** The module reuse rules of the Coder subagent. */
export const CODER_LIBRARY_RULES = [
    "Maximize the module reusability of the refactored code.",
    "Treat each reusable part as a Plug and Play programming library.",
    "Put the library in `source/<package_name>/`. Put the entry script outside that " +
        "directory.",
    "Give one module one responsibility. Expose one public function or class for one task.",
    "Pass every input as a parameter. Keep a public function pure when the task allows it.",
    "Do not use a global mutable state. Do not use a hard-coded absolute path. Do not run " +
        "a side effect when the module is imported.",
    "Export the public names from one module index file. Use `__init__.py` for Python, " +
        "`index.ts` for TypeScript, `index.js` for JavaScript, `NAMESPACE` for R, and " +
        "`+<package_name>/` for MATLAB.",
    "Declare the dependency of the library in one manifest. Use `pyproject.toml`, " +
        "`package.json`, `DESCRIPTION`, `Project.toml`, `fpm.toml`, or a `Makefile`.",
    "Call the library from the entry script. Do not copy the same logic into the entry " +
        "script.",
    "Write one test for each public function. Put the tests under `source/tests/`.",
    "Add one short usage example under `source/examples/`.",
].join("\n");
/** The documentation website rules of the Coder subagent. */
export const CODER_DOCUMENTATION_RULES = [
    "Write a documentation website for the refactored code.",
    "For a reproduction task, write the website to " +
        "`<paper_workspace>/reproduction/code/docs/` with an `index.html` entry.",
    "For an exploration task, write the website to " +
        "`<paper_workspace>/exploration/code/docs/` with an `index.html` entry.",
    "For an innovation task, write the website to " +
        "`<paper_workspace>/innovation/code/docs/` with an `index.html` entry.",
    "Generate the website with a documentation generator. Do not hand-write the HTML " +
        "unless the generator is absent or it fails on this project. When you hand-write " +
        "a page, state the reason in `run_manifest.json`.",
    "Use `pdoc` or MkDocs with `mkdocstrings` for Python. Use Doxygen for C, C++, " +
        "MATLAB, and Fortran. Use `ford` for a Fortran project with FORD comments. " +
        "Use `pkgdown` for R. Use TypeDoc for TypeScript. Use JSDoc for JavaScript. " +
        "Use SchemaSpy or `tbls` for SQL.",
    "Link every page with the file name that the generator writes. Do not end an internal " +
        "link with a directory name, because a reader who opens the website from the local " +
        "file system sees a directory listing instead of the page. For example, write " +
        "`model.html` or `model/index.html`, not `model/` or `../model/`.",
    "Link the home page as `index.html`. Do not use `.`, `./`, or a link that starts with " +
        "`/` as the target of an internal link.",
    "Set the documentation generator to write a file name in every internal link. For " +
        "MkDocs, set `use_directory_urls: false` in `mkdocs.yml` before the build, so the " +
        "build keeps the file name of each page.",
    "Check every relative link before you return. Run " +
        "`grep -rnE 'href=\"(\\.|[^\"#:]*/)\"' <task>/code/docs` and rewrite each match " +
        "to the file name of its target. The command lists a link that ends with a slash " +
        "and a link that is `.`, `./`, or an absolute path. Apply the same rule to a " +
        "hand-written page.",
    "Write a documentation string for every public function, type, module, and constant. " +
        "The generator reads that documentation string.",
    "Check that `docs/index.html` exists and that the website lists each public module.",
    "Record the generator name, the generator command, and the `index.html` path in " +
        "`run_manifest.json`.",
].join("\n");
/** The exploration loop rules of the Researcher and the Coder. */
export const EXPLORATION_RULES = [
    "The Researcher writes the exploration analysis as the last part of its " +
        "`reproduction_report` stage. There is no separate exploration report stage.",
    "The Researcher selects one direction and writes `decision.json` in " +
        "`<paper_workspace>/exploration/directions/`.",
    "The decision file has schemaVersion 1, round, exploreMore, selectedDirection, and " +
        "reason. A first Researcher pass writes round 0. Each later pass writes the round " +
        "number of the exploration code that it analyzed.",
    "The Researcher delegates the coding to the Coder. It writes one instruction file for " +
        "each round in `<paper_workspace>/exploration/instructions/` and never writes code " +
        "itself.",
    "An instruction file names the selected direction, the question of the round, the input " +
        "data, the expected output, and the run command. Use one file for one round.",
    "The plugin runs the Coder `exploration_code` stage after the Researcher asks for a " +
        "round, and then runs the Researcher stage again to analyze that round.",
    "The plugin runs at most three exploration rounds. It runs no round when `exploreMore` " +
        "is false.",
    "The direction that the Researcher selects is the direction of the exploration code and " +
        "of the innovation code.",
    "The Researcher writes `directions.md` in the directions directory when `exploreMore` is " +
        "true. The file lists the next round of directions.",
    "An exploration round runs at --minimal-scale only.",
].join("\n");
export const EVALUATION_RECORD_RULES = [
    "Evaluate the five tasks of the course project.",
    "Task 1 owns runtime_setup. Task 2 owns reproduction_code. Task 3 owns " +
        "reproduction_report and exploration_code. Task 4 owns innovation_code. Task 5 owns " +
        "innovation_report.",
    "evals.json has schemaVersion 3, sessionId, scope, tasks, and totals.",
    "Read sessionId from the session state file. Write one sentence in scope.",
    "Write exactly one task record for each of the five tasks. Do not write two records " +
        "for one task.",
    "Each task record has task, stage, product, qualityScore, quality, " +
        "criticalEvaluation, humanHours, humanHoursReason, and evidence.",
    "The field stage names the stage that the record judges, or the last stage of the " +
        "task when the task owns several stages.",
    "The field product names the final product that you judged.",
    "The field quality holds one score for each of these five aspects: completion, " +
        "correctness, depth, presentation, and reproducibility.",
    "The aspect completion scores that every artifact and every behavior of the task " +
        "exists and works end to end.",
    "The aspect correctness scores that the cited evidence supports each claim. A test, a " +
        "parity check, or a recorded output backs each number.",
    "The aspect depth scores that the deliverable analyzes the method and the evidence. It " +
        "names the gap, the limit, and the reason, not only the outcome.",
    "The aspect presentation scores that the report, the documentation website, and the " +
        "figure are complete, readable, and consistent with the evidence.",
    "The aspect reproducibility scores that the commands, the seed, the versions, and the " +
        "input data repeat each recorded run without a hidden step.",
    "Score each aspect from 0 to 5 with one decimal place at most. Score each aspect on " +
        "its own evidence. Do not copy one score into five aspects.",
    "The score 5 of an aspect needs a cited proof. The score 0 of an aspect names a " +
        "missing deliverable.",
    "The field qualityScore is the overall score from 0 to 5 with one decimal place at " +
        "most. It must stay within 1.0 of the mean of the five aspect scores.",
    "The field criticalEvaluation is a concise critical judgment. Name the measured fact " +
        "and the gap. Do not praise.",
    "The field humanHours is the number of hours that a human needs to produce the same " +
        "product from scratch. It is a number from 0 to 1000 with one decimal place at most.",
    "The field humanHoursReason is one sentence. It names the work that dominates the " +
        "estimate. Give your highest possible underestimation.",
    "Each task record has at least one evidence reference. A reference has a file and may " +
        "add a line and a pointer.",
    "The file must exist under the paper workspace or the app data. Do not cite a file " +
        "that you did not read.",
    "totals has humanHours and humanHoursMethod. humanHours is the sum of the five task " +
        "estimates. humanHoursMethod is one sentence that names the estimation method.",
    "Write no metrics object. The plugin measures the maturity of the prompt and the " +
        "configuration of each subagent from its own files. A model never scores the " +
        "foundation model, so the record holds no completion rate, no intervention " +
        "burden, and no delegation cost.",
    "Write evals.md with one section for each task. Name the task, the stage, the quality " +
        "score as N/5, the five aspect scores, and the human hours. Keep the JSON record " +
        "and the Markdown record the same.",
    "The plugin reduces your aspect scores to one scalar loss. It reads the score weights " +
        "from the field weights of your own config.json in configs_rw. For one task it " +
        "computes score = (1 - weights.weakest) * sum(weights.aspect * aspect) + " +
        "weights.weakest * min(aspects), and the task loss 1 - score / 5. The loss is the " +
        "mean task loss over the five tasks. An unscored task counts as 1.0. The weakest " +
        "aspect lowers the loss the most, so one weak aspect is not hidden by four strong " +
        "aspects. Do not write loss.json. The plugin writes it.",
].join("\n");
/** The format rules of a standalone HTML report page. */
export const REPORT_PAGE_RULES = [
    `Write one standalone page: \`${REPORT_HTML_FILE_NAME}\`. The page needs no network ` +
        "access and no second file.",
    `Put every figure and every animation in \`${ASSETS_DIRECTORY_NAME}/\`.`,
    `A figure is a PNG or a JPEG image at or below ${ASSET_IMAGE_MAX_WIDTH} by ` +
        `${ASSET_IMAGE_MAX_HEIGHT} pixels.`,
    `An animation is an animated GIF at or below ${ASSET_ANIMATION_MAX_WIDTH} by ` +
        `${ASSET_ANIMATION_MAX_HEIGHT} pixels, at or below ${ASSET_ANIMATION_MAX_SECONDS} ` +
        `seconds, and at or below ${ASSET_ANIMATION_MAX_FPS} frames per second.`,
    "Python with matplotlib writes both formats. Manim is one option for a generated " +
        "animation, and a stage does not need it.",
    `Give each asset file one title. Write \`${ASSETS_DIRECTORY_NAME}/${ASSET_INDEX_FILE_NAME}\` ` +
        "with one item for each asset file. An item has file, title, and frontpage.",
    "Mark one item with `frontpage: true`. The front page of the report shows that asset " +
        "and its title.",
    "The page text must contain the title and the file name of every asset that you embed. " +
        "An asset without a title in the page fails the stage.",
    "Embed each asset as one base64 data URI in an `img` element. A relative path fails, " +
        "because the page carries its own assets.",
    `Set the natural language text to \`font-family: ${REPORT_BODY_FONT}, serif\`.`,
    `Set a code block to \`font-family: "${REPORT_CODE_FONT}", monospace\`.`,
    `Set mathematics to \`font-family: ${REPORT_MATH_FONT}, serif\`.`,
    "Render every formula with KaTeX. Inline the KaTeX style text and the KaTeX code text, " +
        "because a `link` element and a `script` element with a source fail the stage.",
    "Write a text column near 46 em with a line height near 1.5. Use numbered sections and " +
        "one numbered caption per asset.",
    "Use IEEE numbered citations in square brackets, for example [1].",
    "The report must include a limitations section and a future work section.",
].join("\n");
/** The content rules that separate the report from the paper result. */
export const REPORT_CONTENT_RULES = [
    "Do not state a computational result of the paper as reproduced.",
    "You may cite a computational result of the paper directly, with the citation of the " +
        "paper.",
    "State what the recorded run supports. A minimal-scale run supports run-ability, not a " +
        "numerical result.",
    "The reproduction report ends with the exploration analysis. Put the analysis and the " +
        "selected direction under a heading that contains the words `exploration direction`, " +
        "after the last section of the report.",
    "A later Researcher pass updates that final section with the result of the round that it " +
        "analyzed. Keep one selected direction in the report.",
    "The innovation report must clearly distinguish the explored innovation direction from " +
        "the directions of the original paper. Write the words `innovation direction` and " +
        "`original paper` in that section of the page.",
].join("\n");
/** The rules of the research tree visualization in each report page. */
export const RESEARCH_TREE_RULES = [
    "Put one research tree visualization in each report page: one in the reproduction " +
        "report and one in the innovation report. The tree is part of the report page. " +
        "Do not write a second page for it.",
    "The tree has one root and at most 40 nodes. A node has at most 3 children. The root " +
        "has depth 0, and the deepest node has depth 3. Do not fill the tree to its limit.",
    "A node has `id`, `title`, `verdict`, `rationale`, `evidence`, and `children`. " +
        "`verdict` is `keep` or `prune`. An evidence item has `source` and `finding`.",
    "A retained node also has `hypothesis` and `experiment`. `experiment` has `change`, " +
        "`control`, `measure`, and `successCriterion`.",
    "A pruned node has no children. Keep the reason for every pruned branch, because a " +
        "pruned branch is a recorded result.",
    "Separate a measured fact, a cited paper claim, and an untested hypothesis. Cite an " +
        "actual artifact path or a verified paper URL. Do not invent a citation.",
    "Order the siblings by the intended research sequence. The priority order is the " +
        "preorder walk of the retained nodes. The first retained non-root node is the " +
        "selected direction.",
    "The reproduction tree records the recorded runs and the candidate directions. The " +
        "innovation tree records the innovation attempt and the next directions, and it " +
        "separates the innovation direction from the original paper directions.",
    "Render the tree as one inline interactive diagram: an SVG tree or a nested list with " +
        "one button for each node. A selected node shows its title, verdict, rationale, " +
        "evidence, hypothesis, and experiment in one detail panel.",
    "Add a control that shows or hides the pruned nodes, a previous button and a next " +
        "button that walk the retained nodes in priority order, and a parent path that " +
        "returns to an ancestor.",
    "Put the tree data in one inline script element with the type `application/json`. Put " +
        "the drawing code in one inline script element and the style in one inline style " +
        "element. Do not load a script, a style sheet, a font, or an image from a network " +
        "address or a second file.",
    "Keep the tree readable without JavaScript: write the nodes as a nested list with the " +
        "same text, and open one detail view with a `details` element.",
    "In the reproduction report, place the tree after the limitations and future work " +
        "sections and before the final exploration direction section, so that the final " +
        "heading still ends the page. In the innovation report, place the tree after the " +
        "limitations section.",
    "The tree is not one of the required assets. Do not count it as an asset file, and do " +
        "not remove a figure or an animation because the page holds a tree.",
    "Name the tree in the report text and cite the artifact that supplies each evidence " +
        "item. A tree without evidence, or a tree over the node, child, or depth limit, is " +
        "a defect.",
].join("\n");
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
export const WRITE_BOUNDARY_RULES = [
    "App data is the app data directory of this plugin. The default is " +
        "`~/.dsh-aiaa5032-paperloop`. The current workspace is the workspace of the session " +
        "that invokes the plugin. The paper workspace is the subdirectory of the current " +
        "workspace for one paper pass, and its base name is " +
        "`<timestamp>_<paper_stem>_<rerun_count>`. The stage prompt names all three paths.",
    "Keep each file write inside these three roots: the app data directory, the current " +
        "workspace, and the paper workspace of the pass. This rule also covers a file " +
        "that a command writes, for example a build output, a cache, a log, or a downloaded " +
        "archive.",
    "These three roots are a best-effort boundary. The plugin does not block a write outside " +
        "them, because an unusual task can need one. Treat such a write as a last resort, and " +
        "use one only when the work cannot succeed inside the roots.",
    "The session temporary root is the one accepted exception. The stage prompt names its " +
        "path. A virtual environment and a tool cache belong in that root, because the plugin " +
        "creates the root and deletes it after the stage sequence of the pass.",
    "Do not write in the user home directory, in `AppData`, in a program directory, or in " +
        "the checkout of the plugin. Do not point `UV_PROJECT_ENVIRONMENT`, `UV_CACHE_DIR`, " +
        "`PIP_CACHE_DIR`, `VIRTUAL_ENV`, or another environment variable at a path outside " +
        "the three roots and the session temporary root.",
    "When a tool needs a path outside the roots and no option keeps it inside, make the " +
        "smallest change that works. Name the path, the reason, and the result in the stage " +
        "notes and in the return value, so the plugin records the exception.",
    "A long paper workspace path is not a reason to move the environment. Report the length " +
        "of the shared environment path in the stage notes so the plugin can record the " +
        "condition, and continue in the shared runtime directory.",
    "The plugin deletes the session temporary root and each leftover temporary path when the " +
        "stage sequence of a pass ends. The plugin keeps the shared runtime directory and the " +
        "shared cache root, because a stage subagent writes the manifest and the runtime " +
        "record, and the next stage downloads from the cache. A leftover still fails the " +
        "validation, so delete your temporary paths before you return.",
].join("\n");
export const TEMPORARY_FILE_RULES = [
    "Write a temporary file only under a directory whose basename starts with a dot. " +
        "The target path must match `**/.*/`. Use an existing dot directory or create one, " +
        "for example `<workspace>/.tmp/`.",
    "Do not write a temporary file at the workspace root or in an input or output " +
        "directory.",
    "Do not create a virtual environment inside a code directory. The shared runtime " +
        "environment holds every environment, and `UV_PROJECT_ENVIRONMENT` names it. The " +
        "`runtime/.venv/` directory of the paper workspace belongs to the pass, so do not " +
        "delete it during a stage and do not create a second one.",
    "The shared virtual environment is not a leftover of a stage, because a later stage " +
        "runs its code in it. The stage that finishes the paper deletes it and keeps " +
        "`runtime/pyproject.toml`, `runtime/uv.lock`, and `runtime/runtime.json`. Run " +
        "`uv sync --project <runtime directory>` at the start of a stage when the environment " +
        "is absent.",
    "Before you return, delete every temporary file and every temporary directory that " +
        "you created. This cleanup includes each `venv/` directory and each `**/.venv/` " +
        "directory outside `runtime/`.",
    "Delete every `__pycache__/`, `node_modules/`, `target/`, `.pytest_cache/`, " +
        "`.mypy_cache/`, `.ruff_cache/`, and `.ipynb_checkpoints/` directory that you " +
        "created. A runtime creates these names without a dot, so the dot rule does not " +
        "cover them, and the cleanup rule still applies.",
    "Delete every `*.pyc`, `*.pyo`, `*.tmp`, `.DS_Store`, `Thumbs.db`, and `Rplots.pdf` " +
        "file that you created.",
    "Delete one explicit path per command, because the host command policy reads each " +
        "command. Use `rm PATH` for a file and `rm -r PATH` for a directory. Give a path " +
        "that starts with the name of the task directory, for example " +
        "`rm -r reproduction/code/source/__pycache__`.",
    "Do not delete a target that is `.`, a glob, a variable, a home directory, a root " +
        "directory, or a path outside the paper workspace.",
    "Keep the required artifacts. A required artifact is not a temporary file.",
    "A temporary file is a scratch copy, a log, a cache, a downloaded archive, a virtual " +
        "environment, or an intermediate data file. It is not a stage deliverable.",
    "The plugin scans the paper workspace after each stage. A leftover path fails the " +
        "validation, so the plugin sends one repair message. Delete the leftovers before you " +
        "return.",
    "Run `uv sync --project <runtime directory>` at the start of a stage when the shared " +
        "environment is absent or a dependency is missing. The lock file and the shared cache " +
        "root make the recreation fast.",
].join("\n");
/** The rule that keeps a stage away from a command that the host policy blocks. */
export const HOST_COMMAND_RULES = [
    "A host command policy checks every command before the command runs. The policy " +
        "blocks a destructive command and a read of a secret file. A blocked command does " +
        "not run.",
    "Delete one explicit path per command. Use `rm PATH` for a file and `rm -r PATH` for " +
        "a directory. Give a path inside the paper workspace.",
    "Do not delete `.`, a home directory, a root directory, or a path outside the paper " +
        "workspace. Do not delete a target that contains a glob or a variable.",
    "Do not use `find -delete`, `find -exec rm`, `git clean -f`, `git reset --hard`, " +
        "`git checkout --`, `git restore`, `git stash drop`, `git push --force`, " +
        "`git tag -d`, or `git branch -D`.",
    "Do not read `.env`, an SSH key, a cloud credential file, or a configuration file of " +
        "a coding CLI. Read a path inside the paper workspace instead.",
    "Do not install a tool with a script that a command downloads and pipes into a shell. " +
        "Install the tool from a package index.",
    "Do not run a command through `os.system` inside `python -c`. Run the command " +
        "directly.",
    "Run every command in the paper workspace directory. Do not select another working " +
        "directory.",
    "Write a long command into a script file and run the script file. The host policy " +
        "reads one short command.",
    "When the host policy blocks a command, do not retry the command and do not try a " +
        "variant of it. Report the blocked command in the stage result and continue with " +
        "the other work.",
].join("\n");
export const INTEGRITY_RULES = [
    "Do not edit configs_ro/v<N>/rsi.json.",
    "Do not change the minimal-scale limit, the reduced-scale limit, the exploration round " +
        "limit, the stage time limit, the evaluation targets, or the integrity rules.",
    "Do not modify the reproduction code in a later task. Copy the components that you need.",
    "Do not claim a computational result that the recorded output does not support.",
    "Do not write a synthetic output to replace a failed run.",
    "If a required input is absent, report BLOCKED and name the one input that a human must supply.",
].join("\n");
export const OUTPUT_CONTRACT = [
    "End your final message with one fenced JSON object. Use this shape:",
    "```json",
    "{",
    '  "status": "OK | RETRY | BLOCKED",',
    '  "summary": "one sentence that states what you did and what you observed",',
    '  "artifacts": ["absolute or workspace-relative path"],',
    '  "notes": ["one short fact that the next stage must know"],',
    '  "setup_seconds": 0,',
    '  "retry_reason": "empty when status is OK; otherwise the exact obstacle"',
    "}",
    "```",
    "Set `setup_seconds` to the whole number of seconds that you spent on a dependency " +
        "download or an install. The plugin does not charge that time to the stage time limit. " +
        "Report 0 when you installed nothing.",
    "Use RETRY when a bounded repair can fix the stage. Use BLOCKED only when a " +
        "human must supply an input or a permission.",
].join("\n");
export const LOSS_RULES = [
    "You are the loss function of the training loop.",
    "Read the five tasks of this session. Score the quality of each task product on five " +
        "aspects from 0 to 5: completion, correctness, depth, presentation, and " +
        "reproducibility.",
    "Your aspect scores are evidence for the human reader. The plugin does not use them as " +
        "the loss, because a scale of whole numbers cannot show a small change.",
    "The loss has three continuous levels. Level 3 measures one aspect of one subagent from " +
        "a file of the session, as a fraction of a target. Level 2 is the weighted mean of " +
        "the level-3 losses of one subagent. Level 1 is the weighted mean of the five level-2 " +
        "losses, and it is the loss of the whole system.",
    "A level-3 measurement moves with one byte, one line, or one file. A count of files, a " +
        "share of files, and a size in bytes are continuous. A whole-number score and a " +
        "true-or-false switch are not continuous.",
    "Score the task completion and the deliverable quality. A finished artifact with weak " +
        "analysis scores low on depth. An unverified number scores low on correctness.",
    "gradient.json is the gradient of this loss with respect to configs_rw. " +
        "It names the parameter that raised the loss and the change that lowers it.",
    "A gradient entry names one subagent, one field of its config.json or prompt.md, " +
        "the observed failure, and the replacement text. Keep the replacement minimal.",
    "Do not write loss.json, CHECKPOINT.json, or a new configs_rw version. " +
        "The plugin writes the loss. The Evolver writes the next version.",
].join("\n");
export const FEEDBACK_RULES = [
    "A human sent feedback for this session. The feedback is additional supervised signal. " +
        "It is not an optional comment.",
    "Read every record in feedback.json. The text is authoritative. The human is the user.",
    "When the evidence supports the feedback, lower the quality score of the accused task and " +
        "name the record in the criticalEvaluation field. When the evidence contradicts it, " +
        "keep the score and state the contradiction. Do not raise a score because a human asked.",
    "Write one entry in the feedback array of gradient.json for each record. The shape is " +
        '{"feedback_id": "<id>", "change": "<the parameter change that answers it>"}. ' +
        "Every identifier must appear. The plugin rejects the stage when one is absent.",
    "The feedback array is additive. Keep every earlier proposed change that the evidence " +
        "still supports.",
].join("\n");
export const CORE_PROMPT = [
    "## PaperLoop (dsh-aiaa5032-paperloop)",
    "",
    "PaperLoop is a training loop for an agentic system. The app data maps onto a " +
        "PyTorch training loop:",
    "",
    "- `configs_rw/v<N>/` holds the parameters. One version is one checkpoint.",
    "- A paper PDF is one data item. Each split has its own papers.",
    "- The evaluator is the loss function. It writes `evals.json`. The plugin reduces it " +
        "to one scalar loss in `loss.json`.",
    "- The evolver is the gradient. It writes `gradient.json`. A backward pass turns that " +
        "gradient into the next parameters version.",
    "- Human feedback is extra supervision on one pending session. It changes the loss and " +
        "the gradient. It changes no parameter and no applied version.",
    "- `evals/{pending,applied,validated,tested}/` holds the loss of the train, applied, " +
        "validation, and test splits.",
    "- `evolutions/{pending,applied}/` holds the gradient before and after a backward pass.",
    "",
    "Use these commands:",
    "- `/paperloop_forward <pdf> [<pdf> ...]`: run stages 1 to 7, write the loss to " +
        "`evals/pending/<session>/`, and publish the gradient to `evolutions/pending/<session>/`.",
    "- `/paperloop_backward [<index|session_id> ...]`: run stage 8 on the named sessions, " +
        "write the next parameters version, and move the record to `applied/`.",
    "- `/paperloop_validate <pdf> [<pdf> ...]`: run stages 1 to 7, write the loss to " +
        "`evals/validated/<session>/`, and publish no gradient. The plugin then keeps or " +
        "rolls back `configs_rw` from the validation loss history. A rollback needs a loss " +
        "that grows worse for the configured number of consecutive passes, three by default.",
    "- `/paperloop_test <pdf> [<pdf> ...]`: run stages 1 to 7, write the loss to " +
        "`evals/tested/<session>/`, and report whether the test loss improved.",
    "- `/paperloop_feedback --session=<index|session_id> --feedback=<text> [...]`: append " +
        "human feedback to `evals/pending/<session>/feedback.json`, re-run the evaluator, " +
        "and rewrite `evolutions/pending/<session>/plan.json`. The pass changes no parameter.",
    "- `/paperloop_help [--topics <topics>]`: print the command list and the live state of " +
        "this machine. The optional topic list asks a subagent for a detailed page.",
    "- `/paperloop_clear_appdata [--yes]`: delete the app data and restore the packaged " +
        "seed. No option prints what a reset would delete and changes nothing.",
    "- `/paperloop_import_appdata <zip|directory>`: check whether the source is valid and " +
        "compatible PaperLoop app data, and then apply it to the app-data directory. An " +
        "invalid or incompatible source changes no file.",
    "- `/paperloop_export_appdata`: package the app-data directory into " +
        "`<workspace>/<timestamp>_paperloop-app-data.zip`. The archive leaves out the shared " +
        "download cache, and it holds the rest of the tree.",
    "- `/paperloop` alone prints the syntax. A pass without a paper file asks for the " +
        "files and changes nothing.",
    "",
    "Chat interface:",
    "- A `/paperloop...` line runs as a slash command. The host shows the result as one " +
        "command row in the transcript.",
    "- Use the matching tool when a command line arrives as ordinary chat text, and when the " +
        "host does not accept the slash command. The commands are `paperloop_forward`, " +
        "`paperloop_validate`, `paperloop_test`, `paperloop_backward`, `paperloop_feedback`, " +
        "`paperloop_help`, `paperloop_clear_appdata`, `paperloop_import_appdata`, and " +
        "`paperloop_export_appdata`. The tools `paperloop_status`, `paperloop_audit`, and " +
        "`paperloop_config` have no command.",
    "- Remove one leading `@` from a path. The composer writes a file reference as `@<path>`, " +
        "and the path contains no marker.",
    "- Report the result of the action. Do not ask the human to retype the command.",
    "",
    "The app data is the app data directory of this plugin. The default is " +
        "`~/.dsh-aiaa5032-paperloop`.",
    "One app-data ZIP file or directory holds the parameters, the two ledgers, the session " +
        "records, and the read-only configuration of one machine. `/paperloop_export_appdata` " +
        "writes such a file, and `/paperloop_import_appdata` applies one.",
    "The current workspace is the workspace of the session that invokes the plugin.",
    "The paper workspace is the subdirectory of the current workspace for one paper pass. " +
        "Its base name is `<timestamp>_<paper_stem>_<rerun_count>`, and that base name is " +
        "also the session identifier. A session index is the 1-based position of the session " +
        "in creation order. The current workspace holds one paper workspace for each pass " +
        "and no other plugin directory.",
    "",
    "Workspace layout:",
    "- `original/{code,paper}/` holds the original code and the paper PDF.",
    "- `<task>/code/{source,docs,inputs,outputs}/` holds one code task. The task directory " +
        "is `reproduction`, `exploration`, or `innovation`.",
    "- `reproduction/report/` and `innovation/report/` hold `report.html` and `assets/` with " +
        "`assets/assets.json`.",
    "- `exploration/directions/` holds `decision.json` and `directions.md`. " +
        "`exploration/instructions/` holds the code instructions that the Researcher writes " +
        "for the Coder.",
    "",
    "Scale policy:",
    "- Each main script accepts `--minimal-scale`, `--reduced-scale`, and `--full-scale`. " +
        "It uses `--minimal-scale` by default.",
    "- The Runtime subagent runs only a minimal-scale run that finishes as fast as possible.",
    "- The Coder subagent runs the reproduction code and the innovation code twice. Both " +
        "runs use the minimal scale. It runs the exploration code once at the minimal scale.",
    "- The reduced scale finishes within 120 seconds. The full scale is a reference to the " +
        "paper scale, not a strict requirement, and it has no time limit.",
    "- The eight stage reference limits sum to 1560 seconds, and the exploration rounds draw " +
        "from a shared budget of 240 seconds. The reference wall clock of a forward, " +
        "validation, or test pass is 1080 seconds, and the reference wall clock of a backward " +
        "pass is 180 seconds.",
    "- Each stage has one reference time limit, and the stage prompt states the value.",
    "- No limit stops a stage. A stage may finish after its reference limit, and the plugin " +
        "keeps that result and records one time limit event in the self-evaluation.",
    "- A human interrupts a subagent that runs for too long. The plugin records one human " +
        "intervention, and /paperloop_resume continues the stage.",
    "- A human sets each stage time limit on the plugin settings page. A field value of 0 " +
        "keeps the value of the read-only configuration.",
    "- The plugin runs at most three exploration rounds. A round runs the Coder exploration " +
        "stage and then the Researcher stage again. The rounds draw from one shared budget.",
    "",
    "Coder deliverables:",
    "- The Coder writes code in Python, C, C++, R, MATLAB, Fortran, TypeScript, " +
        "JavaScript, or SQL. The set covers more than 93 percent of the academic papers " +
        "that publish a code repository.",
    "- A Coder stage writes a reusable library under its `code/source/` directory and a " +
        "generated documentation website under its `code/docs/` directory.",
    "- The documentation websites are `reproduction/code/docs/index.html`, " +
        "`exploration/code/docs/index.html`, and `innovation/code/docs/index.html`.",
    "- The Coder uses `uv` for Python and supports a CPU-only device and a CPU and GPU " +
        "device.",
    "",
    "Stage policy:",
    "- A stage returns OK, RETRY, or BLOCKED. The plugin retries a RETRY stage at most " +
        "two times. A BLOCKED stage stops the session and records one human intervention.",
    "- Self-evaluation and self-evolution are controlled by `configs_ro/v<N>/rsi.json`. " +
        "Self-evolution requires self-evaluation.",
    "- A validation pass and a test pass run stages 1 to 7 and stop before stage 8. " +
        "They write no gradient and no parameters version.",
    "- The Evolver writes the next configuration version. It must not change the " +
        "scale limits, the exploration round limit, the stage time limits, the evaluation " +
        "targets, or the integrity rules.",
    "",
    "Integrity:",
    "- Never edit `configs_ro/v<N>/rsi.json` to make a metric pass.",
    "- Never report a result that the output files do not support.",
    "- The evaluator writes `evals.json`. The plugin writes `loss.json` and " +
        "`CHECKPOINT.json`. Do not write either one.",
    "- If a required input is absent, ask for that one input. Do not invent a credential, " +
        "a dataset, or a result.",
    "",
    "Natural language: write every file under the paper workspace in the language " +
        "specification of the pass. The default specification is ASD-STE100 non-strict mode " +
        "with academic US English fallback. The optional `--language` argument replaces the " +
        "default specification. Write every file under the app data in ASD-STE100 non-strict " +
        "mode with academic US English fallback, without exception. Use short active " +
        "sentences and one term for one concept.",
    "",
    "If you are a child subagent that is executing one PaperLoop stage, this section is " +
        "background only. Follow your stage prompt.",
].join("\n");
