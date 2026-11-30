// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Configuration loading, validation, normalization, and version discovery. */

import { promises as fs } from "node:fs";
import path from "node:path";

import {
  CONFIG_SCHEMA_VERSION,
  DEFAULT_PAPERLOOP_CONFIG,
  DEFAULT_RSI_CONFIG,
  STAGE_IDS,
  SUBAGENT_NAMES,
  defaultSubagentConfig,
  PROMPTS_FILE_NAME,
} from "./constants.js";
import { PaperLoopError, isRecord } from "./errors.js";
import { ensureDir, parseJsonWithComments, pathExists, readTextFile, writeJsonFile } from "./files.js";
import type { PaperLoopLayout } from "./paths.js";
import {
  MAX_STAGE_TIME_LIMIT_SECONDS,
  MIN_STAGE_TIME_LIMIT_SECONDS,
  normalizeStageTimeLimit,
  normalizeTimeLimitPolicy,
} from "./timeLimits.js";
import {
  MAX_VALIDATION_ROLLBACK_STREAK,
  MIN_VALIDATION_ROLLBACK_STREAK,
} from "./rollbackPolicy.js";
import type {
  LlmConfig,
  PaperLoopConfig,
  RsiConfig,
  StageId,
  SubagentConfig,
  SubagentName,
} from "./types.js";
import {
  DEFAULT_EVALUATOR_WEIGHTS,
  normalizeEvaluatorWeights,
  validateEvaluatorWeights,
} from "./weights.js";
import { normalizePromptStatements, normalizeSamplingParameters } from "./constitution.js";

export interface ConfigLoadResult<T> {
  readonly value: T;
  readonly warnings: readonly string[];
  readonly source: "file" | "default";
}

/** Load the selected `configs_ro/v<N>/rsi.json`. Invalid fields fall back to the default value. */
export async function loadRsiConfig(layout: PaperLoopLayout): Promise<ConfigLoadResult<RsiConfig>> {
  const raw = await readJsonc(layout.rsiConfig);
  if (raw === undefined) {
    return { value: cloneJson(DEFAULT_RSI_CONFIG), warnings: ["rsi.json is absent."], source: "default" };
  }
  return normalizeRsiConfig(raw);
}

/** Load the selected `configs_ro/v<N>/paperloop.json`. */
export async function loadPaperLoopConfig(
  layout: PaperLoopLayout,
): Promise<ConfigLoadResult<PaperLoopConfig>> {
  const raw = await readJsonc(layout.paperloopConfig);
  if (raw === undefined) {
    return {
      value: cloneJson(DEFAULT_PAPERLOOP_CONFIG),
      warnings: ["paperloop.json is absent."],
      source: "default",
    };
  }
  return normalizePaperLoopConfig(raw);
}

/**
 * Read the stage limit object from an RSI value.
 *
 * Version 0 files used `stageTimeoutSeconds`. Version 1 files use
 * `stageTimeLimitSeconds`. Read the current key first, then the legacy key.
 */
function readStageLimitObject(
  value: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const current = value["stageTimeLimitSeconds"];
  if (isRecord(current)) {
    return current;
  }
  const legacy = value["stageTimeoutSeconds"];
  return isRecord(legacy) ? legacy : undefined;
}

/** Validate an RSI object and return one message per problem. */
export function validateRsiConfig(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) {
    return ["rsi.json must contain a JSON object."];
  }
  for (const key of ["self_evaluation_enabled", "self_evolution_enabled"] as const) {
    if (typeof value[key] !== "boolean") {
      problems.push(`${key} must be a boolean.`);
    }
  }
  if (value["self_evolution_enabled"] === true && value["self_evaluation_enabled"] === false) {
    problems.push("self_evolution_enabled requires self_evaluation_enabled.");
  }
  checkInteger(problems, value, "maxRetries", 0, 10);
  checkInteger(problems, value, "maxExplorationRounds", 1, 10);
  checkNumber(problems, value, "explorationBudgetSeconds", 0, 21600);
  checkNumber(problems, value, "minimalScaleSeconds", 1, 30);
  checkNumber(problems, value, "reducedScaleSeconds", 1, 120);
  checkNumber(problems, value, "fullScaleSeconds", 0, 86400);
  const stageLimits = readStageLimitObject(value);
  if (stageLimits === undefined) {
    problems.push("stageTimeLimitSeconds must be an object.");
  } else {
    for (const stage of STAGE_IDS) {
      checkNumber(
        problems,
        stageLimits,
        stage,
        MIN_STAGE_TIME_LIMIT_SECONDS,
        MAX_STAGE_TIME_LIMIT_SECONDS,
      );
    }
  }
  if (!isRecord(value["evaluation"])) {
    problems.push("evaluation must be an object.");
  } else {
    const evaluation = value["evaluation"];
    checkInteger(problems, evaluation, "paperCount", 1, 100);
    checkInteger(problems, evaluation, "sessionCount", 1, 100);
    checkNumber(problems, evaluation, "taskCompletionRateTarget", 0, 1);
    checkNumber(problems, evaluation, "reportRenderRateTarget", 0, 1);
    checkNumber(problems, evaluation, "assetValidityRateTarget", 0, 1);
    checkInteger(problems, evaluation, "stallStreakLimit", 1, 10);
    if (evaluation["aspectWeights"] !== undefined) {
      problems.push(
        ...validateEvaluatorWeights(evaluation["aspectWeights"]).map(
          (problem) => `evaluation.aspectWeights: ${problem}`,
        ),
      );
    }
    checkNumber(problems, evaluation, "outputParityTargetPercent", 0, 100);
    checkNumber(
      problems,
      evaluation,
      "maxWeightStep",
      MIN_MAX_WEIGHT_STEP,
      MAX_MAX_WEIGHT_STEP,
    );
  }
  return problems;
}

/** Normalize an RSI object. Every invalid field falls back to the default. */
export function normalizeRsiConfig(value: unknown): ConfigLoadResult<RsiConfig> {
  const warnings = validateRsiConfig(value);
  const fallback = cloneJson(DEFAULT_RSI_CONFIG);
  if (!isRecord(value)) {
    return { value: fallback, warnings, source: "default" };
  }
  const evaluation = isRecord(value["evaluation"]) ? value["evaluation"] : {};
  const timeLimits = readStageLimitObject(value) ?? {};
  const stageTimeLimitSeconds = {} as Record<StageId, number>;
  for (const stage of STAGE_IDS) {
    stageTimeLimitSeconds[stage] = normalizeStageTimeLimit(stage, timeLimits[stage]);
  }
  const config: RsiConfig = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    self_evaluation_enabled: booleanOr(
      value["self_evaluation_enabled"],
      fallback.self_evaluation_enabled,
    ),
    self_evolution_enabled: booleanOr(
      value["self_evolution_enabled"],
      fallback.self_evolution_enabled,
    ),
    maxRetries: boundedInteger(value["maxRetries"], fallback.maxRetries, 0, 10),
    minimalScaleSeconds: roundSeconds(
      boundedNumber(value["minimalScaleSeconds"], fallback.minimalScaleSeconds, 1, 30),
    ),
    reducedScaleSeconds: roundSeconds(
      boundedNumber(value["reducedScaleSeconds"], fallback.reducedScaleSeconds, 1, 120),
    ),
    maxExplorationRounds: boundedInteger(
      value["maxExplorationRounds"],
      fallback.maxExplorationRounds,
      1,
      10,
    ),
    explorationBudgetSeconds: roundSeconds(
      boundedNumber(
        value["explorationBudgetSeconds"],
        fallback.explorationBudgetSeconds,
        0,
        21600,
      ),
    ),
    fullScaleSeconds: roundSeconds(
      boundedNumber(value["fullScaleSeconds"], fallback.fullScaleSeconds, 0, 86400),
    ),
    stageTimeLimitSeconds,
    evaluation: {
      paperCount: boundedInteger(evaluation["paperCount"], fallback.evaluation.paperCount, 1, 100),
      sessionCount: boundedInteger(
        evaluation["sessionCount"],
        fallback.evaluation.sessionCount,
        1,
        100,
      ),
      taskCompletionRateTarget: boundedNumber(
        evaluation["taskCompletionRateTarget"],
        fallback.evaluation.taskCompletionRateTarget,
        0,
        1,
      ),
      reportRenderRateTarget: boundedNumber(
        evaluation["reportRenderRateTarget"],
        fallback.evaluation.reportRenderRateTarget,
        0,
        1,
      ),
      assetValidityRateTarget: boundedNumber(
        evaluation["assetValidityRateTarget"],
        fallback.evaluation.assetValidityRateTarget,
        0,
        1,
      ),
      aspectWeights: normalizeEvaluatorWeights(
        evaluation["aspectWeights"],
        fallback.evaluation.aspectWeights,
      ),
      stallStreakLimit: boundedInteger(
        evaluation["stallStreakLimit"],
        fallback.evaluation.stallStreakLimit,
        1,
        10,
      ),
      outputParityTargetPercent: boundedNumber(
        evaluation["outputParityTargetPercent"],
        fallback.evaluation.outputParityTargetPercent,
        0,
        100,
      ),
      maxWeightStep: roundSeconds(
        boundedNumber(
          evaluation["maxWeightStep"],
          fallback.evaluation.maxWeightStep,
          MIN_MAX_WEIGHT_STEP,
          MAX_MAX_WEIGHT_STEP,
        ),
      ),
      learningPriorItems: boundedNumber(
        evaluation["learningPriorItems"],
        fallback.evaluation.learningPriorItems,
        0,
        50,
      ),
      learningNoiseFloor: boundedNumber(
        evaluation["learningNoiseFloor"],
        fallback.evaluation.learningNoiseFloor,
        0,
        1,
      ),
      learningMinimumPairs: boundedInteger(
        evaluation["learningMinimumPairs"],
        fallback.evaluation.learningMinimumPairs,
        1,
        50,
      ),
      learningConfidenceQuantile: boundedNumber(
        evaluation["learningConfidenceQuantile"],
        fallback.evaluation.learningConfidenceQuantile,
        0,
        5,
      ),
    },
    timeLimits: normalizeTimeLimitPolicy(value["timeLimits"], fallback.timeLimits),
  };
  if (config.self_evolution_enabled && !config.self_evaluation_enabled) {
    warnings.push("self_evolution_enabled was disabled because self-evaluation is disabled.");
    return {
      value: { ...config, self_evolution_enabled: false },
      warnings,
      source: "file",
    };
  }
  return { value: config, warnings, source: "file" };
}

/** Validate a PaperLoop object and return one message per problem. */
export function validatePaperLoopConfig(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) {
    return ["paperloop.json must contain a JSON object."];
  }
  if (typeof value["agentProvider"] !== "string") {
    problems.push("agentProvider must be a string. Use an empty string to select automatically.");
  }
  if (typeof value["language"] !== "string" || value["language"].trim().length === 0) {
    problems.push(
      "language must be a non-empty string. It is the default language specification of the " +
        "files under the paper workspace.",
    );
  }
  if (!isRecord(value["audit"])) {
    problems.push("audit must be an object.");
  } else {
    checkInteger(problems, value["audit"], "maxImageWidth", 256, 8192);
    checkInteger(problems, value["audit"], "maxImageHeight", 256, 8192);
    checkInteger(problems, value["audit"], "maxAnimationWidth", 256, 8192);
    checkInteger(problems, value["audit"], "maxAnimationHeight", 256, 8192);
  }
  if (!isRecord(value["report"])) {
    problems.push("report must be an object.");
  }
  if (value["validation"] !== undefined) {
    if (!isRecord(value["validation"])) {
      problems.push("validation must be an object.");
    } else {
      checkInteger(
        problems,
        value["validation"],
        "rollbackStreak",
        MIN_VALIDATION_ROLLBACK_STREAK,
        MAX_VALIDATION_ROLLBACK_STREAK,
      );
    }
  }
  return problems;
}

/** Normalize a PaperLoop object. */
export function normalizePaperLoopConfig(value: unknown): ConfigLoadResult<PaperLoopConfig> {
  const warnings = validatePaperLoopConfig(value);
  const fallback = cloneJson(DEFAULT_PAPERLOOP_CONFIG);
  if (!isRecord(value)) {
    return { value: fallback, warnings, source: "default" };
  }
  const audit = isRecord(value["audit"]) ? value["audit"] : {};
  const report = isRecord(value["report"]) ? value["report"] : {};
  const validation = isRecord(value["validation"]) ? value["validation"] : {};
  return {
    value: {
      schemaVersion: CONFIG_SCHEMA_VERSION,
      agentProvider:
        typeof value["agentProvider"] === "string"
          ? value["agentProvider"].trim()
          : fallback.agentProvider,
      language:
        typeof value["language"] === "string" && value["language"].trim().length > 0
          ? value["language"].trim()
          : fallback.language,
      validation: {
        rollbackStreak: boundedInteger(
          validation["rollbackStreak"],
          fallback.validation.rollbackStreak,
          MIN_VALIDATION_ROLLBACK_STREAK,
          MAX_VALIDATION_ROLLBACK_STREAK,
        ),
      },
      audit: {
        runMediaScripts: booleanOr(audit["runMediaScripts"], fallback.audit.runMediaScripts),
        maxImageWidth: boundedInteger(
          audit["maxImageWidth"],
          fallback.audit.maxImageWidth,
          256,
          8192,
        ),
        maxImageHeight: boundedInteger(
          audit["maxImageHeight"],
          fallback.audit.maxImageHeight,
          256,
          8192,
        ),
        maxAnimationWidth: boundedInteger(
          audit["maxAnimationWidth"],
          fallback.audit.maxAnimationWidth,
          256,
          8192,
        ),
        maxAnimationHeight: boundedInteger(
          audit["maxAnimationHeight"],
          fallback.audit.maxAnimationHeight,
          256,
          8192,
        ),
      },
      report: {
        paperSize: "a4",
        marginMillimeters: boundedInteger(
          report["marginMillimeters"],
          fallback.report.marginMillimeters,
          10,
          50,
        ),
        lineSpacing: boundedNumber(report["lineSpacing"], fallback.report.lineSpacing, 1, 3),
        citationStyle: "ieee",
      },
    },
    warnings,
    source: "file",
  };
}

/** Validate one subagent configuration. */
export function validateSubagentConfig(name: SubagentName, value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) {
    return [`${name}: the configuration must be a JSON object.`];
  }
  if (value["name"] !== name) {
    problems.push(`${name}: name must be "${name}".`);
  }
  if (!isRecord(value["llm"])) {
    problems.push(`${name}: llm must be an object.`);
  } else {
    const llm = value["llm"];
    if (llm["provider"] !== undefined && typeof llm["provider"] !== "string") {
      problems.push(`${name}: llm.provider must be a string.`);
    }
    if (llm["model"] !== undefined && typeof llm["model"] !== "string") {
      problems.push(`${name}: llm.model must be a string.`);
    }
    if (llm["maxTokens"] !== undefined) {
      checkInteger(problems, llm, "maxTokens", 0, 2_000_000, name);
    }
    if (llm["temperature"] !== undefined) {
      checkNumber(problems, llm, "temperature", 0, 2, name);
    }
  }
  if (!isRecord(value["prompt"])) {
    problems.push(`${name}: prompt must be an object.`);
  }
  for (const key of ["skills", "tools", "memories"] as const) {
    if (!Array.isArray(value[key])) {
      problems.push(`${name}: ${key} must be an array.`);
    }
  }
  if (name === "evaluator" && value["weights"] !== undefined) {
    for (const problem of validateEvaluatorWeights(value["weights"])) {
      problems.push(`${name}: ${problem}`);
    }
  }
  return problems;
}

/** Normalize one subagent configuration. */
export function normalizeSubagentConfig(
  name: SubagentName,
  value: unknown,
): { readonly value: SubagentConfig; readonly warnings: readonly string[] } {
  const warnings = validateSubagentConfig(name, value);
  const fallback = defaultSubagentConfig(name);
  if (!isRecord(value)) {
    return { value: fallback, warnings };
  }
  const llm = isRecord(value["llm"]) ? value["llm"] : {};
  const prompt = isRecord(value["prompt"]) ? value["prompt"] : {};
  const mergedLlm: LlmConfig = {
    provider: stringOr(llm["provider"], fallback.llm.provider),
    model: stringOr(llm["model"], fallback.llm.model),
    reasoningEffort:
      llm["reasoningEffort"] === "low" ||
      llm["reasoningEffort"] === "medium" ||
      llm["reasoningEffort"] === "high"
        ? llm["reasoningEffort"]
        : fallback.llm.reasoningEffort,
    maxTokens: boundedInteger(llm["maxTokens"], fallback.llm.maxTokens, 0, 2_000_000),
    temperature: boundedNumber(llm["temperature"], fallback.llm.temperature, 0, 2),
  };
  return {
    value: {
      schemaVersion: CONFIG_SCHEMA_VERSION,
      name,
      title: stringOr(value["title"], fallback.title),
      description: stringOr(value["description"], fallback.description),
      llm: mergedLlm,
      prompt: {
        role: stringOr(prompt["role"], fallback.prompt.role),
        task: stringOr(prompt["task"], fallback.prompt.task),
        extra: stringOr(prompt["extra"], fallback.prompt.extra),
      },
      skills: stringArray(value["skills"], fallback.skills),
      tools: stringArray(value["tools"], fallback.tools),
      memories: stringArray(value["memories"], fallback.memories),
      sampling: normalizeSamplingParameters(value["sampling"]),
      promptStatements:
        normalizePromptStatements(value["promptStatements"]).length === 0
          ? fallback.promptStatements
          : normalizePromptStatements(value["promptStatements"]),
      ...(name === "evaluator"
        ? {
            weights: normalizeEvaluatorWeights(
              value["weights"],
              fallback.weights ?? DEFAULT_EVALUATOR_WEIGHTS,
            ),
          }
        : {}),
    },
    warnings,
  };
}

/** Return the highest `vN` number below a directory. Return 0 when none exists. */
export async function latestVersion(directory: string): Promise<number> {
  let entries: string[];
  try {
    entries = await fs.readdir(directory);
  } catch {
    return 0;
  }
  let highest = 0;
  for (const entry of entries) {
    const match = /^v(\d+)$/.exec(entry);
    if (match !== null) {
      highest = Math.max(highest, Number.parseInt(match[1] ?? "0", 10));
    }
  }
  return highest;
}

/** Return the next version number below a directory. */
export async function nextVersion(directory: string): Promise<number> {
  return (await latestVersion(directory)) + 1;
}

/** Load one subagent configuration from the latest revision that contains it. */
export async function loadSubagentConfig(
  layout: PaperLoopLayout,
  name: SubagentName,
): Promise<{ readonly value: SubagentConfig; readonly warnings: readonly string[] }> {
  const latest = await latestVersion(layout.configsReadWrite);
  for (let version = latest; version >= 1; version -= 1) {
    const directory = path.join(layout.configsReadWrite, `v${version}`, name);
    const candidates = [
      path.join(directory, "config.json"),
      path.join(layout.configsReadWrite, `v${version}`, `${name}.json`),
    ];
    for (const candidate of candidates) {
      const raw = await readJsonc(candidate);
      if (raw !== undefined) {
        const loaded = normalizeSubagentConfig(name, raw);
        return {
          value: await withRevisionStatements(layout, name, version, loaded.value),
          warnings: loaded.warnings,
        };
      }
    }
  }
  return {
    value: defaultSubagentConfig(name),
    warnings: [`No configuration was found for ${name}; the built-in default is active.`],
  };
}

/**
 * Load one subagent configuration from exactly one parameters version.
 *
 * @param layout The app-data layout.
 * @param name The subagent name.
 * @param version The parameters version number. Version 0 is the packaged seed.
 * @returns The configuration, or undefined when that version holds no file for the subagent.
 */
export async function readSubagentConfigAtVersion(
  layout: PaperLoopLayout,
  name: SubagentName,
  version: number,
): Promise<SubagentConfig | undefined> {
  if (version < 0) {
    return undefined;
  }
  const directory = path.join(layout.configsReadWrite, `v${version}`, name);
  const candidates = [
    path.join(directory, "config.json"),
    path.join(layout.configsReadWrite, `v${version}`, `${name}.json`),
  ];
  for (const candidate of candidates) {
    const raw = await readJsonc(candidate);
    if (raw !== undefined) {
      const config = normalizeSubagentConfig(name, raw).value;
      return withRevisionStatements(layout, name, version, config);
    }
  }
  return undefined;
}

/**
 * Merge the append-only prompt statements of one revision into one configuration.
 *
 * `prompts.json` is the source of the statement list. `config.json` keeps the role, the task, and
 * the fixed job description. A revision that holds no `prompts.json` keeps the statements of its
 * `config.json`, so an older revision still loads.
 *
 * @param layout The app-data layout.
 * @param name The subagent name.
 * @param version The parameters version.
 * @param config The configuration of the same revision.
 * @returns The configuration with the statements of the revision.
 */
async function withRevisionStatements(
  layout: PaperLoopLayout,
  name: SubagentName,
  version: number,
  config: SubagentConfig,
): Promise<SubagentConfig> {
  const file = path.join(layout.configsReadWrite, `v${version}`, name, PROMPTS_FILE_NAME);
  const raw = await readJsonc(file);
  if (raw === undefined || !isRecord(raw)) {
    return config;
  }
  const statements = normalizePromptStatements(raw["statements"]);
  return statements.length === 0 ? config : { ...config, promptStatements: statements };
}

/** Load all five subagent configurations. */
export async function loadAllSubagentConfigs(
  layout: PaperLoopLayout,
): Promise<{ readonly configs: Record<SubagentName, SubagentConfig>; readonly warnings: string[] }> {
  const configs = {} as Record<SubagentName, SubagentConfig>;
  const warnings: string[] = [];
  for (const name of SUBAGENT_NAMES) {
    const loaded = await loadSubagentConfig(layout, name);
    configs[name] = loaded.value;
    warnings.push(...loaded.warnings);
  }
  return { configs, warnings };
}

/** Write one subagent configuration and a readable prompt file into a revision. */
export async function writeSubagentConfigRevision(
  revisionDirectory: string,
  config: SubagentConfig,
  promptMarkdown: string,
): Promise<void> {
  const directory = path.join(revisionDirectory, config.name);
  await ensureDir(directory);
  await writeJsonFile(path.join(directory, "config.json"), config);
  await fs.writeFile(path.join(directory, "prompt.md"), promptMarkdown, "utf8");
}

/** Throw when a configuration file cannot be read. */
export async function requireRsiConfig(layout: PaperLoopLayout): Promise<RsiConfig> {
  if (!(await pathExists(layout.rsiConfig))) {
    throw new PaperLoopError(
      "NOT_INITIALIZED",
      `The RSI configuration is absent: ${layout.rsiConfig}. Run /paperloop_forward first.`,
    );
  }
  const loaded = await loadRsiConfig(layout);
  if (loaded.warnings.length > 0) {
    throw new PaperLoopError("CONFIG_INVALID", `rsi.json is invalid: ${loaded.warnings.join(" ")}`);
  }
  return loaded.value;
}

async function readJsonc(file: string): Promise<unknown> {
  if (!(await pathExists(file))) {
    return undefined;
  }
  const text = await readTextFile(file);
  return parseJsonWithComments<unknown>(text);
}

function checkInteger(
  problems: string[],
  record: Record<string, unknown>,
  key: string,
  minimum: number,
  maximum: number,
  prefix = "",
): void {
  const value = record[key];
  const label = prefix === "" ? key : `${prefix}.${key}`;
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum) {
    problems.push(`${label} must be an integer from ${minimum} to ${maximum}.`);
  }
}

function checkNumber(
  problems: string[],
  record: Record<string, unknown>,
  key: string,
  minimum: number,
  maximum: number,
  prefix = "",
): void {
  const value = record[key];
  const label = prefix === "" ? key : `${prefix}.${key}`;
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    problems.push(`${label} must be a number from ${minimum} to ${maximum}.`);
  }
}

function boundedInteger(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum
    ? value
    : fallback;
}

/** The smallest accepted maximum weight step. */
export const MIN_MAX_WEIGHT_STEP = 0.001;

/** The largest accepted maximum weight step. */
export const MAX_MAX_WEIGHT_STEP = 0.5;

/** Round one time length to milliseconds, so every stored value is one float in seconds. */
export function roundSeconds(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

function boundedNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum
    ? value
    : fallback;
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function stringArray(value: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(value)) {
    return [...fallback];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
