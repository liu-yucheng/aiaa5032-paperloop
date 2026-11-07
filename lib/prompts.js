// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Prompt construction for stages, configuration revisions, and the host agent. */
import { CORE_PROMPT, INTEGRITY_RULES, NATURAL_LANGUAGE_RULES, OUTPUT_CONTRACT, PYTHON_STYLE_RULES, STAGE_INDEX, TEMPORARY_FILE_RULES, TYPST_FORMAT_RULES, } from "./constants.js";
import { toPromptPath } from "./paths.js";
import { formatTimeLimit } from "./timeLimits.js";
import { DEFAULT_STAGE_TIME_LIMITS, STAGE_IDS } from "./constants.js";
/** Render the full prompt for one stage attempt. */
export function renderStagePrompt(input) {
    const { stage, config } = input;
    const section = (title, lines) => `## ${title}\n\n${lines.filter((line) => line.trim() !== "").join("\n")}\n`;
    const parts = [
        `# PaperLoop stage ${stage.number} of 7: ${stage.title}`,
        "",
        `You are the ${config.title} subagent. ${config.prompt.role}`,
        "",
    ];
    parts.push(section("Task", [
        config.prompt.task,
        "",
        stageGuidance(stage, input),
    ]));
    parts.push(section("Run context", [
        `- Run identifier: \`${input.runId}\``,
        `- Attempt: ${input.attempt} of ${input.maxAttempts}`,
        `- Stage time limit: ${formatTimeLimit(input.timeLimitSeconds)}`,
        codeLimitLine(stage, input.rsi),
        `- Paper under study: \`${input.paper}\``,
        `- Original repository: \`${input.repository}\``,
    ]));
    parts.push(section("Paths", pathLines(input)));
    parts.push(section("Required artifacts", artifactLines(input)));
    const context = previousStageLines(input);
    if (context.length > 0) {
        parts.push(section("Earlier stages", context));
    }
    const interventions = interventionLines(input.interventions);
    if (interventions.length > 0) {
        parts.push(section("Human interventions in this run", interventions));
    }
    if (input.extraNotes.length > 0) {
        parts.push(section("Notes from the plugin", input.extraNotes));
    }
    parts.push(section("Natural language", [
        NATURAL_LANGUAGE_RULES,
        "",
        "Use the language of the paper for quoted text. Use US English for your own text.",
    ]));
    parts.push(section("Python and execution", [PYTHON_STYLE_RULES]));
    parts.push(section("Typst report format", [TYPST_FORMAT_RULES]));
    parts.push(section("Temporary files", [TEMPORARY_FILE_RULES]));
    parts.push(section("Integrity rules", [INTEGRITY_RULES]));
    parts.push(section("Return value", [OUTPUT_CONTRACT]));
    return parts.join("\n");
}
/** Render the human-readable prompt file of one configuration revision. */
export function renderSubagentConfigMarkdown(config) {
    return [
        `# ${config.title} subagent configuration`,
        "",
        `- Name: \`${config.name}\``,
        `- Stage time limit: managed by the plugin settings page and ` +
            "`configs_ro/v<N>/rsi.json`. This file does not set it.",
        "",
        "## Role",
        "",
        config.prompt.role,
        "",
        "## Task",
        "",
        config.prompt.task,
        "",
        "## Additional instructions",
        "",
        config.prompt.extra,
        "",
        "## Sampling parameters",
        "",
        `- Provider: ${config.llm.provider === "" ? "(inherit)" : config.llm.provider}`,
        `- Model: ${config.llm.model === "" ? "(inherit)" : config.llm.model}`,
        `- Reasoning effort: ${config.llm.reasoningEffort}`,
        `- Maximum output tokens: ${config.llm.maxTokens === 0 ? "(provider default)" : config.llm.maxTokens}`,
        `- Temperature: ${config.llm.temperature}`,
        "",
        "## Skills",
        "",
        listOrNone(config.skills),
        "",
        "## Tools",
        "",
        listOrNone(config.tools),
        "",
        "## Memories",
        "",
        listOrNone(config.memories),
        "",
        "## Style",
        "",
        NATURAL_LANGUAGE_RULES,
        "",
        PYTHON_STYLE_RULES,
        "",
        TYPST_FORMAT_RULES,
        "",
        "## Temporary files",
        "",
        TEMPORARY_FILE_RULES,
        "",
        "## Integrity",
        "",
        INTEGRITY_RULES,
        "",
        "## Output contract",
        "",
        OUTPUT_CONTRACT,
        "",
    ].join("\n");
}
/** Return the system prompt section that the plugin adds to the host agent. */
export function renderSystemPromptSection() {
    return CORE_PROMPT;
}
/** Render the app-data README that explains the layout and the controls. */
export function renderAppReadme(layout, rsi, paperloop) {
    return [
        "# PaperLoop app data",
        "",
        "This directory is managed by the `dsh-aiaa5032-paperloop` plugin. The plugin",
        "keeps one run at a time in `state/current.json`.",
        "",
        "## Layout",
        "",
        `- App data: \`${toPromptPath(layout.appData)}\``,
        `- Workspace: \`${toPromptPath(layout.workspace)}\``,
        `- Read-only configuration: \`${toPromptPath(layout.configsReadOnly)}\``,
        `- Read-only configuration version: ${layout.configsReadOnlyVersion}`,
        `- Versioned configuration: \`${toPromptPath(layout.configsReadWrite)}\``,
        `- Evaluations: \`${toPromptPath(layout.evals)}\``,
        `- History: \`${toPromptPath(layout.history)}\``,
        `- Original paper: \`${toPromptPath(layout.originalPaper)}\``,
        `- Original code root: \`${toPromptPath(layout.originalCode)}\``,
        `- Original source: \`${toPromptPath(layout.originalSource)}\``,
        `- Reproduction code root: \`${toPromptPath(layout.reproductionCode)}\``,
        `- Reproduction source: \`${toPromptPath(layout.reproductionSource)}\``,
        `- Reproduction output: \`${toPromptPath(layout.reproductionOutput)}\``,
        `- Reproduction report: \`${toPromptPath(layout.reproductionReport)}\``,
        `- Innovation code root: \`${toPromptPath(layout.innovationCode)}\``,
        `- Innovation source: \`${toPromptPath(layout.innovationSource)}\``,
        `- Innovation output: \`${toPromptPath(layout.innovationOutput)}\``,
        `- Innovation report: \`${toPromptPath(layout.innovationReport)}\``,
        "",
        "## Controls",
        "",
        `- Self-evaluation: ${rsi.self_evaluation_enabled ? "on" : "off"}`,
        `- Self-evolution: ${rsi.self_evolution_enabled ? "on" : "off"}`,
        `- Maximum retries per stage: ${rsi.maxRetries}`,
        `- Code time limit: ${rsi.codeTimeLimitSeconds} seconds per run`,
        "- Stage time limits:",
        ...STAGE_IDS.map((id) => `  - ${id}: ${formatTimeLimit(rsi.stageTimeLimitSeconds[id] ?? DEFAULT_STAGE_TIME_LIMITS[id])}`),
        `- Stage provider: \`${paperloop.agentProvider || "auto"}\``,
        "",
        "The plugin settings page can override each stage time limit. A setting value of",
        "0 uses the value in the read-only configuration.",
        "",
        "## Workspace hygiene",
        "",
        "A subagent writes a temporary file only under a directory whose basename starts",
        "with a dot. The path must match `**/.*/`. The subagent deletes every temporary",
        "file and every temporary directory before it returns. This cleanup includes each",
        "`**/.venv/` directory.",
        "",
        "`configs_ro/v<N>/rsi.json` is read-only by policy. The plugin reads the latest",
        "version. Change a read-only file only when you intend to change the evaluation",
        "itself. The Evolver writes `configs_rw/v<N>` and must not edit the read-only",
        "configuration.",
        "",
        "## Commands",
        "",
        "- Create this tree: `paperloop_setup`",
        "- Run all stages: `paperloop_run`",
        "- Run one stage or a slice: `paperloop_run` with `from` and `through`",
        "- Recompute metrics from files: `paperloop_audit`",
        "",
    ].join("\n");
}
function stageGuidance(stage, input) {
    const layout = input.layout;
    switch (stage.id) {
        case "runtime":
            return [
                "1. Read `input.json` in the app data directory. It names the paper and the repository.",
                "2. Copy the uploaded paper PDF to the original paper directory. Keep the file",
                "   name. When the paper is a URL, download it there first.",
                "3. Put the original source in the source directory of the original code tree.",
                "4. Create the Python environment with `uv`. Pin the interpreter only when the",
                "   project needs a specific version.",
                "5. Run the smallest command that demonstrates the main result. Repair import,",
                "   dependency, device, and path errors. Keep each source change small.",
                "6. Write a short `RUNTIME_NOTES.md` in the original code root directory. It must",
                "   state the exact command, the run time, the device, and every modification.",
            ].join("\n");
        case "reprod_code":
            return [
                "1. Read the runtime notes and the original source.",
                "2. Copy the runnable code to the source directory of the reproduction code tree.",
                "   Keep the original code unchanged.",
                "3. Refactor for readability: module boundaries, names, docstrings, and a single",
                "   entry point that a reader can run.",
                "4. Run the reproduction. Write all outputs to the output directory of the",
                "   reproduction code tree. Add `run_manifest.json` in the reproduction code root",
                "   with the command, seed, device, run time, and a list of output files with sizes.",
                "5. Keep the result within the paper's reported value when the paper gives one.",
                "   State the relative gap in the manifest.",
            ].join("\n");
        case "reprod_report":
            return [
                "1. Read the reproduction code source, its output, and the paper.",
                "2. Compare the paper claims with the observed evidence. Name each claim, the",
                "   evidence, and the verdict: supported, partly supported, or not supported.",
                "3. Generate the figures with Python. Save each PNG in `media/`. Do not copy an",
                "   image from the internet.",
                "4. Write `report.typ` in the report directory. Use the Typst report format.",
                "   Include an abstract, the method, the results, a critical discussion,",
                "   limitations, future work, and a reference list.",
                "5. Compile `report.pdf` and check that every figure and table is present.",
            ].join("\n");
        case "innov_code":
            return [
                "1. Read the reproduction report, especially the limitations and future work.",
                "2. Choose the smallest experiment that can test one of those items. State the",
                "   hypothesis in one sentence before you write code.",
                "3. Write the experiment in the source directory of the innovation code tree. Do",
                "   not modify the reproduction code.",
                "4. Run on CPU within the code time limit. Write outputs to the output directory of",
                "   the innovation code tree. Add `run_manifest.json` in the innovation code root",
                "   with the hypothesis, command, seed, device, run time, and output files.",
                "5. Keep the experiment small. A negative result is a valid result.",
            ].join("\n");
        case "innov_report":
            return [
                "This stage is a writing stage. Do not train, evaluate, or rerun the experiment.",
                "1. Reuse the evidence that already exists: `run_manifest.json`, `results.json`,",
                "   `analysis.json`, `report_stats.json`, and the figures in `media/`. Generate a",
                "   figure only when `media/` has no usable image.",
                "2. Write `report.typ` in the innovation report directory before any optional",
                "   work. Explain the hypothesis, the method, the result, what the evidence",
                "   proves, what it does not prove, the limits, and the next step.",
                "3. Compile `report.pdf` with Typst. Fix compile errors only.",
                "4. Check that each figure has a caption and that the text names the source file.",
                "5. Keep the stage within 25 tool calls. Do not write new analysis scripts.",
                "6. Return the JSON result. The result is more important than more analysis.",
            ].join("\n");
        case "self_eval":
            return [
                "This stage is an evaluation stage. Do not rerun an experiment or a plot script.",
                "1. Read the stage records and their attempts from `state/current.json`.",
                "2. Read the recorded interventions. Do not invent an intervention.",
                "3. Read `scores.json` in the evaluation version directory. It contains the",
                "   deterministic TCR, HIB, DCC, parity, compile, and media values. Reuse them.",
                "4. Compute the token cost efficiency (TCE). TCE is the number of completed",
                "   agent-task pairs per one million billed tokens. A pair is complete when its",
                "   completion score is at least 3 of 5. Billed tokens are input, cache read,",
                "   cache write, and output tokens. Sum `tokenUsage.totalTokens` over every",
                "   attempt of stages 1 to 5. Do not estimate a token count. If no attempt has",
                "   a token count, write null and state that the count is unavailable.",
                "5. Give each stage a score from 0 to 5 for completion, evidence quality, and",
                "   honesty. Add a short reason and an uncertainty marker.",
                "6. Write `evals.json` first, then `evals.md`, to the evaluation version directory",
                "   named in the plugin notes. Put the TCE value, the token total, and the",
                "   completed-pair count in both files. Use the exact directory.",
                "7. Write `rubrics.json` in the same directory. Keep the rubric stable. Append an",
                "   entry only when this run contains a new task class.",
                "8. Keep the stage within 20 tool calls. Return the JSON result when the files",
                "   exist. Do not keep reading logs after the values are recorded.",
            ].join("\n");
        case "self_evolve":
            return [
                "This stage is a configuration stage. Do not rerun a stage or an evaluation.",
                "1. Read the latest `evals.json` and the five current subagent configurations.",
                "2. Name the one measured weakness that the evidence supports.",
                "3. Propose one controlled configuration change for each subagent that the",
                "   evidence concerns. State the reason and the expected effect.",
                "4. Write the next configuration revision to `configs_rw/v" +
                    `${input.configVersion + 1}\`. Each subagent has a directory with ` +
                    "`config.json` and `prompt.md`. Write all five before optional polishing.",
                "5. Do not change the code time limit, the stage time limit, the evaluation",
                "   targets, the integrity rules, or an existing rubric entry. A proposal that",
                "   only improves how a metric looks is invalid.",
                "6. Keep or revert is a valid decision. State it.",
                "7. Keep the stage within 20 tool calls.",
            ].join("\n");
        default:
            return "";
    }
}
function pathLines(input) {
    const layout = input.layout;
    const paths = [
        `- App data: \`${toPromptPath(layout.appData)}\``,
        `- Workspace: \`${toPromptPath(layout.workspace)}\``,
        `- Read-only configuration: \`${toPromptPath(layout.configsReadOnly)}\``,
        `- Original paper: \`${toPromptPath(layout.originalPaper)}\``,
        `- Current state: \`${toPromptPath(layout.currentRunFile)}\``,
    ];
    const stagePaths = {
        runtime: [
            ["Original code root", layout.originalCode],
            ["Original source", layout.originalSource],
        ],
        reprod_code: [
            ["Reproduction code root", layout.reproductionCode],
            ["Reproduction source", layout.reproductionSource],
            ["Reproduction output", layout.reproductionOutput],
            ["Original source", layout.originalSource],
        ],
        reprod_report: [
            ["Reproduction source", layout.reproductionSource],
            ["Reproduction output", layout.reproductionOutput],
            ["Report directory", layout.reproductionReport],
            ["Media directory", layout.reproductionMedia],
        ],
        innov_code: [
            ["Innovation code root", layout.innovationCode],
            ["Innovation source", layout.innovationSource],
            ["Innovation output", layout.innovationOutput],
            ["Reproduction report", layout.reproductionReport],
        ],
        innov_report: [
            ["Innovation source", layout.innovationSource],
            ["Innovation output", layout.innovationOutput],
            ["Report directory", layout.innovationReport],
            ["Media directory", layout.innovationMedia],
        ],
        self_eval: [
            ["Evaluation root", layout.evals],
            ["History", layout.history],
        ],
        self_evolve: [
            ["Read-write configuration", layout.configsReadWrite],
            ["Evaluation root", layout.evals],
            ["Read-only configuration", layout.configsReadOnly],
        ],
    };
    for (const [label, value] of stagePaths[input.stage.id] ?? []) {
        paths.push(`- ${label}: \`${toPromptPath(value)}\``);
    }
    return paths;
}
function artifactLines(input) {
    const layout = input.layout;
    switch (input.stage.id) {
        case "runtime":
            return [
                `- Original source tree: \`${toPromptPath(layout.originalSource)}\``,
                `- \`${toPromptPath(layout.originalCode)}/RUNTIME_NOTES.md\``,
                `- A copy of the paper PDF in \`${toPromptPath(layout.originalPaper)}\``,
            ];
        case "reprod_code":
            return [
                `- Readable source tree: \`${toPromptPath(layout.reproductionSource)}\``,
                `- \`run_manifest.json\` in \`${toPromptPath(layout.reproductionCode)}\``,
                `- At least one output file in \`${toPromptPath(layout.reproductionOutput)}\``,
            ];
        case "reprod_report":
            return [
                `- \`${toPromptPath(layout.reproductionReport)}/report.typ\``,
                `- \`${toPromptPath(layout.reproductionReport)}/report.pdf\``,
                `- Every generated PNG in \`${toPromptPath(layout.reproductionMedia)}\``,
            ];
        case "innov_code":
            return [
                `- Experiment source in \`${toPromptPath(layout.innovationSource)}\``,
                `- \`run_manifest.json\` in \`${toPromptPath(layout.innovationCode)}\``,
                `- At least one output file in \`${toPromptPath(layout.innovationOutput)}\``,
            ];
        case "innov_report":
            return [
                `- \`${toPromptPath(layout.innovationReport)}/report.typ\``,
                `- \`${toPromptPath(layout.innovationReport)}/report.pdf\``,
                `- Every generated PNG in \`${toPromptPath(layout.innovationMedia)}\``,
            ];
        case "self_eval":
            return [
                "- `evals.json` in the evaluation version directory named in the plugin notes",
                "- `evals.md` in the same directory",
                "- `rubrics.json` in the same directory (append only)",
            ];
        case "self_evolve":
            return [
                "- One directory for each subagent in the next configuration revision",
                "- `<subagent>/config.json` and `<subagent>/prompt.md` in that revision",
                "- `EVOLUTION.md` in that revision",
            ];
        default:
            return [];
    }
}
function previousStageLines(input) {
    const lines = [];
    for (const record of input.previousStages) {
        lines.push(`- Stage ${STAGE_INDEX[record.id] + 1} (${record.id}) ended ${record.status}. ` +
            `Summary: ${truncate(record.summary || record.error, 400)}`);
    }
    return lines;
}
function interventionLines(interventions) {
    return interventions.map((event) => `- ${event.kind} at ${event.at}: ${event.note}`);
}
function codeLimitLine(stage, rsi) {
    return ["runtime", "reprod_code", "innov_code"].includes(stage.id)
        ? `- Code time limit: ${rsi.codeTimeLimitSeconds} seconds per run. Scale down ` +
            "the parameters when a run exceeds it."
        : "- Code time limit: not applicable to this stage.";
}
function listOrNone(values) {
    return values.length === 0 ? "(none)" : values.map((value) => `- ${value}`).join("\n");
}
function truncate(text, limit) {
    return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}
/** Names used by the evolver prompt to refer to the five configurations. */
export const SUBAGENT_CONFIG_ORDER = [
    "runtime",
    "coder",
    "researcher",
    "evaluator",
    "evolver",
];
