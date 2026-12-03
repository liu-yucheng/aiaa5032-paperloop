// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The short-run loss of one subagent.
 *
 * The long-run loss of a subagent is the weighted mean of its artifact aspects. That mean moves
 * slowly, and in a one-shot or a few-shot run it moves almost not at all, so the agentic system
 * has no signal that says "grow your prompt" or "adjust your configuration".
 *
 * The short-run loss supplies that signal. It holds two aspects:
 *
 * - `prompt_maturity` falls as the append-only prompt list of the subagent grows;
 * - `configs_maturity` falls as the read-write configuration of the subagent collects more
 *   adjustments.
 *
 * The plugin blends the two losses with a weight that the read-only constitution states. The
 * weight starts high, so the first shots reward growth, and it decays toward a floor, so a mature
 * agentic system answers to its artifacts again.
 *
 * This module measures a file that the plugin owns. It never asks a model for a score.
 */

import path from "node:path";
import { readFile, readdir } from "node:fs/promises";

import {
  CONFIGS_MATURITY_ITEM_TARGET,
  CONFIGS_MATURITY_VERSION_TARGET,
  LOSS_WEIGHT_FILE_NAME,
  PROMPTS_FILE_NAME,
  PROMPT_MATURITY_BYTE_TARGET,
  PROMPT_MATURITY_STATEMENT_TARGET,
  SUBAGENT_CONFIG_FILE_NAME,
  SUBAGENT_NAMES,
  SUBAGENT_TITLES,
} from "./constants.js";
import { normalizePromptStatements, readConstitution } from "./constitution.js";
import { parseJsonWithComments } from "./files.js";
import { mix, reach, reading, round } from "./measurement.js";
import type { PaperLoopLayout } from "./paths.js";
import type { LevelThreeReading, ShortRunLossSchedule, SubagentName } from "./types.js";

/** The largest number of bytes that one maturity measurement reads from one text file. */
const MAX_READ_BYTES = 262_144;

/**
 * Read one text file, or the empty string when the file is absent.
 *
 * @param candidate The path.
 * @returns The text, limited to `MAX_READ_BYTES`.
 */
async function readText(candidate: string): Promise<string> {
  try {
    const text = await readFile(candidate, "utf8");
    return text.length > MAX_READ_BYTES ? text.slice(0, MAX_READ_BYTES) : text;
  } catch {
    return "";
  }
}

/**
 * List the entries of one directory, or an empty list when the directory is absent.
 *
 * @param directory The directory.
 * @returns The entry names.
 */
async function listEntries(directory: string): Promise<string[]> {
  try {
    return await readdir(directory);
  } catch {
    return [];
  }
}

/**
 * Return the number of parameters versions above the seed.
 *
 * @param layout The layout of the session.
 * @returns The count of read-write versions, which excludes the seed version zero.
 */
async function countWriteVersions(layout: PaperLoopLayout): Promise<number> {
  const entries = await listEntries(layout.configsReadWrite);
  const versions = entries
    .map((entry) => /^v(\d+)$/u.exec(entry))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[1]))
    .filter((version) => version >= 1);
  return versions.length;
}

/**
 * Flatten one configuration file into one text per item.
 *
 * A nested object contributes one item for each of its leaves, so a change to one weight counts as
 * one adjustment and not as a rewritten file.
 *
 * @param value The parsed configuration value.
 * @param prefix The item name prefix.
 * @returns The item name and item text pairs.
 */
function flattenItems(value: unknown, prefix = ""): Map<string, string> {
  const items = new Map<string, string>();
  if (value === null || typeof value !== "object") {
    items.set(prefix === "" ? "value" : prefix, JSON.stringify(value));
    return items;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record).sort()) {
    const itemName = prefix === "" ? key : `${prefix}.${key}`;
    const item = record[key];
    if (item !== null && typeof item === "object") {
      for (const [nestedName, nestedText] of flattenItems(item, itemName)) {
        items.set(nestedName, nestedText);
      }
    } else {
      items.set(itemName, JSON.stringify(item));
    }
  }
  return items;
}

/**
 * Parse one JSON file of the read-write tree, or return undefined when the file is absent.
 *
 * @param candidate The path.
 * @returns The parsed value.
 */
async function readJsonValue(candidate: string): Promise<unknown> {
  const text = await readText(candidate);
  if (text.trim() === "") {
    return undefined;
  }
  return parseJsonWithComments<unknown>(text);
}

/**
 * Count the configuration items that one parameters version changed.
 *
 * @param layout The layout of the session.
 * @param version The newer parameters version.
 * @param previous The older parameters version.
 * @returns The number of changed items.
 */
async function countChangedItems(
  layout: PaperLoopLayout,
  version: number,
  previous: number,
): Promise<number> {
  let changed = 0;
  for (const name of SUBAGENT_NAMES) {
    for (const fileName of [SUBAGENT_CONFIG_FILE_NAME, LOSS_WEIGHT_FILE_NAME, PROMPTS_FILE_NAME]) {
      const nextFile = path.join(layout.configsReadWrite, `v${version}`, name, fileName);
      const previousFile = path.join(layout.configsReadWrite, `v${previous}`, name, fileName);
      const next = flattenItems(await readJsonValue(nextFile));
      const before = flattenItems(await readJsonValue(previousFile));
      for (const [itemName, itemText] of next) {
        if (before.get(itemName) !== itemText) {
          changed += 1;
        }
      }
    }
  }
  for (const fileName of [LOSS_WEIGHT_FILE_NAME]) {
    const next = flattenItems(
      await readJsonValue(path.join(layout.configsReadWrite, `v${version}`, fileName)),
    );
    const before = flattenItems(
      await readJsonValue(path.join(layout.configsReadWrite, `v${previous}`, fileName)),
    );
    for (const [itemName, itemText] of next) {
      if (before.get(itemName) !== itemText) {
        changed += 1;
      }
    }
  }
  return changed;
}

/**
 * Count the configuration items that every parameters version above the seed changed.
 *
 * @param layout The layout of the session.
 * @param latest The newest parameters version.
 * @returns The number of changed items over the whole life of the agentic system.
 */
export async function countConfigurationAdjustments(
  layout: PaperLoopLayout,
  latest: number,
): Promise<number> {
  let total = 0;
  for (let version = 1; version <= latest; version += 1) {
    total += await countChangedItems(layout, version, version - 1);
  }
  return total;
}

/**
 * Return the weight of the short-run loss of one shot.
 *
 * The weight starts at the declared initial value and falls by the declared multiplier after each
 * shot, inside the declared floor and ceiling. Shot zero keeps the initial value, so the first
 * shot of a split is the one that rewards prompt growth the most.
 *
 * @param schedule The read-only schedule of one subagent.
 * @param shots The number of shots that the split already ran.
 * @returns The weight of the short-run loss, from the floor to the ceiling.
 */
export function shortRunWeight(schedule: ShortRunLossSchedule, shots: number): number {
  const count = Math.max(0, Math.floor(shots));
  const decayed = schedule.initial * Math.pow(schedule.decayMultiplierAfterEachShot, count);
  const bounded = Math.min(schedule.ceiling, Math.max(schedule.floor, decayed));
  return round(bounded);
}

/**
 * Measure the prompt maturity of one subagent.
 *
 * The aspect falls as the append-only prompt list grows in statements and in bytes, so a subagent
 * that states more of its own rules lowers its loss.
 *
 * @param layout The layout of the session.
 * @param version The parameters version that produced the output.
 * @param name The subagent name.
 * @returns The reading.
 */
export async function measurePromptMaturity(
  layout: PaperLoopLayout,
  version: number,
  name: SubagentName,
): Promise<LevelThreeReading> {
  const file = path.join(layout.configsReadWrite, `v${version}`, name, PROMPTS_FILE_NAME);
  const text = await readText(file);
  const value = await readJsonValue(file);
  const statements = normalizePromptStatements(
    value !== null && typeof value === "object"
      ? (value as Record<string, unknown>)["statements"]
      : undefined,
  );
  const appended = statements.filter((statement) => statement.addedAtVersion >= 1).length;
  const maturity = mix(
    reach(appended, PROMPT_MATURITY_STATEMENT_TARGET),
    reach(text.length, PROMPT_MATURITY_BYTE_TARGET),
  );
  return reading(
    "prompt_maturity",
    maturity,
    `${name} carries ${appended} appended statements in ${text.length} bytes of prompts`,
  );
}

/**
 * Measure the configuration maturity of one subagent.
 *
 * The aspect falls as the read-write tree collects parameters versions and item adjustments, so a
 * subagent that changes its own configuration lowers its loss.
 *
 * @param layout The layout of the session.
 * @param version The parameters version that produced the output.
 * @returns The reading.
 */
export async function measureConfigsMaturity(
  layout: PaperLoopLayout,
  version: number,
): Promise<LevelThreeReading> {
  const versions = await countWriteVersions(layout);
  const adjustments = await countConfigurationAdjustments(layout, Math.max(0, version));
  const maturity = mix(
    reach(versions, CONFIGS_MATURITY_VERSION_TARGET),
    reach(adjustments, CONFIGS_MATURITY_ITEM_TARGET),
  );
  return reading(
    "configs_maturity",
    maturity,
    `the read-write tree holds ${versions} versions above the seed and ${adjustments} adjusted items`,
  );
}

/**
 * Measure the two short-run aspects of one subagent.
 *
 * @param layout The layout of the session.
 * @param version The parameters version that produced the output.
 * @param name The subagent name.
 * @returns The two readings, in report order.
 */
export async function measureShortRunAspects(
  layout: PaperLoopLayout,
  version: number,
  name: SubagentName,
): Promise<LevelThreeReading[]> {
  return [
    await measurePromptMaturity(layout, version, name),
    await measureConfigsMaturity(layout, version),
  ];
}

/**
 * Read the short-run loss schedule of every subagent.
 *
 * The schedule is configuration, so the Evolver may change it inside the declared range.
 * The read-only constraint keeps the two weights summing to one, so a blended subagent loss
 * stays comparable across shots.
 *
 * @param layout The layout of the session.
 * @returns The schedule of each subagent.
 */
export async function readShortRunSchedules(
  layout: PaperLoopLayout,
): Promise<Record<SubagentName, ShortRunLossSchedule>> {
  const schedules = {} as Record<SubagentName, ShortRunLossSchedule>;
  for (const name of SUBAGENT_NAMES) {
    const constitution = await readConstitution(
      layout,
      layout.configsReadOnlyVersion,
      name,
      SUBAGENT_TITLES[name],
    );
    schedules[name] = constitution.value.shortRunLoss;
  }
  return schedules;
}

/**
 * Blend the short-run loss and the long-run loss of one subagent.
 *
 * The two weights sum to one, so the blended loss stays inside the range from zero to one and the
 * level-1 mean stays comparable across shots.
 *
 * @param shortRun The short-run loss.
 * @param longRun The long-run loss.
 * @param weight The weight of the short-run loss.
 * @returns The blended loss.
 */
export function blendSubagentLoss(shortRun: number, longRun: number, weight: number): number {
  const bounded = Math.min(1, Math.max(0, weight));
  return round(bounded * shortRun + (1 - bounded) * longRun);
}
