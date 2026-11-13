// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Evidence-based evaluation records for the self-evaluation stage.
 *
 * The evaluator writes four files. This module reads them and checks the
 * rubric, the evidence, and the token cost efficiency. The plugin does not
 * trust a score that the files do not support.
 */

import { promises as fs } from "node:fs";
import type { Dirent } from "node:fs";
import path from "node:path";

import { STAGE_BY_ID } from "./constants.js";
import { isRecord } from "./errors.js";
import { pathExists, readJsonFile, readTextFile } from "./files.js";
import type { PaperLoopLayout } from "./paths.js";
import { isInside } from "./paths.js";
import type { StageId, SubagentName } from "./types.js";

/** The schema version of the evaluation records. */
export const EVALUATION_SCHEMA_VERSION = 1;

/** The forward stages that the evaluator scores. */
export const SCORED_STAGES = [
  "runtime_setup",
  "reproduction_code",
  "reproduction_report",
  "innovation_code",
  "innovation_report",
] as const satisfies readonly StageId[];

/** One forward stage that the evaluator scores. */
export type ScoredStage = (typeof SCORED_STAGES)[number];

/** The fixed score for each verdict. */
export const VERDICT_SCORES = {
  supported: 5,
  contradicted: 1,
  insufficient: null,
} as const;

/** One verdict that the evaluator can return. */
export type EvaluationVerdict = keyof typeof VERDICT_SCORES;

/** One verdict score. An insufficient verdict has no score. */
export type EvaluationScore = number | null;

/** The score map of one rubric entry. */
export type RubricScores = Readonly<Record<EvaluationVerdict, EvaluationScore>>;

/** One rubric entry. */
export interface RubricEntry {
  readonly id: string;
  readonly stage: ScoredStage;
  readonly criterion: string;
  readonly scores: RubricScores;
}

/** The rubric document in `rubrics.json`. */
export interface RubricDocument {
  readonly schemaVersion: number;
  readonly entries: readonly RubricEntry[];
}

/** One evidence reference in an evaluation pair. */
export interface EvaluationEvidence {
  readonly file: string;
  readonly line?: number;
  readonly pointer?: string;
}

/** One scored agent-task pair. */
export interface EvaluationPair {
  readonly agent: SubagentName;
  readonly stage: ScoredStage;
  readonly rubricId: string;
  readonly criterion: string;
  readonly verdict: EvaluationVerdict;
  readonly score: EvaluationScore;
  readonly reason: string;
  readonly uncertainty: boolean;
  readonly evidence: readonly EvaluationEvidence[];
}

/** The token cost efficiency of one evaluation. */
export interface TokenCostEfficiency {
  readonly value: number | null;
  readonly unit: "completed_pairs_per_million_tokens";
  readonly completedPairCount: number;
  readonly totalPairCount: number;
  readonly tokenTotal: number | null;
  readonly observedTokenTotal: number | null;
  readonly attemptsWithTokenUsage: number;
  readonly totalAttempts: number;
  readonly status: "available" | "partial" | "unavailable" | "zero_denominator";
}

/** The evaluation document in `evals.json`. */
export interface EvaluationDocument {
  readonly schemaVersion: number;
  readonly sessionId: string;
  readonly scope: string;
  readonly pairs: readonly EvaluationPair[];
  readonly weakStages: readonly ScoredStage[];
  readonly unassessedStages: readonly ScoredStage[];
  readonly tokenCostEfficiency: TokenCostEfficiency;
}

/** One recorded attempt that can carry token usage. */
export interface EvaluationAttempt {
  readonly stage: ScoredStage;
  readonly attempt: number;
  readonly totalTokens?: number;
}

/** A checked rubric document. */
export interface RubricValidation {
  readonly rubric?: RubricDocument;
  readonly problems: readonly string[];
}

/** A checked evaluation document. */
export interface EvaluationValidation {
  readonly document?: EvaluationDocument;
  readonly problems: readonly string[];
}

/** Options for an evaluation document check. */
export interface EvaluationValidationOptions {
  readonly sessionId: string;
  readonly rubric: RubricDocument;
  readonly attempts: readonly EvaluationAttempt[];
  readonly evidenceExists: (file: string) => boolean | Promise<boolean>;
}

/** Return the fixed score for a verdict. */
export function scoreForVerdict(verdict: EvaluationVerdict): EvaluationScore {
  return VERDICT_SCORES[verdict];
}

/** Return true when the value is a known verdict. */
export function isEvaluationVerdict(value: unknown): value is EvaluationVerdict {
  return typeof value === "string" && Object.hasOwn(VERDICT_SCORES, value);
}

/** Return true when the value is a scored forward stage. */
export function isScoredStage(value: unknown): value is ScoredStage {
  return typeof value === "string" && (SCORED_STAGES as readonly string[]).includes(value);
}

/** Check one rubric document.
 *
 * @param value The parsed JSON value.
 * @returns The checked rubric and the problems. The rubric is absent on failure.
 */
export function validateRubricDocument(value: unknown): RubricValidation {
  const problems: string[] = [];
  if (!isRecord(value)) {
    return { problems: ["The rubric record is not an object."] };
  }
  if (value.schemaVersion !== EVALUATION_SCHEMA_VERSION) {
    problems.push(`The rubric schemaVersion is not ${EVALUATION_SCHEMA_VERSION}.`);
  }
  if (!Array.isArray(value.entries)) {
    return { problems: [...problems, "The rubric has no entries array."] };
  }
  if (value.entries.length === 0) {
    problems.push("The rubric has no entries.");
  }
  const entries: RubricEntry[] = [];
  const seen = new Set<string>();
  value.entries.forEach((rawEntry, index) => {
    const label = `Rubric entry ${index + 1}`;
    if (!isRecord(rawEntry)) {
      problems.push(`${label} is not an object.`);
      return;
    }
    const id = readNonEmptyString(rawEntry.id);
    const stage = rawEntry.stage;
    const criterion = readNonEmptyString(rawEntry.criterion);
    if (id === undefined) {
      problems.push(`${label} has no id.`);
    } else if (seen.has(id)) {
      problems.push(`${label} repeats the id ${id}.`);
    }
    if (!isScoredStage(stage)) {
      problems.push(`${label} has no scored stage.`);
    }
    if (criterion === undefined) {
      problems.push(`${label} has no criterion.`);
    }
    validateScoreMap(rawEntry.scores, label, problems);
    if (id === undefined || !isScoredStage(stage) || criterion === undefined) {
      return;
    }
    seen.add(id);
    entries.push({
      id,
      stage,
      criterion,
      scores: VERDICT_SCORES,
    });
  });
  if (problems.length > 0) {
    return { problems };
  }
  return {
    rubric: { schemaVersion: EVALUATION_SCHEMA_VERSION, entries },
    problems,
  };
}

/** Check that a new rubric keeps every earlier entry and only appends new entries.
 *
 * @param previous The newest applied rubric, or undefined for the first session.
 * @param next The rubric that the evaluator wrote.
 */
export function mergeRubric(
  previous: RubricDocument | undefined,
  next: RubricDocument,
): RubricValidation {
  if (previous === undefined) {
    return { rubric: next, problems: [] };
  }
  const problems: string[] = [];
  if (next.entries.length < previous.entries.length) {
    problems.push("The new rubric removes one or more earlier entries.");
  }
  previous.entries.forEach((earlier, index) => {
    const current = next.entries[index];
    if (current === undefined) {
      problems.push(`The new rubric does not keep the entry ${earlier.id} at position ${index + 1}.`);
      return;
    }
    if (!rubricEntriesEqual(earlier, current)) {
      problems.push(`The new rubric changes the entry ${earlier.id} at position ${index + 1}.`);
    }
  });
  if (problems.length > 0) {
    return { problems };
  }
  return { rubric: next, problems };
}

/** Compute the token cost efficiency from scored pairs and recorded attempts.
 *
 * A completed pair has a score of 3 or more. Each stage and attempt pair counts
 * once. The value is the number of completed pairs per one million billed tokens.
 *
 * @param pairs The scored pairs.
 * @param attempts The recorded attempts, with or without token usage.
 */
export function computeTokenCostEfficiency(
  pairs: readonly EvaluationPair[],
  attempts: readonly EvaluationAttempt[],
): TokenCostEfficiency {
  const unique = new Map<string, EvaluationAttempt>();
  for (const attempt of attempts) {
    const key = `${attempt.stage}:${attempt.attempt}`;
    if (!unique.has(key)) {
      unique.set(key, attempt);
    }
  }
  const recorded = [...unique.values()];
  let observedTokenTotal = 0;
  let attemptsWithTokenUsage = 0;
  for (const attempt of recorded) {
    if (attempt.totalTokens === undefined) {
      continue;
    }
    attemptsWithTokenUsage += 1;
    observedTokenTotal += attempt.totalTokens;
  }
  const completedPairCount = pairs.filter((pair) => pair.score !== null && pair.score >= 3).length;
  const totalAttempts = recorded.length;
  let status: TokenCostEfficiency["status"] = "available";
  if (attemptsWithTokenUsage === 0) {
    status = "unavailable";
  } else if (attemptsWithTokenUsage < totalAttempts) {
    status = "partial";
  } else if (observedTokenTotal <= 0) {
    status = "zero_denominator";
  }
  const tokenTotal = status === "available" || status === "zero_denominator"
    ? observedTokenTotal
    : null;
  const value = status === "available"
    ? (completedPairCount * 1_000_000) / observedTokenTotal
    : null;
  return {
    value,
    unit: "completed_pairs_per_million_tokens",
    completedPairCount,
    totalPairCount: pairs.length,
    tokenTotal,
    observedTokenTotal: attemptsWithTokenUsage === 0 ? null : observedTokenTotal,
    attemptsWithTokenUsage,
    totalAttempts,
    status,
  };
}

/** Check one evaluation document against the rubric, the attempts, and the files.
 *
 * @param value The parsed JSON value.
 * @param options The session, rubric, attempts, and evidence resolver.
 */
export async function validateEvaluationDocument(
  value: unknown,
  options: EvaluationValidationOptions,
): Promise<EvaluationValidation> {
  if (!isRecord(value)) {
    return { problems: ["The evaluation record is not an object."] };
  }
  const problems: string[] = [];
  if (value.schemaVersion !== EVALUATION_SCHEMA_VERSION) {
    problems.push(`The evaluation schemaVersion is not ${EVALUATION_SCHEMA_VERSION}.`);
  }
  if (value.sessionId !== options.sessionId) {
    problems.push(`The evaluation sessionId is not ${options.sessionId}.`);
  }
  const scope = readNonEmptyString(value.scope);
  if (scope === undefined) {
    problems.push("The evaluation has no scope.");
  }
  if (!Array.isArray(value.pairs)) {
    return { problems: [...problems, "The evaluation has no pairs array."] };
  }
  if (value.pairs.length !== SCORED_STAGES.length) {
    problems.push(`The evaluation has ${value.pairs.length} pairs and must have ${SCORED_STAGES.length}.`);
  }
  const rubricById = new Map(options.rubric.entries.map((entry) => [entry.id, entry]));
  const pairs: EvaluationPair[] = [];
  const seenStages = new Set<ScoredStage>();
  for (const [index, rawPair] of value.pairs.entries()) {
    const label = `Pair ${index + 1}`;
    if (!isRecord(rawPair)) {
      problems.push(`${label} is not an object.`);
      continue;
    }
    const stage = rawPair.stage;
    if (!isScoredStage(stage)) {
      problems.push(`${label} has no scored stage.`);
      continue;
    }
    if (seenStages.has(stage)) {
      problems.push(`${label} repeats the stage ${stage}.`);
    }
    seenStages.add(stage);
    const expectedAgent = STAGE_BY_ID[stage].subagent;
    if (rawPair.agent !== expectedAgent) {
      problems.push(`${label} must name the subagent ${expectedAgent}.`);
    }
    const rubricId = readNonEmptyString(rawPair.rubricId);
    const rubricEntry = rubricId === undefined ? undefined : rubricById.get(rubricId);
    if (rubricId === undefined) {
      problems.push(`${label} has no rubricId.`);
    } else if (rubricEntry === undefined) {
      problems.push(`${label} names the unknown rubric ${rubricId}.`);
    } else if (rubricEntry.stage !== stage) {
      problems.push(`${label} uses the rubric ${rubricId} for another stage.`);
    }
    if (rubricEntry !== undefined && rawPair.criterion !== rubricEntry.criterion) {
      problems.push(`${label} does not copy the criterion of the rubric ${rubricEntry.id}.`);
    }
    const verdict = rawPair.verdict;
    if (!isEvaluationVerdict(verdict)) {
      problems.push(`${label} has no valid verdict.`);
      continue;
    }
    const score = scoreForVerdict(verdict);
    if (rawPair.score !== score) {
      problems.push(`${label} has the score ${String(rawPair.score)} and must have ${String(score)}.`);
    }
    const uncertainty = verdict === "insufficient";
    if (rawPair.uncertainty !== uncertainty) {
      problems.push(`${label} must set uncertainty to ${String(uncertainty)}.`);
    }
    const reason = readNonEmptyString(rawPair.reason);
    if (reason === undefined) {
      problems.push(`${label} has no reason.`);
    }
    const evidence = await checkEvidence(rawPair.evidence, label, options.evidenceExists, problems);
    if (rubricEntry === undefined || rubricId === undefined || reason === undefined) {
      continue;
    }
    pairs.push({
      agent: expectedAgent,
      stage,
      rubricId,
      criterion: rubricEntry.criterion,
      verdict,
      score,
      reason,
      uncertainty,
      evidence,
    });
  }
  for (const stage of SCORED_STAGES) {
    if (!seenStages.has(stage)) {
      problems.push(`The evaluation has no pair for the stage ${stage}.`);
    }
  }
  const weakStages = readStageList(value.weakStages, "weakStages", problems);
  const unassessedStages = readStageList(value.unassessedStages, "unassessedStages", problems);
  if (weakStages !== undefined) {
    const contradicted = pairs
      .filter((pair) => pair.verdict === "contradicted")
      .map((pair) => pair.stage);
    checkStageSet(weakStages, contradicted, "weakStages", problems);
  }
  if (unassessedStages !== undefined) {
    const insufficient = pairs.filter((pair) => pair.verdict === "insufficient").map((pair) => pair.stage);
    checkStageSet(unassessedStages, insufficient, "unassessedStages", problems);
  }
  const expectedEfficiency = computeTokenCostEfficiency(pairs, options.attempts);
  checkTokenCostEfficiency(value.tokenCostEfficiency, expectedEfficiency, problems);
  if (problems.length > 0 || weakStages === undefined || unassessedStages === undefined || scope === undefined) {
    return { problems };
  }
  return {
    document: {
      schemaVersion: EVALUATION_SCHEMA_VERSION,
      sessionId: options.sessionId,
      scope,
      pairs,
      weakStages,
      unassessedStages,
      tokenCostEfficiency: expectedEfficiency,
    },
    problems,
  };
}

/** Read the attempts of the five scored stages from the session history. */
export async function readAttempts(
  layout: PaperLoopLayout,
): Promise<{ attempts: readonly EvaluationAttempt[]; problems: readonly string[] }> {
  const attempts: EvaluationAttempt[] = [];
  const problems: string[] = [];
  const seen = new Map<string, number>();
  for (const stage of SCORED_STAGES) {
    const file = path.join(layout.history, layout.sessionId, `${STAGE_BY_ID[stage].historyName}.json`);
    const value = await readJsonFile<unknown>(file);
    if (value === undefined) {
      continue;
    }
    if (!Array.isArray(value)) {
      problems.push(`The history file ${path.basename(file)} is not an array.`);
      continue;
    }
    for (const raw of value) {
      if (!isRecord(raw)) {
        problems.push(`The history file ${path.basename(file)} has a non-object entry.`);
        continue;
      }
      const attempt = raw.attempt;
      if (typeof attempt !== "number" || !Number.isInteger(attempt) || attempt < 1) {
        problems.push(`The history file ${path.basename(file)} has an invalid attempt number.`);
        continue;
      }
      const tokenUsage = raw.tokenUsage;
      let totalTokens: number | undefined;
      if (tokenUsage !== undefined) {
        if (!isRecord(tokenUsage) || !isTokenCount(tokenUsage.totalTokens)) {
          problems.push(`The attempt ${attempt} of ${stage} has an invalid tokenUsage.`);
        } else {
          totalTokens = tokenUsage.totalTokens;
        }
      }
      const key = `${stage}:${attempt}`;
      const earlierIndex = seen.get(key);
      if (earlierIndex !== undefined) {
        const earlier = attempts[earlierIndex].totalTokens;
        if (earlier !== undefined && totalTokens !== undefined && earlier !== totalTokens) {
          problems.push(`The attempt ${attempt} of ${stage} repeats with another token count.`);
        } else if (earlier === undefined && totalTokens !== undefined) {
          attempts[earlierIndex] = { stage, attempt, totalTokens };
        }
        continue;
      }
      seen.set(key, attempts.length);
      attempts.push({ stage, attempt, totalTokens });
    }
  }
  return { attempts, problems };
}

/** Find the newest applied rubric under `evals/applied`. */
export async function findPriorRubric(
  layout: PaperLoopLayout,
): Promise<RubricDocument | undefined> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(layout.evalsApplied, { withFileTypes: true });
  } catch {
    return undefined;
  }
  const directories = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse();
  for (const directory of directories) {
    const value = await readJsonFile<unknown>(path.join(layout.evalsApplied, directory, "rubrics.json"));
    if (value === undefined) {
      continue;
    }
    const checked = validateRubricDocument(value);
    if (checked.rubric !== undefined) {
      return checked.rubric;
    }
  }
  return undefined;
}

/** Resolve one evidence reference to an existing file inside the workspace or app data. */
export async function resolveEvidenceFile(
  reference: string,
  layout: PaperLoopLayout,
): Promise<string | undefined> {
  const trimmed = reference.trim();
  if (trimmed === "") {
    return undefined;
  }
  const candidates = path.isAbsolute(trimmed)
    ? [path.resolve(trimmed)]
    : [
      path.resolve(layout.workspace, trimmed),
      path.resolve(layout.appData, trimmed),
      path.resolve(layout.evaluationDirectory, trimmed),
    ];
  for (const candidate of candidates) {
    if (!isInside(layout.workspace, candidate) && !isInside(layout.appData, candidate)) {
      continue;
    }
    if (!(await pathExists(candidate))) {
      continue;
    }
    const stat = await fs.stat(candidate).catch(() => undefined);
    if (stat?.isFile() === true) {
      return candidate;
    }
  }
  return undefined;
}

/** Check the three evaluation files in one stage attempt.
 *
 * The runner already checked that each file exists. This function checks the
 * content of `evals.json` and `rubrics.json` and the parity of `evals.md`.
 *
 * @param layout The session layout.
 * @returns A list of problems. An empty list means the records agree.
 */
export async function validateSelfEvaluation(layout: PaperLoopLayout): Promise<string[]> {
  const evaluationFile = path.join(layout.evaluationDirectory, "evals.json");
  const rubricFile = path.join(layout.evaluationDirectory, "rubrics.json");
  const markdownFile = path.join(layout.evaluationDirectory, "evals.md");
  if (!(await pathExists(evaluationFile)) || !(await pathExists(rubricFile)) || !(await pathExists(markdownFile))) {
    return [];
  }
  const rawRubric = await readJsonFile<unknown>(rubricFile);
  if (rawRubric === undefined) {
    return ["rubrics.json is not valid JSON."];
  }
  const rubricCheck = validateRubricDocument(rawRubric);
  if (rubricCheck.rubric === undefined) {
    return rubricCheck.problems.map((problem) => `rubrics.json: ${problem}`);
  }
  const previous = await findPriorRubric(layout);
  const mergeCheck = mergeRubric(previous, rubricCheck.rubric);
  if (mergeCheck.problems.length > 0) {
    return mergeCheck.problems.map((problem) => `rubrics.json: ${problem}`);
  }
  const rawEvaluation = await readJsonFile<unknown>(evaluationFile);
  if (rawEvaluation === undefined) {
    return ["evals.json is not valid JSON."];
  }
  const history = await readAttempts(layout);
  const documentCheck = await validateEvaluationDocument(rawEvaluation, {
    sessionId: layout.sessionId,
    rubric: rubricCheck.rubric,
    attempts: history.attempts,
    evidenceExists: async (file) => (await resolveEvidenceFile(file, layout)) !== undefined,
  });
  const problems = [
    ...history.problems,
    ...documentCheck.problems.map((problem) => `evals.json: ${problem}`),
  ];
  if (documentCheck.document !== undefined) {
    const markdown = await readTextFile(markdownFile);
    if (markdown.trim() === "") {
      problems.push("evals.md is empty.");
    } else {
      for (const pair of documentCheck.document.pairs) {
        if (!markdown.includes(pair.stage)) {
          problems.push(`evals.md does not name the stage ${pair.stage}.`);
        }
        if (!markdown.includes(pair.rubricId)) {
          problems.push(`evals.md does not name the rubric ${pair.rubricId}.`);
        }
        if (pair.score !== null && !markdown.includes(`${pair.score}/5`)) {
          problems.push(`evals.md does not show the score ${pair.score}/5 for ${pair.stage}.`);
        }
      }
    }
  }
  return problems;
}

/** Check one evidence array and return the checked references. */
async function checkEvidence(
  value: unknown,
  label: string,
  exists: (file: string) => boolean | Promise<boolean>,
  problems: string[],
): Promise<EvaluationEvidence[]> {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${label} has no evidence reference.`);
    return [];
  }
  const evidence: EvaluationEvidence[] = [];
  for (const [index, raw] of value.entries()) {
    if (!isRecord(raw)) {
      problems.push(`${label} evidence ${index + 1} is not an object.`);
      continue;
    }
    const file = readNonEmptyString(raw.file);
    if (file === undefined) {
      problems.push(`${label} evidence ${index + 1} has no file.`);
      continue;
    }
    let line: number | undefined;
    if (raw.line !== undefined) {
      if (typeof raw.line !== "number" || !Number.isInteger(raw.line) || raw.line < 1) {
        problems.push(`${label} evidence ${index + 1} has an invalid line.`);
      } else {
        line = raw.line;
      }
    }
    let pointer: string | undefined;
    if (raw.pointer !== undefined) {
      if (typeof raw.pointer !== "string" || raw.pointer.trim() === "") {
        problems.push(`${label} evidence ${index + 1} has an invalid pointer.`);
      } else {
        pointer = raw.pointer;
      }
    }
    if (!(await exists(file))) {
      problems.push(`${label} evidence ${index + 1} names the missing file ${file}.`);
      continue;
    }
    evidence.push({ file, line, pointer });
  }
  return evidence;
}

/** Check one token cost efficiency object against the computed value. */
function checkTokenCostEfficiency(
  value: unknown,
  expected: TokenCostEfficiency,
  problems: string[],
): void {
  if (!isRecord(value)) {
    problems.push("The evaluation has no tokenCostEfficiency object.");
    return;
  }
  if (value.unit !== expected.unit) {
    problems.push(`The token cost unit is not ${expected.unit}.`);
  }
  if (value.status !== expected.status) {
    problems.push(`The token cost status is not ${expected.status}.`);
  }
  for (const key of [
    "completedPairCount",
    "totalPairCount",
    "attemptsWithTokenUsage",
    "totalAttempts",
  ] as const) {
    if (value[key] !== expected[key]) {
      problems.push(`The token cost field ${key} is not ${expected[key]}.`);
    }
  }
  if (!sameNullableNumber(value.tokenTotal, expected.tokenTotal)) {
    problems.push("The token cost tokenTotal does not match the recorded attempts.");
  }
  if (!sameNullableNumber(value.observedTokenTotal, expected.observedTokenTotal)) {
    problems.push("The token cost observedTokenTotal does not match the recorded attempts.");
  }
  if (!sameNullableNumber(value.value, expected.value)) {
    problems.push("The token cost value does not match the scored pairs and the recorded attempts.");
  }
}

/** Read a stage list, or undefined when the value is not a list of scored stages. */
function readStageList(
  value: unknown,
  name: string,
  problems: string[],
): ScoredStage[] | undefined {
  if (!Array.isArray(value)) {
    problems.push(`The evaluation has no ${name} array.`);
    return undefined;
  }
  const stages: ScoredStage[] = [];
  for (const raw of value) {
    if (!isScoredStage(raw)) {
      problems.push(`The ${name} list has an invalid stage.`);
      continue;
    }
    if (!stages.includes(raw)) {
      stages.push(raw);
    }
  }
  return stages;
}

/** Check that a stage list equals the expected stage set. */
function checkStageSet(
  actual: readonly ScoredStage[],
  expected: readonly ScoredStage[],
  name: string,
  problems: string[],
): void {
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  const same = actualSet.size === expectedSet.size
    && [...actualSet].every((stage) => expectedSet.has(stage));
  if (!same) {
    problems.push(`The ${name} list does not match the pair verdicts.`);
  }
}

/** Validate the fixed score map of one rubric entry. */
function validateScoreMap(value: unknown, label: string, problems: string[]): void {
  if (!isRecord(value)) {
    problems.push(`${label} has no scores.`);
    return;
  }
  const expected = Object.keys(VERDICT_SCORES).sort();
  const keys = Object.keys(value).sort();
  const sameKeys = keys.length === expected.length
    && expected.every((key, index) => keys[index] === key);
  if (!sameKeys) {
    problems.push(`${label} must map only supported, contradicted, and insufficient.`);
  }
  for (const verdict of Object.keys(VERDICT_SCORES) as EvaluationVerdict[]) {
    if (value[verdict] !== VERDICT_SCORES[verdict]) {
      problems.push(`${label} must map ${verdict} to ${String(VERDICT_SCORES[verdict])}.`);
    }
  }
}

/** Compare two rubric entries. */
function rubricEntriesEqual(left: RubricEntry, right: RubricEntry): boolean {
  return left.id === right.id
    && left.stage === right.stage
    && left.criterion === right.criterion
    && left.scores.supported === right.scores.supported
    && left.scores.contradicted === right.scores.contradicted
    && left.scores.insufficient === right.scores.insufficient;
}

/** Compare two nullable numbers with a small tolerance. */
function sameNullableNumber(left: unknown, right: number | null): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  return typeof left === "number" && Number.isFinite(left) && Math.abs(left - right) <= 1e-6;
}

/** Return a trimmed non-empty string, or undefined. */
function readNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/** Return true when the value is a token count. */
function isTokenCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}
