import type { EvaluationDocument } from "./evaluation.js";
import type { EvaluationConfig, LearningCapabilityEntry, LearningNoiseRecord, LearningRecord, LearningVerdict, LossRecord } from "./types.js";
import type { EvaluatorWeights } from "./weights.js";
/**
 * Return the identity of one paper.
 *
 * The key is the file name of the paper, lowercased and with each run of white space collapsed to
 * one space. Two sessions that read the same paper produce the same key, so the plugin can pair
 * their readings.
 */
export declare function paperKey(paperFileName: string): string;
/**
 * Return the capability vector of one evaluation document.
 *
 * Each entry is the mean aspect score over the scored tasks, divided by five. The weight of the
 * entry is the aspect weight of the current Evaluator configuration. The vector therefore answers
 * "which capability is weak" and not only "how good is the output".
 */
export declare function capabilityVector(document: EvaluationDocument, weights: EvaluatorWeights): LearningCapabilityEntry[];
/**
 * Return the weighted distance of one capability vector from the perfect vector.
 *
 * A perfect vector scores one on each axis, so the distance is the weighted mean of the missing
 * capability. The value is zero for a perfect output and one for an absent output.
 */
export declare function capabilityDistance(capability: readonly LearningCapabilityEntry[]): number;
/**
 * Return the loss of one stored record under one set of weights.
 *
 * The function rebuilds an evaluation document from the stored per-task aspects, so the reference
 * reading of an older parameters version is comparable with the current reading. A record without
 * per-task aspects keeps its stored loss, because the plugin cannot rescore it.
 */
export declare function rescoreLoss(record: LossRecord, weights: EvaluatorWeights): number;
/** Tell whether a stored record holds the per-task aspects that a rescore needs. */
export declare function canRescore(record: LossRecord): boolean;
/**
 * Return the paired loss change against one reference reading.
 *
 * The function pairs each current record with the reference record of the same paper. Only a paper
 * that carries a reading at both versions contributes. A reference record is rescored under the
 * current weights when it holds the per-task aspects.
 */
export declare function pairedChange(current: readonly LossRecord[], reference: readonly LossRecord[], weights: EvaluatorWeights): {
    pairs: number;
    rawDelta: number;
    recalibrated: boolean;
};
/**
 * Return the shrunk paired change.
 *
 * A change that rests on one or two papers is pulled toward zero. With two prior items, one pair
 * keeps one third of its measured change and three pairs keep three fifths. The rule is the
 * standard shrinkage of a small-sample mean, and it states in one number how much of the change the
 * plugin believes.
 */
export declare function shrinkDelta(rawDelta: number, pairs: number, priorItems: number): number;
/**
 * Return the measured noise floor of one loss reading.
 *
 * The function groups the records of one split by paper and parameters version. A group with two
 * readings measures the run-to-run noise of one reading. The pooled standard deviation over every
 * such group is the floor. When no group holds two readings, the function reports the policy floor
 * and says so.
 */
export declare function noiseFloor(history: readonly LossRecord[], policy: EvaluationConfig): LearningNoiseRecord;
/**
 * Return the standard error of one reading and of one paired change.
 *
 * The standard error of one reading is the floor divided by the square root of the number of
 * papers. The paired change uses two dependent readings of the same paper, so its standard error is
 * the floor times the square root of two over the number of pairs.
 */
export declare function standardErrors(floor: number, papers: number, pairs: number): {
    standardError: number;
    standardErrorOfDelta: number;
};
/**
 * Return the verdict of one stability test.
 *
 * A test with fewer pairs than the policy minimum is `provisional`: the plugin reports the change
 * and refuses to call it learning. A quotient inside the quantile is `no-change`. A quotient at or
 * below the negative quantile is a stable improvement, because a smaller loss is better.
 */
export declare function stabilityVerdict(shrunkDelta: number, standardErrorOfDelta: number, pairs: number, policy: EvaluationConfig): {
    verdict: LearningVerdict;
    quotient: number;
};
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
export declare function buildLearningRecord(input: LearningInput): LearningRecord;
/**
 * Return the digest of one rubric.
 *
 * The digest covers the aspect identifiers, the aspect statements, and the score range. Two
 * readings with one digest were scored by one rubric, so a reader can compare them.
 */
export declare function hashRubric(statements: Readonly<Record<string, string>>): string;
/** Return the digest of one weight set. */
export declare function hashWeights(weights: EvaluatorWeights): string;
/**
 * Format one learning record as the lines of a report.
 *
 * The lines state the capability vector, the paired change, the noise floor, the standard error,
 * and the verdict. They also state the two digests, so a reader can tell whether two reports were
 * scored by one configuration.
 */
export declare function formatLearningLines(record: LearningRecord): string[];
/** The label of each verdict. */
export declare const VERDICT_LABELS: Readonly<Record<LearningVerdict, string>>;
/**
 * Return the reference readings of one parameters version.
 *
 * The reference is the highest version below the named version that holds a reading of the same
 * split. A session therefore compares against the version that it started from, and not against
 * the version that the plugin applied after it.
 */
export declare function referenceReadings(history: readonly LossRecord[], configVersion: number): {
    version: number;
    records: LossRecord[];
};
/**
 * Read the learning record of one evaluation directory.
 *
 * The function reads `loss.json` and returns its learning record. An older record carries no
 * learning record, so the function reports `undefined` instead of a synthetic value.
 */
export declare function readLearningRecord(evaluationDirectory: string): Promise<LearningRecord | undefined>;
