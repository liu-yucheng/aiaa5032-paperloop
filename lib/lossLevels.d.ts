import type { PaperLoopLayout } from "./paths.js";
import type { EvaluationConfig, LevelOneReading, LevelThreeReading, LevelTwoReading, LevelThreeDefinitions, LossLevelsRecord, LossRecord, LossWeightMap, RunState, ShortRunLossSchedule, SubagentName } from "./types.js";
/** The part of the run state that one level-3 measurement reads. */
export interface MeasuredRunState extends Pick<RunState, "configVersion"> {
    /**
     * The highest read-write version that the Evolver measurement may read.
     *
     * A recalculation sets this value to the version of the session, because a version that a later
     * session writes cannot change the loss of an earlier session. The forward and backward passes
     * leave the value undefined, so the measurement reads every stored version.
     */
    readonly configVersionCap?: number;
}
/**
 * Measure the level-3 loss of one subagent.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @param name The subagent name.
 * @param definitions The level-3 definitions.
 * @returns The readings, in the order of the definitions.
 */
export declare function measureSubagent(layout: PaperLoopLayout, state: MeasuredRunState, name: SubagentName, definitions: LevelThreeDefinitions): Promise<LevelThreeReading[]>;
/**
 * Compute the level-2 loss of one subagent.
 *
 * @param readings The level-3 readings.
 * @param weights The level-2 weights.
 * @returns The level-2 loss.
 */
export declare function levelTwoLoss(readings: readonly LevelThreeReading[], weights: LossWeightMap): number;
/**
 * Compute the level-1 loss from the level-2 losses.
 *
 * @param readings The level-2 readings.
 * @param weights The level-1 weights.
 * @returns The level-1 loss.
 */
export declare function levelOneLoss(readings: readonly LevelTwoReading[], weights: LossWeightMap): number;
/** The inputs of one level record. */
export interface LevelRecordInput {
    readonly layout: PaperLoopLayout;
    readonly state: RunState;
    readonly definitions: LevelThreeDefinitions;
    /** The level-1 weights of the current parameters version. */
    readonly levelOneWeights: LossWeightMap;
    /** The level-2 weights of each subagent. */
    readonly levelTwoWeights: Readonly<Record<SubagentName, LossWeightMap>>;
    /** The number of appended statements of each subagent. */
    readonly promptGrowth: Readonly<Record<SubagentName, number>>;
    /** The read-only short-run loss schedule of each subagent. */
    readonly shortRunSchedules: Readonly<Record<SubagentName, ShortRunLossSchedule>>;
    /** The number of shots that the split already ran before this reading. */
    readonly shots: number;
    /** The evaluation policy, which holds the noise floor and the confidence quantile. */
    readonly policy: EvaluationConfig;
    /** The readings of the same split, including the current reading. */
    readonly history: readonly LossRecord[];
    /** The identity of the paper. */
    readonly paperKey: string;
    /** The parameters version that produced the output. */
    readonly configVersion: number;
    /** The aspect count that the loss uses, for the paired standard error. */
    readonly papers: number;
    readonly at: string;
}
/**
 * Build the record of the three loss levels.
 *
 * The record holds the measured value of each level and, when a reference version exists, the
 * paired change with its shrinkage and its verdict. A subagent whose level-2 loss fell while its
 * artifact improved is the observable form of learning.
 *
 * @param input The inputs of the reading.
 * @returns The record.
 */
export declare function buildLevelsRecord(input: LevelRecordInput): Promise<LossLevelsRecord>;
/**
 * The inputs of one recalculation of the level record of a stored session.
 *
 * A recalculation keeps the inputs of the stored reading. It measures the level-3 aspects of the
 * current code again, and it carries the stored short-run loss, the stored short-run weight, the
 * stored weights, and the stored prompt growth. A repaired measurement therefore changes the
 * aspect that the repair touches, and it does not move the other aspects of the same reading.
 */
export interface LevelRebuildInput {
    readonly layout: PaperLoopLayout;
    readonly state: MeasuredRunState;
    readonly definitions: LevelThreeDefinitions;
    /** The stored record of the same session. */
    readonly recorded: LossLevelsRecord;
    /** The level-1 loss of the reference session, when the stored record names one. */
    readonly referenceLoss?: number;
    /** The evaluation policy, which holds the noise floor and the confidence quantile. */
    readonly policy: EvaluationConfig;
    /** The aspect count that the loss uses, for the paired standard error. */
    readonly papers: number;
    /** The aspects to measure again. The default is every aspect. */
    readonly aspects?: readonly string[];
    readonly at: string;
}
/**
 * Measure the level-3 aspects of a stored session again and rebuild its three levels.
 *
 * The function reads the artifacts of the session with the measurement code of this release. It
 * keeps every input that the stored reading recorded, so a repaired measurement corrects the
 * aspect that the repair covers instead of replacing the record of a pass with a new pass.
 *
 * @param input The inputs of the recalculation.
 * @returns The rebuilt record.
 */
export declare function rebuildLevelsRecord(input: LevelRebuildInput): Promise<LossLevelsRecord>;
/**
 * Build the level-1 reading of one loss value.
 *
 * The function holds the one place that turns a loss and a reference loss into the paired change,
 * so a live pass and a recalculation report the same change and the same verdict.
 *
 * @param loss The level-1 loss.
 * @param weights The level-1 weights.
 * @param referenceVersion The parameters version that the comparison uses, or -1.
 * @param referenceLoss The level-1 loss of the reference session, when it exists.
 * @param policy The evaluation policy.
 * @param papers The aspect count of the study, for the paired standard error.
 * @returns The level-1 reading.
 */
export declare function levelOneReading(loss: number, weights: LossWeightMap, referenceVersion: number, referenceLoss: number | undefined, policy: EvaluationConfig, papers: number): LevelOneReading;
/**
 * Replace the level-1 reading of a stored record with one that names a reference loss.
 *
 * A recalculation measures every session before it knows the corrected loss of the reference
 * session. The function applies that value afterwards, so the stored change agrees with the
 * stored losses of both sessions.
 *
 * @param record The stored record.
 * @param referenceLoss The corrected level-1 loss of the reference session.
 * @param policy The evaluation policy.
 * @param papers The aspect count of the study, for the paired standard error.
 * @returns The record with the corrected change.
 */
export declare function applyReferenceLoss(record: LossLevelsRecord, referenceLoss: number, policy: EvaluationConfig, papers: number): LossLevelsRecord;
/**
 * Render the three levels as the lines of the session note.
 *
 * @param record The level record.
 * @returns One line for each level, and one line for each subagent that did not reach a perfect
 *   level-2 loss.
 */
export declare function formatLevelLines(record: LossLevelsRecord): string[];
/**
 * Read the level-1 and level-2 loss weights of one parameters version.
 *
 * A weight file that is absent falls back to the equal weights, so an older revision that
 * predates the three-level loss still produces a reading.
 *
 * @param layout The layout of the session.
 * @param version The parameters version.
 * @param definitions The level-3 definitions.
 * @param levelOneFallback The level-1 weights that an absent file uses.
 * @returns The weights of both levels.
 */
export declare function readLevelWeights(layout: PaperLoopLayout, version: number, definitions: LevelThreeDefinitions, levelOneFallback: Readonly<Record<string, number>>): Promise<{
    levelOne: LossWeightMap;
    levelTwo: Record<SubagentName, LossWeightMap>;
}>;
/**
 * Count the statements that each subagent appended over its whole life.
 *
 * A statement counts as growth when a parameters version later than the seed added it, so the
 * seed statements of version 0 do not count.
 *
 * @param layout The layout of the session.
 * @param version The parameters version.
 * @returns The appended statement count of each subagent.
 */
export declare function readPromptGrowth(layout: PaperLoopLayout, version: number): Promise<Record<SubagentName, number>>;
/** The path of the level record inside one evaluation directory. */
export declare function levelsPath(evaluationDirectory: string): string;
/** The largest accepted level loss, which keeps a report readable. */
export declare const MAX_LEVEL_LOSS = 5;
