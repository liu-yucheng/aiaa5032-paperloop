import type { PaperLoopLayout } from "./paths.js";
import type { StageId } from "./types.js";
/** The schema version of the evaluation records. */
export declare const EVALUATION_SCHEMA_VERSION = 3;
/** The highest quality score of one task and of one aspect. */
export declare const MAX_QUALITY_SCORE = 5;
/**
 * The aspects that score the quality of one task deliverable.
 *
 * The plugin reduces these aspects to the loss, so an evaluator cannot hide a weak
 * aspect behind a strong mean.
 */
export declare const QUALITY_ASPECT_IDS: readonly ["completion", "correctness", "depth", "presentation", "reproducibility"];
/** The identifier of one quality aspect. */
export type QualityAspectId = (typeof QUALITY_ASPECT_IDS)[number];
/** One sentence that states what an aspect measures. */
export declare const QUALITY_ASPECT_STATEMENTS: Readonly<Record<QualityAspectId, string>>;
/** A tolerated difference between the overall score and the aspect mean. */
export declare const ASPECT_CONSISTENCY_TOLERANCE = 1;
/** The aspect scores of one task deliverable. */
export type TaskQuality = Readonly<Record<QualityAspectId, number>>;
/** One file reference that supports a task score. */
export interface EvaluationEvidence {
    readonly file: string;
    readonly line?: number;
    readonly pointer?: string;
}
/** The evaluation of one task of the course project. */
export interface TaskEvaluation {
    readonly task: number;
    readonly stage: StageId;
    readonly product: string;
    /** The overall score from 0 to 5. It agrees with the aspect mean. */
    readonly qualityScore: number;
    /** The five aspect scores from 0 to 5. The loss uses these values. */
    readonly quality: TaskQuality;
    readonly criticalEvaluation: string;
    readonly humanHours: number;
    readonly humanHoursReason: string;
    readonly evidence: readonly EvaluationEvidence[];
}
/** The human-hour totals of one session. */
export interface EvaluationTotals {
    readonly humanHours: number;
    readonly humanHoursMethod: string;
}
/** The metrics that the evaluator reports from the session state. */
export interface EvaluationMetrics {
    readonly taskCompletionRate: number;
    readonly humanInterventionBurden: number;
    readonly delegationCompletionCostMinutes: number;
}
/** The evaluation document in `evals.json`. */
export interface EvaluationDocument {
    readonly schemaVersion: number;
    readonly sessionId: string;
    readonly scope: string;
    readonly tasks: readonly TaskEvaluation[];
    readonly totals: EvaluationTotals;
    readonly metrics: EvaluationMetrics;
}
/** The result of checking one evaluation document. */
export interface EvaluationValidation {
    readonly problems: readonly string[];
    readonly document?: EvaluationDocument;
}
/** One task of the course project that the evaluator scores. */
export declare function taskNumbers(): readonly number[];
/**
 * Check one evaluation document.
 *
 * @param value The parsed `evals.json` content.
 * @param options The expected session identifier and an evidence resolver.
 * @returns The checked document, or the problems that prevent the check.
 */
export declare function validateEvaluationDocument(value: unknown, options: {
    readonly sessionId: string;
    readonly evidenceExists: (file: string) => boolean | Promise<boolean>;
}): Promise<EvaluationValidation>;
/** Return the mean of the five aspect scores of one task. */
export declare function meanAspectScore(quality: TaskQuality): number;
/** Resolve one evidence reference to an existing file inside the workspace or app data. */
export declare function resolveEvidenceFile(reference: string, layout: PaperLoopLayout): Promise<string | undefined>;
/** Check the evaluation files of one stage attempt.
 *
 * The runner already checked that each file exists. This function checks the
 * content of `evals.json` and the parity of `evals.md`.
 *
 * @param layout The session layout.
 * @returns A list of problems. An empty list means the records agree.
 */
export declare function validateSelfEvaluation(layout: PaperLoopLayout): Promise<string[]>;
