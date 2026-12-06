// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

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
export function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Clamp one measured quality to the range from zero to one.
 *
 * @param value The raw quality.
 * @returns The clamped quality, rounded to four decimal places.
 */
export function quality(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return round(Math.min(1, Math.max(0, value)));
}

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
export function reach(count: number, target: number): number {
  if (!Number.isFinite(count) || count < 0) {
    return 0;
  }
  if (!(target > 0)) {
    return 1;
  }
  if (!(count > 0)) {
    return 0;
  }
  return Math.min(1, count / target);
}

/**
 * Return the mean of two measured fractions.
 *
 * Two independent measures of one aspect give a steadier value than one measure alone.
 *
 * @param first The first fraction.
 * @param second The second fraction.
 * @returns The mean fraction.
 */
export function mix(first: number, second: number): number {
  return (first + second) / 2;
}

/**
 * Build one level-3 reading.
 *
 * @param aspect The aspect identifier.
 * @param value The measured quality, from zero to one.
 * @param detail One sentence that states what the plugin found.
 * @returns The reading.
 */
export function reading(aspect: string, value: number, detail: string): LevelThreeReading {
  const measured = quality(value);
  return { aspect, quality: measured, loss: round(1 - measured), measured: true, detail };
}
