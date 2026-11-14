import type { ScoredStage } from "./evaluation.js";
import type { CheckpointRecord, FeedbackRecord, LossRecord, Split, TestReport, TestVerdict, ValidationDecision, ValidationReport } from "./types.js";
/** The result of one loss computation. */
export interface LossComputation {
    /** The mean stage loss. Zero is perfect and one is the worst result. */
    readonly loss: number;
    readonly scoredStages: number;
    readonly unsupportedStages: readonly ScoredStage[];
}
/**
 * Compute the scalar loss of one evaluation record.
 *
 * Each of the five scored stages contributes `1 - score / 5`. A stage without a
 * numeric score contributes the maximum loss of 1.0. The loss is the mean of the
 * five contributions, so it stays between 0 and 1.
 */
export declare function computeLoss(document: unknown): LossComputation;
/** Return the mean of the values that are numbers. */
export declare function meanLoss(values: readonly (number | null)[]): number | null;
/** Return the loss file of one evaluation directory. */
export declare function lossPath(directory: string): string;
/** Read the loss record of one evaluation directory. */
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
/** Decide whether a validation pass keeps or rolls back the parameters. */
export declare function decideValidation(runLoss: number | null, bestLoss: number | null, tolerance?: number): ValidationDecision;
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
/** Return a rounded number. */
export declare function round(value: number, digits?: number): number;
