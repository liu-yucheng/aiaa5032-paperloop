// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The compact help page of the PaperLoop plugin.
 *
 * The page holds the usage line of every command, the topic identifiers, and the live state of
 * this machine. A detailed page for one or more topics comes from a subagent through
 * `/paperloop_help --topics <topics>`; the plugin caches it in the app data.
 */

import path from "node:path";

import {
  FORWARD_STAGE_IDS,
  HELP_DIRECTORY_NAME,
  MAX_EXPLORATION_ROUND_TEXT,
  SCALE_FLAGS,
  STAGE_BY_ID,
  STAGE_IDS,
  TASKS,
  DEFAULT_SCALE_SECONDS,
  FORWARD_PASS_SECONDS,
  ASSET_ANIMATION_MAX_FPS,
  ASSET_ANIMATION_MAX_HEIGHT,
  ASSET_ANIMATION_MAX_SECONDS,
  ASSET_ANIMATION_MAX_WIDTH,
  ASSET_IMAGE_MAX_HEIGHT,
  ASSET_IMAGE_MAX_WIDTH,
} from "./constants.js";
import { extractTopicNames, splitArguments, splitFlags } from "./arguments.js";
import type { HelpSnapshot } from "./types.js";

/** One command line of the compact page. */
export interface HelpCommandLine {
  readonly command: string;
  readonly usage: string;
  readonly note: string;
}

/** The commands of the compact page, in display order. */
export const HELP_COMMANDS: readonly HelpCommandLine[] = [
  {
    command: "/paperloop_train",
    usage: "/paperloop_train <paper.pdf> [<paper.pdf> ...] [--language <spec>]",
    note:
      "Run each training forward and its own backward in order. Open the " +
      "Researcher learning report of the session to inspect the paired trials.",
  },
  {
    command: "/paperloop_forward",
    usage:
      "/paperloop_forward <paper.pdf> [<paper.pdf> ...] [--force] " +
      "[--paper=<paper.pdf> [--rubrics=<rubric.json>] ...] [--language <spec>]",
    note: "Run stages 1 to 7, then write one loss and one gradient.",
  },
  {
    command: "/paperloop_backward",
    usage: "/paperloop_backward [<index|session_id> ... | --all]",
    note: "Run stage 8 and write the next parameters version.",
  },
  {
    command: "/paperloop_validate",
    usage:
      "/paperloop_validate [--paper=<paper.pdf> [--rubrics=<rubric.json>] ...] " +
      "[--language <spec>]",
    note:
      "Run stages 1 to 7 and keep or roll back the parameters. A rollback needs three " +
      "consecutive worse passes by default. No gradient.",
  },
  {
    command: "/paperloop_test",
    usage:
      "/paperloop_test [--paper=<paper.pdf> [--rubrics=<rubric.json>] ...] " +
      "[--language <spec>]",
    note: "Run stages 1 to 7 and report whether the loss improved. No gradient.",
  },
  {
    command: "/paperloop_resume",
    usage: "/paperloop_resume [<index|session_id>] [--stage <stage_id>]",
    note:
      "Continue one stopped session from the stage where it stopped. A manual interrupt and " +
      "a network failure record no human intervention.",
  },
  {
    command: "/paperloop_feedback",
    usage: "/paperloop_feedback --session=<index|session_id> --feedback=<text>",
    note: "Add human feedback to one pending session and rewrite its plan.",
  },
  {
    command: "/paperloop_help",
    usage: "/paperloop_help [--topics <topics>]",
    note: "Print this page. With topics, a subagent writes a detailed page.",
  },
  {
    command: "/paperloop_clear_appdata",
    usage: "/paperloop_clear_appdata [--yes]",
    note: "Delete the app data and copy the packaged seed. Without --yes it previews.",
  },
  {
    command: "/paperloop_import_appdata",
    usage: "/paperloop_import_appdata <app-data.zip|app-data-directory>",
    note:
      "Check the source, and then apply it to the app data. An invalid or incompatible " +
      "source changes no file.",
  },
  {
    command: "/paperloop_export_appdata",
    usage: "/paperloop_export_appdata",
    note: "Package the app data to <workspace>/<timestamp>_paperloop-app-data.zip.",
  },
];

/** The tool names that have no command. */
export const HELP_TOOL_ONLY_NAMES: readonly string[] = [
  "paperloop_status",
  "paperloop_audit",
  "paperloop_config",
];

/** One topic that `--topics` accepts. */
export interface HelpTopicSpec {
  readonly id: string;
  readonly summary: string;
}

/** The detailed topics in display order. */
export const HELP_TOPICS: readonly HelpTopicSpec[] = [
  { id: "forward", summary: "The forward pass, its stages, its output, and the retry rule." },
  { id: "backward", summary: "The backward pass and the parameters version that it writes." },
  { id: "validate", summary: "The validation pass and the keep-or-roll-back decision." },
  { id: "test", summary: "The test pass and the improvement report." },
  { id: "feedback", summary: "Human feedback on one pending session." },
  { id: "help", summary: "This help page, its topics, and the cache of the detailed pages." },
  {
    id: "clear",
    summary: "Clearing, resetting, importing, or exporting the app data.",
  },
  {
    id: "settings",
    summary: "The plugin settings page, the app-data root, the stage limits, and the rollback threshold.",
  },
  { id: "scale", summary: "The three scale modes and the run count of each Coder stage." },
  { id: "layout", summary: "The workspace layout, the code layout, and the app-data layout." },
  { id: "exploration", summary: "The exploration loop, the decision file, and the instruction file." },
  { id: "evaluation", summary: "The five tasks, the quality score, the loss, and the metrics." },
  { id: "evolution", summary: "The evolution plan, the gradient, and the parameters version." },
  { id: "troubleshooting", summary: "A blocked stage, a timeout, and a missing artifact." },
];

/** The topic identifiers that `--topics` accepts. */
export const HELP_TOPIC_IDS: readonly string[] = HELP_TOPICS.map((topic) => topic.id);

/** The compact page topic line. */
export const HELP_TOPICS_LINE = HELP_TOPIC_IDS.join(", ");

/** The usage line of the help command. */
export const HELP_COMMAND_USAGE =
  "Usage: `/paperloop_help [--topics <topic>[,<topic>...]]`. No option prints the command " +
  "list. The option asks a subagent for a detailed page.";

/** The usage line of the factory-reset command. */
export const CLEAR_APPDATA_COMMAND_USAGE =
  "Usage: `/paperloop_clear_appdata [--yes]`. No option prints what a reset would delete.";

/** The usage line of the app-data import command. */
export const IMPORT_APPDATA_COMMAND_USAGE =
  "Usage: `/paperloop_import_appdata <app-data.zip|app-data-directory>`. The command applies " +
  "the source to the app data only when the source is valid and compatible PaperLoop app data.";

/** The usage line of the app-data export command. */
export const EXPORT_APPDATA_COMMAND_USAGE =
  "Usage: `/paperloop_export_appdata`. The command takes no argument. It writes " +
  "`<workspace>/<timestamp>_paperloop-app-data.zip`.";

/** Return the topic specification with this identifier. */
export function findHelpTopic(id: string): HelpTopicSpec | undefined {
  const wanted = id.trim().toLowerCase();
  return HELP_TOPICS.find((topic) => topic.id === wanted);
}

/** Split one `--topics` value into accepted identifiers. */
export function normalizeHelpTopics(raw: string): { topics: string[]; unknown: string[] } {
  const topics: string[] = [];
  const unknown: string[] = [];
  for (const name of extractTopicNames(raw)) {
    const topic = findHelpTopic(name);
    if (topic === undefined) {
      if (!unknown.includes(name)) {
        unknown.push(name);
      }
      continue;
    }
    if (!topics.includes(topic.id)) {
      topics.push(topic.id);
    }
  }
  return { topics, unknown };
}

/** Return the cache key of one detailed page. */
export function helpCacheKey(topics: readonly string[]): string {
  return [...topics].sort().join("-");
}

/** Return the cache file of one detailed page. */
export function helpCacheFile(appData: string, topics: readonly string[]): string {
  return path.join(appData, HELP_DIRECTORY_NAME, `${helpCacheKey(topics)}.md`);
}

/** Return the live state lines of the page. */
export function renderHelpState(snapshot: HelpSnapshot): string {
  const status = snapshot.initialized ? "ready" : "not created";
  const limits = STAGE_IDS.map((id) => snapshot.stageTimeLimitSeconds[id] ?? 0);
  const forwardStages = FORWARD_STAGE_IDS.map(
    (id) => snapshot.stageTimeLimitSeconds[id] ?? 0,
  );
  const stageTotal = forwardStages.reduce((sum, value) => sum + value, 0);
  const lines = [
    "Now",
    `  App data: ${snapshot.appData} (${status}, parameters v${snapshot.parameterVersion})`,
    `  Sessions: ${snapshot.sessions}   Pending gradients: ${snapshot.pendingEvolutions}`,
    `  Stage reference limits: ${limits.join(" ")} seconds`,
    `  Forward reference wall clock: ${stageTotal} seconds of stages plus the exploration budget`,
    `  Last session: ${
      snapshot.lastSessionId === ""
        ? "none"
        : `${snapshot.lastSessionId} (${snapshot.lastSessionStatus})`
    }`,
  ];
  if (!snapshot.initialized) {
    lines.push("  Next: `/paperloop_forward <paper.pdf>` creates the app data and the first pass.");
  } else if (snapshot.pendingEvolutions > 0) {
    lines.push(
      `  Next: \`/paperloop_backward --all\` applies ` +
        `${snapshot.pendingEvolutions} pending gradient(s).`,
    );
  } else {
    lines.push("  Next: `/paperloop_forward <paper.pdf>` starts the next training pass.");
  }
  return lines.join("\n");
}

/** Render the compact page. */
export function renderHelpIndex(snapshot: HelpSnapshot, note = ""): string {
  const lines = ["PaperLoop help", ""];
  if (note !== "") {
    lines.push(note, "");
  }
  lines.push("Commands");
  for (const entry of HELP_COMMANDS) {
    lines.push(`  ${entry.usage}`, `      ${entry.note}`);
  }
  lines.push(`  Tools without a command: ${HELP_TOOL_ONLY_NAMES.join(", ")}`);
  lines.push(
    "",
    "Details",
    `  /paperloop_help --topics <topics>   A subagent writes a detailed page.`,
    `  Topics: ${HELP_TOPICS_LINE}`,
    "",
    renderHelpState(snapshot),
    "",
  );
  return lines.join("\n");
}

/**
 * Answer one help command input.
 *
 * An input without `--topics` prints the compact page. A topic word that is not a `--topics`
 * value prints the compact page with a note, because the detailed text comes from a subagent.
 */
export function answerHelpQuestion(rawInput: string, snapshot: HelpSnapshot): string {
  const { words } = splitFlags(splitArguments(rawInput));
  const question = words.join(" ").trim();
  if (question === "" || question === "?" || question === "help") {
    return renderHelpIndex(snapshot);
  }
  return renderHelpIndex(
    snapshot,
    `A detailed page needs \`--topics\`. For example: \`/paperloop_help --topics ${
      normalizeHelpTopics(question).topics.join(",") || "forward"
    }\`.`,
  );
}

/** Render the static page of one topic, when no subagent is available. */
export function renderHelpTopicFallback(
  topics: readonly string[],
  snapshot: HelpSnapshot,
): string {
  const lines = ["PaperLoop help: static summary", ""];
  for (const id of topics) {
    const topic = findHelpTopic(id);
    const command = HELP_COMMANDS.find((entry) =>
      entry.command.includes(id === "clear" ? "clear_appdata" : id),
    );
    lines.push(`## ${id}`, `  ${topic?.summary ?? "No summary."}`);
    if (command !== undefined) {
      lines.push(`  ${command.usage}`, `      ${command.note}`);
    }
    lines.push("");
  }
  lines.push(renderHelpState(snapshot), "");
  return lines.join("\n");
}

/** Return the facts that a detailed page must use. */
export function helpFacts(snapshot: HelpSnapshot): string {
  const lines = ["Facts"];
  lines.push("Commands");
  for (const entry of HELP_COMMANDS) {
    lines.push(`  ${entry.usage}`);
    lines.push(`    ${entry.note}`);
  }
  lines.push(`  Tools without a command: ${HELP_TOOL_ONLY_NAMES.join(", ")}.`);
  lines.push("Stages");
  for (const id of STAGE_IDS) {
    const stage = STAGE_BY_ID[id];
    const softSeconds = snapshot.stageTimeLimitSeconds[id] ?? stage.timeLimitSeconds;
    lines.push(
      `  ${stage.number}. ${id} runs the ${stage.subagent} subagent, and its reference time ` +
        `limit is ${softSeconds} seconds. No limit stops a stage. A stage that passes the ` +
        `reference limit keeps its result, and you interrupt a stage that runs for too long.`,
    );
  }
  lines.push("Tasks");
  for (const task of TASKS) {
    lines.push(`  Task ${task.number} (${task.title}) owns ${task.stages.join(", ")}.`);
  }
  lines.push("Scale policy");
  lines.push(
    `  Each main script accepts ${Object.values(SCALE_FLAGS).join(", ")} and uses ` +
      `${SCALE_FLAGS.minimal} by default.`,
  );
  lines.push(
    `  The Runtime subagent runs ${SCALE_FLAGS.minimal} once and finishes within ` +
      `${DEFAULT_SCALE_SECONDS.minimal} seconds.`,
  );
  lines.push(
    `  The Coder runs the reproduction code and the innovation code twice, and both runs use ` +
      `${SCALE_FLAGS.minimal}.`,
  );
  lines.push(
    `  Every subagent runs experiment code at ${SCALE_FLAGS.minimal} only, because the ` +
      `reference wall clock of a pass is ${FORWARD_PASS_SECONDS} seconds.`,
  );
  lines.push(
    `  ${SCALE_FLAGS.reduced} finishes within ${DEFAULT_SCALE_SECONDS.reduced} seconds and ` +
      `${SCALE_FLAGS.full} is a reference to the paper scale. No subagent runs either one.`,
  );
  lines.push("Exploration loop");
  lines.push(
    `  The Researcher writes the analysis at the end of the reproduction report and writes ` +
      `${MAX_EXPLORATION_ROUND_TEXT} rounds at most.`,
  );
  lines.push(
    "  A round runs the Coder exploration stage and then the Researcher stage again. The " +
      "Researcher delegates the code with an instruction page in " +
      "`exploration/instructions/round_<n>.html`.",
  );
  lines.push("Workspace layout");
  lines.push("  One pass has the paper workspace <workspace>/<timestamp>_<paper_stem>_<rerun>.");
  lines.push("  Every code task has <task>/code/{source,docs,inputs,outputs}.");
  lines.push(
    "  A report sits in <task>/report with one standalone report.html page and assets/.",
  );
  lines.push("Evaluation");
  lines.push(
    "  The Evaluator scores five quality aspects of each task from 0 to 5: completion, " +
      "correctness, depth, presentation, and reproducibility. It estimates the human hours " +
      "of each task. The score weights live in the Evaluator configuration under " +
      "`configs_rw`. The loss of one task is `1 - score / 5`, and the loss is the mean task " +
      "loss over the five tasks.",
  );
  lines.push(
    "  The scorecard reports the prompt maturity and the configuration maturity of the " +
      "subagents, the output parity, the report render rate, and the asset validity rate. It " +
      "reports no metric that a model scores, because a model never grades itself here.",
  );
  lines.push("Report assets");
  lines.push(
    `  A report holds one or more figure or animation files in assets/. A figure is a PNG ` +
      `or a JPEG image at or below ${ASSET_IMAGE_MAX_WIDTH} by ${ASSET_IMAGE_MAX_HEIGHT} ` +
      `pixels.`,
  );
  lines.push(
    `  An animation is an animated GIF at or below ${ASSET_ANIMATION_MAX_WIDTH} by ` +
      `${ASSET_ANIMATION_MAX_HEIGHT} pixels, at or below ${ASSET_ANIMATION_MAX_SECONDS} ` +
      `seconds, and at or below ${ASSET_ANIMATION_MAX_FPS} frames per second.`,
  );
  lines.push(
    "  Every asset file has one entry in assets/assets.json with a title and a frontpage " +
      "flag. The page holds each title, each file name, and one base64 data URI per asset.",
  );
  lines.push(
    "  The page uses Cambria for text, Cascadia Mono for code, XITS for mathematics, and " +
      "KaTeX for each formula. The page loads no external file.",
  );
  lines.push("Write boundary");
  lines.push(
    "  The stage prompt names three roots as the best-effort place of each file write: the " +
      "app data directory, the current workspace, and the paper workspace of the " +
      "session. The rule also covers a file that a command writes.",
  );
  lines.push(
    "  The plugin does not block a write outside the roots. A subagent treats such a write as " +
      "a last resort, and it names the path, the reason, and the result in the stage notes.",
  );
  lines.push(
    "  The session temporary root is the one accepted exception. One session keeps one short " +
      "root in the temporary directory of the system. The root holds the virtual environment " +
      "and each tool cache, so a Python environment never appears in a code directory and " +
      "never appears in the user profile.",
  );
  lines.push(
    "  The plugin deletes the temporary root and each leftover temporary path of the paper " +
      "workspace after the stage sequence of a pass.",
  );
  lines.push("Host command policy");
  lines.push(
    "  Every stage prompt states the host command policy. A subagent deletes one explicit " +
      "path per command and never uses a forced recursive delete, a find delete, a git " +
      "reset, or a secret file read, so the host policy rarely blocks a command.",
  );
  lines.push(
    "  A subagent that meets a blocked command reports the command in the stage result and " +
      "continues with the other work. It does not retry the command.",
  );
  lines.push("Evolution");
  lines.push(
    "  The Evolver writes configs_rw/v<N+1>/ with one config.json and one prompt.md for each " +
      "subagent, and one EVOLUTION.md.",
  );
  lines.push(
    "  The Evolver may adjust the score weights in configs_rw/v<N>/evaluator/config.json. One " +
      "weight changes by at most evaluation.maxWeightStep of configs_ro/v<N>/rsi.json in one " +
      "version.",
  );
  lines.push("Settings");
  lines.push(
    "  The plugin settings page holds the app-data root, one time limit per stage, and the "
    + "validation rollback threshold.",
  );
  lines.push(
    `  The app data of this machine is ${snapshot.appData}, and its state is ` +
      `${snapshot.initialized ? "ready" : "not created"}.`,
  );
  lines.push(
    `  The parameters version is v${snapshot.parameterVersion}, the session count is ` +
      `${snapshot.sessions}, and the pending gradient count is ${snapshot.pendingEvolutions}.`,
  );
  lines.push("Language");
  lines.push(
    "  A file under the paper workspace uses the non-strict mode of ASD-STE100 with academic " +
      "US English fallback, unless the pass sets --language.",
  );
  lines.push(
    "  A file under the app data uses the non-strict mode of ASD-STE100 with academic US " +
      "English fallback, without exception.",
  );
  return lines.join("\n");
}

/** Build the prompt of one detailed page. */
export function buildHelpPrompt(topics: readonly string[], snapshot: HelpSnapshot): string {
  const names = topics.join(", ");
  const lines = [
    "# PaperLoop help writer",
    "",
    `Write a detailed help page for these topics: ${names}.`,
    "",
    "Rules",
    "- Write Markdown. Start with one heading that names the topics.",
    "- Use one section for each topic, and use a heading for each section.",
    "- Write at most 120 lines.",
    "- State each command with its full usage line, and give one example for each command.",
    "- State every number, path, and setting exactly as the facts state it.",
    "- Do not invent a command, a tool, a path, a setting, a stage, or a number.",
    "- Write every sentence in the non-strict mode of ASD-STE100 with academic US English " +
      "fallback.",
    "- Use one term for one concept. Use short sentences in the active voice.",
    "- Do not write an introduction about yourself. Start with the heading.",
    "",
    helpFacts(snapshot),
  ];
  return lines.join("\n");
}
