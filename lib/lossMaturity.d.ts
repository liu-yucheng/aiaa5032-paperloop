import type { PaperLoopLayout } from "./paths.js";
import type { LevelThreeReading, ShortRunLossSchedule, SubagentName } from "./types.js";
/**
 * Count the configuration items that every parameters version above the seed changed.
 *
 * @param layout The layout of the session.
 * @param latest The newest parameters version.
 * @returns The number of changed items over the whole life of the agentic system.
 */
export declare function countConfigurationAdjustments(layout: PaperLoopLayout, latest: number): Promise<number>;
/**
 * Return the weight of the short-run loss of one shot.
 *
 * The weight starts at the declared initial value and falls by the declared multiplier after each
 * shot, inside the declared floor and ceiling. Shot zero keeps the initial value, so the first
 * shot of a split is the one that rewards prompt growth the most.
 *
 * @param schedule The read-only schedule of one subagent.
 * @param shots The number of shots that the split already ran.
 * @returns The weight of the short-run loss, from the floor to the ceiling.
 */
export declare function shortRunWeight(schedule: ShortRunLossSchedule, shots: number): number;
/**
 * Measure the prompt maturity of one subagent.
 *
 * The aspect falls as the append-only prompt list grows in statements and in bytes, so a subagent
 * that states more of its own rules lowers its loss.
 *
 * @param layout The layout of the session.
 * @param version The parameters version that produced the output.
 * @param name The subagent name.
 * @returns The reading.
 */
export declare function measurePromptMaturity(layout: PaperLoopLayout, version: number, name: SubagentName): Promise<LevelThreeReading>;
/**
 * Measure the configuration maturity of one subagent.
 *
 * The aspect falls as the read-write tree collects parameters versions and item adjustments, so a
 * subagent that changes its own configuration lowers its loss.
 *
 * @param layout The layout of the session.
 * @param version The parameters version that produced the output.
 * @returns The reading.
 */
export declare function measureConfigsMaturity(layout: PaperLoopLayout, version: number): Promise<LevelThreeReading>;
/**
 * Measure the two short-run aspects of one subagent.
 *
 * @param layout The layout of the session.
 * @param version The parameters version that produced the output.
 * @param name The subagent name.
 * @returns The two readings, in report order.
 */
export declare function measureShortRunAspects(layout: PaperLoopLayout, version: number, name: SubagentName): Promise<LevelThreeReading[]>;
/**
 * Read the short-run loss schedule of every subagent.
 *
 * The schedule is configuration, so the Evolver may change it inside the declared range.
 * The read-only constraint keeps the two weights summing to one, so a blended subagent loss
 * stays comparable across shots.
 *
 * @param layout The layout of the session.
 * @returns The schedule of each subagent.
 */
export declare function readShortRunSchedules(layout: PaperLoopLayout): Promise<Record<SubagentName, ShortRunLossSchedule>>;
/**
 * Blend the short-run loss and the long-run loss of one subagent.
 *
 * The two weights sum to one, so the blended loss stays inside the range from zero to one and the
 * level-1 mean stays comparable across shots.
 *
 * @param shortRun The short-run loss.
 * @param longRun The long-run loss.
 * @param weight The weight of the short-run loss.
 * @returns The blended loss.
 */
export declare function blendSubagentLoss(shortRun: number, longRun: number, weight: number): number;
