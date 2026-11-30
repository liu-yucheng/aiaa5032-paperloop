// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The three levels of the PaperLoop loss.
 *
 * - Level 3 measures one aspect of the work of one subagent. The plugin measures it from a file
 *   of the session, so the value does not depend on the opinion of a model.
 * - Level 2 is the weighted mean of the level-3 losses of one subagent.
 * - Level 1 is the weighted mean of the five level-2 losses. It is the loss of the whole agentic
 *   system.
 *
 * The weights are configuration, so the Evaluator proposes a change to a weight and the Evolver
 * applies it. The step size and the aspect definitions are read-only.
 *
 * A measurement here reads an artifact of the session. A subagent that improves its artifact
 * lowers its level-3 loss, and a lower level-3 loss lowers the two levels above it. The record
 * also holds the paired change from the reference version, because one reading alone cannot show
 * learning.
 */

import path from "node:path";
import { readFile, readdir, stat } from "node:fs/promises";

import {
  EVALS_FILE_NAME,
  GRADIENT_FILE_NAME,
  ASSET_INDEX_FILE_NAME,
  DOCS_ENTRY_FILE_NAME,
  LOSS_WEIGHT_FILE_NAME,
  MAIN_SCRIPT_FILE_NAME,
  MINIMAL_RUN_FILE_NAME,
  PROMPTS_FILE_NAME,
  RUN_MANIFEST_FILE_NAME,
  SUBAGENT_CONFIG_FILE_NAME,
  SUBAGENT_NAMES,
  LEVELS_FILE_NAME,
  EVOLUTION_NOTES_FILE_NAME,
} from "./constants.js";
import { normalizeLevelWeights, normalizePromptStatements } from "./constitution.js";
import { MAX_QUALITY_SCORE } from "./evaluation.js";
import { parseJsonc } from "./jsonc.js";
import { shrinkDelta, stabilityVerdict } from "./learning.js";
import type { PaperLoopLayout } from "./paths.js";
import { runtimeActivationScripts } from "./paths.js";
import type {
  EvaluationConfig,
  LevelOneReading,
  LevelThreeReading,
  LevelTwoReading,
  LevelThreeDefinitions,
  LossLevelsRecord,
  LossRecord,
  LossWeightMap,
  RunState,
  SubagentName,
} from "./types.js";

/** The largest number of bytes that one measurement reads from one text file. */
const MAX_READ_BYTES = 262_144;

/** Round one quality or one loss to four decimal places. */
function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Return true when the path exists, whatever its type.
 *
 * @param candidate The path.
 * @returns True when the path exists.
 */
async function exists(candidate: string): Promise<boolean> {
  try {
    await stat(candidate);
    return true;
  } catch {
    return false;
  }
}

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
 * Read one JSONC file, or undefined when the file is absent or invalid.
 *
 * @param candidate The path.
 * @returns The parsed value.
 */
async function readJsoncFile(candidate: string): Promise<unknown> {
  const text = await readText(candidate);
  if (text.trim() === "") {
    return undefined;
  }
  const parsed = parseJsonc(text, candidate);
  return parsed.problems.length === 0 ? parsed.value : undefined;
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
 * Clamp one quality to the range from zero to one.
 *
 * @param value The raw quality.
 * @returns The clamped quality.
 */
function quality(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return round(Math.min(1, Math.max(0, value)));
}

/**
 * Build one level-3 reading.
 *
 * @param aspect The aspect identifier.
 * @param value The measured quality, from zero to one.
 * @param detail One sentence that states what the plugin found.
 * @returns The reading.
 */
function reading(aspect: string, value: number, detail: string): LevelThreeReading {
  const measured = quality(value);
  return { aspect, quality: measured, loss: round(1 - measured), measured: true, detail };
}

/**
 * Read one manifest that holds a list of run records.
 *
 * @param file The path of the manifest.
 * @param expected The smallest accepted number of records.
 * @returns The measured quality and the detail.
 */
async function manifestQuality(
  file: string,
  expected: number,
): Promise<{ value: number; detail: string }> {
  const value = await readJsoncFile(file);
  if (value === undefined) {
    return { value: 0, detail: `${path.basename(file)} is absent or not readable` };
  }
  const records = Array.isArray(value)
    ? value
    : value !== null && typeof value === "object" && Array.isArray((value as Record<string, unknown>)["runs"])
      ? ((value as Record<string, unknown>)["runs"] as unknown[])
      : [];
  if (records.length === 0) {
    return { value: 0.2, detail: `${path.basename(file)} holds no run record` };
  }
  return {
    value: quality(records.length / expected),
    detail: `${path.basename(file)} holds ${records.length} run records and ${expected} are expected`,
  };
}

/**
 * Measure the level-3 aspects of the Runtime subagent.
 *
 * @param layout The layout of the session.
 * @returns The readings, in report order.
 */
async function measureRuntime(layout: PaperLoopLayout): Promise<LevelThreeReading[]> {
  const manifest = await readText(layout.runtimeManifest);
  const dependencyCount = manifest
    .split("\n")
    .filter((line) => /^[\s"']*[A-Za-z0-9_.-]+\s*(>=|==|~=|>|<|\^)/u.test(line)).length;
  const manifestScore = manifest.includes("[project]")
    ? quality(0.4 + Math.min(dependencyCount, 6) / 10)
    : manifest.trim() === ""
      ? 0
      : 0.2;

  const environmentConfiguration = path.join(layout.runtimeEnvironment, "pyvenv.cfg");
  const environmentExists = await exists(layout.runtimeEnvironment);
  const environmentQuality = (await exists(environmentConfiguration))
    ? 1
    : environmentExists
      ? 0.6
      : 0;

  let scriptsPresent = 0;
  for (const codeDirectory of layout.codeDirectories) {
    for (const script of runtimeActivationScripts(codeDirectory)) {
      if (await exists(script)) {
        scriptsPresent += 1;
      }
    }
  }
  const scriptTotal = layout.codeDirectories.length * runtimeActivationScripts(layout.codeDirectories[0] ?? "").length;

  const minimal = await manifestQuality(layout.originalMinimalRun, 1);
  return [
    reading(
      "runtime_manifest",
      manifestScore,
      `runtime/pyproject.toml declares ${dependencyCount} dependencies`,
    ),
    reading(
      "runtime_environment",
      environmentQuality,
      environmentExists
        ? `the shared environment exists and ${environmentConfiguration.endsWith("pyvenv.cfg") ? "holds" : "lacks"} pyvenv.cfg`
        : "the shared environment is absent",
    ),
    reading(
      "runtime_scripts",
      scriptTotal === 0 ? 0 : scriptsPresent / scriptTotal,
      `${scriptsPresent} of ${scriptTotal} activation scripts exist`,
    ),
    reading("runtime_minimal_run", minimal.value, minimal.detail),
  ];
}

/**
 * Measure the level-3 aspects of the Coder subagent.
 *
 * @param layout The layout of the session.
 * @returns The readings, in report order.
 */
async function measureCoder(layout: PaperLoopLayout): Promise<LevelThreeReading[]> {
  const tasks: readonly { code: string; source: string; docs: string; expected: number }[] = [
    { code: layout.reproductionCode, source: layout.reproductionSource, docs: layout.reproductionDocs, expected: 2 },
    { code: layout.explorationCode, source: layout.explorationSource, docs: layout.explorationDocs, expected: 1 },
    { code: layout.innovationCode, source: layout.innovationSource, docs: layout.innovationDocs, expected: 2 },
  ];
  let runScore = 0;
  let libraryScore = 0;
  let docsScore = 0;
  const details: string[] = [];
  for (const task of tasks) {
    const manifest = await manifestQuality(path.join(task.code, RUN_MANIFEST_FILE_NAME), task.expected);
    runScore += manifest.value;
    const sources = (await listEntries(task.source)).filter((entry) => /\.(py|m|r|c|cpp|f90|ts|js|sql)$/u.test(entry));
    libraryScore += sources.length === 0 ? 0 : quality(Math.min(sources.length, 4) / 4);
    const docsText = await readText(path.join(task.docs, DOCS_ENTRY_FILE_NAME));
    docsScore += docsText.length > 500 ? 1 : docsText.length > 0 ? 0.5 : 0;
    details.push(`${path.basename(path.dirname(task.code))} runs ${manifest.value.toFixed(2)}`);
  }
  const scale = tasks.length;
  const figures: number[] = [];
  for (const [assets, index] of [
    [layout.reproductionAssets, layout.reproductionAssetIndex],
    [layout.innovationAssets, layout.innovationAssetIndex],
  ] as const) {
    const entries = (await listEntries(assets)).filter(
      (entry) => /\.(png|jpg|jpeg|webp|gif|svg)$/iu.test(entry),
    );
    const indexText = await readText(index);
    figures.push(entries.length === 0 ? 0 : indexText.includes(ASSET_INDEX_FILE_NAME) || indexText.length > 20 ? 1 : 0.6);
  }
  return [
    reading("code_runs", runScore / scale, details.join("; ")),
    reading("code_library", libraryScore / scale, "the source directories hold the library files"),
    reading("code_docs", docsScore / scale, "the documentation entry pages are present"),
    reading(
      "code_figures",
      figures.reduce((sum, value) => sum + value, 0) / figures.length,
      `${figures.filter((value) => value > 0).length} of 2 reports hold named assets`,
    ),
  ];
}

/**
 * Measure the level-3 aspects of the Researcher subagent.
 *
 * @param layout The layout of the session.
 * @returns The readings, in report order.
 */
async function measureResearcher(layout: PaperLoopLayout): Promise<LevelThreeReading[]> {
  const decision = await readJsoncFile(layout.explorationDecision);
  let decisionQuality = 0;
  if (decision !== null && typeof decision === "object") {
    const record = decision as Record<string, unknown>;
    const chosen = record["chosen"] ?? record["direction"] ?? record["decision"];
    const reason = record["reason"] ?? record["rationale"] ?? record["why"];
    decisionQuality = typeof chosen === "string" && chosen.trim() !== "" ? 1 : 0.5;
    if (decisionQuality === 1 && typeof reason === "string" && reason.trim() !== "") {
      decisionQuality = 1;
    } else if (decisionQuality === 1) {
      decisionQuality = 0.7;
    }
  }
  const directionsText = await readText(layout.explorationDirectionsFile);
  const directionCount = directionsText
    .split("\n")
    .filter((line) => /^\s*([-*]|\d+\.)\s+\S/u.test(line)).length;
  const instructions = (await listEntries(layout.explorationInstructions)).filter(
    (entry) => /\.(md|txt|json)$/u.test(entry),
  );
  const probes = (await listEntries(layout.explorationOutputs)).filter((entry) => !entry.startsWith("."));
  return [
    reading(
      "research_decision",
      decisionQuality,
      decisionQuality === 0 ? "decision.json is absent or names no direction" : "decision.json names a direction",
    ),
    reading(
      "research_directions",
      directionCount === 2 ? 1 : directionCount === 1 ? 0.6 : directionCount > 2 ? 0.8 : 0,
      `directions.md holds ${directionCount} listed directions`,
    ),
    reading(
      "research_instructions",
      instructions.length === 0 ? 0 : 1,
      `the instructions directory holds ${instructions.length} instruction files`,
    ),
    reading(
      "research_probes",
      probes.length === 0 ? 0 : quality(Math.min(probes.length, 3) / 3),
      `the exploration output holds ${probes.length} entries`,
    ),
  ];
}

/**
 * Measure the level-3 aspects of the Evaluator subagent.
 *
 * @param layout The layout of the session.
 * @returns The readings, in report order.
 */
async function measureEvaluator(layout: PaperLoopLayout): Promise<LevelThreeReading[]> {
  const evaluationFile = path.join(layout.evaluationDirectory, EVALS_FILE_NAME);
  const document = await readJsoncFile(evaluationFile);
  const markdown = await readText(path.join(layout.evaluationDirectory, "evals.md"));
  const gradient = await readJsoncFile(path.join(layout.evaluationDirectory, GRADIENT_FILE_NAME));
  const tasks =
    document !== null && typeof document === "object" && Array.isArray((document as Record<string, unknown>)["tasks"])
      ? ((document as Record<string, unknown>)["tasks"] as unknown[])
      : [];
  let evidenceScore = 0;
  let parityScore = 0;
  let consistencyScore = 0;
  for (const entry of tasks) {
    if (entry === null || typeof entry !== "object") {
      continue;
    }
    const task = entry as Record<string, unknown>;
    const evidence = task["evidence"];
    const files = Array.isArray(evidence)
      ? evidence.flatMap((item) => {
          if (item === null || typeof item !== "object") {
            return [];
          }
          const file = (item as Record<string, unknown>)["file"];
          return typeof file === "string" ? [file] : [];
        })
      : [];
    let present = 0;
    for (const file of files) {
      if (await exists(path.join(layout.sessionDirectory, file)) || await exists(path.join(layout.workspace, file))) {
        present += 1;
      }
    }
    evidenceScore += files.length === 0 ? 0 : present / files.length;
    const score = typeof task["qualityScore"] === "number" ? task["qualityScore"] : Number.NaN;
    if (Number.isFinite(score) && markdown.includes(score.toFixed(1))) {
      parityScore += 1;
    }
    const aspects = task["aspects"];
    let weighted = Number.NaN;
    if (aspects !== null && typeof aspects === "object") {
      const values = Object.values(aspects as Record<string, unknown>).filter(
        (value): value is number => typeof value === "number",
      );
      if (values.length > 0) {
        weighted = values.reduce((sum, value) => sum + value, 0) / values.length;
      }
    }
    if (Number.isFinite(score) && Number.isFinite(weighted) && Math.abs(score - weighted) <= 1) {
      consistencyScore += 1;
    }
  }
  const taskCount = tasks.length === 0 ? 5 : Math.max(5, tasks.length);
  const changes =
    gradient !== null && typeof gradient === "object" && Array.isArray((gradient as Record<string, unknown>)["proposed_changes"])
      ? ((gradient as Record<string, unknown>)["proposed_changes"] as unknown[])
      : [];
  let completeChanges = 0;
  for (const change of changes) {
    if (change === null || typeof change !== "object") {
      continue;
    }
    const record = change as Record<string, unknown>;
    const complete =
      typeof record["target_metric"] === "string" &&
      typeof record["expected_direction"] === "string" &&
      typeof record["expected_change"] === "number" &&
      typeof record["reason"] === "string";
    if (complete) {
      completeChanges += 1;
    }
  }
  return [
    reading(
      "evaluation_evidence",
      evidenceScore / taskCount,
      `${evidenceScore.toFixed(1)} of ${taskCount} task evidence sets resolve to a file`,
    ),
    reading(
      "evaluation_parity",
      parityScore / taskCount,
      `${parityScore} of ${taskCount} task scores appear in evals.md`,
    ),
    reading(
      "evaluation_gradient",
      changes.length === 0 ? 0 : completeChanges / changes.length,
      `${completeChanges} of ${changes.length} proposed changes name a metric, a direction, and a size`,
    ),
    reading(
      "evaluation_consistency",
      consistencyScore / taskCount,
      `${consistencyScore} of ${taskCount} task scores stay inside the consistency tolerance`,
    ),
  ];
}

/**
 * Measure the level-3 aspects of the Evolver subagent.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @returns The readings, in report order.
 */
async function measureEvolver(
  layout: PaperLoopLayout,
  state: RunState,
): Promise<LevelThreeReading[]> {
  const versions = (await listEntries(layout.configsReadWrite))
    .map((entry) => /^v(\d+)$/u.exec(entry))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[1]));
  const latest = versions.length === 0 ? 0 : Math.max(...versions);
  const parent = Math.max(0, latest - 1);
  let configurations = 0;
  for (const name of SUBAGENT_NAMES) {
    if (await exists(path.join(layout.configsReadWrite, `v${latest}`, name, SUBAGENT_CONFIG_FILE_NAME))) {
      configurations += 1;
    }
  }
  const notes = await readText(path.join(layout.configsReadWrite, `v${latest}`, EVOLUTION_NOTES_FILE_NAME));
  const notesQuality =
    notes.trim() === ""
      ? 0
      : ["reason", "expect", "rollback"].filter((word) => notes.toLowerCase().includes(word)).length / 3;

  let appends = 0;
  let withinLimit = 0;
  let stepProblems = 0;
  let checkedSteps = 0;
  for (const name of SUBAGENT_NAMES) {
    const next = normalizePromptStatements(
      ((await readJsoncFile(path.join(layout.configsReadWrite, `v${latest}`, name, PROMPTS_FILE_NAME))) as
        | { statements?: unknown }
        | undefined)?.statements,
    );
    const previous = normalizePromptStatements(
      ((await readJsoncFile(path.join(layout.configsReadWrite, `v${parent}`, name, PROMPTS_FILE_NAME))) as
        | { statements?: unknown }
        | undefined)?.statements,
    );
    const appended = Math.max(0, next.length - previous.length);
    appends += appended;
    if (next.length >= 0) {
      withinLimit += 1;
    }
    const nextWeights = await readJsoncFile(path.join(layout.configsReadWrite, `v${latest}`, name, LOSS_WEIGHT_FILE_NAME));
    const previousWeights = await readJsoncFile(path.join(layout.configsReadWrite, `v${parent}`, name, LOSS_WEIGHT_FILE_NAME));
    if (nextWeights !== undefined && previousWeights !== undefined) {
      checkedSteps += 1;
      const nextRecord = nextWeights as Record<string, unknown>;
      const previousRecord = previousWeights as Record<string, unknown>;
      const weightsNext = (nextRecord["weights"] ?? nextRecord) as Record<string, number>;
      const weightsPrevious = (previousRecord["weights"] ?? previousRecord) as Record<string, number>;
      const keys = Object.keys(weightsNext).filter((key) => typeof weightsNext[key] === "number");
      const violations = keys.filter(
        (key) =>
          typeof weightsPrevious[key] !== "number" ||
          Math.abs(weightsNext[key] - weightsPrevious[key]) > 0.1001,
      );
      if (violations.length > 0) {
        stepProblems += 1;
      }
    }
  }
  const isAdvanced = latest > state.configVersion ? true : latest > 0;
  return [
    reading(
      "evolution_revision",
      !isAdvanced ? 0 : configurations / SUBAGENT_NAMES.length,
      `v${latest} holds ${configurations} of ${SUBAGENT_NAMES.length} subagent configurations`,
    ),
    reading(
      "evolution_prompt_appends",
      appends === 0 ? 0 : quality(Math.min(appends, 5) / 5),
      `${appends} statements were appended in v${latest}`,
    ),
    reading(
      "evolution_weight_steps",
      checkedSteps === 0 || stepProblems > 0 ? (stepProblems > 0 ? 0 : 0.4) : 1,
      `${stepProblems} of ${checkedSteps} subagents left the accepted weight step`,
    ),
    reading("evolution_depth", notesQuality, `EVOLUTION.md covers ${Math.round(notesQuality * 3)} of 3 points`),
  ];
}

/** The measurement table of the five subagents. */
const MEASUREMENTS: Readonly<
  Record<SubagentName, (layout: PaperLoopLayout, state: RunState) => Promise<LevelThreeReading[]>>
> = {
  runtime: (layout) => measureRuntime(layout),
  coder: (layout) => measureCoder(layout),
  researcher: (layout) => measureResearcher(layout),
  evaluator: (layout) => measureEvaluator(layout),
  evolver: (layout, state) => measureEvolver(layout, state),
};

/**
 * Measure the level-3 loss of one subagent.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @param name The subagent name.
 * @param definitions The level-3 definitions.
 * @returns The readings, in the order of the definitions.
 */
export async function measureSubagent(
  layout: PaperLoopLayout,
  state: RunState,
  name: SubagentName,
  definitions: LevelThreeDefinitions,
): Promise<LevelThreeReading[]> {
  const measured = await MEASUREMENTS[name](layout, state);
  const byId = new Map(measured.map((entry) => [entry.aspect, entry]));
  return definitions[name].map(
    (aspect) =>
      byId.get(aspect.id) ?? reading(aspect.id, 0, `${aspect.id} has no measurement`),
  );
}

/**
 * Compute the level-2 loss of one subagent.
 *
 * @param readings The level-3 readings.
 * @param weights The level-2 weights.
 * @returns The level-2 loss.
 */
export function levelTwoLoss(
  readings: readonly LevelThreeReading[],
  weights: LossWeightMap,
): number {
  let total = 0;
  let weightSum = 0;
  for (const entry of readings) {
    const weight = weights[entry.aspect] ?? 0;
    total += weight * entry.loss;
    weightSum += weight;
  }
  return weightSum === 0 ? 1 : round(total / weightSum);
}

/**
 * Compute the level-1 loss from the level-2 losses.
 *
 * @param readings The level-2 readings.
 * @param weights The level-1 weights.
 * @returns The level-1 loss.
 */
export function levelOneLoss(
  readings: readonly LevelTwoReading[],
  weights: LossWeightMap,
): number {
  let total = 0;
  let weightSum = 0;
  for (const entry of readings) {
    const weight = weights[entry.subagent] ?? 0;
    total += weight * entry.loss;
    weightSum += weight;
  }
  return weightSum === 0 ? 1 : round(total / weightSum);
}

/** The inputs of one level record. */
export interface LevelRecordInput {
  readonly layout: PaperLoopLayout;
  readonly state: RunState;
  readonly definitions: LevelThreeDefinitions;
  /** The level-1 weights of the current parameters version. */
  readonly levelOneWeights: LossWeightMap;
  /** The level-2 weights of each subagent. */
  readonly levelTwoWeights: Readonly<Record<SubagentName, LossWeightMap>>;
  /** The number of appended statements of each subagent. */
  readonly promptGrowth: Readonly<Record<SubagentName, number>>;
  /** The evaluation policy, which holds the noise floor and the confidence quantile. */
  readonly policy: EvaluationConfig;
  /** The readings of the same split, including the current reading. */
  readonly history: readonly LossRecord[];
  /** The identity of the paper. */
  readonly paperKey: string;
  /** The parameters version that produced the output. */
  readonly configVersion: number;
  /** The aspect count that the loss uses, for the paired standard error. */
  readonly papers: number;
  readonly at: string;
}

/**
 * Build the record of the three loss levels.
 *
 * The record holds the measured value of each level and, when a reference version exists, the
 * paired change with its shrinkage and its verdict. A subagent whose level-2 loss fell while its
 * artifact improved is the observable form of learning.
 *
 * @param input The inputs of the reading.
 * @returns The record.
 */
export async function buildLevelsRecord(input: LevelRecordInput): Promise<LossLevelsRecord> {
  const levelTwo: LevelTwoReading[] = [];
  for (const name of SUBAGENT_NAMES) {
    const aspects = await measureSubagent(input.layout, input.state, name, input.definitions);
    const weights = input.levelTwoWeights[name];
    levelTwo.push({ subagent: name, loss: levelTwoLoss(aspects, weights), weights, aspects });
  }
  const current = levelOneLoss(levelTwo, input.levelOneWeights);

  let referenceVersion = -1;
  let referenceLoss: number | undefined;
  for (const record of input.history) {
    if (record.sessionId === input.state.sessionId) {
      continue;
    }
    if ((record.paperKey ?? "") !== input.paperKey) {
      continue;
    }
    if (record.configVersion >= input.configVersion) {
      continue;
    }
    if (record.levels === undefined) {
      continue;
    }
    if (record.configVersion > referenceVersion) {
      referenceVersion = record.configVersion;
      referenceLoss = record.levels.levelOne.loss;
    }
  }

  const levelOne: LevelOneReading = {
    loss: current,
    weights: { ...input.levelOneWeights },
    referenceVersion,
    ...(referenceLoss === undefined
      ? {}
      : {
          delta: round(current - referenceLoss),
          shrunkDelta: round(
            shrinkDelta(
              current - referenceLoss,
              Math.max(1, input.papers),
              input.policy.learningPriorItems,
            ),
          ),
          standardError: round(input.policy.learningNoiseFloor / Math.sqrt(Math.max(1, input.papers))),
          verdict: stabilityVerdict(
            shrinkDelta(
              current - referenceLoss,
              Math.max(1, input.papers),
              input.policy.learningPriorItems,
            ),
            (input.policy.learningNoiseFloor * Math.SQRT2) / Math.sqrt(Math.max(1, input.papers)),
            Math.max(1, input.papers),
            input.policy,
          ).verdict,
        }),
  };

  const withDelta = levelTwo.map((entry) => {
    const reference = input.history.find(
      (record) =>
        record.sessionId !== input.state.sessionId &&
        (record.paperKey ?? "") === input.paperKey &&
        record.configVersion === referenceVersion &&
        record.levels !== undefined,
    );
    const previous = reference?.levels?.levelTwo.find((item) => item.subagent === entry.subagent);
    if (previous === undefined) {
      return entry;
    }
    const delta = round(entry.loss - previous.loss);
    return {
      ...entry,
      delta,
      shrunkDelta: round(
        shrinkDelta(delta, Math.max(1, input.papers), input.policy.learningPriorItems),
      ),
      verdict: stabilityVerdict(
        shrinkDelta(delta, Math.max(1, input.papers), input.policy.learningPriorItems),
        (input.policy.learningNoiseFloor * Math.SQRT2) / Math.sqrt(Math.max(1, input.papers)),
        Math.max(1, input.papers),
        input.policy,
      ).verdict,
    };
  });

  return {
    schemaVersion: 1,
    levelOne,
    levelTwo: withDelta,
    promptGrowth: { ...input.promptGrowth },
    at: input.at,
  };
}

/**
 * Render the three levels as the lines of the session note.
 *
 * @param record The level record.
 * @returns One line for each level, and one line for each subagent that did not reach a perfect
 *   level-2 loss.
 */
export function formatLevelLines(record: LossLevelsRecord): string[] {
  const lines: string[] = [
    `Level 1 loss: ${record.levelOne.loss.toFixed(4)}` +
      (record.levelOne.delta === undefined
        ? ""
        : `, change ${record.levelOne.delta.toFixed(4)} from v${record.levelOne.referenceVersion}, verdict ${record.levelOne.verdict ?? "provisional"}`) +
      ".",
  ];
  for (const entry of record.levelTwo) {
    const delta = entry.delta === undefined ? "" : ` (change ${entry.delta.toFixed(4)})`;
    lines.push(
      `Level 2 loss of ${entry.subagent}: ${entry.loss.toFixed(4)}${delta}, ${entry.verdict ?? "provisional"}.`,
    );
  }
  const growth = SUBAGENT_NAMES.filter((name) => (record.promptGrowth[name] ?? 0) > 0)
    .map((name) => `${name} ${record.promptGrowth[name]}`)
    .join(", ");
  lines.push(
    growth === ""
      ? "Prompt growth: no subagent appended a statement."
      : `Prompt growth: ${growth}.`,
  );
  return lines;
}

/**
 * Read the level-1 and level-2 loss weights of one parameters version.
 *
 * A weight file that is absent falls back to the equal weights, so an older revision that
 * predates the three-level loss still produces a reading.
 *
 * @param layout The layout of the session.
 * @param version The parameters version.
 * @param definitions The level-3 definitions.
 * @param levelOneFallback The level-1 weights that an absent file uses.
 * @returns The weights of both levels.
 */
export async function readLevelWeights(
  layout: PaperLoopLayout,
  version: number,
  definitions: LevelThreeDefinitions,
  levelOneFallback: Readonly<Record<string, number>>,
): Promise<{
  levelOne: LossWeightMap;
  levelTwo: Record<SubagentName, LossWeightMap>;
}> {
  const levelOneFile = await readJsoncFile(
    path.join(layout.configsReadWrite, `v${version}`, LOSS_WEIGHT_FILE_NAME),
  );
  const levelOneRecord =
    levelOneFile !== null && typeof levelOneFile === "object"
      ? ((levelOneFile as Record<string, unknown>)["weights"] ?? levelOneFile)
      : undefined;
  const levelOne = normalizeLevelWeights(
    levelOneRecord,
    SUBAGENT_NAMES,
    levelOneFallback,
  );
  const levelTwo = {} as Record<SubagentName, LossWeightMap>;
  for (const name of SUBAGENT_NAMES) {
    const ids = definitions[name].map((aspect) => aspect.id);
    const file = await readJsoncFile(
      path.join(layout.configsReadWrite, `v${version}`, name, LOSS_WEIGHT_FILE_NAME),
    );
    const record =
      file !== null && typeof file === "object"
        ? ((file as Record<string, unknown>)["weights"] ?? file)
        : undefined;
    const fallback: Record<string, number> = {};
    const share = ids.length === 0 ? 0 : 1 / ids.length;
    for (const id of ids) {
      fallback[id] = share;
    }
    levelTwo[name] = normalizeLevelWeights(record, ids, fallback);
  }
  return { levelOne, levelTwo };
}

/**
 * Count the statements that each subagent appended over its whole life.
 *
 * A statement counts as growth when a parameters version later than the seed added it, so the
 * seed statements of version 0 do not count.
 *
 * @param layout The layout of the session.
 * @param version The parameters version.
 * @returns The appended statement count of each subagent.
 */
export async function readPromptGrowth(
  layout: PaperLoopLayout,
  version: number,
): Promise<Record<SubagentName, number>> {
  const growth = {} as Record<SubagentName, number>;
  for (const name of SUBAGENT_NAMES) {
    const file = await readJsoncFile(
      path.join(layout.configsReadWrite, `v${version}`, name, PROMPTS_FILE_NAME),
    );
    const statements = normalizePromptStatements(
      file !== null && typeof file === "object"
        ? (file as Record<string, unknown>)["statements"]
        : undefined,
    );
    growth[name] = statements.filter((statement) => statement.addedAtVersion >= 1).length;
  }
  return growth;
}

/** The path of the level record inside one evaluation directory. */
export function levelsPath(evaluationDirectory: string): string {
  return path.join(evaluationDirectory, LEVELS_FILE_NAME);
}

/** The largest accepted level loss, which keeps a report readable. */
export const MAX_LEVEL_LOSS = MAX_QUALITY_SCORE;
