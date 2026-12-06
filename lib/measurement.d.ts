/**
 * The small arithmetic of one loss measurement.
 *
 * A measurement turns a count, a share, or a size in bytes into a quality from zero to one. One
 * helper per arithmetic step keeps a reading continuous, so one byte, one line, or one file moves
 * the loss by a small amount instead of crossing a threshold.
 */
import type { LevelThreeReading } from "./types.js";
/**
 * Round one quality or one loss to four decimal places.
 *
 * @param value The value.
 * @returns The rounded value.
 */
export declare function round(value: number): number;
/**
 * Clamp one measured quality to the range from zero to one.
 *
 * @param value The raw quality.
 * @returns The clamped quality, rounded to four decimal places.
 */
export declare function quality(value: number): number;
/**
 * Return the fraction of one target that one count reaches.
 *
 * The function grows one unit at a time and saturates at one, so it is continuous and monotone in
 * the count. A target of zero names a set that cannot be lacking, so it reads one: an empty task
 * list and an empty evidence list must not score zero, because they hold no missing item.
 *
 * @param count The measured count.
 * @param target The count that earns the whole fraction.
 * @returns The fraction, from zero to one.
 */
export declare function reach(count: number, target: number): number;
/**
 * Return the mean of two measured fractions.
 *
 * Two independent measures of one aspect give a steadier value than one measure alone.
 *
 * @param first The first fraction.
 * @param second The second fraction.
 * @returns The mean fraction.
 */
export declare function mix(first: number, second: number): number;
/**
 * Build one level-3 reading.
 *
 * @param aspect The aspect identifier.
 * @param value The measured quality, from zero to one.
 * @param detail One sentence that states what the plugin found.
 * @returns The reading.
 */
export declare function reading(aspect: string, value: number, detail: string): LevelThreeReading;
