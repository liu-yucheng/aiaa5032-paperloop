// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Recalculate the stored loss record of one or more PaperLoop sessions.
 *
 * This script is a maintainer tool. It measures the stored artifacts of a session with the
 * measurement code of the current build and writes the corrected record. Use it after a release
 * corrects a measurement of the loss.
 *
 * Usage:
 *
 * ```text
 * node scripts/recompute-losses.mjs [--app-data DIRECTORY] [--session ID ...] [--dry-run]
 * ```
 *
 * The default app-data directory is `~/.dsh-aiaa5032-paperloop`. The default session set is every
 * stored session. A dry run reports the change and writes no record.
 */

import os from "node:os";
import path from "node:path";

import { recomputeLosses } from "../lib/recompute.js";

/** The default app-data directory. */
const DEFAULT_APP_DATA = path.join(os.homedir(), ".dsh-aiaa5032-paperloop");

/**
 * Read the command line.
 *
 * @param {readonly string[]} argv The arguments after the script name.
 * @returns {{appData: string, sessionIds: string[], dryRun: boolean}} The options.
 */
function readOptions(argv) {
  let appData = DEFAULT_APP_DATA;
  const sessionIds = [];
  let dryRun = false;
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
    } else if (item === "--dry-run") {
      dryRun = true;
    }
  }
  return { appData, sessionIds, dryRun };
}

/**
 * Format one number to four decimal places.
 *
 * @param {number} value The value.
 * @returns {string} The text.
 */
function formatLoss(value) {
  return value.toFixed(4);
}

/**
 * Print one outcome.
 *
 * @param {object} outcome The outcome.
 * @returns {void}
 */
function printOutcome(outcome) {
  const delta = outcome.after - outcome.before;
  const sign = delta >= 0 ? "+" : "";
  console.log(
    `${outcome.split.padEnd(10)} ${outcome.sessionId}  ${formatLoss(outcome.before)} -> ` +
      `${formatLoss(outcome.after)} (${sign}${formatLoss(delta)})`,
  );
  for (const change of outcome.changed) {
    const before = change.before === undefined ? "none" : change.before.toFixed(3);
    console.log(
      `    ${change.subagent}.${change.aspect}: ${before} -> ${change.after.toFixed(3)}`,
    );
  }
}

/**
 * Run the recalculation.
 *
 * @returns {Promise<void>} A promise that resolves when the script is done.
 */
async function main() {
  const options = readOptions(process.argv.slice(2));
  const outcomes = await recomputeLosses({
    appData: options.appData,
    ...(options.sessionIds.length === 0 ? {} : { sessionIds: options.sessionIds }),
    dryRun: options.dryRun,
  });
  for (const outcome of outcomes) {
    printOutcome(outcome);
  }
  const verb = options.dryRun === true ? "Would recalculate" : "Recalculated";
  console.log(`${verb} ${outcomes.length} session records.`);
}

await main();
