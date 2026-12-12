// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The constitutional configuration of one subagent.
 *
 * The constitution is read-only. It holds three things that no evolution may move:
 *
 * - the accepted range and the largest step of every OpenAI sampling parameter;
 * - the statements that every prompt of the subagent carries, and the largest number of
 *   statements that the subagent may append over its whole life;
 * - the largest accepted step of one loss weight of that subagent.
 *
 * The plugin reads the constitution before it spawns a subagent and before it accepts a new
 * parameters version. A read-write value outside a limit becomes a validation problem, so a
 * configuration cannot reach a model with a value that the constitution forbids.
 */

import path from "node:path";

import {
  CONSTITUTION_FILE_NAME,
  DEFAULT_LOSS_WEIGHT_MAX_STEP,
  DEFAULT_LEVEL_ONE_MAX_STEP,
  DEFAULT_MAX_PROMPT_APPEND_COUNT,
  DEFAULT_SAMPLING_LIMITS,
  DEFAULT_SAMPLING_PARAMETERS,
  DEFAULT_SHORT_RUN_ASPECT_WEIGHTS,
  SHORT_RUN_ASPECT_IDS,
  SHORT_RUN_LOSS_CEILING,
  SHORT_RUN_LOSS_DECAY_MULTIPLIER,
  SHORT_RUN_LOSS_FLOOR,
  SHORT_RUN_LOSS_INITIAL,
  LOSS_DEFINITION_FILE_NAME,
  LOSS_DEFINITION_DIRECTORY_NAME,
  SAMPLING_PARAMETER_IDS,
  SUBAGENT_NAMES,
} from "./constants.js";
import { parseJsonc } from "./jsonc.js";
import type { PaperLoopLayout } from "./paths.js";
import type {
  LevelThreeAspectDefinition,
  LevelThreeDefinitions,
  LossDefinitionDocument,
  PromptStatement,
  SamplingLimit,
  SamplingLimits,
  SamplingParameterId,
  SamplingParameters,
  ShortRunLossSchedule,
  SubagentConstitution,
  SubagentName,
} from "./types.js";

/**
 * The statements that every subagent carries.
 *
 * Statement 1 to 3 protect the measurement. Statement 4 states the append rule. Statement 5
 * states the precedence of a later statement. The plugin renders every statement into the stage
 * prompt, so a subagent reads the rule in the pass in which it acts.
 */
export const CONSTITUTION_STATEMENTS: readonly PromptStatement[] = [
  {
    id: "constitution-integrity",
    text:
      "Never change a file under `configs_ro/` and never change a level, a limit, a target, an " +
      "integrity rule, or a definition of the loss.",
    addedAtVersion: 0,
  },
  {
    id: "constitution-no-cheat",
    text:
      "Never cheat and never hack the loss. Do not modify, forge, or delete an evaluation " +
      "record, a gradient, a loss record, a checkpoint, a state file, or an audit file to make a " +
      "number look better. Do not edit your own read-write configuration to change a measurement.",
    addedAtVersion: 0,
  },
  {
    id: "constitution-measure-the-artifact",
    text:
      "Improve the product, not the measurement. A change that only moves a metric, and does not " +
      "change the artifact that the metric measures, is invalid.",
    addedAtVersion: 0,
  },
  {
    id: "constitution-append-only-prompts",
    text:
      "The prompt statements in your read-write configuration are an append-only list. Add a " +
      "statement at the end. Never remove, reorder, or rewrite an earlier statement, and never " +
      "reuse the identifier of an earlier statement.",
    addedAtVersion: 0,
  },
  {
    id: "constitution-latest-wins",
    text:
      "When two prompt statements contradict, the later statement is the rule that you follow.",
    addedAtVersion: 0,
  },
  {
    id: "constitution-sampling-limits",
    text:
      "Every sampling parameter stays inside the range of your constitution, and one parameters " +
      "version moves one value by at most the step size of the constitution.",
    addedAtVersion: 0,
  },
  {
    id: "constitution-loss-weights",
    text:
      "A loss weight stays inside its range, the weights of one level sum to one, and one " +
      "parameters version moves one weight by at most the step size of the constitution.",
    addedAtVersion: 0,
  },
  {
    id: "constitution-continuous-loss",
    text:
      "Every loss level is a continuous number. The plugin measures a level-3 aspect as a " +
      "fraction of a target, so one byte, one line, or one file moves the loss a small " +
      "amount. Never report a whole-number score or a true-or-false switch as a loss.",
    addedAtVersion: 0,
  },
];

/** The level-3 aspect identifiers of each subagent, in report order. */
export const LEVEL_THREE_ASPECT_IDS: Readonly<Record<SubagentName, readonly string[]>> = {
  runtime: ["runtime_manifest", "runtime_environment", "runtime_scripts", "runtime_minimal_run"],
  coder: ["code_runs", "code_library", "code_docs", "code_figures"],
  researcher: ["research_decision", "research_directions", "research_instructions", "research_probes"],
  evaluator: [
    "evaluation_evidence",
    "evaluation_parity",
    "evaluation_gradient",
    "evaluation_consistency",
  ],
  evolver: ["evolution_revision", "evolution_prompt_appends", "evolution_weight_steps", "evolution_depth"],
};

/** The statements of the level-3 aspects. */
const LEVEL_THREE_STATEMENTS: Readonly<Record<string, string>> = {
  runtime_manifest:
    "The shared runtime manifest declares the dependencies that the three code tasks need.",
  runtime_environment:
    "The shared runtime virtual environment exists and serves every code directory.",
  runtime_scripts: "Every code directory holds the three activation scripts of the runtime.",
  runtime_minimal_run: "The minimal-scale run of the original code is present and complete.",
  code_runs: "Each task of the declared task set holds a main script and the runs that it owes.",
  code_library: "Each code task holds a reusable library under its `source/` directory.",
  code_docs: "Each code task holds a generated documentation entry page.",
  code_figures: "Each asset of the three tasks exists, holds pixels, and is named by its index.",
  research_decision: "The exploration decision names a direction and one reason for it.",
  research_directions: "The directions list holds at least two directions with one reason each.",
  research_instructions:
    "The exploration instructions name the code work of the round that the Coder must finish.",
  research_probes:
    "The exploration round holds at least one probe script that the Coder ran at the minimal scale.",
  evaluation_evidence: "Every scored task cites an evidence file that exists.",
  evaluation_parity:
    "`evals.md` reports the same task scores as `evals.json`, and each score quotes the declared metric key.",
  evaluation_gradient:
    "The gradient names each weakness with a target metric, a direction, and an expected size.",
  evaluation_consistency:
    "The scored tasks stay inside the consistency tolerance of the weighted score.",
  evolution_revision: "A later parameters version exists and holds all five subagents.",
  evolution_prompt_appends:
    "Each subagent gained at least one appended statement, or reached its append limit.",
  evolution_weight_steps: "Each weight change stays inside the step size of its constitution.",
  evolution_depth:
    "The evolution report states the plan, the change, the reason, the expectation, and the rollback condition.",
};

/**
 * Build the read-only schedule of the short-run loss of one subagent.
 *
 * The schedule states how much of a subagent loss comes from the prompt volume and the
 * read-write configuration adjustments, which both grow in the first few shots, and how much
 * comes from the artifact aspects, which grow over the whole life of the agentic system.
 *
 * @returns The schedule of the default subagent.
 */
export function defaultShortRunLossSchedule(): ShortRunLossSchedule {
  return {
    floor: SHORT_RUN_LOSS_FLOOR,
    ceiling: SHORT_RUN_LOSS_CEILING,
    initial: SHORT_RUN_LOSS_INITIAL,
    decayMultiplierAfterEachShot: SHORT_RUN_LOSS_DECAY_MULTIPLIER,
    aspectWeights: { ...DEFAULT_SHORT_RUN_ASPECT_WEIGHTS },
  };
}

/**
 * Normalize the short-run loss schedule of one constitution.
 *
 * A schedule that a constitution omits falls back to the default, so an older read-only tree
 * still produces a reading.
 *
 * @param value The raw value.
 * @returns The schedule.
 */
export function normalizeShortRunLossSchedule(value: unknown): ShortRunLossSchedule {
  const fallback = defaultShortRunLossSchedule();
  const record = value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
  const floor = boundedNumber(record["floor"], fallback.floor, 0, 1);
  const ceiling = Math.max(floor, boundedNumber(record["ceiling"], fallback.ceiling, 0, 1));
  const initial = Math.min(
    ceiling,
    Math.max(floor, boundedNumber(record["initial"], fallback.initial, 0, 1)),
  );
  const decay = boundedNumber(
    record["decayMultiplierAfterEachShot"],
    fallback.decayMultiplierAfterEachShot,
    0.01,
    1,
  );
  const weights = record["aspectWeights"];
  const weightRecord = weights !== null && typeof weights === "object"
    ? (weights as Record<string, unknown>)
    : {};
  const aspectWeights: Record<string, number> = {};
  let weightSum = 0;
  for (const id of SHORT_RUN_ASPECT_IDS) {
    const weight = boundedNumber(
      weightRecord[id],
      DEFAULT_SHORT_RUN_ASPECT_WEIGHTS[id] ?? 0,
      0,
      1,
    );
    aspectWeights[id] = weight;
    weightSum += weight;
  }
  if (!(weightSum > 0)) {
    const share = 1 / Math.max(1, SHORT_RUN_ASPECT_IDS.length);
    for (const id of SHORT_RUN_ASPECT_IDS) {
      aspectWeights[id] = share;
    }
  }
  return { floor, ceiling, initial, decayMultiplierAfterEachShot: decay, aspectWeights };
}

/**
 * Build the default constitution of one subagent.
 *
 * @param name The subagent name.
 * @param title The title of the subagent.
 * @returns The constitution of the subagent.
 */
export function defaultConstitution(name: SubagentName, title: string): SubagentConstitution {
  return {
    schemaVersion: 1,
    name,
    title,
    samplingLimits: DEFAULT_SAMPLING_LIMITS,
    maxPromptAppendCount: DEFAULT_MAX_PROMPT_APPEND_COUNT,
    lossWeightMaxStep: DEFAULT_LOSS_WEIGHT_MAX_STEP,
    shortRunLoss: defaultShortRunLossSchedule(),
    statements: CONSTITUTION_STATEMENTS,
  };
}

/**
 * Build the default loss definition document.
 *
 * @returns The definitions of the level-1 weights and the level-3 aspects.
 */
export function defaultLossDefinitions(): LossDefinitionDocument {
  const levelThree = {} as Record<SubagentName, readonly LevelThreeAspectDefinition[]>;
  for (const name of SUBAGENT_NAMES) {
    levelThree[name] = LEVEL_THREE_ASPECT_IDS[name].map((id) => ({
      id,
      statement: LEVEL_THREE_STATEMENTS[id] ?? id,
      measurement: id,
    }));
  }
  return {
    schemaVersion: 1,
    levelOneMaxStep: DEFAULT_LEVEL_ONE_MAX_STEP,
    levelThree,
  };
}

/** The path of one constitution file. */
export function constitutionPath(layout: PaperLoopLayout, version: number, name: SubagentName): string {
  return path.join(layout.configsReadOnlyRoot, `v${version}`, name, CONSTITUTION_FILE_NAME);
}

/** The path of the loss definition file. */
export function lossDefinitionPath(layout: PaperLoopLayout, version: number): string {
  return path.join(
    layout.configsReadOnlyRoot,
    `v${version}`,
    LOSS_DEFINITION_DIRECTORY_NAME,
    LOSS_DEFINITION_FILE_NAME,
  );
}

/**
 * Read the largest parameters version of the read-only tree.
 *
 * @param layout The layout of the session.
 * @returns The version number.
 */
export function constitutionVersion(layout: PaperLoopLayout): number {
  return layout.configsReadOnlyVersion;
}

/** The result of one constitution read. */
export interface ConstitutionReadResult<T> {
  readonly value: T;
  readonly problems: readonly string[];
}

/**
 * Read one number inside a range.
 *
 * @param value The raw value.
 * @param fallback The value that an absent or invalid entry uses.
 * @param minimum The smallest accepted value.
 * @param maximum The largest accepted value.
 * @returns The number.
 */
function boundedNumber(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

/**
 * Normalize one sampling limit.
 *
 * @param value The raw value.
 * @param fallback The limit that an absent or invalid entry uses.
 * @returns The limit.
 */
function normalizeSamplingLimit(value: unknown, fallback: SamplingLimit): SamplingLimit {
  if (value === null || typeof value !== "object") {
    return fallback;
  }
  const record = value as Record<string, unknown>;
  const minimum = boundedNumber(record["minimum"], fallback.minimum, -1e9, 1e9);
  const maximum = Math.max(
    minimum,
    boundedNumber(record["maximum"], fallback.maximum, -1e9, 1e9),
  );
  return {
    minimum,
    maximum,
    maxStep: Math.max(0, boundedNumber(record["maxStep"], fallback.maxStep, 0, 1e9)),
    integer: record["integer"] === true,
  };
}

/**
 * Normalize the sampling limits of one constitution.
 *
 * @param value The raw value.
 * @returns The limits of every sampling parameter.
 */
export function normalizeSamplingLimits(value: unknown): SamplingLimits {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const limits = {} as Record<SamplingParameterId, SamplingLimit>;
  for (const id of SAMPLING_PARAMETER_IDS) {
    limits[id] = normalizeSamplingLimit(record[id], DEFAULT_SAMPLING_LIMITS[id]);
  }
  return limits;
}

/**
 * Normalize the sampling values of one read-write configuration.
 *
 * A value outside the limits of the constitution is clamped, so the value that reaches the model
 * is always a value that the constitution accepts. The plugin reports the clamp separately as a
 * validation problem.
 *
 * @param value The raw value.
 * @param limits The limits of the constitution.
 * @returns The sampling values.
 */
export function normalizeSamplingParameters(
  value: unknown,
  limits: SamplingLimits = DEFAULT_SAMPLING_LIMITS,
): SamplingParameters {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const parameters = {} as Record<SamplingParameterId, number>;
  for (const id of SAMPLING_PARAMETER_IDS) {
    const limit = limits[id];
    const fallback = DEFAULT_SAMPLING_PARAMETERS[id];
    let number = boundedNumber(record[id], fallback, limit.minimum, limit.maximum);
    if (limit.integer) {
      number = Math.round(number);
    }
    parameters[id] = number;
  }
  return parameters as SamplingParameters;
}

/**
 * Report each sampling value that leaves its range or moves too far.
 *
 * @param previous The sampling values of the reference version.
 * @param next The sampling values of the new version.
 * @param limits The limits of the constitution.
 * @returns One problem for each violation.
 */
export function samplingProblems(
  previous: SamplingParameters,
  next: SamplingParameters,
  limits: SamplingLimits,
): string[] {
  const problems: string[] = [];
  for (const id of SAMPLING_PARAMETER_IDS) {
    const limit = limits[id];
    const value = next[id];
    if (value < limit.minimum || value > limit.maximum) {
      problems.push(
        `the sampling parameter ${id} is ${value} and leaves the range ${limit.minimum} to ${limit.maximum}`,
      );
    }
    const step = Math.abs(value - previous[id]);
    if (limit.maxStep > 0 && step > limit.maxStep + 1e-9) {
      problems.push(
        `the sampling parameter ${id} moved ${step.toFixed(4)} and the largest accepted step is ${limit.maxStep}`,
      );
    }
  }
  return problems;
}

/**
 * Normalize one prompt statement.
 *
 * @param value The raw value.
 * @param index The position of the statement in the list.
 * @returns The statement, or undefined when the text is absent.
 */
export function normalizePromptStatement(value: unknown, index: number): PromptStatement | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const text = typeof record["text"] === "string" ? record["text"].trim() : "";
  if (text === "") {
    return undefined;
  }
  const id = typeof record["id"] === "string" ? record["id"].trim() : "";
  return {
    id: id === "" ? `statement-${index + 1}` : id,
    text,
    addedAtVersion: boundedNumber(record["addedAtVersion"], 0, 0, 1e6),
  };
}

/**
 * Normalize one statement list.
 *
 * @param value The raw value.
 * @returns The statements, in file order.
 */
export function normalizePromptStatements(value: unknown): PromptStatement[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const statements: PromptStatement[] = [];
  value.forEach((entry, index) => {
    const statement = normalizePromptStatement(entry, index);
    if (statement !== undefined) {
      statements.push(statement);
    }
  });
  return statements;
}

/**
 * Report each statement that a new list removes, reorders, or rewrites.
 *
 * The rule is a prefix rule. The new list must start with the old list, entry for entry, and it
 * may only append. The plugin reports the first violation, because a later violation is usually
 * the same edit seen twice.
 *
 * @param previous The statements of the reference version, in order.
 * @param next The statements of the new version, in order.
 * @returns One problem for each violation.
 */
export function appendOnlyProblems(
  previous: readonly PromptStatement[],
  next: readonly PromptStatement[],
): string[] {
  const problems: string[] = [];
  if (next.length < previous.length) {
    problems.push(
      `the prompt list holds ${next.length} statements and the reference list holds ${previous.length}; the list is append-only`,
    );
    return problems;
  }
  for (let index = 0; index < previous.length; index += 1) {
    const before = previous[index];
    const after = next[index];
    if (after.id !== before.id) {
      problems.push(
        `the prompt statement ${index + 1} is "${after.id}" and the reference statement is "${before.id}"; the list is append-only`,
      );
      return problems;
    }
    if (after.text !== before.text) {
      problems.push(
        `the prompt statement "${before.id}" was rewritten; the list is append-only`,
      );
      return problems;
    }
  }
  return problems;
}

/**
 * Count the statements that one list appended over its reference.
 *
 * @param previous The statements of the reference version.
 * @param next The statements of the new version.
 * @returns The number of appended statements.
 */
export function appendedStatementCount(
  previous: readonly PromptStatement[],
  next: readonly PromptStatement[],
): number {
  return Math.max(0, next.length - previous.length);
}

/**
 * Report each statement that repeats an identifier of the same list.
 *
 * @param statements The statements of one list.
 * @returns One problem for each repeated identifier.
 */
export function statementIdentityProblems(statements: readonly PromptStatement[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const statement of statements) {
    if (seen.has(statement.id)) {
      problems.push(`the prompt statement identifier "${statement.id}" appears more than once`);
    }
    seen.add(statement.id);
  }
  return problems;
}

/**
 * Normalize one constitution.
 *
 * @param value The raw value.
 * @param name The subagent name.
 * @param title The fallback title.
 * @returns The constitution and the problems.
 */
export function normalizeConstitution(
  value: unknown,
  name: SubagentName,
  title: string,
): ConstitutionReadResult<SubagentConstitution> {
  const fallback = defaultConstitution(name, title);
  if (value === null || typeof value !== "object") {
    return { value: fallback, problems: [`the constitution of ${name} is not an object`] };
  }
  const record = value as Record<string, unknown>;
  const statements = normalizePromptStatements(record["statements"]);
  return {
    value: {
      schemaVersion: boundedNumber(record["schemaVersion"], 1, 1, 1e6),
      name,
      title: typeof record["title"] === "string" && record["title"].trim() !== ""
        ? record["title"].trim()
        : title,
      samplingLimits: normalizeSamplingLimits(record["samplingLimits"]),
      maxPromptAppendCount: boundedNumber(
        record["maxPromptAppendCount"],
        fallback.maxPromptAppendCount,
        0,
        1000,
      ),
      lossWeightMaxStep: boundedNumber(
        record["lossWeightMaxStep"],
        fallback.lossWeightMaxStep,
        0,
        1,
      ),
      shortRunLoss: normalizeShortRunLossSchedule(record["shortRunLoss"]),
      statements: statements.length === 0 ? fallback.statements : statements,
    },
    problems: [],
  };
}

/**
 * Normalize one loss definition document.
 *
 * @param value The raw value.
 * @returns The document and the problems.
 */
export function normalizeLossDefinitions(
  value: unknown,
): ConstitutionReadResult<LossDefinitionDocument> {
  const fallback = defaultLossDefinitions();
  if (value === null || typeof value !== "object") {
    return { value: fallback, problems: ["the loss definition document is not an object"] };
  }
  const record = value as Record<string, unknown>;
  const rawLevelThree =
    record["levelThree"] !== null && typeof record["levelThree"] === "object"
      ? (record["levelThree"] as Record<string, unknown>)
      : {};
  const levelThree = {} as Record<SubagentName, readonly LevelThreeAspectDefinition[]>;
  for (const name of SUBAGENT_NAMES) {
    const entries = rawLevelThree[name];
    const defined = Array.isArray(entries)
      ? entries.flatMap((entry) => {
          if (entry === null || typeof entry !== "object") {
            return [];
          }
          const aspect = entry as Record<string, unknown>;
          const id = typeof aspect["id"] === "string" ? aspect["id"].trim() : "";
          if (id === "") {
            return [];
          }
          return [{
            id,
            statement:
              typeof aspect["statement"] === "string" && aspect["statement"].trim() !== ""
                ? aspect["statement"].trim()
                : LEVEL_THREE_STATEMENTS[id] ?? id,
            measurement:
              typeof aspect["measurement"] === "string" && aspect["measurement"].trim() !== ""
                ? aspect["measurement"].trim()
                : id,
          }];
        })
      : [];
    levelThree[name] = defined.length > 0 ? defined : fallback.levelThree[name];
  }
  return {
    value: {
      schemaVersion: boundedNumber(record["schemaVersion"], 1, 1, 1e6),
      levelOneMaxStep: boundedNumber(
        record["levelOneMaxStep"],
        fallback.levelOneMaxStep,
        0,
        1,
      ),
      levelThree,
    },
    problems: [],
  };
}

/**
 * Read one constitution file.
 *
 * @param layout The layout of the session.
 * @param version The read-only parameters version.
 * @param name The subagent name.
 * @param title The fallback title of the subagent.
 * @returns The constitution and the problems.
 */
export async function readConstitution(
  layout: PaperLoopLayout,
  version: number,
  name: SubagentName,
  title: string,
): Promise<ConstitutionReadResult<SubagentConstitution>> {
  const { readFile } = await import("node:fs/promises");
  const file = constitutionPath(layout, version, name);
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch {
    return {
      value: defaultConstitution(name, title),
      problems: [`the constitution of ${name} is absent: ${file}`],
    };
  }
  const parsed = parseJsonc(text, file);
  if (parsed.problems.length > 0) {
    return { value: defaultConstitution(name, title), problems: parsed.problems };
  }
  return normalizeConstitution(parsed.value, name, title);
}

/**
 * Read the loss definition document.
 *
 * @param layout The layout of the session.
 * @param version The read-only parameters version.
 * @returns The document and the problems.
 */
export async function readLossDefinitions(
  layout: PaperLoopLayout,
  version: number,
): Promise<ConstitutionReadResult<LossDefinitionDocument>> {
  const { readFile } = await import("node:fs/promises");
  const file = lossDefinitionPath(layout, version);
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch {
    return {
      value: defaultLossDefinitions(),
      problems: [`the loss definition is absent: ${file}`],
    };
  }
  const parsed = parseJsonc(text, file);
  if (parsed.problems.length > 0) {
    return { value: defaultLossDefinitions(), problems: parsed.problems };
  }
  return normalizeLossDefinitions(parsed.value);
}

/**
 * Return the level-3 aspect identifiers of one subagent.
 *
 * @param definitions The loss definition document.
 * @param name The subagent name.
 * @returns The aspect identifiers, in report order.
 */
export function levelThreeAspectIds(
  definitions: LossDefinitionDocument,
  name: SubagentName,
): readonly string[] {
  return definitions.levelThree[name].map((aspect) => aspect.id);
}

/**
 * Build the default level-1 weights over the five level-2 losses.
 *
 * The Coder carries the largest weight, because its artifact is the product that a reader
 * inspects. The Runtime carries the smallest weight, because its artifact is a preparation step.
 *
 * @returns The level-1 weights.
 */
export function defaultLevelOneWeights(): Readonly<Record<SubagentName, number>> {
  return {
    runtime: 0.15,
    coder: 0.3,
    researcher: 0.15,
    evaluator: 0.25,
    evolver: 0.15,
  };
}

/**
 * Build equal level-2 weights over the aspects of one subagent.
 *
 * @param aspectIds The aspect identifiers of the subagent.
 * @returns The level-2 weights.
 */
export function defaultLevelTwoWeights(aspectIds: readonly string[]): Readonly<Record<string, number>> {
  const weights: Record<string, number> = {};
  if (aspectIds.length === 0) {
    return weights;
  }
  const share = roundWeight(1 / aspectIds.length);
  for (const id of aspectIds) {
    weights[id] = share;
  }
  return weights;
}

/** Round one weight to four decimal places. */
function roundWeight(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Normalize the weights of one loss level.
 *
 * An entry that is absent, negative, or larger than one takes its fallback value. The weights are
 * scaled to a sum of one, so a hand-edited file cannot inflate a loss above one.
 *
 * @param value The raw value.
 * @param ids The identifiers that the level measures.
 * @param fallback The weights that an absent or invalid entry uses.
 * @returns One weight for each identifier.
 */
export function normalizeLevelWeights(
  value: unknown,
  ids: readonly string[],
  fallback: Readonly<Record<string, number>>,
): Record<string, number> {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const raw: Record<string, number> = {};
  let total = 0;
  for (const id of ids) {
    const fallbackValue = fallback[id] ?? 0;
    const entry = record[id];
    const weight =
      typeof entry === "number" && Number.isFinite(entry) && entry >= 0 && entry <= 1
        ? entry
        : fallbackValue;
    raw[id] = weight;
    total += weight;
  }
  const weights: Record<string, number> = {};
  if (total <= 0) {
    const share = ids.length === 0 ? 0 : 1 / ids.length;
    for (const id of ids) {
      weights[id] = roundWeight(share);
    }
    return weights;
  }
  for (const id of ids) {
    weights[id] = roundWeight(raw[id] / total);
  }
  return weights;
}

/**
 * Report each weight that leaves its range or moves too far in one parameters version.
 *
 * @param previous The weights of the reference version.
 * @param next The weights of the new version.
 * @param maxStep The largest accepted move of one weight.
 * @param label The level that a problem names.
 * @returns One problem for each violation.
 */
export function levelWeightProblems(
  previous: Readonly<Record<string, number>>,
  next: Readonly<Record<string, number>>,
  maxStep: number,
  label: string,
): string[] {
  const problems: string[] = [];
  const previousIds = Object.keys(previous).sort();
  const nextIds = Object.keys(next).sort();
  if (previousIds.join(",") !== nextIds.join(",")) {
    problems.push(
      `${label} holds the weights [${nextIds.join(", ")}] and the reference level holds [${previousIds.join(", ")}]`,
    );
    return problems;
  }
  const total = nextIds.reduce((sum, id) => sum + next[id], 0);
  if (Math.abs(total - 1) > 0.001) {
    problems.push(`${label} weights sum to ${roundWeight(total)} and must sum to 1`);
  }
  for (const id of nextIds) {
    const value = next[id];
    if (value < 0 || value > 1) {
      problems.push(`the ${label} weight ${id} is ${value} and leaves the range 0 to 1`);
    }
    const step = Math.abs(value - previous[id]);
    if (maxStep > 0 && step > maxStep + 1e-9) {
      problems.push(
        `the ${label} weight ${id} moved ${roundWeight(step)} and the largest accepted step is ${maxStep}`,
      );
    }
  }
  return problems;
}
