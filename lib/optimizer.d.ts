import type { EvaluatorWeights } from "./weights.js";
import type { CheckpointRecord, LossTaskRecord, FeedbackRecord, LossRecord, Split, TestReport, TestVerdict, ValidationDecision, ValidationReport } from "./types.js";
/** The result of one loss computation. */
export interface LossComputation {
    /** The mean task loss. Zero is perfect and one is the worst result. */
    readonly loss: number;
    /** The number of the five tasks that carry a score. */
    readonly scoredTasks: number;
    /** The task numbers that carry no score. One unsupported task adds one loss. */
    readonly unsupportedTasks: readonly number[];
    /** The per-task loss and per-task aspect scores, ordered by task number. */
    readonly tasks: readonly LossTaskRecord[];
    /** The mean score of each aspect over the scored tasks, from zero to five. */
    readonly aspectMeans: Readonly<Record<string, number>>;
    /** The difference between the worst task loss and the best task loss. */
    readonly spread: number;
}
/**
 * Compute the scalar loss of one evaluation record.
 *
 * Each task record carries five aspect scores: completion, correctness, depth,
 * presentation, and reproducibility. The score of a task uses the weights of the active
 * Evaluator configuration, so one weak aspect lowers the score of the whole task and the
 * loss stays distinguishable between two close runs. A task contributes `1 - score / 5`.
 * A task without five valid aspect scores contributes the maximum loss of 1.0. The loss
 * is the mean of the five contributions, so it stays between 0 and 1.
 *
 * @param document The parsed `evals.json`.
 * @param weights The score weights of the active parameters version.
 * @returns The loss, the number of scored tasks, and the tasks without a score.
 */
export declare function computeLoss(document: unknown, weights?: EvaluatorWeights): LossComputation;
/**
 * Reduce the five aspect scores of one task to one score from 0 to 5.
 *
 * @param value The raw `quality` field of one task record.
 * @param weights The score weights of the active parameters version.
 * @returns The weighted score, or undefined when the field is incomplete.
 */
export declare function taskScore(value: unknown, weights?: EvaluatorWeights): number | undefined;
/** Return the mean of the values that are numbers. */
export declare function meanLoss(values: readonly (number | null)[]): number | null;
/** Return the loss file of one evaluation directory. */
export declare function lossPath(directory: string): string;
/**
 * Read the loss record of one evaluation directory.
 *
 * A record of an older release holds the scalar loss only. The reader fills the absent
 * parts, so every reader sees one shape and one record never stops a pass.
 *
 * @param directory - the evaluation directory of one session.
 * @returns the loss record, or undefined when the directory holds none.
 */
export declare function readLossRecord(directory: string): Promise<LossRecord | undefined>;
/** Write the loss record of one evaluation directory. */
export declare function writeLossRecord(directory: string, record: LossRecord): Promise<void>;
/** Return the feedback file of one evaluation directory. */
export declare function feedbackPath(directory: string): string;
/** Read the human feedback records of one evaluation directory, oldest first. */
export declare function readFeedbackRecords(directory: string): Promise<FeedbackRecord[]>;
/** Append one human feedback record and return the stored record. */
export declare function appendFeedback(directory: string, sessionId: string, text: string): Promise<FeedbackRecord>;
/** Read every loss record of one split, oldest first. */
export declare function readSplitLosses(appData: string, split: Split): Promise<LossRecord[]>;
/** Return the mean loss of every record from a lower parameters version. */
export declare function lossBeforeVersion(records: readonly LossRecord[], configVersion: number): number | null;
/** Return the mean loss of the lowest recorded parameters version. */
export declare function baselineLoss(records: readonly LossRecord[]): number | null;
/** Return the checkpoint file of one parameters version. */
export declare function checkpointPath(appData: string, version: number): string;
/** Read the checkpoint of one parameters version. */
export declare function readCheckpoint(appData: string, version: number): Promise<CheckpointRecord | undefined>;
/** Read every checkpoint, lowest version first. */
export declare function listCheckpoints(appData: string): Promise<CheckpointRecord[]>;
/** Write the checkpoint of one parameters version. */
export declare function writeCheckpoint(appData: string, record: CheckpointRecord): Promise<void>;
/** Write the checkpoint of the seed version when it is absent. */
export declare function ensureSeedCheckpoint(appData: string): Promise<void>;
/** Record the parameters version that a backward pass wrote. */
export declare function writeGradientCheckpoint(appData: string, version: number, parent: number, sessionId: string, trainingLoss: number | null): Promise<void>;
/** Store the mean validation loss of one parameters version. */
export declare function recordValidationLoss(appData: string, version: number, loss: number): Promise<void>;
/**
 * Copy one parameters version to the next version number.
 *
 * The copy keeps the history. The plugin never deletes a version, so a later
 * pass can still compare the two.
 */
export declare function rollbackParameters(appData: string, targetVersion: number, sessionId: string): Promise<number>;
/** Return the checkpoint with the lowest validation loss. Prefer the newest tie. */
export declare function bestCheckpoint(checkpoints: readonly CheckpointRecord[]): CheckpointRecord | undefined;
/** One scored validation pass, in chronological order. */
export interface ValidationPoint {
    /** The mean loss of the pass. */
    readonly loss: number;
    /** The decision of the pass. The current pass has no decision yet. */
    readonly decision: ValidationDecision | null;
}
/** The rollback verdict of one validation series. */
export interface ValidationVerdict {
    readonly decision: ValidationDecision;
    /** The number of consecutive validation passes that scored worse. */
    readonly worseStreak: number;
    /** The streak threshold that the verdict compared against. */
    readonly streakLimit: number;
}
/**
 * Count the validation passes that scored worse in one unbroken run.
 *
 * A pass scores worse when its loss exceeds the loss of the pass before it by
 * more than the tolerance. A rollback ends the run, because the parameters
 * return to an earlier version.
 */
export declare function worseValidationStreak(points: readonly ValidationPoint[], tolerance?: number): number;
/**
 * Decide whether a validation pass keeps or rolls back the parameters.
 *
 * The parameters roll back when the loss grows worse for `streakLimit`
 * consecutive passes. The first scored pass sets the baseline. A series that is
 * shorter than two passes is also a baseline, because no pass exists to compare
 * against.
 */
export declare function decideValidationByStreak(points: readonly ValidationPoint[], streakLimit?: number, tolerance?: number): ValidationVerdict;
/** Decide whether a test pass improved on the earlier versions. */
export declare function decideTestVerdict(runLoss: number | null, previousLoss: number | null, tolerance?: number): TestVerdict;
/** Read the validation decisions of one app data directory. */
export declare function readValidationReports(appData: string): Promise<ValidationReport[]>;
/** Read the test reports of one app data directory. */
export declare function readTestReports(appData: string): Promise<TestReport[]>;
/** Append one validation decision to the split history. */
export declare function appendValidationReport(appData: string, report: ValidationReport): Promise<void>;
/** Append one test report to the split history. */
export declare function appendTestReport(appData: string, report: TestReport): Promise<void>;
/**
 * Replace the validation report of the same session or append a new report.
 *
 * A resumed pass rewrites the report that it produced before the stop, so one pass
 * counts once in the worse streak.
 */
export declare function replaceValidationReport(appData: string, report: ValidationReport): Promise<void>;
/**
 * Replace the test report of the same session or append a new report.
 *
 * A resumed pass rewrites the report that it produced before the stop, so one pass
 * counts once in the test history.
 */
export declare function replaceTestReport(appData: string, report: TestReport): Promise<void>;
/** Return a rounded number. */
export declare function round(value: number, digits?: number): number;
