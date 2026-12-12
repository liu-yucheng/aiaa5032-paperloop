// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Prompt construction for stages, configuration revisions, and the host agent. */
import path from "node:path";
import { TARGET_METRIC_IDS } from "./effects.js";
import { evaluatorPolicyLines } from "./evaluatorPolicy.js";
import { RUBRIC_POLICY_RULES } from "./rubrics.js";
import { CODE_STYLE_RULES, STAGES, CODER_COPY_RULES, CODER_DOCUMENTATION_RULES, CODER_LANGUAGE_RULES, CODER_LAYOUT_RULES, CODER_LIBRARY_RULES, CORE_PROMPT, BACKWARD_PASS_SECONDS, DEFAULT_STAGE_TIME_LIMITS, ENVIRONMENT_RULES, FORWARD_PASS_SECONDS, EVALUATION_RECORD_RULES, EXPLORATION_RULES, FEEDBACK_RULES, HOST_COMMAND_RULES, WRITE_BOUNDARY_RULES, INTEGRITY_RULES, APP_DATA_LANGUAGE_SPEC, NATURAL_LANGUAGE_RULES, LOSS_RULES, OUTPUT_CONTRACT, PYTHON_STYLE_RULES, REPORT_CONTENT_RULES, RESEARCH_TREE_RULES, SCALE_RULES, STAGE_IDS, STAGE_INDEX, TASKS, TEMPORARY_FILE_RULES, ASSETS_DIRECTORY_NAME, REPORT_HTML_FILE_NAME, REPORT_PAGE_RULES, } from "./constants.js";
import { toPromptPath } from "./paths.js";
import { renderSessionEnvironmentCommands } from "./environment.js";
import { stageRequirements, requirementLabel, VALIDATION_POLICY } from "./requirements.js";
import { formatTimeLimit } from "./timeLimits.js";
import { DEFAULT_EVALUATOR_WEIGHTS, formatWeights } from "./weights.js";
/** Coder evidence consumed by the Researcher when the run has a measured primary metric. */
const minimalMetricHandoff = "When the minimal run measures a scalar primary metric with a known seed and step count, " +
    "have the entry script save outputs/minimal/metrics.json. Include primary_metric, primary_value, " +
    "lower_is_better, seed, steps, and scale (minimal) from that executed run. Preserve its native outputs. " +
    "Omit this summary when the run cannot supply these fields.";
/** Render the full prompt for one stage attempt. */
export function renderStagePrompt(input) {
    const { stage, config } = input;
    const section = (title, lines) => `## ${title}\n\n${lines.filter((line) => line.trim() !== "").join("\n")}\n`;
    const parts = [
        `# PaperLoop stage ${stage.number} of ${STAGE_IDS.length}: ${stage.title}`,
        "",
        `You are the ${config.title} subagent. ${config.prompt.role}`,
        "",
    ];
    const constitution = input.constitution;
    if (constitution !== undefined) {
        parts.push(section("Constitutional rules (read-only)", [
            `These rules are read-only. You never change a file under \`configs_ro/\`, and you never`,
            `change a level, a limit, a target, an integrity rule, or a definition of the loss.`,
            `Your constitution allows at most ${constitution.maxPromptAppendCount} appended prompt`,
            `statements over your whole life.`,
            "",
            ...constitution.statements.map((statement) => `- ${statement.text} (\`${statement.id}\`)`),
        ]));
        const statements = config.promptStatements;
        parts.push(section("Evolved statements", [
            `The list is append-only, and it is the rule set that this pass follows. When two`,
            `statements contradict, the later statement wins. The number after each identifier is the`,
            `parameters version that added the statement.`,
            "",
            ...statements.map((statement) => `- [${statement.id}, v${statement.addedAtVersion}] ${statement.text}`),
        ]));
    }
    parts.push(section("Task", [
        config.prompt.task,
        "",
        stageGuidance(stage, input),
    ]));
    if ((stage.id === "self_eval" || stage.id === "self_evolve") &&
        input.learning !== undefined &&
        input.learning.length > 0) {
        parts.push(section("Learning evidence", input.learning));
    }
    parts.push(section("Session context", [
        `- Session identifier: \`${input.sessionId}\``,
        `- Attempt: ${input.attempt} of ${input.maxAttempts}`,
        `- Stage reference time limit: ${formatTimeLimit(input.referenceLimitSeconds)}. The`,
        `  plugin writes this value as a bookmark and never stops the stage at it. A stage that`,
        `  passes the value keeps its result, and the self-evaluation records one event. The`,
        `  human interrupts a stage that runs for too long.`,
        `- Configuration version in use: v${input.configVersion}`,
        `- Data split: ${input.split}`,
        `- Paper under study: \`${input.paper}\``,
        `- Original repository: ${input.repository === "" ? "not supplied" : `\`${input.repository}\``}`,
        ...(input.explorationRound === undefined
            ? []
            : [`- Exploration round: ${input.explorationRound} of 3`]),
        "- App data: the app data directory of this plugin.",
        `- Current workspace: \`${toPromptPath(path.dirname(input.layout.workspace))}\`.`,
        `- Paper workspace: \`${toPromptPath(input.layout.workspace)}\`.`,
    ]));
    if (input.resume !== undefined) {
        parts.push(section("Resume after a stop", resumeLines(input.resume)));
    }
    if (input.repair !== undefined) {
        parts.push(section("Repair pass", repairLines(input.repair)));
    }
    if (input.timeLimitEvents !== undefined && input.timeLimitEvents.length > 0) {
        parts.push(section("Time limit events", timeLimitEventLines(input.timeLimitEvents)));
    }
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
    parts.push(section("Validation rules the plugin runs", validationLines(stage, input)));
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
        `Language specification of the paper workspace: ${input.language}.`,
        "",
        "Every file that you write under the paper workspace follows that specification. " +
            "The specification replaces the default one when the caller names another " +
            "language or style.",
        "",
        `Language specification of the app data: ${APP_DATA_LANGUAGE_SPEC}. It has no exception.`,
        "",
        NATURAL_LANGUAGE_RULES,
        "",
        "Use the language of the paper for quoted text.",
    ]));
    parts.push(section("Code style and execution", [
        CODE_STYLE_RULES,
        "",
        PYTHON_STYLE_RULES,
        "",
        ENVIRONMENT_RULES,
        "",
        SCALE_RULES,
    ]));
    if (stage.subagent === "coder") {
        parts.push(section("Supported languages", [CODER_LANGUAGE_RULES]));
        parts.push(section("Code layout", [CODER_LAYOUT_RULES]));
        parts.push(section("Reused code", [CODER_COPY_RULES]));
        parts.push(section("Reusable library", [CODER_LIBRARY_RULES]));
        parts.push(section("Documentation website", [CODER_DOCUMENTATION_RULES]));
    }
    if (stage.subagent === "researcher" || stage.subagent === "coder") {
        parts.push(section("Exploration loop", [EXPLORATION_RULES]));
    }
    if (stage.subagent === "researcher") {
        parts.push(section("Report content", [REPORT_CONTENT_RULES]));
        parts.push(section("Research tree", [RESEARCH_TREE_RULES]));
    }
    if (stage.id === "self_eval") {
        parts.push(section("Evaluation record", [EVALUATION_RECORD_RULES]));
    }
    if (input.rubricLines !== undefined && input.rubricLines.length > 0) {
        parts.push(section("Referenced rubric (not authoritative)", [
            RUBRIC_POLICY_RULES,
            "",
            ...input.rubricLines,
        ]));
    }
    const evaluatorPolicy = evaluatorPolicyLines(stage.id, input.evaluatorOneShotEnabled === true);
    if (evaluatorPolicy.length > 0) {
        parts.push(section("Evaluator one-shot policy", evaluatorPolicy));
    }
    parts.push(section("Report page format", [REPORT_PAGE_RULES]));
    parts.push(section("Host command policy", [HOST_COMMAND_RULES]));
    parts.push(section("Write boundary", [
        WRITE_BOUNDARY_RULES,
        "",
        "Run these commands before the first command that installs a package. Each stage runs " +
            "in its own process, so export them again in each stage. The plugin deletes the " +
            "session temporary root after the stage sequence of the pass:",
        "",
        renderSessionEnvironmentCommands(input.layout),
    ]));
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
        ...(config.weights === undefined
            ? []
            : [
                "## Score weights",
                "",
                `- Weights: ${formatWeights(config.weights)}`,
                "- The score of one task is " +
                    "`(1 - weakest) * sum(weight * aspect) + weakest * min(aspect)`.",
                "- The five aspect weights sum to 1, and the weight `weakest` stays from 0 to 0.5.",
                "- The Evolver changes one weight by at most `evaluation.maxWeightStep` of " +
                    "`configs_ro/v<N>/rsi.json` in one version.",
                "",
            ]),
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
        ASSETS_DIRECTORY_NAME,
        REPORT_HTML_FILE_NAME,
        REPORT_PAGE_RULES,
        "",
        ...(config.name === "researcher"
            ? [
                "## Report content",
                "",
                REPORT_CONTENT_RULES,
                "",
                "## Research tree",
                "",
                RESEARCH_TREE_RULES,
                "",
            ]
            : []),
        "## Environment and device",
        "",
        ENVIRONMENT_RULES,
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
                "## Code layout",
                "",
                CODER_LAYOUT_RULES,
                "",
                "## Reused code",
                "",
                CODER_COPY_RULES,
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
        ...(config.name === "coder" || config.name === "researcher"
            ? ["## Exploration loop", "", EXPLORATION_RULES, ""]
            : []),
        ...(config.name === "evaluator"
            ? ["## Evaluation record", "", EVALUATION_RECORD_RULES, ""]
            : []),
        "## Validation rules the plugin runs",
        "",
        VALIDATION_POLICY,
        "",
        ...subagentRequirementLines(config.name),
        "",
        "## Host command policy",
        "",
        HOST_COMMAND_RULES,
        "",
        "## Write boundary",
        "",
        WRITE_BOUNDARY_RULES,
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
/**
 * Render the validation rules of every stage that one subagent owns.
 *
 * @param name The subagent name.
 * @returns One line for each rule, with the stage that owns it.
 */
function subagentRequirementLines(name) {
    const lines = [];
    for (const stage of STAGES) {
        if (stage.subagent !== name) {
            continue;
        }
        for (const requirement of stageRequirements(stage.id)) {
            lines.push(`- \`${stage.id}\` \`${requirementLabel(requirement)}\`: ${requirement.statement}`);
        }
    }
    return lines.length === 0 ? ["This subagent owns no stage rule."] : lines;
}
/** Return the system prompt section that the plugin adds to the host agent. */
export function renderSystemPromptSection() {
    return CORE_PROMPT;
}
/** Render the app-data README that explains the layout and the controls. */
export function renderAppReadme(layout, rsi, paperloop, weights = DEFAULT_EVALUATOR_WEIGHTS) {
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
        "`/paperloop_forward` is a training forward pass. It runs stages 1 to 7. It writes one",
        "`loss.json` per paper to `evals/pending/` and one gradient to `evolutions/pending/`.",
        "",
        "Stage 3 ends with the exploration analysis and writes",
        "`exploration/directions/decision.json`. When `exploreMore` is true, the Researcher also",
        "writes a code instruction in `exploration/instructions/`. The plugin then runs stage 4",
        "at `--minimal-scale` only and runs stage 3 again to analyze that round. The plugin runs",
        "at most `maxExplorationRounds` rounds and stops when the exploration budget is spent.",
        "",
        "`/paperloop_backward` applies a gradient. It writes the next parameters version and one",
        "`CHECKPOINT.json` in `configs_rw/v<N>/`.",
        "",
        "`/paperloop_validate` writes one `loss.json` per paper to `evals/validated/` and one",
        "decision to `evals/validated/decisions.json`. A validation loss that grows worse for the",
        "configured number of consecutive passes copies the best version to a new version. The",
        "default number is three passes, and the settings page sets it.",
        "",
        "`/paperloop_test` writes one `loss.json` per paper to `evals/tested/` and one report to",
        "`evals/tested/reports.json`. It changes no parameter.",
        "",
        "`/paperloop_feedback` appends human feedback to `evals/pending/<session>/feedback.json`,",
        "runs the evaluator again, and rewrites the pending gradient. It changes no parameter.",
        "",
        `- Language specification of the paper workspace: ${paperloop.language}`,
        "",
        "## Controls",
        "",
        `- Self-evaluation: ${rsi.self_evaluation_enabled ? "on" : "off"}`,
        `- Self-evolution: ${rsi.self_evolution_enabled ? "on" : "off"}`,
        `- Maximum retries per stage: ${rsi.maxRetries}`,
        `- Minimal scale limit: ${rsi.minimalScaleSeconds} seconds (hard maximum 30)`,
        `- Reduced scale limit: ${rsi.reducedScaleSeconds} seconds (hard maximum 120, used by no subagent)`,
        `- Full scale limit: ${rsi.fullScaleSeconds === 0 ? "no limit" : `${rsi.fullScaleSeconds} seconds`} ` +
            "(used by no subagent)",
        `- Pass reference wall clock: ${FORWARD_PASS_SECONDS} seconds for a forward, validation, ` +
            `or test pass; ${BACKWARD_PASS_SECONDS} seconds for a backward pass. Both values ` +
            `describe a machine with ${rsi.timeLimits.latencyAnchorMilliseconds} milliseconds of ` +
            `network latency and ${rsi.timeLimits.tokensPerSecondAnchor} tokens per second, and the ` +
            `plugin scales each value by the speed factor of the session. No pass stops at this value`,
        `- Speed factor: 1 + ${rsi.timeLimits.latencySensitivity} * (latency / ` +
            `${rsi.timeLimits.latencyAnchorMilliseconds} - 1) + ` +
            `${rsi.timeLimits.tokensPerSecondSensitivity} * ` +
            `(${rsi.timeLimits.tokensPerSecondAnchor} / speed - 1), clamped to ` +
            `[${rsi.timeLimits.minimumFactor}, ${rsi.timeLimits.maximumFactor}]`,
        `- Setup credit: a stage that reports \`setup_seconds\` does not charge that time to its ` +
            `overrun measurement, up to ${rsi.timeLimits.setupCreditSeconds} seconds per stage`,
        `- Evaluator score weights: ${formatWeights(weights)}`,
        `- Maximum change of one score weight in one version: ${rsi.evaluation.maxWeightStep}`,
        `- Exploration rounds: at most ${rsi.maxExplorationRounds}`,
        `- Exploration budget: ${rsi.explorationBudgetSeconds} seconds for all extra rounds`,
        "- Paper-scale reference: `--full-scale` matches the paper scale as a reference only",
        "- Stage reference time limits. No limit stops a stage, and a human interrupts a stage:",
        ...STAGE_IDS.map((id) => {
            const reference = rsi.stageTimeLimitSeconds[id] ?? DEFAULT_STAGE_TIME_LIMITS[id];
            return `  - ${id}: ${formatTimeLimit(reference)}`;
        }),
        `- Stage provider: \`${paperloop.agentProvider || "auto"}\``,
        "",
        "The plugin settings page can override the reference time limit of each stage. A setting",
        "value of 0 uses the value in the read-only configuration. A stage may finish after",
        "its reference limit and keep the result. The plugin never stops a stage. Interrupt the",
        "stage yourself when it runs for too long, and steer it in the next attempt.",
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
        "- Resume one stopped session: `/paperloop_resume [<session>] [--stage <id>]`",
        "- Help: `/paperloop_help [--topics <topics>]`",
        "- Factory reset: `/paperloop_clear_appdata --yes`",
        "- Inspect: the `paperloop_status`, `paperloop_audit`, and `paperloop_config` tools",
        "",
        "## Workspace hygiene",
        "",
        "A subagent writes a temporary file only under a directory whose basename starts",
        "with a dot. The path must match `**/.*/`. The subagent deletes every temporary",
        "file and every temporary directory before it returns. This cleanup includes each",
        "`venv/` directory and each `**/.venv/` directory outside `runtime/`, and each",
        "`__pycache__/`, `node_modules/`, and `target/` directory, because a runtime",
        "creates those names without a dot.",
        "",
        "The paper workspace holds one shared runtime at `runtime/`. The runtime holds",
        "`pyproject.toml`, `uv.lock`, `.venv/`, and `runtime.json`. Every code directory",
        "holds `activate_runtime_venv.ps1`, `activate_runtime_venv.sh`, and",
        "`activate_runtime_venv.cmd`, and each script activates the shared environment. The",
        "plugin prepares the runtime before the pass clock starts.",
        "",
        "The stage that finishes the paper deletes the shared virtual environment before it",
        "returns, so a finished paper workspace holds no `.venv/` directory. The subagent",
        "deletes the environment directory only, and it keeps `pyproject.toml`, `uv.lock`,",
        "`runtime.json`, and each activation script. One environment of one paper workspace",
        "costs about one gigabyte, so no pass leaves one behind. A later stage recreates the",
        "environment with `uv sync --project <runtime directory>`, which reads the lock file",
        "and the shared cache root. The plugin never deletes the shared cache root.",
        "",
        "The plugin scans the original code tree, the three code task trees, and the two",
        "report trees after each stage. A leftover path fails the validation, so the plugin",
        "sends one repair message. The audit reports it as the `workspace_hygiene` check.",
        "",
        "## Host command policy",
        "",
        "A host command policy checks every command before the command runs. It blocks a",
        "destructive command and a read of a secret file. Every stage prompt holds the same",
        "policy, so a subagent reads the policy before it acts.",
        "",
        HOST_COMMAND_RULES,
        "",
        "## Score weights",
        "",
        "The Evaluator configuration holds the field `weights` in",
        "`configs_rw/v<N>/evaluator/config.json`. It holds one weight for each of the five",
        "quality aspects and the weight `weakest`. The score of one task is",
        "`(1 - weakest) * sum(weight * aspect) + weakest * min(aspect)`. The Evolver may adjust a",
        "weight by at most `evaluation.maxWeightStep` of `configs_ro/v<N>/rsi.json` in one",
        "version, and the plugin rejects a larger change.",
        "",
        "## Validation and repair",
        "",
        "The stage prompt lists the rules that the validator checks. When a rule fails and the",
        "subagent returned OK, the plugin continues the same subagent session with one repair",
        "message that names the missing rules. The repair keeps the earlier work. A repair is",
        "not a retry. The plugin counts a retry only for a RETRY result or an agent error.",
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
    const rsi = input.rsi;
    const weights = input.config.weights ?? DEFAULT_EVALUATOR_WEIGHTS;
    switch (stage.id) {
        case "runtime_setup":
            return [
                "1. Read the paper PDF in the original paper directory. Find the code link in",
                "   the paper when the session did not supply a repository.",
                "2. Put the original source in the source directory of the original code tree.",
                "3. Debug the original code with the smallest possible modification. Record each",
                "   modification in `RUNTIME_NOTES.md`. The debugged code is a deliverable.",
                "4. Declare every dependency in the shared runtime manifest at",
                "   `runtime/pyproject.toml` with `uv add --project runtime <package>`. Do not add a",
                "   second `pyproject.toml` in a code directory. The shared runtime environment",
                "   serves every code directory, so one install serves every task.",
                "5. Add `main.py` to the original code root. It is the entry script of the",
                "   original code and it accepts `--minimal-scale`, `--reduced-scale`, and",
                "   `--full-scale`. It uses `--minimal-scale` by default.",
                "6. Run `main.py --minimal-scale` once to prove that the code runs. Finish as",
                "   fast as possible and within 30 seconds. Support a CPU-only device and a CPU",
                "   and GPU device. Repair import, dependency, device, and path errors.",
                "7. Do not run a reduced-scale or a full-scale experiment. Do not report a",
                "   computational result. You only prove that the code can run.",
                "8. Write `RUNTIME_NOTES.md` in the original code root directory. It must state",
                "   the exact command, the run time, the device, and every modification.",
                "9. Write `minimal_run.json` in the original code root directory with the fields",
                "   `scale` (the string `minimal`), `seconds`, `command`, `exitCode`, `device`,",
                "   `deviceSupport` (an array with `cpu` and `cpu+gpu`), `uv` (an object with",
                "   `used` true and the command), `status`, and `modifications`.",
            ].join("\n");
        case "reproduction_code":
            return [
                "1. Read the runtime notes, the original entry script, and the original source.",
                "2. Copy the debugged code into the reproduction code tree. Use the layout",
                "   `{source,inputs,outputs}` and keep the input data in `inputs/`.",
                "3. Keep the language of the original code. Refactor each reusable part into the",
                "   library `source/<package_name>/`. Write one documentation string for every",
                "   public function, type, module, and constant.",
                "4. Write one main entry script, `<main_script>`, outside the library directory,",
                "   with this interface:",
                "   `./<main_script> [--minimal-scale | --reduced-scale | --full-scale]`.",
                "   The script defaults to `--minimal-scale`. `--reduced-scale` runs within 120",
                "   seconds. `--full-scale` runs the experiment as the paper specifies, at a",
                "   similar scale to the original paper code. It is a reference, not a strict",
                "   requirement, and it has no time limit. You run `--minimal-scale` only.",
                "5. Generate the documentation website in `code/docs/` with an `index.html`",
                "   entry. Use a documentation generator. Do not hand-write the pages unless the",
                "   generator is absent or it fails on this project.",
                "6. Run the entry script twice at `--minimal-scale`. Each run must finish within 30",
                "   seconds. Do not run `--reduced-scale` and do not run `--full-scale`, because the",
                "   whole pass has a wall clock of 1080 seconds.",
                "7. Write `run_manifest.json` in the reproduction code root with the fields",
                "   `layout` (the string `source/inputs/outputs`), `runs` (one entry for each",
                "   run with `scale`, `command`, `seconds`, `exitCode`, and `device`),",
                "   `main_script`, `supports_scales` (all three flags), `language`, `library`,",
                "   `documentation` (an object with `generator`, `command`, and `index`),",
                "   `deviceSupport` (an array with `cpu` and `cpu+gpu`), `uv` (an object with",
                "   `used` true), `seed`, `outputs`, and `metric_key` (the name of the primary",
                "   metric, written before the run, so the report page quotes the same name).",
                "8. Do not claim a computational result. The manifest records the runs only.",
                minimalMetricHandoff,
            ].join("\n");
        case "reproduction_report": {
            const round = input.explorationRound ?? 0;
            const nextRound = round + 1;
            const assetDirectory = ASSETS_DIRECTORY_NAME;
            const steps = [
                "1. Read the reproduction code source, its run manifest, and the paper.",
                "2. Write a concise critical report about the computational results of the paper.",
                "   Compare each paper claim with the available evidence and name what the",
                "   evidence supports. Do not state a computational result of the paper as",
                "   reproduced; cite the paper result instead.",
                "3. Analyse the directions that the paper leaves open. The reproduction analysis",
                "   explores the paper up to three times, so select the first direction that a",
                "   minimal-scale experiment can test.",
                "4. Produce the report assets and save every file in the asset directory `" +
                    assetDirectory + "/`.",
                "   - A figure is a PNG or a JPEG image at or below 3840 by 2160 pixels.",
                "   - An animation is an animated GIF at or below 1920 by 1080 pixels, at or below",
                "     10 seconds, and at or below 15 frames per second. Use an animation only when",
                "     motion shows the result better than a still figure.",
                "   - Python with matplotlib writes both formats. Manim is one option for a",
                "     generated animation, and this stage does not need it.",
                "   - Do not copy an asset from the internet. Run each asset script under a hard",
                "     time limit, for example `timeout 180 python make_assets.py`. A script that",
                "     needs more than three minutes is too expensive: simplify the asset.",
                "5. Give every asset file one title. Write `assets/assets.json` with one item for",
                "   each asset file. An item has `file`, `title`, and `frontpage`. Mark exactly",
                "   one item with `frontpage: true`.",
                "6. Write `report.html` as one standalone page. Build it with one Python script",
                "   that writes the page text, so that the script inlines each asset.",
                "   - Put the style block and the script blocks in the page head, and let the page",
                "     body end with the direction section of step 7.",
                '   - Set the natural language text to `font-family: Cambria, Georgia, serif`.',
                '   - Set a code block to `font-family: "Cascadia Mono", Consolas, monospace`.',
                "   - Set mathematics to `font-family: XITS, Cambria, serif`.",
                "   - Render every formula with KaTeX. Write the formula as one span element with",
                "     the class `math` that holds the LaTeX source, and render every such span with",
                "     KaTeX in one inline script block that holds the KaTeX code itself.",
                "   - Inline the KaTeX style text in one style block. Do not use a link element and",
                "     do not use a script element with a source: the page must open with no network",
                "     access and no second file. Get the KaTeX files once with `npm pack katex` in",
                "     `.outputs/`, then paste the text of `dist/katex.min.js` and",
                "     `dist/katex.min.css` into the page.",
                "   - Embed every asset as one base64 data URI of the form",
                '     `<img src="data:image/png;base64,...">` or `<img src="data:image/gif;base64,...">`.',
                "     A relative path does not work, because the page carries its own assets.",
                "   - Put the title and the file name of each asset in the text below its image.",
                "   - Use IEEE numbered citations in square brackets.",
                "   - Keep the page close to a printed report: a text column near 46 em, a line",
                "     height near 1.5, numbered sections, and one numbered caption per asset.",
            ];
            steps.push("6a. Add one `research tree` section to the page before the direction section.", "    The section holds the bounded research tree of the recorded work: at most 40", "    nodes, at most 3 children per node, and depth 3. A node states a verdict, a", "    rationale, and its evidence. A retained node also states a hypothesis and an", "    experiment. A pruned node has no children. Render the tree as one inline", "    interactive diagram with one button per node, one detail panel, a control that", "    shows or hides the pruned nodes, a previous button and a next button for the", "    priority order, and a parent path. Keep a nested-list copy for a reader", "    without JavaScript. Embed the same tree as inert application/json inside the page.", "    Use an object with root. Each node has id, title, rationale, verdict (keep or prune),", "    evidence (source and finding), and children. Use root for the root id. For retained", "    directions include hypothesis and experiment with change, control, measure, and successCriterion.", "    Select the first retained non-root direction in preorder when handing off a direction.");
            if (round === 0) {
                steps.push("7. End the page body with one heading that contains the words `exploration", "   direction`. Under that heading, state the one selected direction, the gap", "   that it addresses, and the smallest experiment that can test it.");
            }
            else {
                steps.push("7. End the page body with the heading that contains the words `exploration", "   direction`. Replace its text with the analysis of round " + String(round) +
                    ": what the round shows, what it does not show, and whether the direction is", "   worth one more round. Keep one selected direction in the report.");
            }
            steps.push("8. Write `" + toPromptPath(layout.explorationDecision) + "` with the fields", "   `schemaVersion` (the number 1), `round` (the number " + String(round) + "),", "   `exploreMore` (a boolean), `selectedDirection` (the same direction as the", "   report), and `reason` (one sentence).", ...(round > 0 ? [
                "8a. If the Coder supplies exploration/code/outputs/minimal/metrics.json,",
                "    record comparison in decision.json. Use metric, control, candidate, and outcome (improved,",
                "    regressed, tied, or insufficient). Explain how this observation affects the selected direction.",
                "    A missing matched control permits an insufficient outcome. Omit unsupported numeric claims.",
            ] : []), "9. When `exploreMore` is true, you delegate the coding of the next round to the", "   Coder. Write one instruction page in `" +
                toPromptPath(layout.explorationInstructions) + "` and name it `round_" +
                String(nextRound) + ".html`. The page names the selected direction, the", "   question of the round, the input data, the expected output, and the run", "   command. It is one standalone HTML page with the same typography and the same", "   KaTeX rule as `report.html`, and it embeds its own figures. Do not write code", "   yourself.", "10. When `exploreMore` is true, also write `directions.md` in the directions", "    directory. It lists the next round of candidate directions, one per line,", "    with one sentence for each.", "11. Read `report.html` back with a Python script and check that it holds one", "    base64 value for each asset file, the title of each asset file, the KaTeX", "    output, the Cambria, Cascadia Mono, and XITS font rules, the research tree,", "    and the direction statement.", "12. Keep the stage within 25 tool calls. Return the JSON result.");
            return steps.join("\n");
        }
        case "exploration_code":
            return [
                `1. Read the instruction file of round ${input.explorationRound ?? 1} in`,
                `   \`${toPromptPath(layout.explorationInstructions)}\`, the decision in`,
                `   \`${toPromptPath(layout.explorationDecision)}\`, and the report in`,
                `   \`${toPromptPath(layout.reproductionReport)}\`.`,
                "2. State the question of this round in one sentence before you write code.",
                "3. Copy the components that you need from the reproduction code. Do not modify",
                "   the reproduction code.",
                "4. Write the experiment in the exploration code tree. Use the layout",
                "   `{source,inputs,outputs}`. Refactor each reusable part into the library",
                "   `source/<package_name>/`. Keep the language of the reproduction code.",
                "5. Write one main entry script with the three scale flags. It defaults to",
                "   `--minimal-scale`.",
                "6. Generate the documentation website in `code/docs/` with an `index.html` entry.",
                `7. Draw the figures that this round needs in \`${toPromptPath(layout.explorationAssets)}\``,
                `   and name each file in \`${toPromptPath(layout.explorationAssetIndex)}\`. The`,
                "   figure aspect reads the index of all three tasks.",
                "8. Run the entry script once at `--minimal-scale` only. The run must finish",
                "   within 30 seconds. Do not run `--reduced-scale` or `--full-scale`.",
                "9. Write `run_manifest.json` with the same fields as a reproduction manifest,",
                "   with exactly one entry in `runs`, with `metric_key`, and with the field",
                "   `exploration_direction` that repeats the selected direction.",
                "10. A negative result is a valid result. Do not invent a number.",
                minimalMetricHandoff,
            ].join("\n");
        case "innovation_code":
            return [
                `1. Read the selected direction in \`${toPromptPath(layout.explorationDecision)}\``,
                "   and the reports in the reproduction and the exploration trees.",
                "2. State the hypothesis in one sentence before you write code.",
                "3. Copy the components that you need from the reproduction code. Do not modify",
                "   the reproduction code.",
                "4. Write the experiment in the innovation code tree. Use the layout",
                "   `{source,inputs,outputs}`. Keep the language of the reproduction code.",
                "5. Refactor each reusable part into the library `source/<package_name>/`. Write",
                "   one documentation string for every public function, type, module, and constant.",
                "6. Write one main entry script with the three scale flags. It defaults to",
                "   `--minimal-scale`. `--reduced-scale` runs within 120 seconds. `--full-scale`",
                "   runs at a similar scale to the paper code and is a reference only.",
                "7. Generate the documentation website in `code/docs/` with an `index.html` entry.",
                "8. Run the entry script twice at `--minimal-scale`. Each run must finish within 30",
                "   seconds. Do not run `--reduced-scale` and do not run `--full-scale`.",
                "9. Write `run_manifest.json` with the same fields as a reproduction manifest and",
                "   with the fields `innovation_direction` and `hypothesis`.",
                "10. A negative result is a valid result. Do not invent a number.",
            ].join("\n");
        case "innovation_report":
            return [
                "This stage is a writing stage. Do not train, evaluate, or rerun the experiment.",
                "1. Reuse the evidence that already exists: the run manifest, the outputs, and the",
                "   assets directory of the reproduction report. Produce an asset only when the",
                "   innovation result has no usable figure.",
                `2. Write \`${REPORT_HTML_FILE_NAME}\` in the innovation report directory before`,
                "   any optional work. Explain the hypothesis, the method, the recorded runs, what",
                "   the evidence proves, what it does not prove, the limits, and the next step.",
                "2a. Add one `research tree` section to the page. It records the innovation",
                "    attempt and the next directions. The tree has at most 40 nodes, at most 3",
                "    children per node, and depth 3. A retained node states a hypothesis and an",
                "    experiment. A pruned node has no children. Keep the evidence separate from",
                "    the hypothesis. Render the tree as one inline interactive diagram with one",
                "    button per node and one detail panel, and keep a nested-list copy for a reader",
                "    without JavaScript.",
                "3. Clearly distinguish the explored innovation direction from the directions of",
                "   the original paper. Write the words `innovation direction` and `original",
                "   paper` in the same section, because the check reads the visible text of the",
                "   page.",
                "4. Produce the assets with the rules of the reproduction report: a figure is a",
                "   PNG or a JPEG image at or below 3840 by 2160 pixels, and an animated GIF is at",
                "   or below 1920 by 1080 pixels, at or below 10 seconds, and at or below 15",
                "   frames per second. Write `assets/assets.json` with one `file`, one `title`,",
                "   and one `frontpage` value for each asset. Run the asset script under a hard",
                "   time limit, for example `timeout 180 python make_assets.py`.",
                "5. Build the page with one Python script: the fonts Cambria, Cascadia Mono, and",
                "   XITS, KaTeX for every formula, one inline `<style>` block, the inline",
                "   `<script>` blocks of the page and the research tree, and one base64 data URI of the form",
                "   `<img src=\"data:image/png;base64,...\">` or `<img src=\"data:image/gif;base64,...\">`",
                "   for every asset. The page must open",
                "   with no network access and no second file.",
                "6. Check that each asset has one numbered caption and that the text names the",
                "   source file of the asset.",
                "7. Keep the stage within 25 tool calls. Do not write a new analysis script.",
                "8. Delete the shared virtual environment before you return. This stage finishes the",
                "   paper, and one environment of one paper workspace costs about one gigabyte.",
                "   - Delete `runtime/.venv/` only, one explicit path per command, for example",
                "     `rm -r runtime/.venv` in a POSIX shell or",
                "     `Remove-Item -Recurse runtime/.venv` in PowerShell.",
                "   - Keep `runtime/pyproject.toml`, `runtime/uv.lock`, and `runtime/runtime.json`,",
                "     because a later stage recreates the environment from them with `uv sync",
                "     --project runtime`.",
                "   - Delete no file outside the `runtime/` directory, and report the deletion in",
                "     your stage notes.",
                "9. Return the JSON result. The result is more important than more analysis.",
            ].join("\n");
        case "self_eval":
            return [
                "This stage is an evaluation stage. Do not rerun an experiment or a plot script.",
                `1. Read the session state at \`${toPromptPath(layout.currentRunFile)}\`.`,
                "2. Read the recorded interventions. Do not invent an intervention.",
                "3. Judge the five tasks of the course project:",
                ...TASKS.map((task) => `   - Task ${task.number} (${task.title}) owns ${task.stages.join(", ")}.`),
                "3a. The JSON task identifier is an integer, not a quoted string. Use this task/stage map:",
                ...TASKS.map((task) => `    ${task.number}: ${task.stages[0]}.`),
                "    Sum the five numeric humanHours values for totals.humanHours before writing both records.",
                "4. Score each final product on the five quality aspects: completion,",
                "   correctness, depth, presentation, and reproducibility. Score each aspect from",
                "   0 to 5, and write one concise critical evaluation. Cite at least one existing",
                "   file for each score. The overall qualityScore must stay within 1.0 of the",
                `   weighted aspect score, which uses the weights ${formatWeights(weights)} from the`,
                "   read-only evaluation configuration.",
                "4a. Read the recorded time limit events. A stage that finished after its reference",
                "    time limit kept its result. Name that event in the critical evaluation. Do not",
                "    lower the aspect score of a product that the stage completed.",
                "4b. No limit stops a stage. A human interrupt records one interruption, and a fresh",
                "    attempt counts as a retry. Name the retry in the critical evaluation of the task",
                "    that owns the stage.",
                "5. Estimate the human hours of each task and the total human hours. Give your",
                "   highest possible underestimation and name the work that dominates each",
                "   estimate in one sentence.",
                "6. Report no metric about the foundation model. The plugin measures the maturity of",
                "   the prompt and of the configuration of each subagent from its own files.",
                `7. Write \`evals.json\`, \`evals.md\`, and \`gradient.json\` to ` +
                    `\`${toPromptPath(layout.evaluationDirectory)}\`. Do not write \`rubrics.json\`.`,
                "8. The gradient is the evolution plan input. Use the fields `session_id`, `topic`,",
                "   `evidence_summary`, `weakness`, `proposed_changes` (one entry for each",
                "   subagent that the evidence concerns, with `subagent`, `change`, `reason`,",
                "   `expected_effect`, `target_metric`, `expected_direction`, and",
                "   `expected_change`), `risks`, and `decision` (the string `apply` or `keep`).",
                "8a. `target_metric` is one identifier from this list: " +
                    TARGET_METRIC_IDS.join(", ") + ".",
                "    `expected_direction` is `up` or `down`. `expected_change` is the size of the",
                "    move in the unit of the metric. The plugin measures the metric before and after",
                "    the change, so name a metric that the audit writes and a size that the change",
                "    can cause. A change without a target metric is unmeasurable and cannot be",
                "    applied.",
                "8b. Read the learning evidence of this session. When a measured change missed its",
                "    target, state the miss in `weakness` and propose a revert or a different lever.",
                "    Do not propose a change that an earlier plan already proposed and that missed.",
                "8c. Do not propose a change to a stage time limit, a scale limit, an exploration",
                "   round limit, an evaluation target, or an integrity rule.",
                "9. Delete the shared virtual environment `runtime/.venv/` when it is still present,",
                "   and keep `runtime/pyproject.toml`, `runtime/uv.lock`, and `runtime/runtime.json`.",
                "   The environment costs about one gigabyte for each paper, and the paper is",
                "   complete. Do not delete a file outside the `runtime/` directory.",
                "10. Keep the stage within 20 tool calls. Return the JSON result when the files",
                "   exist.",
            ].join("\n");
        case "self_evolve":
            return [
                "This stage is a configuration stage. Do not rerun a stage or an evaluation.",
                `1. Read the pending plan in \`${toPromptPath(layout.evolutionDirectory)}\` and the ` +
                    "five current subagent configurations of this revision.",
                "2. Name the one measured weakness that the evidence supports. Read the level-2 loss of",
                "   the subagent and the level-3 aspect that carries the largest loss.",
                `3. Write the next revision to \`${toPromptPath(layout.configsReadWrite)}/v${input.nextConfigVersion}\`.` +
                    " Copy the five subagent directories of the current revision first, then change them.",
                "3a. Append prompt statements to `<subagent>/prompts.json`. The field `statements` is an",
                "    append-only list. Add an entry at the end with a new `id`, the text, and",
                `    \`"addedAtVersion": ${input.nextConfigVersion}\`. Never remove, reorder, or rewrite an earlier`,
                "    entry, and never reuse an identifier. When two statements contradict, the later one",
                "    wins. Read `configs_ro/v<N>/<subagent>/constitution.json` for",
                "    `maxPromptAppendCount`, the largest number of statements that one subagent may append",
                "    over its whole life.",
                "3b. For a sampling change, adjust one value in `<subagent>/config.json` under the field `sampling` by at",
                "    most the `maxStep` of that parameter in the constitution. Every value must stay inside",
                "    the range `minimum` to `maximum` of the constitution.",
                "3c. For a scoring change, adjust a level-2 loss weight in `<subagent>/loss-weights.json` and a level-1 loss",
                "    weight in `v<N>/loss-weights.json`. One weight moves by at most the `maxStep` of its",
                "    level, and the weights of one level sum to 1. Read `configs_ro/v<N>/loss/definitions.json`",
                "    for the aspects of level 3 and for `levelOneMaxStep`.",
                "    When testing one Researcher prompt change, keep sampling and all score weights fixed.",
                "3d. Write `<subagent>/config.json` and `<subagent>/prompt.md` for all five subagents.",
                "    `prompt.md` is the rendered copy of the statements; the statements are the source.",
                "4. Do not change a stage time limit, a scale limit, an exploration round limit, an",
                "   evaluation target, a loss definition, an aspect definition, or an integrity rule. A",
                "   proposal that only improves how a metric looks is invalid.",
                "5. Never change a file under `configs_ro/`. Never edit a loss record, an evaluation record,",
                "   a gradient, a checkpoint, or a state file.",
                "6. Write `EVOLUTION.md` in the new revision. It must name the plan, the appended",
                "   statement, the weight change, the sampling change, the reason, the expected effect on a",
                "   level-3 aspect, and the rollback condition.",
                "7. Keep or revert is a valid decision. State it.",
                "8. Keep the stage within 20 tool calls.",
            ].join("\n");
        default:
            return "";
    }
}
/**
 * Render the resume instruction of one attempt.
 *
 * A resume continues the work that already exists. The subagent must inspect the workspace
 * before it writes, and it must not repeat a finished step. The plugin treats a manual
 * interrupt as no human intervention, so a resume is not a penalty.
 */
function resumeLines(resume) {
    const cause = resume.interruption === "manual"
        ? "A human interrupted the earlier attempt of this stage."
        : "The earlier attempt of this stage failed, or it reached its time limit.";
    const lines = [
        cause,
        `The human asked the plugin to resume the stage from where it stopped. Reason: ${resume.reason}`,
        "1. Read the existing files under the paper workspace before you write anything.",
        "2. Keep every file that is already correct. Do not repeat a step whose product exists.",
        "3. Continue with the first required artifact that is absent or incomplete.",
        "4. Re-run a command only when the earlier attempt left no usable output.",
    ];
    if (resume.childId !== "") {
        lines.push(`The earlier attempt used the subagent session \`${resume.childId}\` with the provider ` +
            `\`${resume.provider}\`. The provider may continue that session. When it starts a new ` +
            "session instead, follow the steps above.");
    }
    return lines;
}
/**
 * Render the one repair message that continues the same subagent session.
 *
 * The message names the validation rules that failed. It is not a retry: the work that the
 * earlier pass produced stays, and the subagent completes the missing rules only.
 */
function repairLines(repair) {
    return [
        "The plugin ran the validation rules when the earlier pass ended. These rules failed:",
        "",
        ...repair.missing.map((rule) => `- ${rule}`),
        "",
        `1. Read the files that already exist under the paper workspace.`,
        "2. Keep every file that satisfies its rule. Do not repeat a finished step.",
        "3. Complete only the rules above. Do not rewrite a file that already passes.",
        "4. This is one repair pass. The plugin sends no further repair pass for this attempt.",
        "5. Return the JSON result again when the rules pass.",
    ];
}
/** Render the recorded time limit events of this session. */
function timeLimitEventLines(events) {
    return events.map((event) => `- ${event.stage} attempt ${event.attempt} spent ${formatTimeLimit(event.elapsedSeconds)} ` +
        `against a reference limit of ${formatTimeLimit(event.softSeconds)}; ` +
        `outcome ${event.outcome}.`);
}
function pathLines(input) {
    const layout = input.layout;
    const paths = [
        `- App data: \`${toPromptPath(layout.appData)}\``,
        `- Current workspace: \`${toPromptPath(path.dirname(layout.workspace))}\``,
        `- Paper workspace: \`${toPromptPath(layout.workspace)}\``,
        `- Session state: \`${toPromptPath(layout.currentRunFile)}\``,
        `- Read-only configuration: \`${toPromptPath(layout.configsReadOnly)}\``,
        `- Pending evaluation directory: \`${toPromptPath(layout.evaluationDirectory)}\``,
        `- Pending evolution directory: \`${toPromptPath(layout.evolutionDirectory)}\``,
        `- Original paper: \`${toPromptPath(layout.originalPaper)}\``,
        `- Session temporary root: \`${toPromptPath(layout.temporaryRoot)}\``,
        `- Shared runtime root: \`${toPromptPath(layout.runtimeDirectory)}\``,
        `- Shared runtime environment: \`${toPromptPath(layout.runtimeEnvironment)}\``,
        `- Shared runtime manifest: \`${toPromptPath(layout.runtimeManifest)}\``,
        `- Shared download cache root: \`${toPromptPath(layout.sharedCache)}\``,
    ];
    const stagePaths = {
        runtime_setup: [
            ["Original code root", layout.originalCode],
            ["Original source", layout.originalSource],
            ["Entry script of the original code", layout.originalMainScript],
            ["Shared runtime manifest", layout.runtimeManifest],
            ["Shared runtime environment", layout.runtimeEnvironment],
        ],
        reproduction_code: [
            ["Reproduction code root", layout.reproductionCode],
            ["Reproduction source", layout.reproductionSource],
            ["Reproduction inputs", layout.reproductionInputs],
            ["Reproduction outputs", layout.reproductionOutputs],
            ["Reproduction documentation", layout.reproductionDocs],
            ["Original code root", layout.originalCode],
        ],
        reproduction_report: [
            ["Reproduction source", layout.reproductionSource],
            ["Reproduction inputs", layout.reproductionInputs],
            ["Reproduction outputs", layout.reproductionOutputs],
            ["Report directory", layout.reproductionReport],
            ["Report page", layout.reproductionReportPage],
            ["Asset directory", layout.reproductionAssets],
            ["Asset index", layout.reproductionAssetIndex],
            ["Direction directory", layout.explorationDirections],
            ["Instructions directory", layout.explorationInstructions],
        ],
        exploration_code: [
            ["Exploration code root", layout.explorationCode],
            ["Exploration source", layout.explorationSource],
            ["Exploration inputs", layout.explorationInputs],
            ["Exploration outputs", layout.explorationOutputs],
            ["Exploration documentation", layout.explorationDocs],
            ["Instruction directory", layout.explorationInstructions],
            ["Decision file", layout.explorationDecision],
            ["Reproduction source", layout.reproductionSource],
        ],
        innovation_code: [
            ["Innovation code root", layout.innovationCode],
            ["Innovation source", layout.innovationSource],
            ["Innovation inputs", layout.innovationInputs],
            ["Innovation outputs", layout.innovationOutputs],
            ["Innovation documentation", layout.innovationDocs],
            ["Decision file", layout.explorationDecision],
            ["Reproduction source", layout.reproductionSource],
        ],
        innovation_report: [
            ["Innovation source", layout.innovationSource],
            ["Innovation inputs", layout.innovationInputs],
            ["Innovation outputs", layout.innovationOutputs],
            ["Report directory", layout.innovationReport],
            ["Report page", layout.innovationReportPage],
            ["Asset directory", layout.innovationAssets],
            ["Asset index", layout.innovationAssetIndex],
            ["Reproduction report", layout.reproductionReport],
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
                `- \`${toPromptPath(layout.runtimeManifest)}\` with every dependency`,
                `- \`activate_runtime_venv.{ps1,sh,cmd}\` in each code directory`,
                `- \`${toPromptPath(layout.originalMainScript)}\` with the three scale flags`,
                `- \`${toPromptPath(layout.originalNotes)}\``,
                `- \`${toPromptPath(layout.originalMinimalRun)}\` with scale "minimal"`,
                `- A copy of the paper PDF in \`${toPromptPath(layout.originalPaper)}\``,
            ];
        case "reproduction_code":
            return [
                `- Readable source tree: \`${toPromptPath(layout.reproductionSource)}\``,
                `- Input data in \`${toPromptPath(layout.reproductionInputs)}\``,
                `- Run outputs in \`${toPromptPath(layout.reproductionOutputs)}\``,
                `- A main entry script with the three scale flags`,
                `- The reusable library in \`${toPromptPath(layout.reproductionSource)}/<package_name>/\``,
                `- The documentation website with its entry at \`${toPromptPath(layout.reproductionDocs)}/index.html\``,
                `- \`run_manifest.json\` in \`${toPromptPath(layout.reproductionCode)}\` with two runs`,
                "- `deviceSupport` with `cpu` and `cpu+gpu`, and `uv.used` true",
            ];
        case "reproduction_report":
            return [
                `- \`${toPromptPath(layout.reproductionReportPage)}\` as one standalone page`,
                "- A final heading that contains the words `exploration direction`",
                `- One or more figures or animations in \`${toPromptPath(layout.reproductionAssets)}\``,
                `- \`${toPromptPath(layout.reproductionAssetIndex)}\` with one title for each asset file`,
                "- The title and the file name of every asset file in the page text",
                "- The Cambria, Cascadia Mono, and XITS font rules and KaTeX for every formula",
                `- \`${toPromptPath(layout.explorationDecision)}\` with this round number`,
                `- \`${toPromptPath(layout.explorationInstructions)}/round_${(input.explorationRound ?? 0) + 1}.html\`` +
                    " when one more round is needed",
                `- \`${toPromptPath(layout.explorationDirectionsFile)}\` when one more round is needed`,
            ];
        case "exploration_code":
            return [
                `- Experiment source in \`${toPromptPath(layout.explorationSource)}\``,
                `- Input data in \`${toPromptPath(layout.explorationInputs)}\``,
                `- Run outputs in \`${toPromptPath(layout.explorationOutputs)}\``,
                `- A main entry script with the three scale flags`,
                `- The documentation website with its entry at \`${toPromptPath(layout.explorationDocs)}/index.html\``,
                `- The instruction page \`${toPromptPath(layout.explorationInstructions)}/round_${input.explorationRound ?? 1}.html\``,
                `- \`run_manifest.json\` in \`${toPromptPath(layout.explorationCode)}\` with one minimal run`,
                "- The `exploration_direction` field in the manifest",
            ];
        case "innovation_code":
            return [
                `- Experiment source in \`${toPromptPath(layout.innovationSource)}\``,
                `- Input data in \`${toPromptPath(layout.innovationInputs)}\``,
                `- Run outputs in \`${toPromptPath(layout.innovationOutputs)}\``,
                `- A main entry script with the three scale flags`,
                `- The documentation website with its entry at \`${toPromptPath(layout.innovationDocs)}/index.html\``,
                `- \`run_manifest.json\` in \`${toPromptPath(layout.innovationCode)}\` with two runs`,
                "- The `innovation_direction` and `hypothesis` fields in the manifest",
            ];
        case "innovation_report":
            return [
                `- \`${toPromptPath(layout.innovationReportPage)}\` as one standalone page`,
                `- One or more figures or animations in \`${toPromptPath(layout.innovationAssets)}\``,
                `- \`${toPromptPath(layout.innovationAssetIndex)}\` with one title for each asset file`,
                "- A section that distinguishes the innovation direction from the paper directions",
            ];
        case "self_eval":
            return [
                `- \`${toPromptPath(layout.evaluationDirectory)}/evals.json\``,
                `- \`${toPromptPath(layout.evaluationDirectory)}/evals.md\``,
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
/**
 * Render the validation rules that the plugin checks when the stage ends.
 *
 * The subagent reads the same rules that the validator applies, so a stage does not fail
 * on an unstated requirement. The plugin sends the missing rules back as one repair
 * message in the same session.
 */
function validationLines(stage, input) {
    const rules = stageRequirements(stage.id).map((requirement) => `- \`${requirementLabel(requirement)}\`: ${requirement.statement}`);
    const lines = [
        "The plugin checks these rules when this stage ends. Check them before you return.",
        "",
        ...rules,
        "",
        VALIDATION_POLICY,
    ];
    if (stage.id === "self_eval" && input.feedback.length > 0) {
        lines.push("", "The plugin also checks that `gradient.json` answers each human feedback entry with " +
            "a matching `feedback_id`.");
    }
    return lines;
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
