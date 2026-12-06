import type { QualityAspectId } from "./evaluation.js";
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
export declare const DEFAULT_EVALUATOR_WEIGHTS: EvaluatorWeights;
/** The accepted distance of the aspect weight sum from one. */
export declare const WEIGHT_SUM_TOLERANCE = 0.001;
/** The largest accepted weight of the weakest aspect. */
export declare const MAX_WEAKEST_WEIGHT = 0.5;
/** The largest accepted change of one weight in one parameters version. */
export declare const DEFAULT_MAX_WEIGHT_STEP = 0.05;
/**
 * Normalize the weights of one Evaluator configuration.
 *
 * A missing or invalid weight falls back to the packaged default. The aspect weights
 * are rescaled to a sum of one, so a hand-edited file cannot push the score above five.
 */
export declare function normalizeEvaluatorWeights(value: unknown, fallback?: EvaluatorWeights): EvaluatorWeights;
/** Validate the weights of one Evaluator configuration and return one message per problem. */
export declare function validateEvaluatorWeights(value: unknown): string[];
/** Return the weight of the weighted aspect mean. */
export declare function aspectMeanWeight(weights: EvaluatorWeights): number;
/**
 * Score one task from its five aspect scores.
 *
 * The score is `(1 - weakest) * sum(weight * aspect) + weakest * min(aspect)`.
 *
 * @param aspects The five aspect scores, in the order of `QUALITY_ASPECT_IDS`.
 * @param weights The weights of the active parameters version.
 * @returns The score from 0 to 5.
 */
export declare function scoreTaskAspects(aspects: readonly number[], weights?: EvaluatorWeights): number;
/**
 * Name each weight that one parameters version changes by more than the step.
 *
 * @param previous The weights of the earlier parameters version.
 * @param next The weights of the new parameters version.
 * @param maxStep The largest accepted change of one weight.
 * @returns One message per weight that exceeds the step, and none when every weight passes.
 */
export declare function weightStepProblems(previous: EvaluatorWeights, next: EvaluatorWeights, maxStep: number): string[];
/** Render the weights as one sentence for a prompt or a help page. */
export declare function formatWeights(weights: EvaluatorWeights): string;
