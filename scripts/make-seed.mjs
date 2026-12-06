// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Regenerate `default_app_data/` from the current defaults.
 *
 * This script is a maintainer tool. It writes the canonical version 0
 * configuration set. Do not run it while a release is being assembled unless
 * you intend to change the seed.
 *
 * The seed holds three kinds of file:
 *
 * - the read-only policy of the loop, in `configs_ro/v0/`;
 * - the read-only constitution of each subagent and the read-only definition of the loss levels;
 * - the first read-write revision of each subagent, with its sampling values, its append-only
 *   prompt statements, and its loss weights.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import {
  CHECKPOINT_FILE_NAME,
  DEFAULT_PAPERLOOP_CONFIG,
  DEFAULT_RSI_CONFIG,
  LOSS_DEFINITION_DIRECTORY_NAME,
  LOSS_DEFINITION_FILE_NAME,
  LOSS_WEIGHT_FILE_NAME,
  PROMPTS_FILE_NAME,
  STATE_SCHEMA_VERSION,
  SUBAGENT_NAMES,
  SUBAGENT_TITLES,
  defaultSubagentConfig,
} from "../lib/constants.js";
import {
  defaultConstitution,
  defaultLevelOneWeights,
  defaultLossDefinitions,
  defaultLevelTwoWeights,
} from "../lib/constitution.js";
import { renderJsonc } from "../lib/jsonc.js";
import { ensureSeededDirectories } from "../lib/seed.js";
import { renderSubagentConfigMarkdown } from "../lib/prompts.js";

const root = path.resolve(import.meta.dirname, "..", "default_app_data");

/** Write one JSON file. */
async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

/** Write one JSONC file with a header comment. */
async function writeJsonc(file, value, header) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, renderJsonc(value, header), "utf8");
}

await fs.rm(root, { recursive: true, force: true });
await writeJsonc(
  path.join(root, "configs_ro", "v0", "rsi.json"),
  DEFAULT_RSI_CONFIG,
  [
    "The read-only policy of the PaperLoop loop.",
    "The plugin reads this file and never writes it.",
    "Do not edit it to make a metric pass.",
  ],
);
await writeJsonc(
  path.join(root, "configs_ro", "v0", "paperloop.json"),
  DEFAULT_PAPERLOOP_CONFIG,
  [
    "The read-only run settings: the provider, the audit limits, and the report layout.",
    "The plugin reads this file and never writes it.",
  ],
);
await writeJsonc(
  path.join(root, "configs_ro", "v0", LOSS_DEFINITION_DIRECTORY_NAME, LOSS_DEFINITION_FILE_NAME),
  defaultLossDefinitions(),
  [
    "The definition of the three loss levels.",
    "Level 1 is the loss of the whole agentic system, a weighted sum of the five level-2 losses.",
    "Level 2 is the loss of one subagent, a weighted sum of its level-3 aspects.",
    "Level 3 is one measured aspect of the work of one subagent.",
    "levelOneMaxStep is the largest accepted change of one level-1 weight in one parameters version.",
    "The plugin measures every aspect from a file of the session, not from an opinion.",
  ],
);
for (const name of SUBAGENT_NAMES) {
  await writeJsonc(
    path.join(root, "configs_ro", "v0", name, "constitution.json"),
    defaultConstitution(name, SUBAGENT_TITLES[name]),
    [
      `The read-only constitution of the ${SUBAGENT_TITLES[name]} subagent.`,
      "samplingLimits states the range and the largest step of every OpenAI sampling parameter.",
      "maxPromptAppendCount is the largest number of statements that the subagent may append.",
      "lossWeightMaxStep is the largest accepted change of one level-2 loss weight.",
      "statements are the rules that every prompt of the subagent carries.",
      "The plugin reads this file and never writes it.",
    ],
  );
}
await writeJson(path.join(root, "configs_rw", "v0", CHECKPOINT_FILE_NAME), {
  schemaVersion: STATE_SCHEMA_VERSION,
  version: 0,
  parent: -1,
  kind: "seed",
  sessionId: "",
  trainingLoss: null,
  validationLoss: null,
  note: "The seed parameters.",
  at: "2026-01-01T00:00:00.000Z",
});
await writeJsonc(
  path.join(root, "configs_rw", "v0", LOSS_WEIGHT_FILE_NAME),
  { schemaVersion: 1, weights: defaultLevelOneWeights() },
  [
    "The level-1 loss weights of this parameters version: one weight for each of the five",
    "level-2 losses. The weights sum to 1.",
    "The Evolver moves one weight by at most levelOneMaxStep of",
    "configs_ro/v0/loss/definitions.json.",
  ],
);
for (const name of SUBAGENT_NAMES) {
  const config = defaultSubagentConfig(name);
  const directory = path.join(root, "configs_rw", "v0", name);
  await writeJson(path.join(directory, "config.json"), config);
  await writeJsonc(
    path.join(directory, PROMPTS_FILE_NAME),
    { schemaVersion: 1, statements: config.promptStatements },
    [
      `The append-only prompt statements of the ${SUBAGENT_TITLES[name]} subagent.`,
      "The Evolver appends a statement at the end and never removes, reorders, or rewrites one.",
      "When two statements contradict, the later statement wins.",
      "addedAtVersion is the parameters version that added the statement.",
    ],
  );
  const aspects = defaultLossDefinitions().levelThree[name].map((aspect) => aspect.id);
  await writeJsonc(
    path.join(directory, LOSS_WEIGHT_FILE_NAME),
    { schemaVersion: 1, weights: defaultLevelTwoWeights(aspects) },
    [
      `The level-2 loss weights of the ${SUBAGENT_TITLES[name]} subagent: one weight for each`,
      "level-3 aspect of this subagent. The weights sum to 1.",
      "The Evolver moves one weight by at most lossWeightMaxStep of",
      `configs_ro/v0/${name}/constitution.json.`,
    ],
  );
  await fs.writeFile(
    path.join(directory, "prompt.md"),
    renderSubagentConfigMarkdown(config),
    "utf8",
  );
}
await ensureSeededDirectories(root);
await fs.writeFile(
  path.join(root, "README.md"),
  [
    "# Default PaperLoop app data",
    "",
    "This directory is the only authentic version 0 configuration set.",
    "The plugin copies it into an app-data directory when that directory is absent",
    "or empty. The plugin never edits this directory.",
    "",
    "- `configs_ro/v0/rsi.json` holds the policy, time limits, and evaluation targets.",
    "- `configs_ro/v0/paperloop.json` holds the provider, audit, and report settings.",
    "- `configs_ro/v0/loss/definitions.json` holds the three loss levels and the aspect list.",
    "- `configs_ro/v0/<subagent>/constitution.json` holds the read-only limits and statements.",
    "- `configs_rw/v0/loss-weights.json` holds the level-1 loss weights.",
    "- `configs_rw/v0/<subagent>/` holds the first read-write revision of each subagent:",
    "  `config.json` (job description and sampling values), `prompts.json` (append-only",
    "  statements), `loss-weights.json` (level-2 weights), and `prompt.md` (rendered copy).",
    "- `configs_rw/v0/CHECKPOINT.json` records the seed parameters and their losses.",
    "- `evals/{pending,applied,validated,tested}/`, the same four names below `evolutions/`,",
    "  and `help/`, `history/`, and `sessions/` hold one `__placeholder__` file each, so the tree",
    "  is present before the first pass writes a session.",
    "",
    "Regenerate it with `npm run seed` after a deliberate change to the defaults.",
    "",
  ].join("\n"),
  "utf8",
);

console.log(`Wrote the default app data seed to ${root}.`);
