import type { PaperLoopLayout } from "./paths.js";
import type { SubagentName } from "./types.js";
/** The schema version of the evaluation records. */
export declare const EVALUATION_SCHEMA_VERSION = 1;
/** The forward stages that the evaluator scores. */
export declare const SCORED_STAGES: readonly ["runtime_setup", "reproduction_code", "reproduction_report", "innovation_code", "innovation_report"];
/** One forward stage that the evaluator scores. */
export type ScoredStage = (typeof SCORED_STAGES)[number];
/** The fixed score for each verdict. */
export declare const VERDICT_SCORES: {
    readonly supported: 5;
    readonly contradicted: 1;
    readonly insufficient: null;
};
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
export declare function scoreForVerdict(verdict: EvaluationVerdict): EvaluationScore;
/** Return true when the value is a known verdict. */
export declare function isEvaluationVerdict(value: unknown): value is EvaluationVerdict;
/** Return true when the value is a scored forward stage. */
export declare function isScoredStage(value: unknown): value is ScoredStage;
/** Check one rubric document.
 *
 * @param value The parsed JSON value.
 * @returns The checked rubric and the problems. The rubric is absent on failure.
 */
export declare function validateRubricDocument(value: unknown): RubricValidation;
/** Check that a new rubric keeps every earlier entry and only appends new entries.
 *
 * @param previous The newest applied rubric, or undefined for the first session.
 * @param next The rubric that the evaluator wrote.
 */
export declare function mergeRubric(previous: RubricDocument | undefined, next: RubricDocument): RubricValidation;
/** Compute the token cost efficiency from scored pairs and recorded attempts.
 *
 * A completed pair has a score of 3 or more. Each stage and attempt pair counts
 * once. The value is the number of completed pairs per one million billed tokens.
 *
 * @param pairs The scored pairs.
 * @param attempts The recorded attempts, with or without token usage.
 */
export declare function computeTokenCostEfficiency(pairs: readonly EvaluationPair[], attempts: readonly EvaluationAttempt[]): TokenCostEfficiency;
/** Check one evaluation document against the rubric, the attempts, and the files.
 *
 * @param value The parsed JSON value.
 * @param options The session, rubric, attempts, and evidence resolver.
 */
export declare function validateEvaluationDocument(value: unknown, options: EvaluationValidationOptions): Promise<EvaluationValidation>;
/** Read the attempts of the five scored stages from the session history. */
export declare function readAttempts(layout: PaperLoopLayout): Promise<{
    attempts: readonly EvaluationAttempt[];
    problems: readonly string[];
}>;
/** Find the newest applied rubric under `evals/applied`. */
export declare function findPriorRubric(layout: PaperLoopLayout): Promise<RubricDocument | undefined>;
/** Resolve one evidence reference to an existing file inside the workspace or app data. */
export declare function resolveEvidenceFile(reference: string, layout: PaperLoopLayout): Promise<string | undefined>;
/** Check the three evaluation files in one stage attempt.
 *
 * The runner already checked that each file exists. This function checks the
 * content of `evals.json` and `rubrics.json` and the parity of `evals.md`.
 *
 * @param layout The session layout.
 * @returns A list of problems. An empty list means the records agree.
 */
export declare function validateSelfEvaluation(layout: PaperLoopLayout): Promise<string[]>;
