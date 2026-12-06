// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Report the active running time of each subagent and compare it with the human-hour estimate.
 *
 * The runner writes `sessions/<session ID>/effort.json` after each stage attempt. This script reads
 * that record, and it rebuilds the record from `history/<session ID>` for a session that ran before
 * the record existed. The human hours come from `evals.json` of the same session.
 *
 * Usage:
 *
 * ```text
 * node scripts/effort-report.mjs [--app-data DIRECTORY] [--session ID ...] [--write]
 * ```
 *
 * The default app-data directory is `~/.dsh-aiaa5032-paperloop`. The option `--write` stores the
 * rebuilt record in each session. Without the option the script reads and prints only.
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  accumulateEffort,
  compareEffort,
  formatMinutes,
  humanHoursFromDocument,
} from "../lib/effort.js";

/** The default app-data directory. */
const DEFAULT_APP_DATA = path.join(os.homedir(), ".dsh-aiaa5032-paperloop");

/** The split directory names of the evaluation records. */
const SPLIT_DIRECTORY_NAMES = ["applied", "pending", "tested", "validated"];

/**
 * Read the command line.
 *
 * @param {readonly string[]} argv The arguments after the script name.
 * @returns {{appData: string, sessionIds: string[], write: boolean}} The options.
 */
function readOptions(argv) {
  let appData = DEFAULT_APP_DATA;
  const sessionIds = [];
  let write = false;
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--app-data") {
      index += 1;
      appData = argv[index] ?? appData;
    } else if (item === "--session") {
      index += 1;
      const value = argv[index];
      if (value !== undefined) {
        sessionIds.push(value);
      }
    } else if (item === "--write") {
      write = true;
    } else if (item === "--help" || item === "-h") {
      console.log("Usage: node scripts/effort-report.mjs [--app-data DIR] [--session ID ...] [--write]");
      process.exit(0);
    }
  }
  return { appData, sessionIds, write };
}

/**
 * List the session directories that hold history entries.
 *
 * @param {string} appData The app-data directory.
 * @returns {Promise<string[]>} The session identifiers.
 */
async function listSessions(appData) {
  const root = path.join(appData, "history");
  let entries = [];
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && !entry.name.startsWith("_"))
    .map((entry) => entry.name)
    .sort();
}

/**
 * Read the history entries of one session.
 *
 * @param {string} appData The app-data directory.
 * @param {string} sessionId The session identifier.
 * @returns {Promise<object[]>} The history entries.
 */
async function readHistorySamples(appData, sessionId) {
  const directory = path.join(appData, "history", sessionId);
  let files = [];
  try {
    files = await fs.readdir(directory);
  } catch {
    return [];
  }
  const samples = [];
  for (const file of files.sort()) {
    if (!file.endsWith(".json")) {
      continue;
    }
    const text = await fs.readFile(path.join(directory, file), "utf8");
    let entries = [];
    try {
      entries = JSON.parse(text);
    } catch {
      continue;
    }
    if (!Array.isArray(entries)) {
      continue;
    }
    for (const entry of entries) {
      if (entry === null || typeof entry !== "object") {
        continue;
      }
      const activeSeconds =
        typeof entry.measuredSeconds === "number"
          ? entry.measuredSeconds
          : typeof entry.durationSeconds === "number"
            ? entry.durationSeconds
            : 0;
      samples.push({
        stage: entry.stage,
        subagent: entry.subagent,
        ...(typeof entry.round === "number" ? { round: entry.round } : {}),
        attempt: typeof entry.attempt === "number" ? entry.attempt : 1,
        status: typeof entry.status === "string" ? entry.status : "",
        activeSeconds,
        setupSeconds: typeof entry.setupSeconds === "number" ? entry.setupSeconds : 0,
        startedAt: typeof entry.startedAt === "string" ? entry.startedAt : "",
        endedAt: typeof entry.endedAt === "string" ? entry.endedAt : "",
      });
    }
  }
  return samples;
}

/**
 * Read the parsed `evals.json` document of one session.
 *
 * @param {string} appData The app-data directory.
 * @param {string} sessionId The session identifier.
 * @returns {Promise<unknown>} The parsed document, or undefined when no split holds one.
 */
async function readEvaluationDocument(appData, sessionId) {
  for (const split of SPLIT_DIRECTORY_NAMES) {
    const file = path.join(appData, "evals", split, sessionId, "evals.json");
    try {
      return JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      continue;
    }
  }
  return undefined;
}

/**
 * Print the column header of a report table.
 */
function printHeader() {
  console.log(
    "  " + "subagent".padEnd(11) + "attempts".padStart(9) + "active min".padStart(12) +
      "setup min".padStart(11) + "human h".padStart(9) + "ratio".padStart(8),
  );
}

/**
 * Print one report block.
 *
 * @param {string} sessionId The session identifier.
 * @param {object} record The effort record.
 * @param {object[]} comparisons The comparison with the human-hour estimate.
 */
function printSession(sessionId, record, comparisons) {
  console.log(`Session ${sessionId}`);
  printHeader();
  for (const entry of comparisons) {
    console.log(
      "  " +
        entry.subagent.padEnd(11) +
        String(entry.attempts).padStart(9) +
        formatMinutes(entry.activeSeconds).padStart(12) +
        formatMinutes(entry.setupSeconds).padStart(11) +
        entry.humanHours.toFixed(1).padStart(9) +
        (entry.ratio === null ? "no value" : entry.ratio.toFixed(1)).padStart(10),
    );
  }
  const activeSeconds = comparisons.reduce((sum, entry) => sum + entry.activeSeconds, 0);
  const humanHours = comparisons.reduce((sum, entry) => sum + entry.humanHours, 0);
  console.log(
    `  total: ${record.attempts} attempts, ${formatMinutes(activeSeconds)} active minutes, ` +
      `${formatMinutes(record.setupSeconds)} setup minutes, ${humanHours.toFixed(1)} human hours`,
  );
  console.log("");
}

/**
 * Print the totals of every reported session, grouped by subagent.
 *
 * @param {object[]} rows The comparison rows of every reported session.
 */
function printSummary(rows) {
  const names = [...new Set(rows.map((entry) => entry.subagent))].sort();
  console.log("All reported sessions");
  printHeader();
  for (const name of names) {
    const mine = rows.filter((entry) => entry.subagent === name);
    const activeSeconds = mine.reduce((sum, entry) => sum + entry.activeSeconds, 0);
    const setupSeconds = mine.reduce((sum, entry) => sum + entry.setupSeconds, 0);
    const humanHours = mine.reduce((sum, entry) => sum + entry.humanHours, 0);
    const activeMinutes = activeSeconds / 60;
    console.log(
      "  " +
        name.padEnd(11) +
        String(mine.length).padStart(9) +
        formatMinutes(activeSeconds).padStart(12) +
        formatMinutes(setupSeconds).padStart(11) +
        humanHours.toFixed(1).padStart(9) +
        (activeMinutes === 0 || humanHours === 0
          ? "no value"
          : ((humanHours * 60) / activeMinutes).toFixed(1)
        ).padStart(10),
    );
  }
  const activeSeconds = rows.reduce((sum, entry) => sum + entry.activeSeconds, 0);
  const humanHours = rows.reduce((sum, entry) => sum + entry.humanHours, 0);
  console.log(
    `  total: ${rows.length} subagent lines, ${formatMinutes(activeSeconds)} active minutes, ` +
      `${humanHours.toFixed(1)} human hours`,
  );
  console.log("");
}

const options = readOptions(process.argv.slice(2));
const sessions =
  options.sessionIds.length > 0 ? options.sessionIds : await listSessions(options.appData);
let reported = 0;
let written = 0;
const allRows = [];
for (const sessionId of sessions) {
  const samples = await readHistorySamples(options.appData, sessionId);
  if (samples.length === 0) {
    console.log(`Session ${sessionId}: no history entry.`);
    continue;
  }
  let record;
  for (const sample of samples) {
    record = accumulateEffort(record, sessionId, sample, new Date().toISOString());
  }
  if (options.write) {
    const directory = path.join(options.appData, "sessions", sessionId);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(
      path.join(directory, "effort.json"),
      `${JSON.stringify(record, null, 2)}\n`,
      "utf8",
    );
    written += 1;
  }
  const document = await readEvaluationDocument(options.appData, sessionId);
  const comparisons = compareEffort(record, humanHoursFromDocument(document));
  printSession(sessionId, record, comparisons);
  for (const entry of comparisons) {
    if (entry.attempts > 0) {
      allRows.push(entry);
    }
  }
  reported += 1;
}
if (reported > 1) {
  printSummary(allRows);
}
console.log(`Reported ${reported} session records and wrote ${written}.`);
