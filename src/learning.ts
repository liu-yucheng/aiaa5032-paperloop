// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Learning representation and stability test of one loss reading.
 *
 * The plugin grades one paper and writes one number, the mean stage loss. That number answers the
 * question "how good is the output of this pass". It does not answer the question "did the agent
 * learn", for three measured reasons.
 *
 * 1. The number is not comparable across papers. Two papers of the published sessions both
 *    produced 0.36, and a harder paper produces a worse number than an easier paper at the same
 *    capability.
 * 2. The number is not comparable across parameters versions when the score weights change,
 *    because a weight change moves the number without any change of output.
 * 3. The number moves on its own. The published validation pair moved from 0.22 to 0.26 at an
 *    unchanged evaluator configuration, so one reading of one paper carries about 0.04 of noise.
 *
 * This module replaces "one number per pass" with a small, defined estimator:
 *
 * - **Capability vector.** The five aspect means become one vector of scores from zero to one.
 *   The vector is the representation of what the agent can do, and it is comparable across papers
 *   only through the paired form below.
 * - **Paired change.** A reading is compared with the reading of the same paper at the reference
 *   parameters version. The pair removes the difficulty of the paper, so a few papers carry a
 *   usable signal.
 * - **Shrinkage.** A paired change of one or two papers is pulled toward zero by
 *   `pairs / (pairs + priorItems)`, so one lucky paper cannot claim an improvement.
 * - **Noise floor.** The standard error of one reading is measured from repeated readings of the
 *   same paper at the same version. When the split holds no repeat, the policy floor applies.
 * - **Verdict.** The plugin divides the shrunk change by the standard error of the change and
 *   compares the quotient with a normal quantile. The verdict is one of `provisional`,
 *   `no-change`, `stable-improvement`, and `stable-regression`.
 *
 * The reference reading is rescored from its stored per-task aspects under the current weights, so
 * a weight change cannot create a change that the output does not support. The record carries the
 * digest of the weights and of the rubric, so a reader can tell two comparable readings from two
 * readings that a scoring change separated.
 */

import { createHash } from "node:crypto";

import { ASPECT_CONSISTENCY_TOLERANCE, MAX_QUALITY_SCORE, QUALITY_ASPECT_IDS } from "./evaluation.js";
import type { EvaluationDocument, QualityAspectId } from "./evaluation.js";
import { LOSS_RECORD_SCHEMA_VERSION } from "./constants.js";
import { computeLoss, readLossRecord } from "./optimizer.js";
import type {
  EvaluationConfig,
  LearningCapabilityEntry,
  LearningNoiseRecord,
  LearningRecord,
  LearningVerdict,
  LossRecord,
} from "./types.js";
import type { EvaluatorWeights } from "./weights.js";

/** The number of digits that one capability score keeps. */
const SCORE_DIGITS = 4;

/**
 * Return the identity of one paper.
 *
 * The key is the file name of the paper, lowercased and with each run of white space collapsed to
 * one space. Two sessions that read the same paper produce the same key, so the plugin can pair
 * their readings.
 */
export function paperKey(paperFileName: string): string {
  const normalized = paperFileName.trim().replaceAll(/\s+/gu, " ").toLowerCase();
  return normalized === "" ? "unknown-paper" : normalized;
}

/**
 * Return the capability vector of one evaluation document.
 *
 * Each entry is the mean aspect score over the scored tasks, divided by five. The weight of the
 * entry is the aspect weight of the current Evaluator configuration. The vector therefore answers
 * "which capability is weak" and not only "how good is the output".
 */
export function capabilityVector(
  document: EvaluationDocument,
  weights: EvaluatorWeights,
): LearningCapabilityEntry[] {
  const sums = new Map<QualityAspectId, { total: number; count: number }>();
  for (const task of document.tasks) {
    for (const aspect of QUALITY_ASPECT_IDS) {
      const value = task.quality[aspect];
      if (typeof value !== "number" || !Number.isFinite(value)) {
        continue;
      }
      const entry = sums.get(aspect) ?? { total: 0, count: 0 };
      entry.total += value;
      entry.count += 1;
      sums.set(aspect, entry);
    }
  }
  return QUALITY_ASPECT_IDS.map((aspect) => {
    const entry = sums.get(aspect);
    const mean = entry === undefined || entry.count === 0 ? 0 : entry.total / entry.count;
    const score = Math.min(1, Math.max(0, mean / MAX_QUALITY_SCORE));
    return { axis: aspect, score: round(score, SCORE_DIGITS), weight: weights[aspect] };
  });
}

/**
 * Return the weighted distance of one capability vector from the perfect vector.
 *
 * A perfect vector scores one on each axis, so the distance is the weighted mean of the missing
 * capability. The value is zero for a perfect output and one for an absent output.
 */
export function capabilityDistance(capability: readonly LearningCapabilityEntry[]): number {
  let weightTotal = 0;
  let missing = 0;
  for (const entry of capability) {
    weightTotal += entry.weight;
    missing += entry.weight * (1 - entry.score);
  }
  if (weightTotal === 0) {
    return 1;
  }
  return round(missing / weightTotal, SCORE_DIGITS);
}

/**
 * Return the loss of one stored record under one set of weights.
 *
 * The function rebuilds an evaluation document from the stored per-task aspects, so the reference
 * reading of an older parameters version is comparable with the current reading. A record without
 * per-task aspects keeps its stored loss, because the plugin cannot rescore it.
 */
export function rescoreLoss(record: LossRecord, weights: EvaluatorWeights): number {
  if (record.tasks.length === 0) {
    return record.loss;
  }
  const tasks = record.tasks.map((task) => ({
    task: task.task,
    stage: "self_eval" as const,
    product: "",
    qualityScore: task.score,
    quality: task.aspects as unknown as Readonly<Record<QualityAspectId, number>>,
    criticalEvaluation: "",
    humanHours: 0,
    humanHoursReason: "",
    evidence: [],
  }));
  const document: EvaluationDocument = {
    schemaVersion: record.schemaVersion,
    sessionId: record.sessionId,
    scope: "",
    tasks,
    totals: { humanHours: 0, humanHoursMethod: "" },
    metrics: {
      taskCompletionRate: 0,
      humanInterventionBurden: 0,
      delegationCompletionCostMinutes: 0,
    },
  };
  return computeLoss(document, weights).loss;
}

/** Tell whether a stored record holds the per-task aspects that a rescore needs. */
export function canRescore(record: LossRecord): boolean {
  if (record.tasks.length === 0) {
    return false;
  }
  return record.tasks.every((task) => {
    const values = QUALITY_ASPECT_IDS.map((aspect) => task.aspects[aspect]);
    return values.every((value) => typeof value === "number" && Number.isFinite(value));
  });
}

/**
 * Return the paired loss change against one reference reading.
 *
 * The function pairs each current record with the reference record of the same paper. Only a paper
 * that carries a reading at both versions contributes. A reference record is rescored under the
 * current weights when it holds the per-task aspects.
 */
export function pairedChange(
  current: readonly LossRecord[],
  reference: readonly LossRecord[],
  weights: EvaluatorWeights,
): { pairs: number; rawDelta: number; recalibrated: boolean } {
  const referenceLosses = new Map<string, number>();
  let recalibrated = false;
  for (const record of reference) {
    const key = record.paperKey ?? paperKey(record.sessionId);
    const loss = canRescore(record) ? rescoreLoss(record, weights) : record.loss;
    if (canRescore(record)) {
      recalibrated = true;
    }
    referenceLosses.set(key, loss);
  }
  let pairs = 0;
  let total = 0;
  for (const record of current) {
    const key = record.paperKey ?? paperKey(record.sessionId);
    const referenceLoss = referenceLosses.get(key);
    if (referenceLoss === undefined) {
      continue;
    }
    const currentLoss = canRescore(record) ? rescoreLoss(record, weights) : record.loss;
    total += currentLoss - referenceLoss;
    pairs += 1;
  }
  return {
    pairs,
    rawDelta: pairs === 0 ? 0 : round(total / pairs, SCORE_DIGITS),
    recalibrated,
  };
}

/**
 * Return the shrunk paired change.
 *
 * A change that rests on one or two papers is pulled toward zero. With two prior items, one pair
 * keeps one third of its measured change and three pairs keep three fifths. The rule is the
 * standard shrinkage of a small-sample mean, and it states in one number how much of the change the
 * plugin believes.
 */
export function shrinkDelta(rawDelta: number, pairs: number, priorItems: number): number {
  if (pairs <= 0) {
    return 0;
  }
  const prior = Math.max(0, priorItems);
  if (prior === 0) {
    return rawDelta;
  }
  return round((rawDelta * pairs) / (pairs + prior), SCORE_DIGITS);
}

/**
 * Return the measured noise floor of one loss reading.
 *
 * The function groups the records of one split by paper and parameters version. A group with two
 * readings measures the run-to-run noise of one reading. The pooled standard deviation over every
 * such group is the floor. When no group holds two readings, the function reports the policy floor
 * and says so.
 */
export function noiseFloor(
  history: readonly LossRecord[],
  policy: EvaluationConfig,
): LearningNoiseRecord {
  const groups = new Map<string, number[]>();
  for (const record of history) {
    const key = `${record.paperKey ?? paperKey(record.sessionId)}@${record.configVersion}`;
    const values = groups.get(key) ?? [];
    values.push(record.loss);
    groups.set(key, values);
  }
  let sumSquares = 0;
  let degrees = 0;
  let repeats = 0;
  for (const values of groups.values()) {
    if (values.length < 2) {
      continue;
    }
    const mean = values.reduce((total, value) => total + value, 0) / values.length;
    for (const value of values) {
      sumSquares += (value - mean) ** 2;
    }
    degrees += values.length - 1;
    repeats = Math.max(repeats, values.length);
  }
  if (degrees === 0) {
    return { floor: policy.learningNoiseFloor, source: "policy", repeats: 0 };
  }
  const measured = Math.sqrt(sumSquares / degrees);
  return {
    floor: round(Math.max(measured, 0), SCORE_DIGITS),
    source: "measured",
    repeats,
  };
}

/**
 * Return the standard error of one reading and of one paired change.
 *
 * The standard error of one reading is the floor divided by the square root of the number of
 * papers. The paired change uses two dependent readings of the same paper, so its standard error is
 * the floor times the square root of two over the number of pairs.
 */
export function standardErrors(
  floor: number,
  papers: number,
  pairs: number,
): { standardError: number; standardErrorOfDelta: number } {
  const safePapers = Math.max(1, papers);
  const safePairs = Math.max(1, pairs);
  return {
    standardError: round(floor / Math.sqrt(safePapers), SCORE_DIGITS),
    standardErrorOfDelta: round((floor * Math.SQRT2) / Math.sqrt(safePairs), SCORE_DIGITS),
  };
}

/**
 * Return the verdict of one stability test.
 *
 * A test with fewer pairs than the policy minimum is `provisional`: the plugin reports the change
 * and refuses to call it learning. A quotient inside the quantile is `no-change`. A quotient at or
 * below the negative quantile is a stable improvement, because a smaller loss is better.
 */
export function stabilityVerdict(
  shrunkDelta: number,
  standardErrorOfDelta: number,
  pairs: number,
  policy: EvaluationConfig,
): { verdict: LearningVerdict; quotient: number } {
  if (pairs < policy.learningMinimumPairs || standardErrorOfDelta === 0) {
    return { verdict: "provisional", quotient: 0 };
  }
  const quotient = round(shrunkDelta / standardErrorOfDelta, SCORE_DIGITS);
  const bound = policy.learningConfidenceQuantile;
  if (quotient <= -bound) {
    return { verdict: "stable-improvement", quotient };
  }
  if (quotient >= bound) {
    return { verdict: "stable-regression", quotient };
  }
  return { verdict: "no-change", quotient };
}

/** The inputs of one learning reading. */
export interface LearningInput {
  /** The evaluation document of the current pass. */
  readonly document: EvaluationDocument;
  /** The score weights of the current pass. */
  readonly weights: EvaluatorWeights;
  /** The identity of the paper. */
  readonly paperKey: string;
  /** The parameters version that produced the output. */
  readonly configVersion: number;
  /** The loss of the current pass, as the plugin recorded it. */
  readonly loss: number;
  /** The readings of the same split, including the current reading. */
  readonly history: readonly LossRecord[];
  /** The readings of the reference parameters version. */
  readonly reference: readonly LossRecord[];
  /** The reference parameters version, or -1 when no reference exists. */
  readonly referenceVersion: number;
  /** The evaluation policy of the read-only configuration. */
  readonly policy: EvaluationConfig;
  /** The rubric digest of the current pass. */
  readonly rubricHash: string;
}

/**
 * Build the learning record of one pass.
 *
 * The function never fails on thin data. A pass without a reference reading produces a
 * `provisional` record with a zero paired change, because the plugin must not report a learning
 * effect that it did not measure.
 */
export function buildLearningRecord(input: LearningInput): LearningRecord {
  const capability = capabilityVector(input.document, input.weights);
  const distance = capabilityDistance(capability);
  const referenceLosses = new Map<string, number>();
  for (const record of input.reference) {
    const key = record.paperKey ?? paperKey(record.sessionId);
    referenceLosses.set(key, canRescore(record) ? rescoreLoss(record, input.weights) : record.loss);
  }
  const referenceLoss = referenceLosses.get(input.paperKey);
  const hasPair = referenceLoss !== undefined;
  const pairs = hasPair ? 1 : 0;
  const rawDelta = hasPair ? round(input.loss - referenceLoss, SCORE_DIGITS) : 0;
  const shrunkDelta = shrinkDelta(rawDelta, pairs, input.policy.learningPriorItems);
  const noise = noiseFloor(input.history, input.policy);
  const papers = new Set(input.history.map((record) => record.paperKey ?? record.sessionId)).size;
  const errors = standardErrors(noise.floor, Math.max(1, papers), pairs);
  const test = stabilityVerdict(shrunkDelta, errors.standardErrorOfDelta, pairs, input.policy);
  return {
    schemaVersion: LOSS_RECORD_SCHEMA_VERSION,
    capability,
    capabilityDistance: distance,
    paired: {
      referenceVersion: input.referenceVersion,
      pairs,
      rawDelta,
      shrunkDelta,
      priorItems: input.policy.learningPriorItems,
    },
    noise,
    standardError: errors.standardError,
    standardErrorOfDelta: errors.standardErrorOfDelta,
    confidence: round(1 - 2 * (1 - normalCdf(Math.abs(test.quotient))), 4),
    verdict: test.verdict,
    weightsHash: hashWeights(input.weights),
    rubricHash: input.rubricHash,
    recalibrated: input.reference.some((record) => canRescore(record)),
    rubricLoss: round(input.loss, SCORE_DIGITS),
    samples: { papers: Math.max(1, papers), repeats: noise.repeats },
  };
}

/**
 * Return the digest of one rubric.
 *
 * The digest covers the aspect identifiers, the aspect statements, and the score range. Two
 * readings with one digest were scored by one rubric, so a reader can compare them.
 */
export function hashRubric(statements: Readonly<Record<string, string>>): string {
  const payload = {
    aspects: QUALITY_ASPECT_IDS,
    statements,
    maximumScore: MAX_QUALITY_SCORE,
    tolerance: ASPECT_CONSISTENCY_TOLERANCE,
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

/** Return the digest of one weight set. */
export function hashWeights(weights: EvaluatorWeights): string {
  const payload = QUALITY_ASPECT_IDS.map((aspect) => [aspect, weights[aspect]]);
  return createHash("sha256")
    .update(JSON.stringify({ aspects: payload, weakest: weights.weakest }))
    .digest("hex");
}

/**
 * Format one learning record as the lines of a report.
 *
 * The lines state the capability vector, the paired change, the noise floor, the standard error,
 * and the verdict. They also state the two digests, so a reader can tell whether two reports were
 * scored by one configuration.
 */
export function formatLearningLines(record: LearningRecord): string[] {
  const capability = record.capability
    .map((entry) => `${entry.axis} ${entry.score.toFixed(2)}`)
    .join(", ");
  const verdict = VERDICT_LABELS[record.verdict];
  return [
    `- Capability vector: ${capability}.`,
    `- Capability distance from a perfect output: ${record.capabilityDistance.toFixed(3)}.`,
    `- Paired change against version ${record.paired.referenceVersion} over ` +
      `${record.paired.pairs} paper(s): ${signed(record.paired.rawDelta)}, shrunk to ` +
      `${signed(record.paired.shrunkDelta)} by ${record.paired.priorItems} prior item(s).`,
    `- Noise floor of one reading: ${record.noise.floor.toFixed(3)} ` +
      `(${record.noise.source}, ${record.noise.repeats} repeat(s)).`,
    `- Standard error: ${record.standardError.toFixed(3)} per reading, ` +
      `${record.standardErrorOfDelta.toFixed(3)} per paired change.`,
    `- Verdict: ${verdict}.`,
    `- Weights ${record.weightsHash.slice(0, 12)}, rubric ${record.rubricHash.slice(0, 12)}` +
      `${record.recalibrated ? ", reference rescored under the current weights" : ""}.`,
  ];
}

/** The label of each verdict. */
export const VERDICT_LABELS: Readonly<Record<LearningVerdict, string>> = {
  provisional: "provisional, because the split holds too few pairs",
  "no-change": "no change that the noise floor can separate from zero",
  "stable-improvement": "stable improvement, because the loss falls beyond the noise floor",
  "stable-regression": "stable regression, because the loss rises beyond the noise floor",
};

/** Return the standard normal distribution function of one value. */
function normalCdf(value: number): number {
  return 0.5 * (1 + erf(value / Math.SQRT2));
}

/** Return the error function of one value, to about seven digits. */
function erf(value: number): number {
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value);
  const t = 1 / (1 + 0.3275911 * x);
  const polynomial =
    0.254829592 * t -
    0.284496736 * t ** 2 +
    1.421413741 * t ** 3 -
    1.453152027 * t ** 4 +
    1.061405429 * t ** 5;
  return sign * (1 - polynomial * Math.exp(-x * x));
}

/** Format a signed change with three digits. */
function signed(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(3)}`;
}

/** Round one value to a number of digits. */
function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Return the reference readings of one parameters version.
 *
 * The reference is the highest version below the named version that holds a reading of the same
 * split. A session therefore compares against the version that it started from, and not against
 * the version that the plugin applied after it.
 */
export function referenceReadings(
  history: readonly LossRecord[],
  configVersion: number,
): { version: number; records: LossRecord[] } {
  const earlier = history.filter((record) => record.configVersion < configVersion);
  if (earlier.length === 0) {
    return { version: -1, records: [] };
  }
  const version = Math.max(...earlier.map((record) => record.configVersion));
  return { version, records: earlier.filter((record) => record.configVersion === version) };
}

/**
 * Read the learning record of one evaluation directory.
 *
 * The function reads `loss.json` and returns its learning record. An older record carries no
 * learning record, so the function reports `undefined` instead of a synthetic value.
 */
export async function readLearningRecord(
  evaluationDirectory: string,
): Promise<LearningRecord | undefined> {
  const record = await readLossRecord(evaluationDirectory);
  return record?.learning;
}
