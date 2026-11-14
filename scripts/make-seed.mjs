// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Regenerate `default_app_data/` from the current defaults.
 *
 * This script is a maintainer tool. It writes the canonical version 0
 * configuration set. Do not run it while a release is being assembled unless
 * you intend to change the seed.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import {
  CHECKPOINT_FILE_NAME,
  DEFAULT_PAPERLOOP_CONFIG,
  DEFAULT_RSI_CONFIG,
  STATE_SCHEMA_VERSION,
  SUBAGENT_NAMES,
  defaultSubagentConfig,
} from "../lib/constants.js";
import { renderSubagentConfigMarkdown } from "../lib/prompts.js";

const root = path.resolve(import.meta.dirname, "..", "default_app_data");

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

await fs.rm(root, { recursive: true, force: true });
await writeJson(path.join(root, "configs_ro", "v0", "rsi.json"), DEFAULT_RSI_CONFIG);
await writeJson(
  path.join(root, "configs_ro", "v0", "paperloop.json"),
  DEFAULT_PAPERLOOP_CONFIG,
);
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
for (const name of SUBAGENT_NAMES) {
  const config = defaultSubagentConfig(name);
  const directory = path.join(root, "configs_rw", "v0", name);
  await writeJson(path.join(directory, "config.json"), config);
  await fs.writeFile(
    path.join(directory, "prompt.md"),
    renderSubagentConfigMarkdown(config),
    "utf8",
  );
}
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
    "- `configs_ro/v0/paperloop.json` holds the language, provider, audit, and report settings.",
    "- `configs_rw/v0/<subagent>/` holds the first read-write revision of each subagent.",
    "- `configs_rw/v0/CHECKPOINT.json` records the seed parameters and their losses.",
    "",
    "Regenerate it with `npm run seed` after a deliberate change to the defaults.",
    "",
  ].join("\n"),
  "utf8",
);

console.log(`Wrote the default app data seed to ${root}.`);
