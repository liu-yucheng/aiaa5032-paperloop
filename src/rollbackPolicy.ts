// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Rollback policy settings of the validation split.
 *
 * The policy rolls the parameters back when the mean validation loss grows
 * worse for several consecutive passes. The settings page holds the threshold.
 * The threshold of `configs_ro/v<N>/paperloop.json` is the fallback.
 */

import { DEFAULT_VALIDATION_ROLLBACK_STREAK } from "./constants.js";
import { isRecord } from "./errors.js";

/** The smallest accepted streak threshold. */
export const MIN_VALIDATION_ROLLBACK_STREAK = 1;

/** The largest accepted streak threshold. */
export const MAX_VALIDATION_ROLLBACK_STREAK = 10;

/** The settings key of the streak threshold. */
export const VALIDATION_ROLLBACK_STREAK_SETTING_KEY = "validationRollbackStreak";

/** Tell whether a value is an accepted streak threshold. */
export function isValidRollbackStreak(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_VALIDATION_ROLLBACK_STREAK &&
    value <= MAX_VALIDATION_ROLLBACK_STREAK
  );
}

/** Clamp a streak threshold into the accepted range and drop a fraction. */
export function clampRollbackStreak(value: number): number {
  const whole = Math.round(value);
  return Math.min(
    MAX_VALIDATION_ROLLBACK_STREAK,
    Math.max(MIN_VALIDATION_ROLLBACK_STREAK, whole),
  );
}

/** Normalize one streak threshold. An invalid value selects the fallback. */
export function normalizeRollbackStreak(
  value: unknown,
  fallback = DEFAULT_VALIDATION_ROLLBACK_STREAK,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return clampRollbackStreak(fallback);
  }
  return clampRollbackStreak(value);
}

/**
 * Read the streak threshold from the live plugin configuration.
 *
 * The schemastery `.volatile()` field resolves to a frozen `{ get() }`
 * reference. This function accepts both the reference and a plain number. A
 * value of 0 means "unset", so the configured threshold applies.
 */
export function readRollbackStreakOverride(config: unknown): number {
  const value = readConfigValue(config, VALIDATION_ROLLBACK_STREAK_SETTING_KEY);
  if (value === undefined || value <= 0) {
    return 0;
  }
  return normalizeRollbackStreak(value);
}

/**
 * Resolve the streak threshold of the next validation pass.
 *
 * Precedence: the settings page, then `configs_ro/v<N>/paperloop.json`, then
 * the built-in default.
 */
export function resolveRollbackStreak(override: number, configured: number): number {
  if (isValidRollbackStreak(override)) {
    return override;
  }
  return normalizeRollbackStreak(configured);
}

/** Format a streak threshold for a prompt or a message. */
export function formatRollbackStreak(limit: number): string {
  return `${limit} consecutive validation pass${limit === 1 ? "" : "es"}`;
}

function readConfigValue(config: unknown, key: string): number | undefined {
  if (!isRecord(config)) {
    return undefined;
  }
  const raw = config[key];
  const value =
    isRecord(raw) && typeof (raw as { get?: unknown }).get === "function"
      ? (raw as { get(): unknown }).get()
      : raw;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
