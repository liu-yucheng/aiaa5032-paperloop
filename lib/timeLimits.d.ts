import type { RsiConfig, StageId } from "./types.js";
/** The smallest accepted stage time limit, in seconds. */
export declare const MIN_STAGE_TIME_LIMIT_SECONDS = 1;
/** The largest accepted stage time limit, in seconds. */
export declare const MAX_STAGE_TIME_LIMIT_SECONDS = 21600;
export interface StageTimeLimitSetting {
    readonly stage: StageId;
    readonly key: string;
    readonly label: string;
}
/**
 * Settings key for each stage time limit.
 *
 * The value of a key is a float in seconds. A value of 0 means "use the
 * default from configs_ro/v<N>/rsi.json". A missing key also means "use the
 * default".
 */
export declare const STAGE_TIME_LIMIT_SETTING_KEYS: Readonly<Record<StageId, string>>;
export declare const STAGE_TIME_LIMIT_SETTINGS: readonly StageTimeLimitSetting[];
/** Round a time limit to milliseconds. */
export declare function roundTimeLimit(seconds: number): number;
/** Tell whether a value is an accepted stage time limit. */
export declare function isValidTimeLimit(value: unknown): value is number;
/** Clamp a time limit into the accepted range. */
export declare function clampTimeLimit(seconds: number): number;
/**
 * Normalize one stage default from rsi.json.
 *
 * A missing or invalid value falls back to the built-in stage default.
 */
export declare function normalizeStageTimeLimit(stage: StageId, value: unknown): number;
/**
 * Normalize one settings override.
 *
 * A value of 0 or less means "automatic". The result is never negative.
 */
export declare function normalizeTimeLimitOverride(value: unknown, fallback?: number): number;
/**
 * Read the settings overrides from the live plugin configuration.
 *
 * Each schemastery `.volatile()` field resolves to a frozen `{ get() }`
 * reference. This function accepts both the reference and a plain number.
 */
export declare function readStageTimeLimitOverrides(config: unknown): Partial<Record<StageId, number>>;
/**
 * Resolve the time limit of one stage.
 *
 * Precedence: plugin settings, then configs_ro/v<N>/rsi.json, then the
 * built-in default.
 */
export declare function resolveStageTimeLimit(stage: StageId, rsi: Pick<RsiConfig, "stageTimeLimitSeconds">, overrides?: Partial<Record<StageId, number>>): number;
/** Format a time limit for a prompt or a message. */
export declare function formatTimeLimit(seconds: number): string;
