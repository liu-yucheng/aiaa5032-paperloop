// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Prompt construction for stages, configuration revisions, and the host agent. */
import { CODE_STYLE_RULES, CODER_DOCUMENTATION_RULES, CODER_LANGUAGE_RULES, CODER_LIBRARY_RULES, CORE_PROMPT, DEFAULT_STAGE_TIME_LIMITS, FEEDBACK_RULES, INTEGRITY_RULES, NATURAL_LANGUAGE_RULES, LOSS_RULES, OUTPUT_CONTRACT, PYTHON_STYLE_RULES, SCALE_RULES, STAGE_IDS, STAGE_INDEX, TEMPORARY_FILE_RULES, TYPST_FORMAT_RULES, } from "./constants.js";
import { toPromptPath } from "./paths.js";
import { formatTimeLimit } from "./timeLimits.js";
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
    parts.push(section("Session context", [
        `- Session identifier: \`${input.sessionId}\``,
        `- Attempt: ${input.attempt} of ${input.maxAttempts}`,
        `- Stage time limit: ${formatTimeLimit(input.timeLimitSeconds)}`,
        `- Configuration version in use: v${input.configVersion}`,
        `- Data split: ${input.split}`,
        `- Paper under study: \`${input.paper}\``,
        `- Original repository: ${input.repository === "" ? "not supplied" : `\`${input.repository}\``}`,
        "- The current session workspace is the PaperLoop workspace.",
        `- This paper uses the sub-workspace \`${toPromptPath(input.layout.workspace)}\`.`,
    ]));
    if (stage.id === "self_eval") {
        parts.push(section("Loss and gradient", [LOSS_RULES]));
        const feedback = input.feedback;
        if (feedback.length > 0) {
            const lines = feedback.map((record) => `- ${record.id} (${record.at}): ${record.text}`);
            parts.push(section("Human feedback", [...lines, "", FEEDBACK_RULES]));
        }
    }
    parts.push(section("Paths", pathLines(input)));
    parts.push(section("Required artifacts", artifactLines(input)));
    const context = previousStageLines(input);
    if (context.length > 0) {
        parts.push(section("Earlier stages", context));
    }
    const interventions = interventionLines(input.interventions);
    if (interventions.length > 0) {
        parts.push(section("Human interventions in this session", interventions));
    }
    if (input.extraNotes.length > 0) {
        parts.push(section("Notes from the plugin", input.extraNotes));
    }
    parts.push(section("Natural language", [
        NATURAL_LANGUAGE_RULES,
        "",
        "Use the language of the paper for quoted text. Use US English for your own text.",
    ]));
    parts.push(section("Code style and execution", [CODE_STYLE_RULES, "", PYTHON_STYLE_RULES, "", SCALE_RULES]));
    if (stage.subagent === "coder") {
        parts.push(section("Supported languages", [CODER_LANGUAGE_RULES]));
        parts.push(section("Reusable library", [CODER_LIBRARY_RULES]));
        parts.push(section("Documentation website", [CODER_DOCUMENTATION_RULES]));
    }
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
        "- Scale limits: managed by `configs_ro/v<N>/rsi.json`. This file does not set them.",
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
        CODE_STYLE_RULES,
        "",
        PYTHON_STYLE_RULES,
        "",
        TYPST_FORMAT_RULES,
        "",
        "## Scale policy",
        "",
        SCALE_RULES,
        "",
        ...(config.name === "coder"
            ? [
                "## Supported languages",
                "",
                CODER_LANGUAGE_RULES,
                "",
                "## Reusable library",
                "",
                CODER_LIBRARY_RULES,
                "",
                "## Documentation website",
                "",
                CODER_DOCUMENTATION_RULES,
                "",
            ]
            : []),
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
        "This directory is managed by the `dsh-aiaa5032-paperloop` plugin. The plugin runs a",
        "training loop, and each paper pass plays the role of one data item.",
        "",
        "## Layout",
        "",
        `- App data: \`${toPromptPath(layout.appData)}\``,
        `- Sessions: \`${toPromptPath(layout.sessions)}\``,
        `- Read-only configuration: \`${toPromptPath(layout.configsReadOnly)}\``,
        `- Read-only configuration version: ${layout.configsReadOnlyVersion}`,
        `- Parameters (read-write configuration): \`${toPromptPath(layout.configsReadWrite)}\``,
        `- Training losses: \`${toPromptPath(layout.evalsPending)}\``,
        `- Applied training losses: \`${toPromptPath(layout.evalsApplied)}\``,
        `- Validation losses: \`${toPromptPath(layout.evalsValidated)}\``,
        `- Test losses: \`${toPromptPath(layout.evalsTested)}\``,
        `- Pending gradients: \`${toPromptPath(layout.evolutionsPending)}\``,
        `- Applied gradients: \`${toPromptPath(layout.evolutionsApplied)}\``,
        `- History: \`${toPromptPath(layout.history)}\``,
        "",
        "## Training loop",
        "",
        "`/paperloop_forward` is a training forward pass. It writes one `loss.json` per paper to",
        "`evals/pending/` and one gradient to `evolutions/pending/`.",
        "",
        "`/paperloop_backward` applies a gradient. It writes the next parameters version and one",
        "`CHECKPOINT.json` in `configs_rw/v<N>/`.",
        "",
        "`/paperloop_validate` writes one `loss.json` per paper to `evals/validated/` and one",
        "decision to `evals/validated/decisions.json`. A validation loss that is worse than the",
        "best validation loss by more than the tolerance copies the best version to a new version.",
        "",
        "`/paperloop_test` writes one `loss.json` per paper to `evals/tested/` and one report to",
        "`evals/tested/reports.json`. It changes no parameter.",
        "",
        "`/paperloop_feedback` appends human feedback to `evals/pending/<session>/feedback.json`,",
        "runs the evaluator again, and rewrites the pending gradient. It changes no parameter.",
        "",
        "## Controls",
        "",
        `- Self-evaluation: ${rsi.self_evaluation_enabled ? "on" : "off"}`,
        `- Self-evolution: ${rsi.self_evolution_enabled ? "on" : "off"}`,
        `- Maximum retries per stage: ${rsi.maxRetries}`,
        `- Minimal scale limit: ${rsi.minimalScaleSeconds} seconds (hard maximum 30)`,
        `- Reduced scale limit: ${rsi.reducedScaleSeconds} seconds (hard maximum 300)`,
        `- Full scale limit: ${rsi.fullScaleSeconds === 0 ? "no limit" : `${rsi.fullScaleSeconds} seconds`}`,
        "- Stage time limits:",
        ...STAGE_IDS.map((id) => `  - ${id}: ${formatTimeLimit(rsi.stageTimeLimitSeconds[id] ?? DEFAULT_STAGE_TIME_LIMITS[id])}`),
        `- Stage provider: \`${paperloop.agentProvider || "auto"}\``,
        "",
        "The plugin settings page can override each stage time limit. A setting value of",
        "0 uses the value in the read-only configuration.",
        "",
        "## Scale policy",
        "",
        SCALE_RULES,
        "",
        "## Commands",
        "",
        "- Train: `/paperloop_forward <paper.pdf ...>`",
        "- Apply one gradient: `/paperloop_backward [<session_id> ... | --all]`",
        "- Validate: `/paperloop_validate <paper.pdf ...>`",
        "- Test: `/paperloop_test <paper.pdf ...>`",
        "- Send feedback: `/paperloop_feedback --session=<id> --feedback=<text>`",
        "- Help: `/paperloop_help [<question> ...]`",
        "- Factory reset: `/paperloop_clear_appdata --yes`",
        "- Inspect: the `paperloop_status`, `paperloop_audit`, and `paperloop_config` tools",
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
        "itself. The Evolver writes `configs_rw/v(K+1)` and must not edit the read-only",
        "configuration.",
        "",
    ].join("\n");
}
function stageGuidance(stage, input) {
    const layout = input.layout;
    switch (stage.id) {
        case "runtime_setup":
            return [
                "1. Read the paper PDF in the original paper directory. Find the code link in",
                "   the paper when the session did not supply a repository.",
                "2. Put the original source in the source directory of the original code tree.",
                "   Keep the original source unchanged.",
                "3. Create the run environment for the language of the original source. Use `uv`",
                "   for a Python project and the native package manager of another language. Pin",
                "   the interpreter or the compiler only when the project needs a specific",
                "   version.",
                "4. Run the smallest smoke command that proves the code starts without an error.",
                "   The run must finish in 30 seconds or less. Repair import, dependency, device,",
                "   and path errors. Keep each source change small.",
                "5. Do not run a full experiment and do not run a reduced experiment. Do not",
                "   report a computational result. You only prove that the code can run.",
                "6. Write `RUNTIME_NOTES.md` in the original code root directory. It must state",
                "   the exact smoke command, the run time, the device, and every modification.",
                "7. Write `minimal_run.json` in the original code root directory with the fields",
                "   `scale` (the string `minimal`), `seconds`, `command`, `device`, `status`, and",
                "   `modifications`.",
            ].join("\n");
        case "reproduction_code":
            return [
                "1. Read the runtime notes and the original source.",
                "2. Keep the language of the original source. Copy the runnable code to the source",
                "   directory of the reproduction code tree.",
                "3. Refactor each reusable part into the library `source/<package_name>/`. Write",
                "   one documentation string for every public function, type, module, and constant.",
                "4. Write one main entry script, `<main_script>`, outside the library directory,",
                "   with this interface:",
                "   `./<main_script> [--minimal-scale | --reduced-scale | --full-scale]`.",
                "   The script defaults to `--minimal-scale`. The flag sets the size of every",
                "   experiment parameter. Reserve `--reduced-scale` for a run at or below 5",
                "   minutes and `--full-scale` for a run without a time limit.",
                "5. Generate the documentation website in the documentation directory with an",
                "   `index.html` entry. Use a documentation generator. Do not hand-write the pages",
                "   unless the generator is absent or it fails on this project.",
                "6. Run the entry script with `--minimal-scale` only. The run must finish in 30",
                "   seconds or less. Do not run `--reduced-scale` or `--full-scale`.",
                "7. Write `run_manifest.json` in the reproduction code root with the fields",
                "   `scale` (the string `minimal`), `seconds`, `command`, `main_script`,",
                "   `supports_scales` (all three flags), `language`, `library`, `documentation`",
                "   (an object with `generator`, `command`, and `index`), `seed`, `device`, and",
                "   `outputs`.",
                "8. Do not claim a computational result. The manifest records a smoke run only.",
            ].join("\n");
        case "reproduction_report":
            return [
                "1. Read the reproduction code source, its minimal run manifest, and the paper.",
                "2. Compare the paper claims with the available evidence. Name each claim, the",
                "   evidence, and the verdict: supported, partly supported, not tested, or not",
                "   supported. The minimal run does not test a result, so say so when it does not.",
                "3. Derive the innovation direction from the paper's limitations and future work.",
                "   Write a section with the heading `Innovation direction`. State one direction,",
                "   the gap that it addresses, and the smallest experiment that can test it.",
                "4. Generate the figures with Python. Save each PNG in `media/`. Do not copy an",
                "   image from the internet.",
                "5. Write `report.typ` in the report directory. Use the Typst report format.",
                "   Include an abstract, the method, the reproduction evidence, a critical",
                "   discussion, limitations, future work, the innovation direction, and a",
                "   reference list.",
                "6. Compile `report.pdf` and check that every figure and table is present.",
            ].join("\n");
        case "innovation_code":
            return [
                "1. Read the reproduction report, especially the `Innovation direction` section.",
                "2. State the hypothesis in one sentence before you write code.",
                "3. Write the experiment in the source directory of the innovation code tree. Do",
                "   not modify the reproduction code. Keep the language of the reproduction code.",
                "4. Refactor each reusable part into the library `source/<package_name>/`. Write",
                "   one documentation string for every public function, type, module, and constant.",
                "5. Write one main entry script, `<main_script>`, outside the library directory,",
                "   with this interface:",
                "   `./<main_script> [--minimal-scale | --reduced-scale | --full-scale]`.",
                "   The script defaults to `--minimal-scale`.",
                "6. Generate the documentation website in the documentation directory with an",
                "   `index.html` entry. Use a documentation generator. Do not hand-write the pages",
                "   unless the generator is absent or it fails on this project.",
                "7. Run the entry script with `--minimal-scale` only. The run must finish in 30",
                "   seconds or less. Do not run a reduced or full experiment.",
                "8. Write `run_manifest.json` in the innovation code root with the fields `scale`",
                "   (the string `minimal`), `seconds`, `command`, `main_script`, `supports_scales`,",
                "   `innovation_direction`, `hypothesis`, `language`, `library`, `documentation`",
                "   (an object with `generator`, `command`, and `index`), `seed`, `device`, and",
                "   `outputs`.",
                "9. A negative result is a valid result. Do not invent a number.",
            ].join("\n");
        case "innovation_report":
            return [
                "This stage is a writing stage. Do not train, evaluate, or rerun the experiment.",
                "1. Reuse the evidence that already exists: `run_manifest.json`, the outputs, and",
                "   the figures in `media/`. Generate a figure only when `media/` has no usable",
                "   image.",
                "2. Write `report.typ` in the innovation report directory before any optional",
                "   work. Explain the hypothesis, the method, the minimal smoke evidence, what",
                "   the evidence proves, what it does not prove, the limits, and the next step.",
                "3. Compile `report.pdf` with Typst. Fix compile errors only.",
                "4. Check that each figure has a caption and that the text names the source file.",
                "5. Keep the stage within 25 tool calls. Do not write a new analysis script.",
                "6. Return the JSON result. The result is more important than more analysis.",
            ].join("\n");
        case "self_eval":
            return [
                "This stage is an evaluation stage. Do not rerun an experiment or a plot script.",
                `1. Read the session state at \`${toPromptPath(layout.currentRunFile)}\`.`,
                "2. Read the recorded interventions. Do not invent an intervention.",
                "3. Score the five forward stages with one pair for each stage. Use one rubric",
                "   entry and one verdict for each pair: supported, contradicted, or insufficient.",
                "   A supported verdict has the score 5. A contradicted verdict has the score 1.",
                "   An insufficient verdict has the score null and uncertainty true. Cite at least",
                "   one existing file in the evidence of each pair. Write `evals.json` with",
                "   `schemaVersion` 1, the `sessionId` from the session state, a one-sentence",
                "   `scope`, `pairs`, `weakStages`, `unassessedStages`, and `tokenCostEfficiency`.",
                "4. Compute TCE from the recorded attempts. Read `tokenUsage.totalTokens` for the",
                "   five forward stages in the history directory. Use each stage and attempt pair",
                "   once. A completed pair has a score of 3 or more. Write the `tokenCostEfficiency`",
                "   object with the fields in the evaluation record rules.",
                `5. Write \`rubrics.json\` with \`schemaVersion\` 1 and \`entries\` to ` +
                    `\`${toPromptPath(layout.evaluationDirectory)}\`. Copy every entry from the ` +
                    "newest applied rubric. Append a new entry only for a new task class. Write " +
                    "`evals.md` with one section for each pair. Show a score as `N/5`.",
                "6. Write `gradient.json` in the same directory. It is the evolution plan input.",
                "   Use the fields `session_id`, `topic`, `evidence_summary`, `weakness`,",
                "   `proposed_changes` (one entry for each subagent that the evidence concerns,",
                "   with `subagent`, `change`, `reason`, and `expected_effect`), `risks`, and",
                "   `decision` (the string `apply` or `keep`). Do not propose a change to a stage",
                "   time limit, a scale limit, an evaluation target, an integrity rule, or an",
                "   existing rubric entry.",
                "7. Follow the evaluation record rules in the subagent configuration. Keep the",
                "   stage within 20 tool calls. Return the JSON result when the files exist.",
            ].join("\n");
        case "self_evolve":
            return [
                "This stage is a configuration stage. Do not rerun a stage or an evaluation.",
                `1. Read the pending plan in \`${toPromptPath(layout.evolutionDirectory)}\` and ` +
                    "the five current subagent configurations.",
                "2. Name the one measured weakness that the evidence supports.",
                "3. Apply the proposed configuration changes. State the reason and the expected",
                "   effect for each change.",
                `4. Write the next configuration revision to ` +
                    `\`${toPromptPath(layout.configsReadWrite)}/v${input.nextConfigVersion}\`. ` +
                    "Each subagent has a directory with `config.json` and `prompt.md`. Write all",
                "   five before optional polishing.",
                "5. Do not change a stage time limit, a scale limit, an evaluation target, the",
                "   integrity rules, or an existing rubric entry. A proposal that only improves",
                "   how a metric looks is invalid.",
                "6. Write `EVOLUTION.md` in the new revision. It must name the plan, the change,",
                "   the reason, the expected effect, and the rollback condition.",
                "7. Keep or revert is a valid decision. State it.",
                "8. Keep the stage within 20 tool calls.",
            ].join("\n");
        default:
            return "";
    }
}
function pathLines(input) {
    const layout = input.layout;
    const paths = [
        `- App data: \`${toPromptPath(layout.appData)}\``,
        `- Paper sub-workspace: \`${toPromptPath(layout.workspace)}\``,
        `- Session state: \`${toPromptPath(layout.currentRunFile)}\``,
        `- Read-only configuration: \`${toPromptPath(layout.configsReadOnly)}\``,
        `- Pending evaluation directory: \`${toPromptPath(layout.evaluationDirectory)}\``,
        `- Pending evolution directory: \`${toPromptPath(layout.evolutionDirectory)}\``,
        `- Original paper: \`${toPromptPath(layout.originalPaper)}\``,
    ];
    const stagePaths = {
        runtime_setup: [
            ["Original code root", layout.originalCode],
            ["Original source", layout.originalSource],
        ],
        reproduction_code: [
            ["Reproduction code root", layout.reproductionCode],
            ["Reproduction source", layout.reproductionSource],
            ["Reproduction output", layout.reproductionOutput],
            ["Reproduction documentation", layout.reproductionDocs],
            ["Original source", layout.originalSource],
        ],
        reproduction_report: [
            ["Reproduction source", layout.reproductionSource],
            ["Reproduction output", layout.reproductionOutput],
            ["Report directory", layout.reproductionReport],
            ["Media directory", layout.reproductionMedia],
        ],
        innovation_code: [
            ["Innovation code root", layout.innovationCode],
            ["Innovation source", layout.innovationSource],
            ["Innovation output", layout.innovationOutput],
            ["Innovation documentation", layout.innovationDocs],
            ["Reproduction report", layout.reproductionReport],
        ],
        innovation_report: [
            ["Innovation source", layout.innovationSource],
            ["Innovation output", layout.innovationOutput],
            ["Report directory", layout.innovationReport],
            ["Media directory", layout.innovationMedia],
        ],
        self_eval: [
            ["Evaluation directory", layout.evaluationDirectory],
            ["Applied evaluation records", layout.evalsApplied],
            ["History", layout.history],
        ],
        self_evolve: [
            ["Pending evolution directory", layout.evolutionDirectory],
            ["Read-write configuration", layout.configsReadWrite],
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
        case "runtime_setup":
            return [
                `- Original source tree: \`${toPromptPath(layout.originalSource)}\``,
                `- \`${toPromptPath(layout.originalCode)}/RUNTIME_NOTES.md\``,
                `- \`${toPromptPath(layout.originalCode)}/minimal_run.json\` with scale "minimal"`,
                `- A copy of the paper PDF in \`${toPromptPath(layout.originalPaper)}\``,
            ];
        case "reproduction_code":
            return [
                `- Readable source tree: \`${toPromptPath(layout.reproductionSource)}\``,
                `- A main entry script with the three scale flags`,
                `- The reusable library in \`${toPromptPath(layout.reproductionSource)}/<package_name>/\``,
                `- The documentation website with its entry at \`${toPromptPath(layout.reproductionDocs)}/index.html\``,
                `- \`run_manifest.json\` in \`${toPromptPath(layout.reproductionCode)}\``,
                `- At least one output file in \`${toPromptPath(layout.reproductionOutput)}\``,
            ];
        case "reproduction_report":
            return [
                `- \`${toPromptPath(layout.reproductionReport)}/report.typ\``,
                `- \`${toPromptPath(layout.reproductionReport)}/report.pdf\``,
                "- An `Innovation direction` heading in `report.typ`",
                `- Every generated PNG in \`${toPromptPath(layout.reproductionMedia)}\``,
            ];
        case "innovation_code":
            return [
                `- Experiment source in \`${toPromptPath(layout.innovationSource)}\``,
                `- A main entry script with the three scale flags`,
                `- The reusable library in \`${toPromptPath(layout.innovationSource)}/<package_name>/\``,
                `- The documentation website with its entry at \`${toPromptPath(layout.innovationDocs)}/index.html\``,
                `- \`run_manifest.json\` in \`${toPromptPath(layout.innovationCode)}\``,
                "- The `innovation_direction` field in the manifest",
                `- At least one output file in \`${toPromptPath(layout.innovationOutput)}\``,
            ];
        case "innovation_report":
            return [
                `- \`${toPromptPath(layout.innovationReport)}/report.typ\``,
                `- \`${toPromptPath(layout.innovationReport)}/report.pdf\``,
                `- Every generated PNG in \`${toPromptPath(layout.innovationMedia)}\``,
            ];
        case "self_eval":
            return [
                `- \`${toPromptPath(layout.evaluationDirectory)}/evals.json\``,
                `- \`${toPromptPath(layout.evaluationDirectory)}/evals.md\``,
                `- \`${toPromptPath(layout.evaluationDirectory)}/rubrics.json\` (append only)`,
                `- \`${toPromptPath(layout.evaluationDirectory)}/gradient.json\``,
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
    return input.previousStages.map((record) => `- Stage ${STAGE_INDEX[record.id] + 1} (${record.id}) ended ${record.status}. ` +
        `Summary: ${truncate(record.summary || record.error, 400)}`);
}
function interventionLines(interventions) {
    return interventions.map((event) => `- ${event.kind} at ${event.at}: ${event.reason}`);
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
