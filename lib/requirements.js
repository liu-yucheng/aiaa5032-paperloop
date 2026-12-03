// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** The requirements that every stage must satisfy. */
const COMMON_REQUIREMENTS = [
    {
        id: "workspace_hygiene",
        statement: "The session workspace holds no temporary file and no temporary directory. " +
            "Delete every cache, virtual environment, and scratch file before you return. " +
            "Delete one explicit path per command with `rm PATH` or `rm -r PATH` inside the " +
            "paper workspace, because the host command policy blocks a broader deletion.",
    },
    {
        id: "write_boundary",
        statement: "No text file of the paper workspace sets `UV_PROJECT_ENVIRONMENT`, `UV_CACHE_DIR`, " +
            "`PIP_CACHE_DIR`, or `VIRTUAL_ENV` to a path outside the four write roots: the DSH " +
            "workspace, the paper sub-workspace, the app data directory, and the temporary " +
            "directory of the system. A virtual environment and a tool cache live in the session " +
            "temporary root, because the plugin deletes that root after the stage sequence.",
    },
];
/** The requirements of one stage, in the order that the runner checks them. */
export const STAGE_REQUIREMENTS = {
    runtime_setup: [
        {
            id: "runtime_source",
            statement: "The original code tree holds at least one supported source file.",
        },
        {
            id: "runtime_manifest",
            statement: "`pyproject.toml` is present in the `runtime` directory of the paper sub-workspace.",
        },
        {
            id: "runtime_entry",
            statement: "`main.py` is present in the original code root and accepts `--minimal-scale`, " +
                "`--reduced-scale`, and `--full-scale`.",
        },
        {
            id: "runtime_notes",
            statement: "`RUNTIME_NOTES.md` is present in the original code root.",
        },
        {
            id: "runtime_minimal_run",
            statement: "`minimal_run.json` is present in the original code root with `scale` set to " +
                "`minimal`, a `seconds` value at or below the minimal-scale limit, `exitCode` 0, " +
                "`deviceSupport` with `cpu` and `cpu+gpu`, and `uv.used` true.",
        },
        {
            id: "runtime_paper",
            statement: "The original paper directory holds at least one valid PDF.",
        },
        ...COMMON_REQUIREMENTS,
    ],
    reproduction_code: [
        {
            id: "reproduction_source",
            statement: "The reproduction code tree holds at least one supported source file.",
        },
        {
            id: "reproduction_docs",
            statement: "The reproduction documentation website has an entry at `code/docs/index.html`.",
        },
        {
            id: "reproduction_manifest",
            statement: "`run_manifest.json` of the reproduction code holds two minimal-scale run records " +
                "with `seconds` at or below the minimal-scale limit, `deviceSupport` for `cpu` and " +
                "`cpu+gpu`, and `uv.used` true.",
        },
        ...COMMON_REQUIREMENTS,
    ],
    reproduction_report: [
        {
            id: "reproduction_report_page",
            statement: "The reproduction report directory holds one standalone `report.html` page that " +
                "embeds every figure and every animation as a base64 data URI and loads no " +
                "external resource.",
        },
        {
            id: "reproduction_direction_heading",
            statement: "The final heading of `report.html` contains the words `exploration direction`.",
        },
        {
            id: "reproduction_decision",
            statement: "`exploration/directions/decision.json` holds the fields `schemaVersion`, `round`, " +
                "`exploreMore`, `selectedDirection`, and `reason`, and `round` equals the current " +
                "exploration round.",
        },
        {
            id: "reproduction_next_instruction",
            statement: "When `exploreMore` is true, `exploration/instructions/round_<next>.html` exists for " +
                "the next round and it is a standalone HTML page.",
        },
        {
            id: "reproduction_assets",
            statement: "`assets/` of the reproduction report holds one or more figures at or below 3840 by " +
                "2160 pixels and animations in GIF format at or below 1920 by 1080 pixels, 10 " +
                "seconds, and 15 frames per second, and `assets/assets.json` gives every asset one " +
                "title and one item with `frontpage: true`.",
        },
        {
            id: "reproduction_asset_reference",
            statement: "`report.html` contains the title and the file name of every asset of the " +
                "reproduction report.",
        },
        ...COMMON_REQUIREMENTS,
    ],
    exploration_code: [
        {
            id: "exploration_source",
            statement: "The exploration code tree holds at least one supported source file.",
        },
        {
            id: "exploration_docs",
            statement: "The exploration documentation website has an entry at `code/docs/index.html`.",
        },
        {
            id: "exploration_instruction",
            statement: "`exploration/instructions/round_<current>.html` exists for the current exploration " +
                "round and it is a standalone HTML page.",
        },
        {
            id: "exploration_manifest",
            statement: "`run_manifest.json` of the exploration code holds exactly one minimal-scale run " +
                "record at or below the minimal-scale limit, `deviceSupport` for `cpu` and " +
                "`cpu+gpu`, `uv.used` true, and a non-empty `exploration_direction`.",
        },
        {
            id: "exploration_stability",
            statement: "The reproduction code tree is unchanged since the reproduction code stage. Copy " +
                "the parts that you need and do not edit the reproduction tree.",
        },
        ...COMMON_REQUIREMENTS,
    ],
    innovation_code: [
        {
            id: "innovation_source",
            statement: "The innovation code tree holds at least one supported source file.",
        },
        {
            id: "innovation_docs",
            statement: "The innovation documentation website has an entry at `code/docs/index.html`.",
        },
        {
            id: "innovation_manifest",
            statement: "`run_manifest.json` of the innovation code holds two minimal-scale run records at " +
                "or below the minimal-scale limit, `deviceSupport` for `cpu` and `cpu+gpu`, " +
                "`uv.used` true, and a non-empty `innovation_direction`.",
        },
        {
            id: "innovation_stability",
            statement: "The reproduction code tree is unchanged since the reproduction code stage. Copy " +
                "the parts that you need and do not edit the reproduction tree.",
        },
        ...COMMON_REQUIREMENTS,
    ],
    innovation_report: [
        {
            id: "innovation_report_page",
            statement: "The innovation report directory holds one standalone `report.html` page that embeds " +
                "every figure and every animation as a base64 data URI and loads no external resource.",
        },
        {
            id: "innovation_direction_section",
            statement: "`report.html` names the innovation direction and the directions of the original paper.",
        },
        {
            id: "innovation_assets",
            statement: "`assets/` of the innovation report holds one or more figures at or below 3840 by " +
                "2160 pixels and animations in GIF format at or below 1920 by 1080 pixels, 10 " +
                "seconds, and 15 frames per second, and `assets/assets.json` gives every asset one " +
                "title and one item with `frontpage: true`.",
        },
        {
            id: "innovation_asset_reference",
            statement: "`report.html` contains the title and the file name of every asset of the innovation " +
                "report.",
        },
        ...COMMON_REQUIREMENTS,
    ],
    self_eval: [
        {
            id: "self_evaluation_files",
            statement: "`evals.json`, `evals.md`, and `gradient.json` are present in the evaluation directory.",
        },
        {
            id: "self_evaluation_record",
            statement: "`evals.json` follows the evaluation record rules: one record for each of the five " +
                "tasks, five aspect scores from 0 to 5, a critical evaluation, human hours, and one " +
                "existing evidence file per task; `evals.md` shows every task, score, and human hour.",
        },
        {
            id: "self_evaluation_feedback",
            statement: "`gradient.json` answers every human feedback record with one entry that names its " +
                "`feedback_id`.",
        },
        ...COMMON_REQUIREMENTS,
    ],
    self_evolve: [
        {
            id: "self_evolution_revision",
            statement: "A configuration revision later than the current version exists under `configs_rw/`.",
        },
        {
            id: "self_evolution_notes",
            statement: "The new revision holds `EVOLUTION.md` with the reason of each change.",
        },
        {
            id: "self_evolution_subagents",
            statement: "The new revision holds `config.json`, `prompts.json`, and `prompt.md` for each of the " +
                "five subagents.",
        },
        {
            id: "self_evolution_weights",
            statement: "Each score weight of the Evaluator changes by at most `evaluation.maxWeightStep` of " +
                "`rsi.json`, the five aspect weights sum to 1, and the weight `weakest` stays from 0 " +
                "to 0.5.",
        },
        {
            id: "self_evolution_prompts",
            statement: "Each `prompts.json` list starts with the statements of the current revision and only " +
                "appends, no identifier repeats inside one list, and the appended count stays within " +
                "`maxPromptAppendCount` of the constitution.",
        },
        {
            id: "self_evolution_level_weights",
            statement: "The level-1 weights in `loss-weights.json` and the level-2 weights of each subagent " +
                "move by at most the step size of the definitions and of the constitution, and the " +
                "weights of one level sum to 1.",
        },
        {
            id: "self_evolution_sampling",
            statement: "Each sampling value stays inside the range of the constitution and moves from the " +
                "current revision by at most its `maxStep`.",
        },
        ...COMMON_REQUIREMENTS,
    ],
};
/** Return the requirements of one stage. */
export function stageRequirements(stage) {
    return STAGE_REQUIREMENTS[stage];
}
/** Return the identifier of one requirement of one stage as a prompt label. */
export function requirementLabel(requirement) {
    return requirement.id;
}
/**
 * The repair policy that the plugin follows after a failed validation.
 *
 * The plugin continues the same subagent session with the missing items. A fresh
 * attempt happens only after a hard time limit stop or an explicit RETRY.
 */
export const VALIDATION_POLICY = [
    "The plugin checks the requirements above when your stage returns.",
    "When a requirement is missing and you returned OK, the plugin continues this same " +
        "session with one repair message that names the missing items. It does not start a " +
        "fresh subagent session, so keep your earlier work and add what is missing.",
    "A repair continuation is not a retry. The plugin counts a retry only when you return " +
        "RETRY, when a subagent stops with an error, or when the stage reaches its hard time " +
        "limit.",
    "A stage has a soft time limit and a hard time limit. The soft time limit is the value " +
        "in the prompt. The hard time limit is twice the soft time limit. A stage that " +
        "finishes after the soft limit and before the hard limit keeps its result, and the " +
        "self-evaluation records one time limit event. The plugin stops a stage at the hard " +
        "limit and starts one fresh attempt, which counts as a retry.",
].join("\n");
