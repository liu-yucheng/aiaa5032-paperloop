import type { PaperLoopLayout } from "./paths.js";
import type { LossDefinitionDocument, PromptStatement, SamplingLimits, SamplingParameters, ShortRunLossSchedule, SubagentConstitution, SubagentName } from "./types.js";
/**
 * The statements that every subagent carries.
 *
 * Statement 1 to 3 protect the measurement. Statement 4 states the append rule. Statement 5
 * states the precedence of a later statement. The plugin renders every statement into the stage
 * prompt, so a subagent reads the rule in the pass in which it acts.
 */
export declare const CONSTITUTION_STATEMENTS: readonly PromptStatement[];
/** The level-3 aspect identifiers of each subagent, in report order. */
export declare const LEVEL_THREE_ASPECT_IDS: Readonly<Record<SubagentName, readonly string[]>>;
/**
 * Build the read-only schedule of the short-run loss of one subagent.
 *
 * The schedule states how much of a subagent loss comes from the prompt volume and the
 * read-write configuration adjustments, which both grow in the first few shots, and how much
 * comes from the artifact aspects, which grow over the whole life of the agentic system.
 *
 * @returns The schedule of the default subagent.
 */
export declare function defaultShortRunLossSchedule(): ShortRunLossSchedule;
/**
 * Normalize the short-run loss schedule of one constitution.
 *
 * A schedule that a constitution omits falls back to the default, so an older read-only tree
 * still produces a reading.
 *
 * @param value The raw value.
 * @returns The schedule.
 */
export declare function normalizeShortRunLossSchedule(value: unknown): ShortRunLossSchedule;
/**
 * Build the default constitution of one subagent.
 *
 * @param name The subagent name.
 * @param title The title of the subagent.
 * @returns The constitution of the subagent.
 */
export declare function defaultConstitution(name: SubagentName, title: string): SubagentConstitution;
/**
 * Build the default loss definition document.
 *
 * @returns The definitions of the level-1 weights and the level-3 aspects.
 */
export declare function defaultLossDefinitions(): LossDefinitionDocument;
/** The path of one constitution file. */
export declare function constitutionPath(layout: PaperLoopLayout, version: number, name: SubagentName): string;
/** The path of the loss definition file. */
export declare function lossDefinitionPath(layout: PaperLoopLayout, version: number): string;
/**
 * Read the largest parameters version of the read-only tree.
 *
 * @param layout The layout of the session.
 * @returns The version number.
 */
export declare function constitutionVersion(layout: PaperLoopLayout): number;
/** The result of one constitution read. */
export interface ConstitutionReadResult<T> {
    readonly value: T;
    readonly problems: readonly string[];
}
/**
 * Normalize the sampling limits of one constitution.
 *
 * @param value The raw value.
 * @returns The limits of every sampling parameter.
 */
export declare function normalizeSamplingLimits(value: unknown): SamplingLimits;
/**
 * Normalize the sampling values of one read-write configuration.
 *
 * A value outside the limits of the constitution is clamped, so the value that reaches the model
 * is always a value that the constitution accepts. The plugin reports the clamp separately as a
 * validation problem.
 *
 * @param value The raw value.
 * @param limits The limits of the constitution.
 * @returns The sampling values.
 */
export declare function normalizeSamplingParameters(value: unknown, limits?: SamplingLimits): SamplingParameters;
/**
 * Report each sampling value that leaves its range or moves too far.
 *
 * @param previous The sampling values of the reference version.
 * @param next The sampling values of the new version.
 * @param limits The limits of the constitution.
 * @returns One problem for each violation.
 */
export declare function samplingProblems(previous: SamplingParameters, next: SamplingParameters, limits: SamplingLimits): string[];
/**
 * Normalize one prompt statement.
 *
 * @param value The raw value.
 * @param index The position of the statement in the list.
 * @returns The statement, or undefined when the text is absent.
 */
export declare function normalizePromptStatement(value: unknown, index: number): PromptStatement | undefined;
/**
 * Normalize one statement list.
 *
 * @param value The raw value.
 * @returns The statements, in file order.
 */
export declare function normalizePromptStatements(value: unknown): PromptStatement[];
/**
 * Report each statement that a new list removes, reorders, or rewrites.
 *
 * The rule is a prefix rule. The new list must start with the old list, entry for entry, and it
 * may only append. The plugin reports the first violation, because a later violation is usually
 * the same edit seen twice.
 *
 * @param previous The statements of the reference version, in order.
 * @param next The statements of the new version, in order.
 * @returns One problem for each violation.
 */
export declare function appendOnlyProblems(previous: readonly PromptStatement[], next: readonly PromptStatement[]): string[];
/**
 * Count the statements that one list appended over its reference.
 *
 * @param previous The statements of the reference version.
 * @param next The statements of the new version.
 * @returns The number of appended statements.
 */
export declare function appendedStatementCount(previous: readonly PromptStatement[], next: readonly PromptStatement[]): number;
/**
 * Report each statement that repeats an identifier of the same list.
 *
 * @param statements The statements of one list.
 * @returns One problem for each repeated identifier.
 */
export declare function statementIdentityProblems(statements: readonly PromptStatement[]): string[];
/**
 * Normalize one constitution.
 *
 * @param value The raw value.
 * @param name The subagent name.
 * @param title The fallback title.
 * @returns The constitution and the problems.
 */
export declare function normalizeConstitution(value: unknown, name: SubagentName, title: string): ConstitutionReadResult<SubagentConstitution>;
/**
 * Normalize one loss definition document.
 *
 * @param value The raw value.
 * @returns The document and the problems.
 */
export declare function normalizeLossDefinitions(value: unknown): ConstitutionReadResult<LossDefinitionDocument>;
/**
 * Read one constitution file.
 *
 * @param layout The layout of the session.
 * @param version The read-only parameters version.
 * @param name The subagent name.
 * @param title The fallback title of the subagent.
 * @returns The constitution and the problems.
 */
export declare function readConstitution(layout: PaperLoopLayout, version: number, name: SubagentName, title: string): Promise<ConstitutionReadResult<SubagentConstitution>>;
/**
 * Read the loss definition document.
 *
 * @param layout The layout of the session.
 * @param version The read-only parameters version.
 * @returns The document and the problems.
 */
export declare function readLossDefinitions(layout: PaperLoopLayout, version: number): Promise<ConstitutionReadResult<LossDefinitionDocument>>;
/**
 * Return the level-3 aspect identifiers of one subagent.
 *
 * @param definitions The loss definition document.
 * @param name The subagent name.
 * @returns The aspect identifiers, in report order.
 */
export declare function levelThreeAspectIds(definitions: LossDefinitionDocument, name: SubagentName): readonly string[];
/**
 * Build the default level-1 weights over the five level-2 losses.
 *
 * The Coder carries the largest weight, because its artifact is the product that a reader
 * inspects. The Runtime carries the smallest weight, because its artifact is a preparation step.
 *
 * @returns The level-1 weights.
 */
export declare function defaultLevelOneWeights(): Readonly<Record<SubagentName, number>>;
/**
 * Build equal level-2 weights over the aspects of one subagent.
 *
 * @param aspectIds The aspect identifiers of the subagent.
 * @returns The level-2 weights.
 */
export declare function defaultLevelTwoWeights(aspectIds: readonly string[]): Readonly<Record<string, number>>;
/**
 * Normalize the weights of one loss level.
 *
 * An entry that is absent, negative, or larger than one takes its fallback value. The weights are
 * scaled to a sum of one, so a hand-edited file cannot inflate a loss above one.
 *
 * @param value The raw value.
 * @param ids The identifiers that the level measures.
 * @param fallback The weights that an absent or invalid entry uses.
 * @returns One weight for each identifier.
 */
export declare function normalizeLevelWeights(value: unknown, ids: readonly string[], fallback: Readonly<Record<string, number>>): Record<string, number>;
/**
 * Report each weight that leaves its range or moves too far in one parameters version.
 *
 * @param previous The weights of the reference version.
 * @param next The weights of the new version.
 * @param maxStep The largest accepted move of one weight.
 * @param label The level that a problem names.
 * @returns One problem for each violation.
 */
export declare function levelWeightProblems(previous: Readonly<Record<string, number>>, next: Readonly<Record<string, number>>, maxStep: number, label: string): string[];
