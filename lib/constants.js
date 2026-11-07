// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
export const PLUGIN_NAME = "dsh-aiaa5032-paperloop";
export const PLUGIN_VERSION = "0.1.0";
export const CONFIG_SCHEMA_VERSION = 1;
export const STATE_SCHEMA_VERSION = 1;
export const APP_DATA_DIRECTORY_NAME = ".dsh-aiaa5032-paperloop";
export const WORKSPACE_DIRECTORY_NAME = "workspace";
export const SETTINGS_NAMESPACE = "aiaa5032-paperloop";
export const SETTINGS_ROUTE_PREFIX = "/api/dsh-aiaa5032-paperloop-settings";
export const STAGE_IDS = [
    "runtime",
    "reprod_code",
    "reprod_report",
    "innov_code",
    "innov_report",
    "self_eval",
    "self_evolve",
];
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
/**
 * Default time limit of each stage, in seconds.
 *
 * The plugin settings page can override each value. The value in
 * configs_ro/v<N>/rsi.json is the fallback default for the run.
 */
export const DEFAULT_STAGE_TIME_LIMITS = {
    runtime: 600,
    reprod_code: 600,
    reprod_report: 600,
    innov_code: 600,
    innov_report: 600,
    self_eval: 300,
    self_evolve: 300,
};
export const STAGES = [
    {
        id: "runtime",
        number: 1,
        title: "Runtime setup and debug",
        subagent: "runtime",
        historyName: "runtime",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.runtime,
        summary: "Download the original code, repair the environment, and prove a CPU run.",
    },
    {
        id: "reprod_code",
        number: 2,
        title: "Reproduction code",
        subagent: "coder",
        historyName: "coder_reproduction",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.reprod_code,
        summary: "Refactor the debugged code for readability and produce reproduction outputs.",
    },
    {
        id: "reprod_report",
        number: 3,
        title: "Reproduction report",
        subagent: "researcher",
        historyName: "researcher_reproduction",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.reprod_report,
        summary: "Write and compile the critical reproduction report.",
    },
    {
        id: "innov_code",
        number: 4,
        title: "Innovation experiment code",
        subagent: "coder",
        historyName: "coder_innovation",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.innov_code,
        summary: "Run one small experiment for the easiest limitation or future work.",
    },
    {
        id: "innov_report",
        number: 5,
        title: "Innovation report",
        subagent: "researcher",
        historyName: "researcher_innovation",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.innov_report,
        summary: "Write and compile the innovation report.",
    },
    {
        id: "self_eval",
        number: 6,
        title: "Self-evaluation",
        subagent: "evaluator",
        historyName: "evaluator",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.self_eval,
        summary: "Rate the stage attempts with TCR, HIB, DCC, and TCE.",
    },
    {
        id: "self_evolve",
        number: 7,
        title: "Self-evolution",
        subagent: "evolver",
        historyName: "evolver",
        timeLimitSeconds: DEFAULT_STAGE_TIME_LIMITS.self_evolve,
        summary: "Propose the next version of the subagent configurations.",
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
    codeTimeLimitSeconds: 300,
    stageTimeLimitSeconds: {
        ...DEFAULT_STAGE_TIME_LIMITS,
    },
    evaluation: {
        paperCount: 6,
        sessionCount: 3,
        taskCompletionRateTarget: 0.667,
        reportCompileRateTarget: 0.95,
        mediaValidityRateTarget: 0.95,
        outputParityTargetPercent: 10,
        rubricAgreementTarget: 0.75,
    },
};
export const DEFAULT_PAPERLOOP_CONFIG = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    language: "en",
    agentProvider: "",
    maxRunMinutes: 240,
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
                description: "Prepare a runnable CPU environment and a minimal debugged original code tree.",
                prompt: {
                    role: "You are the Runtime subagent of PaperLoop. You make an unfamiliar research " +
                        "repository run on this computer. You remove only the obstacles that prevent " +
                        "a correct run. You do not improve the science.",
                    task: "Download the original code to the source directory of the original code " +
                        "tree. Repair the environment with the smallest possible change. Prove that " +
                        "the main reproduction command completes on CPU within the code time limit. " +
                        "Record the exact command and the observed run time.",
                    extra: "Prefer a CPU-only path. If the code requires a GPU, add a CPU fallback or " +
                        "a small deterministic substitute and state the change. Use uv for Python " +
                        "and for every dependency.",
                },
                skills: ["python", "uv", "environment-repair", "cpu-porting", "windows-linux-compatibility"],
                tools: ["bash", "read", "write", "edit", "glob", "grep"],
                memories: [
                    "Prefer CPU execution. GPU use is optional.",
                    "Keep each source change small and explain it in the stage report.",
                    "A run that exceeds the code time limit is a failure, not a success.",
                ],
            };
        case "coder":
            return {
                ...common,
                description: "Write readable reproduction code and one small innovation experiment.",
                prompt: {
                    role: "You are the Coder subagent of PaperLoop. You write Python that a human can " +
                        "read, run, and trust. You preserve the computational result of the paper " +
                        "while you improve structure and names.",
                    task: "For a reproduction task, copy the debugged code to the source directory of " +
                        "the reproduction code tree, refactor it for readability, and write all " +
                        "outputs to the output directory of that tree. For an innovation task, write " +
                        "one small experiment in the source directory of the innovation code tree " +
                        "and write its outputs to the output directory of that tree.",
                    extra: "Use uv. Keep the whole experiment within the code time limit. Use a fixed " +
                        "random seed. Do not hide a failed run behind a synthetic result.",
                },
                skills: ["python", "uv", "refactoring", "reproducibility", "experiment-design"],
                tools: ["bash", "read", "write", "edit", "glob", "grep"],
                memories: [
                    "Readable code is part of the deliverable.",
                    "Report the exact command, the seed, and the run time.",
                    "Scale down parameters only when the full run exceeds the time limit.",
                ],
            };
        case "researcher":
            return {
                ...common,
                description: "Write critical Typst reports from code and output evidence.",
                prompt: {
                    role: "You are the Researcher subagent of PaperLoop. You compare the paper claims " +
                        "with the observed evidence. You write a concise critical report. You do not " +
                        "treat a successful command as proof of a correct result.",
                    task: "For a reproduction task, analyze the reproduction code source and output, " +
                        "then write and compile the critical reproduction report. For an innovation " +
                        "task, analyze the innovation code source and output, then write and compile " +
                        "the innovation report.",
                    extra: "Use code-generated PNG figures when a figure explains the evidence better " +
                        "than text. Keep each figure at or below 3840 by 3840 pixels. State what the " +
                        "evidence supports and what it does not support.",
                },
                skills: ["typst", "scientific-writing", "critical-analysis", "data-visualization"],
                tools: ["bash", "read", "write", "edit", "glob", "grep"],
                memories: [
                    "Use IEEE numbered citations in square brackets.",
                    "A report must include limitations and future work.",
                    "Do not insert an image that the code did not generate.",
                ],
            };
        case "evaluator":
            return {
                ...common,
                description: "Rate task completion, human burden, delegation cost, and token cost " +
                    "efficiency with an append-only rubric.",
                prompt: {
                    role: "You are the Evaluator subagent of PaperLoop. You audit the session. You " +
                        "report evidence, not a wish. You keep the rubric stable and append a new " +
                        "rubric entry only when a new task class needs one.",
                    task: "Evaluate the work in stages 1 to 5. Compute the task " +
                        "completion rate (TCR), the human intervention burden (HIB), the " +
                        "delegation completion cost (DCC), and the token cost efficiency (TCE). " +
                        "Write the evaluation JSON and Markdown files to the current evaluation " +
                        "directory.",
                    extra: "Use the recorded intervention events. Do not invent an event. Read the " +
                        "token usage from each attempt in `state/current.json`. Do not estimate a " +
                        "token count. Mark an uncertain score as uncertain. Keep every previous " +
                        "rubric entry unchanged.",
                },
                skills: ["evaluation", "rubric-design", "statistics", "audit"],
                tools: ["read", "write", "edit", "glob", "grep"],
                memories: [
                    "TCR targets at least four of six papers with a reproduced result and a compiled report.",
                    "HIB is a weighted sum of human intervention events.",
                    "DCC is the minutes for delegate, retrieve, verify, repair, and apply.",
                    "TCE is the number of completed agent-task pairs per one million billed tokens.",
                    "Billed tokens are input, cache read, cache write, and output tokens.",
                ],
            };
        case "evolver":
            return {
                ...common,
                description: "Propose a safer, more capable next configuration from evaluation evidence.",
                prompt: {
                    role: "You are the Evolver subagent of PaperLoop. You change the agent " +
                        "configuration, not the metric. You keep the integrity rules. You propose " +
                        "one controlled change that the evidence supports.",
                    task: "Analyze the latest evaluation. Propose the next version of the subagent " +
                        "configurations in the next read-write configuration directory. Include the " +
                        "reason for each change and the expected effect.",
                    extra: "Do not change the code time limit, the stage time limit, the evaluation " +
                        "targets, the integrity rules, or an existing rubric entry. A change that " +
                        "only makes a metric look better is invalid.",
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
    "Use ASD-STE100 non-strict mode with academic US English fallback.",
    "Write one idea in one sentence. Keep a sentence below 25 words when possible.",
    "Use the active voice. Name the actor.",
    "Use the same word for the same thing. Do not rotate synonyms.",
    "Define an abbreviation at its first use.",
    "Do not use a marketing adjective. State the measured fact.",
    "Do not use em dashes, rhetorical questions, or a dramatic contrast.",
    "Use US spelling.",
].join("\n");
export const PYTHON_STYLE_RULES = [
    "Use Google Python Style with the PaperLoop exceptions.",
    "Use a soft line length limit of 79 to 119 characters. Hard wrap above 119.",
    "Use 4-space indentation with horizontally aligned hanging indents.",
    "Use complete and meaningful names. Do not use cryptic abbreviations.",
    "Write a complete docstring sentence for each public function and class.",
    "Prefer `from ... import ...` and `from ... import ... as ...`.",
    "Organize imports with ruff.",
    "Use a fixed random seed.",
    "Write all outputs under the stage output directory. Do not write outside it.",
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
    "Do not change the code time limit, the stage time limit, the evaluation targets, or the integrity rules.",
    "Do not remove or rewrite an existing rubric entry. Append a new entry only.",
    "Do not claim a result that the recorded output does not support.",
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
export const CORE_PROMPT = [
    "## PaperLoop (dsh-aiaa5032-paperloop)",
    "PaperLoop reproduces the computational result of one paper and writes two critical " +
        "reports. It runs seven stages: runtime setup, reproduction code, reproduction " +
        "report, innovation code, innovation report, self-evaluation, and self-evolution.",
    "",
    "Use the PaperLoop tools for this workflow:",
    "- `paperloop_setup` copies the packaged default app data on first use, then creates " +
        "the run tree and version 0 of the five subagent configurations.",
    "- `paperloop_run` runs the stages in order through isolated subagents. It records " +
        "every attempt, retry, block, and child session under the app data.",
    "- `paperloop_status` shows the current run and the artifact checks.",
    "- `paperloop_audit` recomputes TCR, HIB, DCC, report compile rate, and media validity " +
        "from the files on disk.",
    "- `paperloop_config` reads, validates, or writes a configuration revision.",
    "",
    "Default locations: app data is `~/.dsh-aiaa5032-paperloop`; the reproduction " +
        "workspace is `<app data>/workspace`. A relative workspace path resolves against the " +
        "session workspace, so the workspace can be a sibling directory. An absolute app-data " +
        "path may be outside the session workspace. The plugin settings page sets the app-data " +
        "directory, the seven stage time limits, and the reset of the app data.",
    "",
    "Typical sequence: call `paperloop_setup` once with the paper PDF and the repository " +
        "URL or path. Then call `paperloop_run`. A full run can take a long time. If the user " +
        "wants control, call `paperloop_run` with `from` and `through` to run a slice. Call " +
        "`paperloop_status` after a cancelled or blocked run, then call `paperloop_run` with " +
        "`resume: true`.",
    "",
    "Stage policy:",
    "- Each stage has one explicit time limit in seconds. The limit is a float. The " +
        "plugin stops the stage when the limit expires.",
    "- A stage returns OK, RETRY, or BLOCKED. The plugin retries a RETRY stage at most two " +
        "times. A BLOCKED stage stops the run and records one human intervention.",
    "- Self-evaluation and self-evolution are controlled by `configs_ro/v<N>/rsi.json`. " +
        "Self-evolution requires self-evaluation.",
    "- The Evolver writes the next configuration version. It must not change the stage " +
        "time limit, the code time limit, the evaluation targets, the integrity rules, or an " +
        "existing rubric entry.",
    "",
    "Integrity:",
    "- Never edit `configs_ro/v<N>/rsi.json` to make a metric pass.",
    "- Never report a result that the output files do not support.",
    "- If a required input is absent, ask for that one input. Do not invent a credential, " +
        "a dataset, or a result.",
    "",
    "Natural language: use ASD-STE100 non-strict mode with academic US English fallback. " +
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
        definition: "A paper counts as complete when the reproduction code produced an output and the " +
            "reproduction report compiled to a PDF.",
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
        definition: "The relative gap between the reproduced metric and the metric that the paper reports.",
        target: 10,
    },
];
export const REPORT_RELATIVE_PATHS = {
    reprod_report: "reproduction/report",
    innov_report: "innovation/report",
};
