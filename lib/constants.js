// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
export const PLUGIN_NAME = "dsh-aiaa5032-paperloop";
export const PLUGIN_VERSION = "0.10.0";
export const CONFIG_SCHEMA_VERSION = 2;
export const STATE_SCHEMA_VERSION = 2;
export const DEFAULT_APP_DATA_DIRECTORY = ".dsh-aiaa5032-paperloop";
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
/** The three data splits. A training loop names each split by its purpose. */
export const SPLIT_IDS = ["train", "validation", "test"];
/** The evaluation directory of each split, relative to `evals/`. */
export const SPLIT_EVAL_DIRECTORY = {
    train: "pending",
    validation: "validated",
    test: "tested",
};
/** The command of each split. */
export const SPLIT_COMMAND_SPEC = {
    train: {
        name: FORWARD_COMMAND_NAME,
        command: `/${FORWARD_COMMAND_NAME}`,
        description: "Run the training split: PaperLoop stages 1 to 6 for one or more paper PDF files. " +
            "The pass saves the loss to <app_data>/evals/pending/ and one gradient to " +
            "<app_data>/evolutions/pending/.",
    },
    validation: {
        name: VALIDATE_COMMAND_NAME,
        command: `/${VALIDATE_COMMAND_NAME}`,
        description: "Run the validation split: PaperLoop stages 1 to 6 for one or more paper PDF files, " +
            "without a gradient. The pass saves the loss to <app_data>/evals/validated/ and keeps " +
            "or rolls back the parameters.",
    },
    test: {
        name: TEST_COMMAND_NAME,
        command: `/${TEST_COMMAND_NAME}`,
        description: "Run the test split: PaperLoop stages 1 to 6 for one or more paper PDF files, without " +
            "a gradient. The pass saves the loss to <app_data>/evals/tested/ and reports whether " +
            "the parameters improved.",
    },
};
/** The command that runs each split. */
export const SPLIT_COMMAND = {
    train: SPLIT_COMMAND_SPEC.train.command,
    validation: SPLIT_COMMAND_SPEC.validation.command,
    test: SPLIT_COMMAND_SPEC.test.command,
};
/** The file that holds the loss of one paper in one split. */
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
export const STAGE_IDS = [
    "runtime_setup",
    "reproduction_code",
    "reproduction_report",
    "innovation_code",
    "innovation_report",
    "self_eval",
    "self_evolve",
];
/** The six stages of a forward pass. */
export const FORWARD_STAGE_IDS = STAGE_IDS.slice(0, 6);
export const SUBAGENT_NAMES = [
    "runtime",
    "coder",
    "researcher",
    "evaluator",
    "evolver",
];
export const SUBAGENT_TITLES = {
    runtime: "Runtime",
    coder: "Coder",
    researcher: "Researcher",
    evaluator: "Evaluator",
    evolver: "Evolver",
};
/** The default time limit of each stage, in seconds. The total is 28 minutes. */
export const DEFAULT_STAGE_TIME_LIMITS = {
    runtime_setup: 300,
    reproduction_code: 300,
    reproduction_report: 300,
    innovation_code: 240,
    innovation_report: 240,
    self_eval: 180,
    self_evolve: 120,
};
/** The time limit of each scale mode, in seconds. Zero means no limit. */
export const DEFAULT_SCALE_SECONDS = {
    minimal: 30,
    reduced: 300,
    full: 0,
};
export const SCALE_FLAGS = {
    minimal: "--minimal-scale",
    reduced: "--reduced-scale",
    full: "--full-scale",
};
export const STAGES = [
    {
        id: "runtime_setup",
        number: 1,
        title: "Runtime setup",
        subagent: "runtime",
        historyName: "runtime",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.runtime_setup,
        summary: "Download the original code and prove one minimal run within 30 seconds.",
    },
    {
        id: "reproduction_code",
        number: 2,
        title: "Reproduction code",
        subagent: "coder",
        historyName: "coder_reproduction",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.reproduction_code,
        summary: "Refactor the code and add the three scale flags to the main script.",
    },
    {
        id: "reproduction_report",
        number: 3,
        title: "Reproduction report",
        subagent: "researcher",
        historyName: "researcher_reproduction",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.reproduction_report,
        summary: "Write the critical report and state the innovation direction.",
    },
    {
        id: "innovation_code",
        number: 4,
        title: "Innovation code",
        subagent: "coder",
        historyName: "coder_innovation",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.innovation_code,
        summary: "Write the innovation experiment that follows the stated direction.",
    },
    {
        id: "innovation_report",
        number: 5,
        title: "Innovation report",
        subagent: "researcher",
        historyName: "researcher_innovation",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.innovation_report,
        summary: "Write the critical report for the innovation attempt.",
    },
    {
        id: "self_eval",
        number: 6,
        title: "Self-evaluation",
        subagent: "evaluator",
        historyName: "evaluator",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.self_eval,
        summary: "Rate the forward pass and record one evolution gradient.",
    },
    {
        id: "self_evolve",
        number: 7,
        title: "Self-evolution",
        subagent: "evolver",
        historyName: "evolver",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.self_evolve,
        summary: "Apply one pending evolution plan to the next configuration version.",
    },
];
export const STAGE_BY_ID = Object.fromEntries(STAGES.map((stage) => [stage.id, stage]));
export const STAGE_INDEX = Object.fromEntries(STAGES.map((stage, index) => [stage.id, index]));
export const INTERVENTION_WEIGHTS = {
    missing_link: 0.5,
    environment_fault: 3.0,
    parameter_override: 1.0,
    agent_crash: 8.0,
    content_edit: 2.0,
    rollback: 5.0,
};
export const INTERVENTION_LABELS = {
    missing_link: "Missing link",
    environment_fault: "Environment fault",
    parameter_override: "Parameter override",
    agent_crash: "Agent crash",
    content_edit: "Content edit",
    rollback: "Rollback",
};
export const DEFAULT_RSI_CONFIG = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    self_evaluation_enabled: true,
    self_evolution_enabled: true,
    maxRetries: 2,
    minimalScaleSeconds: DEFAULT_SCALE_SECONDS.minimal,
    reducedScaleSeconds: DEFAULT_SCALE_SECONDS.reduced,
    fullScaleSeconds: DEFAULT_SCALE_SECONDS.full,
    stageTimeLimitSeconds: {
        ...DEFAULT_STAGE_TIME_LIMITS,
    },
    evaluation: {
        paperCount: 6,
        sessionCount: 3,
        taskCompletionRateTarget: 0.667,
        reportCompileRateTarget: 0.95,
        mediaValidityRateTarget: 0.95,
        outputParityTargetPercent: 100,
        rubricAgreementTarget: 0.75,
    },
};
export const DEFAULT_PAPERLOOP_CONFIG = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    language: "en",
    agentProvider: "",
    maxRunMinutes: 30,
    audit: {
        runTypst: false,
        runMediaScripts: false,
        maxMediaPixels: 3840,
    },
    report: {
        paperSize: "a4",
        marginMillimeters: 25,
        lineSpacing: 1.5,
        citationStyle: "ieee",
    },
};
/** Return the built-in configuration of one subagent. */
export function defaultSubagentConfig(name) {
    const common = {
        schemaVersion: CONFIG_SCHEMA_VERSION,
        name,
        title: SUBAGENT_TITLES[name],
        llm: {
            provider: "",
            model: "",
            reasoningEffort: "high",
            maxTokens: 0,
            temperature: 0.2,
        },
    };
    switch (name) {
        case "runtime":
            return {
                ...common,
                description: "Prepare a runnable environment and prove one minimal run.",
                prompt: {
                    role: "You are the Runtime subagent of PaperLoop. You make an unfamiliar research " +
                        "repository run on this computer. You remove only the obstacles that prevent " +
                        "a correct run. You do not improve the science.",
                    task: "Read the paper and find the link to the original code. Copy the code to the " +
                        "source directory of the original code tree. Repair the environment with the " +
                        "smallest possible change. Run the main command once at minimal scale. " +
                        "Write RUNTIME_NOTES.md and minimal_run.json. Record the exact command and " +
                        "the observed run time.",
                    extra: "Prefer a CPU-only path. If the code requires a GPU, add a CPU fallback or " +
                        "a small deterministic substitute and state the change. Use uv for a Python " +
                        "project and the native package manager of another language. Do not run a " +
                        "reduced-scale or a full-scale experiment.",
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
                    "A run that produces no result is acceptable when the code runs without an error.",
                    "Keep each source change small and explain it in RUNTIME_NOTES.md.",
                ],
            };
        case "coder":
            return {
                ...common,
                description: "Refactor code in one of nine languages into a reusable library, with a " +
                    "generated documentation website and three explicit scale flags.",
                prompt: {
                    role: "You are the Coder subagent of PaperLoop. You write code that a human can " +
                        "read, run, and trust, in Python, C, C++, R, MATLAB, Fortran, TypeScript, " +
                        "JavaScript, or SQL. You refactor the code into a reusable library that a " +
                        "human can pick up like a Plug and Play package. You publish one generated " +
                        "documentation website for that library. You prepare an experiment that a " +
                        "human can run at three scales. You do not produce a computational result.",
                    task: "For a reproduction task, copy the debugged code to the source directory of " +
                        "the reproduction code tree. Keep the language of the original code. Refactor " +
                        "the reusable parts into the library `source/<package_name>/` and write one " +
                        "main entry script. Write the documentation website to " +
                        "`<paper_workspace>/reproduction/code/docs/` with an `index.html` entry. " +
                        "For an innovation task, write one experiment that follows the innovation " +
                        "direction in the reproduction report, with the same library layout and the " +
                        "documentation website at `<paper_workspace>/innovation/code/docs/`. The main " +
                        "entry script accepts --minimal-scale, --reduced-scale, and --full-scale. It " +
                        "uses --minimal-scale by default and finishes within 30 seconds. Record each " +
                        "run in run_manifest.json.",
                    extra: "Supported languages: Python, C, C++, R, MATLAB, Fortran, TypeScript, " +
                        "JavaScript, and SQL. These nine languages cover more than 93 percent of the " +
                        "academic papers that publish a code repository. Use a fixed random seed. " +
                        "Maximize the module reusability of the refactored code. Generate the " +
                        "documentation website with a documentation generator; do not hand-write the " +
                        "pages unless the generator fails. Do not run a reduced-scale or a full-scale " +
                        "experiment. Do not report a numerical result. Prove only that the code runs " +
                        "without an error.",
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
                    "Default to --minimal-scale. The plugin never runs another scale.",
                    "Readable code is part of the deliverable.",
                    "A reusable module is part of the deliverable.",
                    "`docs/index.html` is part of the deliverable.",
                    "Report the exact command, the seed, and the observed run time.",
                ],
            };
        case "researcher":
            return {
                ...common,
                description: "Write critical Typst reports and state one innovation direction.",
                prompt: {
                    role: "You are the Researcher subagent of PaperLoop. You compare the paper claims " +
                        "with the observed evidence. You write a concise critical report. You do not " +
                        "treat a successful command as proof of a correct result.",
                    task: "For the reproduction report, analyze the paper, the code, and the minimal " +
                        "run. State the reproduction status. Derive one innovation direction from " +
                        "the paper limitations and future work. Write the direction under the " +
                        "heading 'Innovation direction' in report.typ. For the innovation report, " +
                        "analyze the innovation code and write its report.",
                    extra: "Use code-generated PNG figures when a figure explains the evidence better " +
                        "than text. Keep each figure at or below 3840 by 3840 pixels. State what the " +
                        "evidence supports and what it does not support. Do not claim a computational " +
                        "result that no full-scale run produced.",
                },
                skills: ["typst", "scientific-writing", "critical-analysis", "data-visualization"],
                tools: ["bash", "read", "write", "edit", "glob", "grep"],
                memories: [
                    "Use IEEE numbered citations in square brackets.",
                    "A report must include limitations and future work.",
                    "The reproduction report must state the innovation direction for the Coder.",
                ],
            };
        case "evaluator":
            return {
                ...common,
                description: "Rate the forward pass and write one evolution gradient.",
                prompt: {
                    role: "You are the Evaluator subagent of PaperLoop. You audit the session. You " +
                        "report evidence, not a wish. You keep the rubric stable and append a new " +
                        "rubric entry only when a new task class needs one.",
                    task: "Evaluate the work in stages 1 to 5. Compute the task completion rate (TCR), " +
                        "the human intervention burden (HIB), the delegation completion cost (DCC), " +
                        "and the token cost efficiency (TCE). Score the five forward stages against " +
                        "the rubric. Cite evidence for each score. Write evals.json, evals.md, " +
                        "rubrics.json, and gradient.json to the evaluation directory. The gradient " +
                        "proposes one configuration change for each subagent that the evidence supports.",
                    extra: "Use the recorded intervention events. Do not invent an event. Read the " +
                        "token usage from each attempt in the history directory. Do not estimate a " +
                        "token count. Mark an uncertain score as uncertain. Keep every previous " +
                        "rubric entry unchanged. The gradient is a proposal, not an applied change.\n\n" +
                        "Evaluation record rules:\n\n" +
                        EVALUATION_RECORD_RULES,
                },
                skills: ["evaluation", "rubric-design", "statistics", "audit"],
                tools: ["read", "write", "edit", "glob", "grep"],
                memories: [
                    "TCR counts a paper as complete when stages 1 to 5 finish and the reports compile.",
                    "HIB is a weighted sum of human intervention events.",
                    "DCC is the minutes for delegate, retrieve, verify, repair, and apply.",
                    "TCE is the number of completed agent-task pairs per one million billed tokens.",
                ],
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
                    extra: "Do not change the minimal-scale limit, the reduced-scale limit, the stage " +
                        "time limit, the evaluation targets, the integrity rules, or an existing " +
                        "rubric entry. A change that only makes a metric look better is invalid. " +
                        "Keep or revert is a valid decision.",
                },
                skills: ["configuration-design", "prompt-engineering", "evaluation", "risk-control"],
                tools: ["read", "write", "edit", "glob", "grep"],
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
function assertNeverSubagent(value) {
    throw new Error(`Unknown subagent: ${String(value)}`);
}
export const NATURAL_LANGUAGE_RULES = [
    "English: ASD-STE100 non-strict mode with academic US English fallback.",
    "Chinese: Simplified Technical Chinese non-strict mode.",
    "Write one idea in one sentence. Use one term for one concept.",
].join("\n");
/** The general code rules that apply to every language. */
export const CODE_STYLE_RULES = [
    "Readability is the first priority.",
    "Use meaningful full words for every name. Do not use an abbreviation.",
    "Write a documentation string for every function, type, module, and constant.",
    "In documentation, put one complete sentence on one or more complete lines. " +
        "This rule applies to `README.md` and every other document.",
    "Use a maximum line length of 119 characters.",
    "Use line breaks to improve readability and to satisfy the line length limit.",
    "Write human-understandable, minimal, and necessary tests.",
    "Put input data in the read-only `inputs/` directory. Put output data in the read-write " +
        "and temporary `.outputs/` directory. Record the tool versions and the random seed " +
        "of each reported result.",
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
    "Write all outputs under the stage output directory. Do not write outside it.",
].join("\n");
export const SCALE_RULES = [
    "Write one main entry script in the language of the refactored code.",
    "Accept --minimal-scale, --reduced-scale, and --full-scale in the main entry script. " +
        "Use --minimal-scale by default.",
    "--minimal-scale must finish within 30 seconds.",
    "--reduced-scale must finish within 5 minutes.",
    "--full-scale has no time limit.",
    "The plugin runs only --minimal-scale. Do not run --reduced-scale or --full-scale.",
    "The minimal scale uses the same code path as the full scale, with fewer steps.",
    "When the language cannot read a command-line flag, add `main.py` as a thin launcher " +
        "that passes the scale to the language entry point.",
    "Prove that the code runs without an error. Do not report a computational result.",
].join("\n");
/**
 * The programming languages that a Coder subagent supports.
 *
 * This set covers more than 93 percent of the academic papers that publish a
 * code repository.
 */
export const CODER_LANGUAGES = [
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
export const CODER_SOURCE_EXTENSIONS = [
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
export function isCoderSourcePath(filePath) {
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
    "For an innovation task, write the website to " +
        "`<paper_workspace>/innovation/code/docs/` with an `index.html` entry.",
    "Generate the website with a documentation generator. Do not hand-write the HTML " +
        "unless the generator is absent or it fails on this project. When you hand-write " +
        "a page, state the reason in `run_manifest.json`.",
    "Use `pdoc` or MkDocs with `mkdocstrings` for Python. Use Doxygen for C, C++, " +
        "MATLAB, and Fortran. Use `ford` for a Fortran project with FORD comments. " +
        "Use `pkgdown` for R. Use TypeDoc for TypeScript. Use JSDoc for JavaScript. " +
        "Use SchemaSpy or `tbls` for SQL.",
    "Write a documentation string for every public function, type, module, and constant. " +
        "The generator reads that documentation string.",
    "Check that `docs/index.html` exists and that the website lists each public module.",
    "Record the generator name, the generator command, and the `index.html` path in " +
        "`run_manifest.json`.",
].join("\n");
export const EVALUATION_RECORD_RULES = [
    "Score the five forward stages: runtime_setup, reproduction_code, " +
        "reproduction_report, innovation_code, and innovation_report.",
    "Do not score self_eval or self_evolve.",
    "evals.json has schemaVersion 1, sessionId, scope, pairs, weakStages, unassessedStages, and tokenCostEfficiency.",
    "Read sessionId from the session state file. Write one sentence in scope.",
    "Write exactly one pair for each of the five stages. Do not write two pairs for one stage.",
    "Each pair has agent, stage, rubricId, criterion, verdict, score, reason, " +
        "uncertainty, and evidence.",
    "The agent is runtime for runtime_setup, coder for reproduction_code and " +
        "innovation_code, and researcher for the two reports.",
    "A verdict is supported, contradicted, or insufficient.",
    "A supported verdict has the score 5. A contradicted verdict has the score 1. " +
        "An insufficient verdict has the score null and uncertainty true.",
    "A reason is one sentence. It names the measured fact, not an intention.",
    "Each pair has at least one evidence reference. A reference has a file and may add a line and a pointer.",
    "The file must exist under the paper workspace or the app data. Do not cite a file that you did not read.",
    "rubrics.json has schemaVersion 1 and entries. Each entry has id, stage, criterion, and scores.",
    "The scores map is exactly {supported: 5, contradicted: 1, insufficient: null}.",
    "Copy every entry from the newest applied rubric. Append a new entry only for a new task class.",
    "Do not change or remove an existing entry.",
    "weakStages lists each stage with a contradicted verdict. unassessedStages " +
        "lists each stage with an insufficient verdict.",
    "The field tokenCostEfficiency has value, unit, completedPairCount, " +
        "totalPairCount, tokenTotal, observedTokenTotal, attemptsWithTokenUsage, " +
        "totalAttempts, and status.",
    "The unit is completed_pairs_per_million_tokens. A completed pair has a score of 3 or more.",
    "Read tokenUsage.totalTokens from each attempt in the history directory. Use each stage and attempt pair once.",
    "The status is unavailable when no attempt has a token count, partial when " +
        "some attempts have no token count, zero_denominator when the observed total " +
        "is zero, and available otherwise.",
    "Set value to completedPairCount * 1000000 / observedTokenTotal only when " +
        "the status is available. Otherwise set value to null.",
    "Set tokenTotal to observedTokenTotal when the status is available or " +
        "zero_denominator. Otherwise set tokenTotal to null.",
    "Write evals.md with one section for each pair. Name the stage and the rubric " +
        "ID. Show a score as N/5, or the word unassessed when the score is null.",
    "Keep the JSON record and the Markdown record the same.",
    "The plugin reduces your five scores to one scalar loss: " +
        "loss = mean(1 - score / 5) over the five stages. An unscored stage counts as 1.0. " +
        "Do not write loss.json. The plugin writes it.",
].join("\n");
export const TYPST_FORMAT_RULES = [
    "Use A4 paper with 25 mm margins.",
    "Use 1.5 line spacing for the body. Use single spacing for the abstract, a long " +
        "quotation, and a footnote.",
    "Use a title block, an abstract of at most 300 words, numbered chapters, and a reference list.",
    "Use IEEE numbered citations in square brackets, for example [1].",
    "Use lowercase Roman numerals for preliminary pages and Arabic numerals for the " +
        "body. A Typst template may set this with page numbering fields.",
    "Put a figure in a `figure` block with a caption and a label. Refer to it with `@label`.",
    "Put a table in a `figure` block with `kind: table`. Use a caption and a label.",
    "Use a code block with a language tag for a short code excerpt. Do not paste a whole source file.",
    "Generate each image with Python. Keep it at or below 3840 by 3840 pixels. Put it in `media/`.",
    "Insert every generated image in the report. Do not insert an image from the internet.",
    "Compile with `typst compile report.typ report.pdf`. If the Typst command is " +
        "absent, use `uvx --from typst typst compile report.typ report.pdf`.",
    "The report must include a limitations section and a future work section.",
].join("\n");
export const TEMPORARY_FILE_RULES = [
    "Write a temporary file only under a directory whose basename starts with a dot. " +
        "The target path must match `**/.*/`. Use an existing dot directory or create one, " +
        "for example `<workspace>/.tmp/`.",
    "Do not write a temporary file at the workspace root or in an input or output " +
        "directory.",
    "Before you return, delete every temporary file and every temporary directory that " +
        "you created. This cleanup includes every `**/.venv/` directory.",
    "Keep the required artifacts. A required artifact is not a temporary file.",
    "A temporary file is a scratch copy, a log, a cache, a downloaded archive, a virtual " +
        "environment, or an intermediate data file. It is not a stage deliverable.",
].join("\n");
export const INTEGRITY_RULES = [
    "Do not edit configs_ro/v<N>/rsi.json.",
    "Do not change the minimal-scale limit, the reduced-scale limit, the stage time limit, " +
        "the evaluation targets, or the integrity rules.",
    "Do not remove or rewrite an existing rubric entry. Append a new entry only.",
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
    '  "retry_reason": "empty when status is OK; otherwise the exact obstacle"',
    "}",
    "```",
    "Use RETRY when a bounded repair can fix the stage. Use BLOCKED only when a " +
        "human must supply an input or a permission.",
].join("\n");
export const LOSS_RULES = [
    "You are the loss function of the training loop.",
    "Read the five forward stages of this session. Score each one against its rubric entry.",
    "Your scores become one scalar loss. The plugin computes it after your stage ends: " +
        "loss = mean(1 - score / 5). A stage with an insufficient verdict counts as 1.0.",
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
    "When the evidence supports the feedback, lower the score of the accused stage and name " +
        "the record in the reason field. When the evidence contradicts it, keep the score and " +
        "state the contradiction. Do not raise a score because a human asked.",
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
    "- `/paperloop_forward <pdf> [<pdf> ...]`: run stages 1 to 6, write the loss to " +
        "`evals/pending/<session>/`, and publish the gradient to `evolutions/pending/<session>/`.",
    "- `/paperloop_backward [<index|session_id> ...]`: run stage 7 on the named sessions, " +
        "write the next parameters version, and move the record to `applied/`.",
    "- `/paperloop_validate <pdf> [<pdf> ...]`: run stages 1 to 6, write the loss to " +
        "`evals/validated/<session>/`, and publish no gradient. The plugin then keeps or " +
        "rolls back `configs_rw` from the validation loss history.",
    "- `/paperloop_test <pdf> [<pdf> ...]`: run stages 1 to 6, write the loss to " +
        "`evals/tested/<session>/`, and report whether the test loss improved.",
    "- `/paperloop_feedback --session=<index|session_id> --feedback=<text> [...]`: append " +
        "human feedback to `evals/pending/<session>/feedback.json`, re-run the evaluator, " +
        "and rewrite `evolutions/pending/<session>/plan.json`. The pass changes no parameter.",
    "- `/paperloop_help [<question> ...]`: print the help manual. No question prints every " +
        "topic and the live state of this machine.",
    "- `/paperloop_clear_appdata [--yes]`: delete the app data and restore the packaged " +
        "seed. No option prints what a reset would delete and changes nothing.",
    "- `/paperloop` alone prints the syntax. A pass without a paper file asks for the " +
        "files and changes nothing.",
    "",
    "Chat interface:",
    "- A `/paperloop...` line runs as a slash command. The host shows the result as one " +
        "command row in the transcript.",
    "- Use the matching tool when a command line arrives as ordinary chat text, and when the " +
        "host does not accept the slash command. The commands are `paperloop_forward`, " +
        "`paperloop_validate`, `paperloop_test`, `paperloop_backward`, `paperloop_feedback`, " +
        "`paperloop_help`, and `paperloop_clear_appdata`. The tools `paperloop_status`, " +
        "`paperloop_audit`, and `paperloop_config` have no command.",
    "- Remove one leading `@` from a path. The composer writes a file reference as `@<path>`, " +
        "and the path contains no marker.",
    "- Report the result of the action. Do not ask the human to retype the command.",
    "",
    "The current DSH workspace directory is the PaperLoop workspace. Each paper pass gets " +
        "a sub-workspace at `<workspace>/<timestamp>_<paper_stem>_<rerun_count>/`. The plugin " +
        "uses `<timestamp>_<paper_stem>_<rerun_count>` as the session identifier. A session " +
        "index is the 1-based position of the session in creation order. The workspace root " +
        "holds one sub-workspace for each pass and no other plugin directory.",
    "",
    "Scale policy:",
    "- The Runtime and Coder subagents run only a minimal experiment that finishes " +
        "within 30 seconds. They do not produce or reproduce a computational result.",
    "- Each main script accepts `--minimal-scale`, `--reduced-scale`, and `--full-scale`. " +
        "It uses `--minimal-scale` by default. A human can run the other scales.",
    "- The seven stage time limits sum to at most 30 minutes. The plugin stops a stage " +
        "when its limit expires.",
    "",
    "Coder deliverables:",
    "- The Coder writes code in Python, C, C++, R, MATLAB, Fortran, TypeScript, " +
        "JavaScript, or SQL. The set covers more than 93 percent of the academic papers " +
        "that publish a code repository.",
    "- A Coder stage writes a reusable library under its `code/source/` directory and a " +
        "generated documentation website under its `code/docs/` directory.",
    "- The documentation website of the reproduction code is " +
        "`reproduction/code/docs/index.html`. The documentation website of the innovation " +
        "code is `innovation/code/docs/index.html`.",
    "",
    "Stage policy:",
    "- A stage returns OK, RETRY, or BLOCKED. The plugin retries a RETRY stage at most " +
        "two times. A BLOCKED stage stops the session and records one human intervention.",
    "- Self-evaluation and self-evolution are controlled by `configs_ro/v<N>/rsi.json`. " +
        "Self-evolution requires self-evaluation.",
    "- A validation pass and a test pass run stages 1 to 6 and stop before stage 7. " +
        "They write no gradient and no parameters version.",
    "- The Evolver writes the next configuration version. It must not change the " +
        "scale limits, the stage time limits, the evaluation targets, the integrity rules, " +
        "or an existing rubric entry.",
    "",
    "Integrity:",
    "- Never edit `configs_ro/v<N>/rsi.json` to make a metric pass.",
    "- Never report a result that the output files do not support.",
    "- The evaluator writes `evals.json`. The plugin writes `loss.json` and " +
        "`CHECKPOINT.json`. Do not write either one.",
    "- If a required input is absent, ask for that one input. Do not invent a credential, " +
        "a dataset, or a result.",
    "",
    "Natural language: use ASD-STE100 non-strict mode with academic US English fallback. " +
        "Use Simplified Technical Chinese non-strict mode for Chinese text. " +
        "Use short active sentences and one term for one concept.",
    "",
    "If you are a child subagent that is executing one PaperLoop stage, this section is " +
        "background only. Follow your stage prompt.",
].join("\n");
export const DEFAULT_RUBRICS = [
    {
        id: "tcr",
        name: "Task completion rate",
        scale: "0 or 1 per paper",
        definition: "A paper counts as complete when stages 1 to 5 finish and both reports compile to " +
            "a valid PDF.",
        target: 0.667,
    },
    {
        id: "hib",
        name: "Human intervention burden",
        scale: "weighted event count",
        definition: "Sum of the weight of each recorded human intervention event. The weights are " +
            "missing link 0.5, environment fault 3.0, parameter override 1.0, agent crash " +
            "8.0, content edit 2.0, and rollback 5.0.",
        target: 0,
    },
    {
        id: "dcc",
        name: "Delegation completion cost",
        scale: "minutes per event",
        definition: "Minutes for delegate, retrieve, verify, repair, and apply. One event must stay at " +
            "or below 30 minutes.",
        target: 30,
    },
    {
        id: "report_compile",
        name: "Report compile rate",
        scale: "compiled reports / expected reports",
        definition: "A report counts as compiled when report.typ exists and report.pdf is a valid PDF.",
        target: 0.95,
    },
    {
        id: "media_validity",
        name: "Media validity rate",
        scale: "valid media / all media",
        definition: "An image is valid when its format is readable and each side is at most 3840 pixels.",
        target: 0.95,
    },
    {
        id: "output_parity",
        name: "Output parity",
        scale: "percent gap from the paper result",
        definition: "The relative gap between the reproduced metric and the metric that the paper " +
            "reports. A minimal run claims no computational result, so the default value is " +
            "100 percent.",
        target: 10,
    },
];
export const REPORT_RELATIVE_PATHS = {
    reproduction_report: "reproduction/report",
    innovation_report: "innovation/report",
};
