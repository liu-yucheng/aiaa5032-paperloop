// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The score weights of the Evaluator.
 *
 * The weights live in `configs_rw/v<N>/evaluator/config.json`, so the Evolver can
 * adjust them. The maximum change of one weight in one parameters version lives in
 * `configs_ro/v<N>/rsi.json` as `evaluation.maxWeightStep`, so the step stays inside a
 * range that a human sets.
 */

import { QUALITY_ASPECT_IDS } from "./evaluation.js";
import type { QualityAspectId } from "./evaluation.js";
import { isRecord } from "./errors.js";

/**
 * The weight of each aspect, and the weight of the weakest aspect.
 *
 * The record is flat, so `config.json` holds one number for each aspect and one number
 * for `weakest`. The five aspect weights sum to one.
 */
export interface EvaluatorWeights extends Readonly<Record<QualityAspectId, number>> {
  /** The weight of the weakest aspect in the score of one task. */
  readonly weakest: number;
}

/** The weights that the packaged configuration starts from. */
export const DEFAULT_EVALUATOR_WEIGHTS: EvaluatorWeights = {
  completion: 0.2,
  correctness: 0.2,
  depth: 0.2,
  presentation: 0.2,
  reproducibility: 0.2,
  weakest: 0.4,
};

/** The accepted distance of the aspect weight sum from one. */
export const WEIGHT_SUM_TOLERANCE = 0.001;

/** The largest accepted weight of the weakest aspect. */
export const MAX_WEAKEST_WEIGHT = 0.5;

/** The largest accepted change of one weight in one parameters version. */
export const DEFAULT_MAX_WEIGHT_STEP = 0.05;

/** Round a weight to three decimal places. */
function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/** Read one weight that stays inside the accepted range. */
function readWeight(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    return fallback;
  }
  return round4(value);
}

/**
 * Normalize the weights of one Evaluator configuration.
 *
 * A missing or invalid weight falls back to the packaged default. The aspect weights
 * are rescaled to a sum of one, so a hand-edited file cannot push the score above five.
 */
export function normalizeEvaluatorWeights(
  value: unknown,
  fallback: EvaluatorWeights = DEFAULT_EVALUATOR_WEIGHTS,
): EvaluatorWeights {
  if (!isRecord(value)) {
    return fallback;
  }
  const raw: Record<QualityAspectId, number> = {} as Record<QualityAspectId, number>;
  let total = 0;
  for (const aspect of QUALITY_ASPECT_IDS) {
    const weight = readWeight(value[aspect], fallback[aspect]);
    raw[aspect] = weight;
    total += weight;
  }
  const aspects: Record<QualityAspectId, number> = {} as Record<QualityAspectId, number>;
  for (const aspect of QUALITY_ASPECT_IDS) {
    aspects[aspect] = total > 0 ? round4(raw[aspect] / total) : round4(fallback[aspect]);
  }
  const weakest = readWeight(value["weakest"], fallback.weakest);
  return {
    ...aspects,
    weakest: round4(Math.min(MAX_WEAKEST_WEIGHT, Math.max(0, weakest))),
  };
}

/** Validate the weights of one Evaluator configuration and return one message per problem. */
export function validateEvaluatorWeights(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) {
    return ["weights must be an object with one number for each quality aspect."];
  }
  let total = 0;
  let complete = true;
  for (const aspect of QUALITY_ASPECT_IDS) {
    const weight = value[aspect];
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight < 0 || weight > 1) {
      problems.push(`weights.${aspect} must be a number from 0 to 1.`);
      complete = false;
      continue;
    }
    total += weight;
  }
  if (complete && Math.abs(total - 1) > WEIGHT_SUM_TOLERANCE) {
    problems.push(
      `weights must sum to 1, but the five aspect weights sum to ${round4(total)}.`,
    );
  }
  const weakest = value["weakest"];
  if (
    typeof weakest !== "number" ||
    !Number.isFinite(weakest) ||
    weakest < 0 ||
    weakest > MAX_WEAKEST_WEIGHT
  ) {
    problems.push(`weights.weakest must be a number from 0 to ${MAX_WEAKEST_WEIGHT}.`);
  }
  return problems;
}

/** Return the weight of the weighted aspect mean. */
export function aspectMeanWeight(weights: EvaluatorWeights): number {
  return round4(1 - weights.weakest);
}

/**
 * Score one task from its five aspect scores.
 *
 * The score is `(1 - weakest) * sum(weight * aspect) + weakest * min(aspect)`.
 *
 * @param aspects The five aspect scores, in the order of `QUALITY_ASPECT_IDS`.
 * @param weights The weights of the active parameters version.
 * @returns The score from 0 to 5.
 */
export function scoreTaskAspects(
  aspects: readonly number[],
  weights: EvaluatorWeights = DEFAULT_EVALUATOR_WEIGHTS,
): number {
  let weighted = 0;
  for (const [index, aspect] of QUALITY_ASPECT_IDS.entries()) {
    weighted += (weights[aspect] ?? 0) * (aspects[index] ?? 0);
  }
  const floor = Math.min(...aspects);
  return round4(aspectMeanWeight(weights) * weighted + weights.weakest * floor);
}

/**
 * Name each weight that one parameters version changes by more than the step.
 *
 * @param previous The weights of the earlier parameters version.
 * @param next The weights of the new parameters version.
 * @param maxStep The largest accepted change of one weight.
 * @returns One message per weight that exceeds the step, and none when every weight passes.
 */
export function weightStepProblems(
  previous: EvaluatorWeights,
  next: EvaluatorWeights,
  maxStep: number,
): string[] {
  const problems: string[] = [];
  const entries: [string, number, number][] = QUALITY_ASPECT_IDS.map((aspect) => [
    aspect,
    previous[aspect],
    next[aspect],
  ]);
  entries.push(["weakest", previous.weakest, next.weakest]);
  for (const [label, before, after] of entries) {
    const change = Math.abs(after - before);
    if (change > maxStep + 1e-9) {
      problems.push(
        `weights.${label} changes by ${round4(change)}, which exceeds the maximum weight ` +
          `step of ${round4(maxStep)}.`,
      );
    }
  }
  return problems;
}

/** Render the weights as one sentence for a prompt or a help page. */
export function formatWeights(weights: EvaluatorWeights): string {
  const parts = QUALITY_ASPECT_IDS.map((aspect) => `${aspect} ${round4(weights[aspect])}`);
  return `${parts.join(", ")}, weakest ${round4(weights.weakest)}`;
}
