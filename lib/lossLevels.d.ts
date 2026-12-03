import type { PaperLoopLayout } from "./paths.js";
import type { EvaluationConfig, LevelThreeReading, LevelTwoReading, LevelThreeDefinitions, LossLevelsRecord, LossRecord, LossWeightMap, RunState, ShortRunLossSchedule, SubagentName } from "./types.js";
/**
 * Measure the level-3 loss of one subagent.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @param name The subagent name.
 * @param definitions The level-3 definitions.
 * @returns The readings, in the order of the definitions.
 */
export declare function measureSubagent(layout: PaperLoopLayout, state: RunState, name: SubagentName, definitions: LevelThreeDefinitions): Promise<LevelThreeReading[]>;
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
