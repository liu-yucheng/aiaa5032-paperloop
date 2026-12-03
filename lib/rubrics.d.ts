import type { PaperLoopLayout } from "./paths.js";
import type { StageId } from "./types.js";
/** The only rubric schema version that the plugin reads. */
export declare const RUBRIC_SCHEMA_VERSION = 1;
/** The sub-directory of the paper workspace that holds the referenced rubric. */
export declare const RUBRIC_DIRECTORY_NAME = "rubrics";
/**
 * The benchmark category whose criteria need a judgement about the paper result.
 *
 * A criterion of this category asks whether the reproduced result is correct. The agentic system
 * cannot verify that answer, because only the foundation model can read the paper and compare the
 * numbers. The plugin records the exclusion and never hands the criterion to a subagent.
 */
export declare const MODEL_ONLY_BENCHMARK_CATEGORY = "Result Analysis";
/** One criterion of one task, with the decision about who may judge it. */
export interface RubricCriterion {
    readonly identifier: string;
    readonly text: string;
    readonly origin: string;
    /** True when the agentic system can decide the criterion from its own files. */
    readonly checkable: boolean;
}
/** One task of the rubric, with the criteria that the agentic system may judge. */
export interface RubricTask {
    readonly task: number;
    readonly stage: string;
    readonly title: string;
    readonly product: string;
    /** The artifacts that the task expects the paper workspace to hold. */
    readonly evidence: readonly string[];
    readonly criteria: readonly RubricCriterion[];
}
/** A canonical rubric that the caller referenced for one paper. */
export interface ReferencedRubric {
    readonly paperId: string;
    readonly paperTitle: string;
    readonly paperFileName: string;
    /** The path of the rubric copy, relative to the paper workspace. */
    readonly relativePath: string;
    readonly tasks: readonly RubricTask[];
    /** The number of criteria that the plugin excluded from every subagent. */
    readonly excludedCriterionCount: number;
    /** The benchmark categories that the exclusion covers. */
    readonly excludedCategories: readonly string[];
}
/**
 * Read a canonical rubric from a file.
 *
 * The function accepts schema version 1 only. A criterion that needs a judgement about the paper
 * result is counted, reported, and dropped, so no subagent ever reads it.
 *
 * @param file The absolute path of the rubric file.
 * @param relativePath The path that the prompt shows. The default is the file name.
 * @returns The referenced rubric, with the checkable criteria of each task.
 */
export declare function readReferencedRubric(file: string, relativePath?: string): Promise<ReferencedRubric>;
/**
 * Copy a rubric into the paper workspace and read the copy.
 *
 * The copy is the reference that a subagent may read, so a later change to the caller file cannot
 * change the record of a finished pass.
 *
 * @param layout The layout of the session.
 * @param source The absolute path of the rubric file that the caller named.
 * @returns The referenced rubric, read from the copy.
 */
export declare function placeReferencedRubric(layout: PaperLoopLayout, source: string): Promise<ReferencedRubric>;
/** The rule that keeps the rubric a reference and never an authority. */
export declare const RUBRIC_POLICY_RULES: string;
/**
 * Build the rubric section of one stage prompt.
 *
 * A stage receives the criteria of its own task. The two evaluation stages receive every remaining
 * criterion, because they report the maturity of the whole pass.
 *
 * @param rubric The referenced rubric.
 * @param stage The stage that the prompt addresses.
 * @returns The prompt lines, or an empty list when the stage has no criterion.
 */
export declare function rubricStageLines(rubric: ReferencedRubric, stage: StageId): string[];
