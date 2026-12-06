/** Read task-scoped numeric declarations for the evaluation gate and the measured parity. */
import type { EvaluationDocument } from "./evaluation.js";
/** Read task-scoped numeric score parity for the level-3 measurement.
 * @param markdown The readable evaluation record.
 * @param task The expected task identifier.
 * @param expected The JSON qualityScore value.
 * @returns True when every score declaration for this task agrees with the expected value.
 */
export declare function markdownTaskScoreMatches(markdown: string, task: number, expected: number): boolean;
/** Validate readable scores and hours using the same numeric interpretation as the level-3 measurement.
 * @param document The checked JSON evaluation document.
 * @param markdown The readable evaluation record.
 * @returns One problem per absent, ambiguous, or conflicting declaration.
 */
export declare function validateEvaluationMarkdown(document: EvaluationDocument, markdown: string): string[];
