/** The smallest accepted streak threshold. */
export declare const MIN_VALIDATION_ROLLBACK_STREAK = 1;
/** The largest accepted streak threshold. */
export declare const MAX_VALIDATION_ROLLBACK_STREAK = 10;
/** The settings key of the streak threshold. */
export declare const VALIDATION_ROLLBACK_STREAK_SETTING_KEY = "validationRollbackStreak";
/** Tell whether a value is an accepted streak threshold. */
export declare function isValidRollbackStreak(value: unknown): value is number;
/** Clamp a streak threshold into the accepted range and drop a fraction. */
export declare function clampRollbackStreak(value: number): number;
/** Normalize one streak threshold. An invalid value selects the fallback. */
export declare function normalizeRollbackStreak(value: unknown, fallback?: number): number;
/**
 * Read the streak threshold from the live plugin configuration.
 *
 * The schemastery `.volatile()` field resolves to a frozen `{ get() }`
 * reference. This function accepts both the reference and a plain number. A
 * value of 0 means "unset", so the configured threshold applies.
 */
export declare function readRollbackStreakOverride(config: unknown): number;
/**
 * Resolve the streak threshold of the next validation pass.
 *
 * Precedence: the settings page, then `configs_ro/v<N>/paperloop.json`, then
 * the built-in default.
 */
export declare function resolveRollbackStreak(override: number, configured: number): number;
/** Format a streak threshold for a prompt or a message. */
export declare function formatRollbackStreak(limit: number): string;
