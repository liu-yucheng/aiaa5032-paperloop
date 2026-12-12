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
  DOCS_ENTRY_FILE_NAME,
  DEFAULT_LOSS_WEIGHT_MAX_STEP,
  LOSS_WEIGHT_FILE_NAME,
  MAIN_SCRIPT_FILE_NAME,
  MINIMAL_RUN_FILE_NAME,
  PROMPTS_FILE_NAME,
  RUN_MANIFEST_FILE_NAME,
  SUBAGENT_CONFIG_FILE_NAME,
  SUBAGENT_NAMES,
  LEVELS_FILE_NAME,
  EVOLUTION_NOTES_FILE_NAME,
  EVOLUTION_PLAN_FILE_NAME,
  METRIC_KEY_FIELD_NAME as METRIC_KEY,
  TASK_SET_FILE_NAME,
} from "./constants.js";
import { normalizeLevelWeights, normalizePromptStatements, readLossDefinitions } from "./constitution.js";
import { MAX_QUALITY_SCORE, QUALITY_ASPECT_IDS, resolveEvidenceFile } from "./evaluation.js";
import { markdownTaskScoreMatches } from "./evaluationMarkdown.js";
import { blendSubagentLoss, measureShortRunAspects, shortRunWeight } from "./lossMaturity.js";
import { mix, quality, reach, reading, round } from "./measurement.js";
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
  ShortRunLossSchedule,
  SubagentName,
} from "./types.js";

/** The part of the run state that one level-3 measurement reads. */
export interface MeasuredRunState extends Pick<RunState, "configVersion"> {
  /**
   * The highest read-write version that the Evolver measurement may read.
   *
   * A recalculation sets this value to the version of the session, because a version that a later
   * session writes cannot change the loss of an earlier session. The forward and backward passes
   * leave the value undefined, so the measurement reads every stored version.
   */
  readonly configVersionCap?: number;
}

/** The largest number of bytes that one measurement reads from one text file. */
const MAX_READ_BYTES = 262_144;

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
 * Return the size of one file in bytes, or zero when the file is absent.
 *
 * A measurement counts the stored bytes of an artifact. It does not count the characters that a
 * text decoder returns, because one binary artifact such as a figure holds more bytes than its
 * decoded text.
 *
 * @param candidate The path.
 * @returns The size in bytes.
 */
async function sizeOf(candidate: string): Promise<number> {
  try {
    return (await stat(candidate)).size;
  } catch {
    return 0;
  }
}

/** One file that a recursive scan found. */
interface ScannedFile {
  /** The path of the file. */
  readonly path: string;
  /** The size of the file in bytes. */
  readonly size: number;
}

/**
 * The directory names that a recursive scan skips.
 *
 * A subagent lays out its library as packages below the source directory, never as one flat
 * directory. A scan therefore enters every level. It skips a directory that holds generated or
 * installed files, because those files are not the library of the paper.
 */
const SKIPPED_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  "__pycache__",
  "build",
  "dist",
  "node_modules",
  "site-packages",
  "target",
  "venv",
]);

/** The largest number of directory levels that a recursive scan enters. */
const MAX_SCAN_DEPTH = 8;

/** The largest number of files that a recursive scan returns. */
const MAX_SCAN_FILES = 4_000;

/** The smallest file that can hold a drawn figure. */
const MINIMUM_FIGURE_BYTES = 64;

/** The pattern of a file name that holds a library source. */
const SOURCE_FILE_PATTERN = /\.(py|m|r|c|cc|cpp|h|hpp|f90|ts|js|sql)$/iu;

/**
 * List the files below one directory, at every level.
 *
 * The scan skips a dot entry and a generated directory. It does not follow a symbolic link,
 * because one link can point to a directory that holds the same file twice.
 *
 * @param directory The directory.
 * @param accept The test of one file name. The default test accepts every file.
 * @param depth The number of directory levels above this directory.
 * @returns The files, in name order.
 */
async function collectFiles(
  directory: string,
  accept: (fileName: string) => boolean = () => true,
  depth = 0,
): Promise<ScannedFile[]> {
  if (depth > MAX_SCAN_DEPTH) {
    return [];
  }
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  if (entries.length === 0) {
    return [];
  }
  const files: ScannedFile[] = [];
  const ordered = [...entries].sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of ordered) {
    if (entry.name.startsWith(".")) {
      continue;
    }
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED_DIRECTORY_NAMES.has(entry.name.toLowerCase())) {
        continue;
      }
      files.push(...(await collectFiles(child, accept, depth + 1)));
    } else if (entry.isFile() && accept(entry.name)) {
      files.push({ path: child, size: await sizeOf(child) });
    }
    if (files.length >= MAX_SCAN_FILES) {
      break;
    }
  }
  return files.slice(0, MAX_SCAN_FILES);
}

/**
 * Count the run records that one manifest holds.
 *
 * The plugin accepts the three shapes that a run record takes. A manifest holds either an array
 * of runs, or an object with a `runs` array, or one flat run record, as the runtime prompt
 * states for `minimal_run.json`. A flat record counts as one run, so a completed minimal-scale
 * run is not reported as zero records.
 *
 * @param value The parsed manifest.
 * @returns The number of run records.
 */
function countRunRecords(value: unknown): number {
  if (Array.isArray(value)) {
    return value.length;
  }
  if (value === null || typeof value !== "object") {
    return 0;
  }
  const record = value as Record<string, unknown>;
  for (const key of ["runs", "records"]) {
    const nested = record[key];
    if (Array.isArray(nested)) {
      return nested.length;
    }
  }
  const markers = ["exitCode", "scale", "command", "seconds"];
  return markers.some((marker) => record[marker] !== undefined) ? 1 : 0;
}

/**
 * Read the run records of one manifest.
 *
 * @param file The path of the manifest.
 * @returns The number of records and the size of the file in bytes.
 */
async function runRecordCount(file: string): Promise<{ records: number; bytes: number }> {
  const text = await readText(file);
  const value = await readJsoncFile(file);
  if (value === undefined) {
    return { records: 0, bytes: text.length };
  }
  return { records: countRunRecords(value), bytes: text.length };
}

/**
 * Count the packages that a lock file resolves.
 *
 * The file holds one `[[package]]` block for each resolved package.
 *
 * @param text The text of the lock file.
 * @returns The number of resolved packages.
 */
function countLockedPackages(text: string): number {
  return text.split("\n").filter((line) => /^\[\[package\]\]/u.test(line.trim())).length;
}

/**
 * Measure the level-3 aspects of the Runtime subagent.
 *
 * The paper workspace holds no virtual environment after the paper finishes, because one
 * environment costs about one gigabyte and a stage subagent deletes it at the end of the pass.
 * The measurement therefore reads the environment when it exists and the lock file with the
 * runtime record when it is absent, so the reading of a cleaned workspace is as complete as the
 * reading of a workspace that still holds its environment.
 *
 * @param layout The layout of the session.
 * @returns The readings, in report order.
 */
async function measureRuntime(layout: PaperLoopLayout): Promise<LevelThreeReading[]> {
  const manifest = await readText(layout.runtimeManifest);
  const dependencyCount = manifest
    .split("\n")
    .filter((line) => /^[\s"']*[A-Za-z0-9_.-]+\s*(>=|==|~=|>|<|\^)/u.test(line)).length;
  const manifestQuality = mix(reach(dependencyCount, 4), reach(manifest.length, 120));

  const environmentConfiguration = path.join(layout.runtimeEnvironment, "pyvenv.cfg");
  let environmentText = await readText(environmentConfiguration);
  let distributions = await countInstalledDistributions(layout.runtimeEnvironment);
  let environmentEvidence =
    `the shared environment holds ${distributions} installed distributions and a ` +
    `${environmentText.length} byte configuration`;
  if (distributions === 0 && environmentText.length === 0) {
    distributions = countLockedPackages(await readText(layout.runtimeLockFile));
    environmentText = await readText(layout.runtimeRecord);
    environmentEvidence =
      `the lock file resolves ${distributions} packages and the runtime record has ` +
      `${environmentText.length} bytes, because the pass deleted the environment`;
  }
  const environmentQuality = mix(reach(distributions, 12), reach(environmentText.length, 120));

  let scriptsPresent = 0;
  for (const codeDirectory of layout.codeDirectories) {
    for (const script of runtimeActivationScripts(codeDirectory)) {
      if (await exists(script)) {
        scriptsPresent += 1;
      }
    }
  }
  const scriptsPerDirectory = runtimeActivationScripts(layout.codeDirectories[0] ?? "").length;
  const scriptTotal = layout.codeDirectories.length * scriptsPerDirectory;
  const scriptQuality = reach(scriptsPresent, scriptTotal);

  const minimal = await runRecordCount(layout.originalMinimalRun);
  const minimalQuality = mix(reach(minimal.records, 1), reach(minimal.bytes, 200));
  return [
    reading(
      "runtime_manifest",
      manifestQuality,
      `runtime/pyproject.toml declares ${dependencyCount} dependencies in ${manifest.length} bytes`,
    ),
    reading("runtime_environment", environmentQuality, environmentEvidence),
    reading(
      "runtime_scripts",
      scriptQuality,
      `${scriptsPresent} of ${scriptTotal} activation scripts exist`,
    ),
    reading(
      "runtime_minimal_run",
      minimalQuality,
      `minimal_run.json holds ${minimal.records} records in ${minimal.bytes} bytes`,
    ),
  ];
}

/**
 * Count the installed distributions of one environment.
 *
 * @param environment The root of the environment.
 * @returns The number of distribution records.
 */
async function countInstalledDistributions(environment: string): Promise<number> {
  const candidates = [
    path.join(environment, "Lib", "site-packages"),
    path.join(environment, "lib"),
  ];
  let total = 0;
  for (const candidate of candidates) {
    const entries = await listEntries(candidate);
    total = Math.max(total, entries.filter((entry) => entry.endsWith(".dist-info")).length);
  }
  const libraries = await listEntries(path.join(environment, "lib"));
  for (const library of libraries) {
    const entries = await listEntries(path.join(environment, "lib", library, "site-packages"));
    total = Math.max(total, entries.filter((entry) => entry.endsWith(".dist-info")).length);
  }
  return total;
}

/** The three code tasks of one pass, in the order of the rubric. */
const CODER_TASK_NAMES = ["reproduction", "exploration", "innovation"] as const;

/** One code task of the Coder subagent. */
interface CoderTask {
  /** The declared name of the task. */
  readonly name: string;
  /** The root directory of the code of the task. */
  readonly code: string;
  /** The library directory of the task. */
  readonly source: string;
  /** The documentation directory of the task. */
  readonly docs: string;
}

/** The task set that one paper workspace declares. */
interface DeclaredTaskSet {
  /** The task names, in the order of the declaration. */
  readonly names: readonly string[];
  /** The expected number of runs of each task. */
  readonly expected: Readonly<Record<string, number>>;
  /** Whether the workspace holds a declaration, and not only the fallback. */
  readonly declared: boolean;
}

/**
 * Read the task set that one paper workspace declares.
 *
 * The declaration is `task-set.json` in the root of the paper workspace, and it holds the task
 * names and the expected number of runs of each task. A workspace without the file falls back to
 * the three tasks of the rubric, and the reading states that the task set is not declared, so a
 * skipped task stays visible instead of lowering a mean in silence.
 *
 * @param layout The layout of the session.
 * @returns The declared task set, or the fallback with `declared` false.
 */
async function readTaskSet(layout: PaperLoopLayout): Promise<DeclaredTaskSet> {
  const fallback: Record<string, number> = { reproduction: 2, exploration: 1, innovation: 2 };
  const document = await readJsoncFile(layout.taskSet);
  if (document === null || typeof document !== "object") {
    return { names: CODER_TASK_NAMES, expected: fallback, declared: false };
  }
  const record = document as Record<string, unknown>;
  const declaredNames = Array.isArray(record["tasks"])
    ? record["tasks"].filter((name): name is string => typeof name === "string" && name.trim() !== "")
    : [];
  const declaredExpected =
    record["expected"] !== null && typeof record["expected"] === "object"
      ? (record["expected"] as Record<string, unknown>)
      : {};
  const expected: Record<string, number> = {};
  for (const name of CODER_TASK_NAMES) {
    const value = declaredExpected[name];
    expected[name] =
      typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback[name];
  }
  if (declaredNames.length === 0) {
    return { names: CODER_TASK_NAMES, expected, declared: true };
  }
  return { names: declaredNames, expected, declared: true };
}

/**
 * Measure the level-3 aspects of the Coder subagent.
 *
 * @param layout The layout of the session.
 * @returns The readings, in report order.
 */
async function measureCoder(layout: PaperLoopLayout): Promise<LevelThreeReading[]> {
  const declared = await readTaskSet(layout);
  const directories = new Map<string, { code: string; source: string; docs: string }>([
    ["reproduction", {
      code: layout.reproductionCode,
      source: layout.reproductionSource,
      docs: layout.reproductionDocs,
    }],
    ["exploration", {
      code: layout.explorationCode,
      source: layout.explorationSource,
      docs: layout.explorationDocs,
    }],
    ["innovation", {
      code: layout.innovationCode,
      source: layout.innovationSource,
      docs: layout.innovationDocs,
    }],
  ]);
  const tasks: CoderTask[] = [];
  for (const name of declared.names) {
    const directory = directories.get(name);
    if (directory === undefined) {
      continue;
    }
    tasks.push({ name, code: directory.code, source: directory.source, docs: directory.docs });
  }
  const unscored = CODER_TASK_NAMES.filter((name) => !declared.names.includes(name));
  let runQuality = 0;
  let libraryQuality = 0;
  let libraryFiles = 0;
  let libraryBytes = 0;
  let docsQuality = 0;
  let docsPages = 0;
  let docsBytes = 0;
  const details: string[] = [];
  for (const task of tasks) {
    const manifest = await runRecordCount(path.join(task.code, RUN_MANIFEST_FILE_NAME));
    runQuality += reach(manifest.records, declared.expected[task.name] ?? 1);
    const sources = await collectFiles(task.source, (fileName) => SOURCE_FILE_PATTERN.test(fileName));
    let sourceBytes = 0;
    for (const source of sources) {
      sourceBytes += source.size;
    }
    libraryFiles += sources.length;
    libraryBytes += sourceBytes;
    libraryQuality += mix(reach(sources.length, 1), reach(sourceBytes, 1_500));
    const pages = await collectFiles(task.docs, (fileName) => /\.(html|css|js|json|md)$/iu.test(fileName));
    let pageBytes = 0;
    for (const page of pages) {
      pageBytes += page.size;
    }
    docsPages += pages.length;
    docsBytes += pageBytes;
    const entryPresent = (await sizeOf(path.join(task.docs, DOCS_ENTRY_FILE_NAME))) > 0;
    docsQuality += entryPresent ? mix(reach(pages.length, 1), reach(pageBytes, 2_000)) : 0;
    details.push(`${task.name} runs ${manifest.records} of ${declared.expected[task.name] ?? 1}`);
  }
  const taskTotal = Math.max(1, tasks.length);
  const figureQuality: number[] = [];
  for (const [name, assets, index] of [
    ["reproduction", layout.reproductionAssets, layout.reproductionAssetIndex],
    ["exploration", layout.explorationAssets, layout.explorationAssetIndex],
    ["innovation", layout.innovationAssets, layout.innovationAssetIndex],
  ] as const) {
    const entries = (await listEntries(assets)).filter((entry) =>
      /\.(png|jpg|jpeg|webp|gif|svg)$/iu.test(entry),
    );
    if (entries.length === 0) {
      details.push(`${name} drew no figure`);
      continue;
    }
    const indexText = await readText(index);
    const indexPresent = indexText.trim().length > 0;
    let named = 0;
    let drawn = 0;
    for (const entry of entries) {
      if (indexPresent && indexText.includes(entry)) {
        named += 1;
      }
      if ((await sizeOf(path.join(assets, entry))) > MINIMUM_FIGURE_BYTES) {
        drawn += 1;
      }
    }
    figureQuality.push(mix(reach(drawn, entries.length), reach(named, entries.length)));
  }
  const runNote =
    (declared.declared ? "the task set is declared" : "the task set is not declared") +
    (unscored.length === 0 ? "" : ` and ${unscored.join(", ")} ${unscored.length === 1 ? "is" : "are"} not scored`);
  return [
    reading("code_runs", runQuality / taskTotal, `${runNote}; ${details.join("; ")}`),
    reading(
      "code_library",
      libraryQuality / taskTotal,
      `the source directories hold ${libraryFiles} library files in ${libraryBytes} bytes`,
    ),
    reading(
      "code_docs",
      docsQuality / taskTotal,
      `the documentation directories hold ${docsPages} pages in ${docsBytes} bytes`,
    ),
    reading(
      "code_figures",
      figureQuality.reduce((sum, value) => sum + value, 0) / Math.max(1, figureQuality.length),
      `${figureQuality.length} of 3 tasks hold named assets and an asset index`,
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
  let chosenCharacters = 0;
  let reasonCharacters = 0;
  if (decision !== null && typeof decision === "object") {
    const record = decision as Record<string, unknown>;
    const chosen = record["selectedDirection"] ?? record["chosen"] ?? record["direction"] ?? record["decision"];
    const reason = record["reason"] ?? record["rationale"] ?? record["why"];
    chosenCharacters = typeof chosen === "string" ? chosen.trim().length : 0;
    reasonCharacters = typeof reason === "string" ? reason.trim().length : 0;
  }
  const decisionQuality = mix(reach(chosenCharacters, 40), reach(reasonCharacters, 400));

  const directionsText = await readText(layout.explorationDirectionsFile);
  const directionCount = directionsText
    .split("\n")
    .filter((line) => /^\s*(?:#{1,6}\s+)?(?:[-*]|\d+\.)\s*\S/u.test(line)).length;
  const directionQuality = mix(reach(directionCount, 2), reach(directionsText.length, 800));

  const instructions = (await listEntries(layout.explorationInstructions)).filter((entry) =>
    /\.(html|md|txt|json)$/u.test(entry),
  );
  let instructionBytes = 0;
  for (const entry of instructions) {
    instructionBytes += (await readText(path.join(layout.explorationInstructions, entry))).length;
  }
  const instructionQuality = mix(reach(instructions.length, 3), reach(instructionBytes, 3_000));

  const probes = await collectFiles(layout.explorationOutputs);
  let probeBytes = 0;
  for (const probe of probes) {
    probeBytes += probe.size;
  }
  const probeQuality = mix(reach(probes.length, 1), reach(probeBytes, 200));
  return [
    reading(
      "research_decision",
      decisionQuality,
      `decision.json names ${chosenCharacters} characters of direction and ${reasonCharacters} characters of reason`,
    ),
    reading(
      "research_directions",
      directionQuality,
      `directions.md holds ${directionCount} listed directions in ${directionsText.length} bytes`,
    ),
    reading(
      "research_instructions",
      instructionQuality,
      `the instructions directory holds ${instructions.length} files in ${instructionBytes} bytes`,
    ),
    reading(
      "research_probes",
      probeQuality,
      `the exploration output holds ${probes.length} files in ${probeBytes} bytes`,
    ),
  ];
}

/**
 * Tell whether a cited evidence page quotes one metric key.
 *
 * The parity check of the Evaluator refuses a page that quotes no metric key, because a number
 * without a name cannot be paired with the number in the record. The check reads each cited file,
 * and a file that does not exist quotes nothing.
 *
 * @param files The evidence files of one task, as the record names them.
 * @param metricKey The metric key that the manifest of the task declares.
 * @param layout The layout of the session.
 * @returns True when at least one cited file holds the key.
 */
async function evidenceQuotesMetricKey(
  files: readonly string[],
  metricKey: string,
  layout: PaperLoopLayout,
): Promise<boolean> {
  for (const file of files) {
    const resolved = await resolveEvidenceFile(file, layout);
    if (resolved === undefined) {
      continue;
    }
    const text = await readText(resolved);
    if (text.includes(metricKey)) {
      return true;
    }
  }
  return false;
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
  let evidenceFiles = 0;
  let presentFiles = 0;
  let parityHits = 0;
  let declaredKeys = 0;
  let quotedKeys = 0;
  let consistency = 0;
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
    evidenceFiles += files.length;
    for (const file of files) {
      if (
        (await resolveEvidenceFile(file, layout)) !== undefined
      ) {
        presentFiles += 1;
      }
    }
    const statedScore = typeof task["qualityScore"] === "number" ? task["qualityScore"] : Number.NaN;
    const declaredKey = typeof task[METRIC_KEY] === "string" ? (task[METRIC_KEY] as string).trim() : "";
    if (declaredKey !== "") {
      declaredKeys += 1;
    }
    if (
      declaredKey !== "" &&
      (await evidenceQuotesMetricKey(files, declaredKey, layout)) &&
      Number.isFinite(statedScore) &&
      typeof task["task"] === "number" &&
      markdownTaskScoreMatches(markdown, task["task"], statedScore)
    ) {
      quotedKeys += 1;
      parityHits += 1;
    }
    const aspects = task["quality"];
    let aspectMean = Number.NaN;
    let aspectCoverage = 0;
    if (aspects !== null && typeof aspects === "object") {
      const record = aspects as Record<string, unknown>;
      const values = QUALITY_ASPECT_IDS.map((aspect) => record[aspect]).filter(
        (value): value is number => typeof value === "number" && Number.isFinite(value) &&
          value >= 0 && value <= MAX_QUALITY_SCORE,
      );
      aspectCoverage = reach(values.length, 5);
      if (values.length > 0) {
        aspectMean = values.reduce((sum, value) => sum + value, 0) / values.length;
      }
    }
    const distance =
      Number.isFinite(statedScore) && Number.isFinite(aspectMean)
        ? Math.min(1, Math.abs(statedScore - aspectMean) / MAX_QUALITY_SCORE)
        : 1;
    consistency += mix(aspectCoverage, 1 - distance);
  }
  const taskTotal = tasks.length;
  const changes =
    gradient !== null && typeof gradient === "object" &&
    Array.isArray((gradient as Record<string, unknown>)["proposed_changes"])
      ? ((gradient as Record<string, unknown>)["proposed_changes"] as unknown[])
      : [];
  let completeChanges = 0;
  for (const change of changes) {
    if (change === null || typeof change !== "object") {
      continue;
    }
    const record = change as Record<string, unknown>;
    const fields = [
      record["target_metric"],
      record["expected_direction"],
      record["expected_change"],
    ];
    completeChanges += fields.filter((field) => field !== undefined && field !== null && field !== "").length / 3;
  }
  return [
    reading(
      "evaluation_evidence",
      reach(presentFiles, evidenceFiles),
      `${presentFiles} of ${evidenceFiles} evidence files resolve to a file`,
    ),
    reading(
      "evaluation_parity",
      taskTotal === 0 ? 0 : reach(parityHits, taskTotal),
      `${parityHits} of ${taskTotal} tasks pair a score with the metric key that ${declaredKeys} declared and ` +
        `${quotedKeys} quoted in ${markdown.length} bytes of evals.md`,
    ),
    reading(
      "evaluation_gradient",
      mix(reach(completeChanges, Math.max(1, changes.length)), reach(changes.length, 3)),
      `the gradient holds ${changes.length} proposed changes and ${completeChanges.toFixed(2)} complete ones`,
    ),
    reading(
      "evaluation_consistency",
      taskTotal === 0 ? 0 : consistency / taskTotal,
      `the stated scores agree with the aspect means over ${taskTotal} tasks`,
    ),
  ];
}

/**
 * Read the evolution record that one session published.
 *
 * The Evolver writes a plan for the session before the backward pass, and the backward pass moves
 * the plan to the applied directory. A measurement reads the plan of this session in either
 * place, so the reading credits this session and not a session that ran later.
 *
 * @param layout The layout of the session.
 * @returns The plan record, or undefined when the session published none.
 */
async function readEvolutionPlan(
  layout: PaperLoopLayout,
): Promise<Record<string, unknown> | undefined> {
  const sessionId = path.basename(layout.evolutionDirectory);
  const candidates = [
    path.join(layout.evolutionDirectory, EVOLUTION_PLAN_FILE_NAME),
    path.join(layout.evolutionsApplied, sessionId, EVOLUTION_PLAN_FILE_NAME),
  ];
  for (const candidate of candidates) {
    const value = await readJsoncFile(candidate);
    if (value !== null && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const plan = record["plan"];
      return plan !== null && typeof plan === "object" ? (plan as Record<string, unknown>) : record;
    }
  }
  return undefined;
}

/**
 * Find the parameters version that this session wrote.
 *
 * The backward pass writes one report per version and states the session of the plan. A version
 * whose report names another session is not the work of this session, so the aspects of the
 * Evolver read the version that names this session and no other.
 *
 * @param layout The layout of the session.
 * @param versions The versions that this session could see, in any order.
 * @param sessionId The session identifier.
 * @returns The newest owned version and its report, or undefined when this session owns none.
 */
async function findOwnedVersion(
  layout: PaperLoopLayout,
  versions: readonly number[],
  sessionId: string,
): Promise<{ version: number; notes: string } | undefined> {
  for (const version of [...versions].sort((left, right) => right - left)) {
    const notes = await readText(
      path.join(layout.configsReadWrite, `v${version}`, EVOLUTION_NOTES_FILE_NAME),
    );
    if (notes.includes(sessionId)) {
      return { version, notes };
    }
  }
  return undefined;
}

/**
 * Return the proposed changes of one plan that name one subagent.
 *
 * @param plan The plan record.
 * @param name The subagent name.
 * @returns The changes that name the subagent.
 */
function planChangesFor(
  plan: Record<string, unknown> | undefined,
  name: SubagentName,
): readonly Record<string, unknown>[] {
  const changes = plan?.["proposed_changes"];
  if (!Array.isArray(changes)) {
    return [];
  }
  return changes.filter((entry): entry is Record<string, unknown> => {
    if (entry === null || typeof entry !== "object") {
      return false;
    }
    return (entry as Record<string, unknown>)["subagent"] === name;
  });
}

/**
 * Return the length of one text field of a record.
 *
 * @param record The record.
 * @param key The field name.
 * @returns The trimmed length, or zero when the field is not a text field.
 */
function textLengthOf(record: Record<string, unknown> | undefined, key: string): number {
  const value = record?.[key];
  return typeof value === "string" ? value.trim().length : 0;
}

/**
 * Read the largest accepted move of one level-1 weight.
 *
 * The step size is read-only configuration, so the measurement reads the constitution and does
 * not guess a constant.
 *
 * @param layout The layout of the session.
 * @returns The step size, or the default when the file names none.
 */
async function readLevelOneMaxStep(layout: PaperLoopLayout): Promise<number> {
  const definitions = await readLossDefinitions(layout, layout.configsReadOnlyVersion);
  const step = definitions.value.levelOneMaxStep;
  return Number.isFinite(step) && step > 0 ? step : DEFAULT_LOSS_WEIGHT_MAX_STEP;
}

/**
 * Measure the level-3 aspects of the Evolver subagent.
 *
 * The Evolver publishes a plan for this session and states the reason of the parameters version
 * that the plan produces. An aspect reads the plan of this session, because the parameters tree
 * holds the work of every session: a version that another session wrote must not raise the
 * reading of this one.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @returns The readings, in report order.
 */
async function measureEvolver(
  layout: PaperLoopLayout,
  state: MeasuredRunState,
): Promise<LevelThreeReading[]> {
  const sessionId = path.basename(layout.evolutionDirectory);
  const versions = (await listEntries(layout.configsReadWrite))
    .map((entry) => /^v(\d+)$/u.exec(entry))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[1]))
    .filter((version) => state.configVersionCap === undefined || version <= state.configVersionCap);
  const latest = versions.length === 0 ? 0 : Math.max(...versions);
  const parent = Math.max(0, latest - 1);
  let configurations = 0;
  for (const name of SUBAGENT_NAMES) {
    if (
      await exists(path.join(layout.configsReadWrite, `v${latest}`, name, SUBAGENT_CONFIG_FILE_NAME))
    ) {
      configurations += 1;
    }
  }
  const owned = await findOwnedVersion(layout, versions, sessionId);
  const notes = owned?.notes ?? "";
  const ownedVersion = owned?.version ?? latest;
  const ownedParent = Math.max(0, ownedVersion - 1);
  const plan = await readEvolutionPlan(layout);
  const planText = plan === undefined ? "" : JSON.stringify(plan);
  const planChanges = plan?.["proposed_changes"];
  const changes = Array.isArray(planChanges)
    ? planChanges.filter(
        (entry): entry is Record<string, unknown> => entry !== null && typeof entry === "object",
      )
    : [];
  const points = [
    textLengthOf(plan, "weakness") >= 40 || textLengthOf(plan, "evidence_summary") >= 40,
    changes.some((change) => textLengthOf(change, "change") >= 40),
    changes.some((change) => textLengthOf(change, "reason") >= 40),
    changes.some((change) => textLengthOf(change, "expected_effect") >= 40),
    notes.toLowerCase().includes("rollback"),
  ];
  const notesPoints = points.filter((present) => present).length;
  const notesQuality = mix(reach(notesPoints, 5), reach(notes.length + planText.length, 1_200));

  let appends = 0;
  let gained = 0;
  let promptBytes = 0;
  let checkedSteps = 0;
  let overshoot = 0;
  const maxStep = await readLevelOneMaxStep(layout);
  for (const name of SUBAGENT_NAMES) {
    const nextText = await readText(
      path.join(layout.configsReadWrite, `v${ownedVersion}`, name, PROMPTS_FILE_NAME),
    );
    promptBytes += nextText.length;
    const next = normalizePromptStatements(
      ((await readJsoncFile(
        path.join(layout.configsReadWrite, `v${ownedVersion}`, name, PROMPTS_FILE_NAME),
      )) as { statements?: unknown } | undefined)?.statements,
    );
    const previous = normalizePromptStatements(
      ((await readJsoncFile(
        path.join(layout.configsReadWrite, `v${ownedParent}`, name, PROMPTS_FILE_NAME),
      )) as { statements?: unknown } | undefined)?.statements,
    );
    const added = Math.max(0, next.length - previous.length);
    appends += added;
    const planned = planChangesFor(plan, name).some(
      (change) => textLengthOf(change, "change") >= 40,
    );
    if (planned || (owned !== undefined && added > 0)) {
      gained += 1;
    }
    const nextWeights = await readJsoncFile(
      path.join(layout.configsReadWrite, `v${ownedVersion}`, name, LOSS_WEIGHT_FILE_NAME),
    );
    const previousWeights = await readJsoncFile(
      path.join(layout.configsReadWrite, `v${ownedParent}`, name, LOSS_WEIGHT_FILE_NAME),
    );
    if (nextWeights !== undefined && previousWeights !== undefined) {
      checkedSteps += 1;
      const nextRecord = nextWeights as Record<string, unknown>;
      const previousRecord = previousWeights as Record<string, unknown>;
      const weightsNext = (nextRecord["weights"] ?? nextRecord) as Record<string, number>;
      const weightsPrevious = (previousRecord["weights"] ?? previousRecord) as Record<string, number>;
      const keys = Object.keys(weightsNext).filter((key) => typeof weightsNext[key] === "number");
      let largest = 0;
      for (const key of keys) {
        if (typeof weightsPrevious[key] === "number") {
          largest = Math.max(largest, Math.abs(weightsNext[key] - weightsPrevious[key]));
        }
      }
      overshoot += Math.min(1, largest / maxStep);
    }
  }
  const stepQuality =
    reach(checkedSteps, SUBAGENT_NAMES.length) * (1 - overshoot / Math.max(1, checkedSteps));
  const seed = Math.max(0, layout.configsReadOnlyVersion);
  const advanced = Math.max(0, latest - seed);
  return [
    reading(
      "evolution_revision",
      mix(reach(configurations, SUBAGENT_NAMES.length), reach(advanced, 2)),
      `v${latest} holds ${configurations} of ${SUBAGENT_NAMES.length} subagent configurations; ` +
        `the seed is v${seed} and this pass runs on v${state.configVersion}`,
    ),
    reading(
      "evolution_prompt_appends",
      mix(reach(gained, SUBAGENT_NAMES.length), reach(planText.length, 1_200)),
      `${gained} of ${SUBAGENT_NAMES.length} subagents gained a statement; v${ownedVersion} adds ` +
        `${appends} statements, the plan holds ${planText.length} bytes, and the prompts hold ` +
        `${promptBytes} bytes`,
    ),
    reading(
      "evolution_weight_steps",
      stepQuality,
      `the largest weight move of ${checkedSteps} subagents is ${overshoot.toFixed(2)} times the ` +
        `accepted step of ${maxStep}`,
    ),
    reading(
      "evolution_depth",
      notesQuality,
      `the plan and the report state ${notesPoints} of 5 points in ` +
        `${notes.length + planText.length} bytes`,
    ),
  ];
}


/** The measurement table of the five subagents. */
const MEASUREMENTS: Readonly<
  Record<SubagentName, (layout: PaperLoopLayout, state: MeasuredRunState) => Promise<LevelThreeReading[]>>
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
  state: MeasuredRunState,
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
  /** The read-only short-run loss schedule of each subagent. */
  readonly shortRunSchedules: Readonly<Record<SubagentName, ShortRunLossSchedule>>;
  /** The number of shots that the split already ran before this reading. */
  readonly shots: number;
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
    const longRunLoss = levelTwoLoss(aspects, weights);
    const schedule = input.shortRunSchedules[name];
    const weight = shortRunWeight(schedule, input.shots);
    const shortRunAspects = await measureShortRunAspects(
      input.layout,
      input.state.configVersion,
      name,
    );
    const shortRunLoss = levelTwoLoss(shortRunAspects, schedule.aspectWeights);
    levelTwo.push({
      subagent: name,
      loss: blendSubagentLoss(shortRunLoss, longRunLoss, weight),
      shortRunWeight: weight,
      shortRunLoss,
      longRunLoss,
      shortRunAspects,
      weights,
      aspects,
    });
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
    schemaVersion: 2,
    shots: input.shots,
    levelOne,
    levelTwo: withDelta,
    promptGrowth: { ...input.promptGrowth },
    at: input.at,
  };
}

/**
 * The inputs of one recalculation of the level record of a stored session.
 *
 * A recalculation keeps the inputs of the stored reading. It measures the level-3 aspects of the
 * current code again, and it carries the stored short-run loss, the stored short-run weight, the
 * stored weights, and the stored prompt growth. A repaired measurement therefore changes the
 * aspect that the repair touches, and it does not move the other aspects of the same reading.
 */
export interface LevelRebuildInput {
  readonly layout: PaperLoopLayout;
  readonly state: MeasuredRunState;
  readonly definitions: LevelThreeDefinitions;
  /** The stored record of the same session. */
  readonly recorded: LossLevelsRecord;
  /** The level-1 loss of the reference session, when the stored record names one. */
  readonly referenceLoss?: number;
  /** The evaluation policy, which holds the noise floor and the confidence quantile. */
  readonly policy: EvaluationConfig;
  /** The aspect count that the loss uses, for the paired standard error. */
  readonly papers: number;
  /** The aspects to measure again. The default is every aspect. */
  readonly aspects?: readonly string[];
  readonly at: string;
}

/**
 * Keep the stored reading of every aspect that a recalculation does not correct.
 *
 * A delivered session holds the artifacts that the delivery keeps. An artifact that the delivery
 * prunes, such as an environment directory, cannot be measured again, and a fresh reading of it
 * would be a zero that the original session did not have. A recalculation therefore corrects the
 * named aspects and keeps every other stored reading.
 *
 * @param measured The readings of this release.
 * @param recorded The level-2 entry of the stored record, when it exists.
 * @param aspects The aspects to correct, or undefined to correct every aspect.
 * @returns The readings to use.
 */
function keepReadings(
  measured: readonly LevelThreeReading[],
  recorded: LevelTwoReading | undefined,
  aspects: readonly string[] | undefined,
): LevelThreeReading[] {
  if (aspects === undefined) {
    return [...measured];
  }
  const wanted = new Set(aspects);
  const stored = new Map((recorded?.aspects ?? []).map((entry) => [entry.aspect, entry]));
  const kept: LevelThreeReading[] = [];
  for (const entry of measured) {
    const previous = stored.get(entry.aspect);
    kept.push(wanted.has(entry.aspect) || previous === undefined ? entry : previous);
  }
  return kept;
}

/**
 * Measure the level-3 aspects of a stored session again and rebuild its three levels.
 *
 * The function reads the artifacts of the session with the measurement code of this release. It
 * keeps every input that the stored reading recorded, so a repaired measurement corrects the
 * aspect that the repair covers instead of replacing the record of a pass with a new pass.
 *
 * @param input The inputs of the recalculation.
 * @returns The rebuilt record.
 */
export async function rebuildLevelsRecord(input: LevelRebuildInput): Promise<LossLevelsRecord> {
  const recordedByName = new Map(input.recorded.levelTwo.map((entry) => [entry.subagent, entry]));
  const levelTwo: LevelTwoReading[] = [];
  for (const name of SUBAGENT_NAMES) {
    const recorded = recordedByName.get(name);
    const measured = await measureSubagent(input.layout, input.state, name, input.definitions);
    const aspects = keepReadings(measured, recorded, input.aspects);
    const weights = recorded?.weights ?? {};
    const longRunLoss = levelTwoLoss(aspects, weights);
    const shortRunLoss = recorded?.shortRunLoss ?? 0;
    const weight = recorded?.shortRunWeight ?? 0;
    levelTwo.push({
      subagent: name,
      loss: blendSubagentLoss(shortRunLoss, longRunLoss, weight),
      shortRunWeight: weight,
      shortRunLoss,
      longRunLoss,
      shortRunAspects: recorded?.shortRunAspects ?? [],
      weights,
      aspects,
    });
  }
  const current = levelOneLoss(levelTwo, input.recorded.levelOne.weights);
  const levelOne = levelOneReading(
    current,
    input.recorded.levelOne.weights,
    input.recorded.levelOne.referenceVersion,
    input.recorded.levelOne.referenceVersion >= 0 ? input.referenceLoss : undefined,
    input.policy,
    input.papers,
  );
  return {
    schemaVersion: input.recorded.schemaVersion,
    shots: input.recorded.shots,
    levelOne,
    levelTwo,
    promptGrowth: { ...input.recorded.promptGrowth },
    at: input.at,
  };
}

/**
 * Build the level-1 reading of one loss value.
 *
 * The function holds the one place that turns a loss and a reference loss into the paired change,
 * so a live pass and a recalculation report the same change and the same verdict.
 *
 * @param loss The level-1 loss.
 * @param weights The level-1 weights.
 * @param referenceVersion The parameters version that the comparison uses, or -1.
 * @param referenceLoss The level-1 loss of the reference session, when it exists.
 * @param policy The evaluation policy.
 * @param papers The aspect count of the study, for the paired standard error.
 * @returns The level-1 reading.
 */
export function levelOneReading(
  loss: number,
  weights: LossWeightMap,
  referenceVersion: number,
  referenceLoss: number | undefined,
  policy: EvaluationConfig,
  papers: number,
): LevelOneReading {
  const change = referenceLoss === undefined ? undefined : loss - referenceLoss;
  const items = Math.max(1, papers);
  const shrunk =
    change === undefined ? undefined : shrinkDelta(change, items, policy.learningPriorItems);
  return {
    loss,
    weights: { ...weights },
    referenceVersion,
    ...(change === undefined || shrunk === undefined
      ? {}
      : {
          delta: round(change),
          shrunkDelta: round(shrunk),
          standardError: round(policy.learningNoiseFloor / Math.sqrt(items)),
          verdict: stabilityVerdict(
            shrunk,
            (policy.learningNoiseFloor * Math.SQRT2) / Math.sqrt(items),
            items,
            policy,
          ).verdict,
        }),
  };
}

/**
 * Replace the level-1 reading of a stored record with one that names a reference loss.
 *
 * A recalculation measures every session before it knows the corrected loss of the reference
 * session. The function applies that value afterwards, so the stored change agrees with the
 * stored losses of both sessions.
 *
 * @param record The stored record.
 * @param referenceLoss The corrected level-1 loss of the reference session.
 * @param policy The evaluation policy.
 * @param papers The aspect count of the study, for the paired standard error.
 * @returns The record with the corrected change.
 */
export function applyReferenceLoss(
  record: LossLevelsRecord,
  referenceLoss: number,
  policy: EvaluationConfig,
  papers: number,
): LossLevelsRecord {
  if (record.levelOne.referenceVersion < 0) {
    return record;
  }
  return {
    ...record,
    levelOne: levelOneReading(
      record.levelOne.loss,
      record.levelOne.weights,
      record.levelOne.referenceVersion,
      referenceLoss,
      policy,
      papers,
    ),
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
    lines.push(
      `Short-run loss of ${entry.subagent}: ${entry.shortRunLoss.toFixed(4)} at weight ` +
        `${entry.shortRunWeight.toFixed(4)}; long-run loss ${entry.longRunLoss.toFixed(4)}.`,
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
