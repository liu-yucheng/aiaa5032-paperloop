import type { RsiConfig, StageId, TimeLimitPolicy } from "./types.js";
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
 * Read the machine speed settings from the live plugin configuration.
 *
 * A value of 0 or an absent value means "use the anchor of the read-only policy", so the shipped
 * time limits apply without a scaling step.
 */
export declare function readSpeedProfileInput(config: unknown): {
    latencyMilliseconds: number;
    tokensPerSecond: number;
};
/**
 * Resolve the time limit of one stage.
 *
 * Precedence: plugin settings, then configs_ro/v<N>/rsi.json, then the
 * built-in default.
 */
export declare function resolveStageTimeLimit(stage: StageId, rsi: Pick<RsiConfig, "stageTimeLimitSeconds">, overrides?: Partial<Record<StageId, number>>): number;
/** Format a time limit for a prompt or a message. */
export declare function formatTimeLimit(seconds: number): string;
/**
 * Resolve the reference time limit of one stage.
 *
 * The reference limit is an announcement and a bookmark. The plugin writes it into the prompt,
 * records an overrun when a stage passes it, and never stops the stage. A human interrupts a
 * stage that runs for too long.
 *
 * @param stage The stage identifier.
 * @param rsi The read-only run configuration.
 * @param overrides The settings values that a human set for this machine.
 * @param factor The speed factor of the session.
 * @returns The reference limit, in seconds.
 */
export declare function resolveStageReference(stage: StageId, rsi: Pick<RsiConfig, "stageTimeLimitSeconds">, overrides?: Partial<Record<StageId, number>>, factor?: number): number;
/**
 * Tell whether an attempt spent more time than its reference limit allows.
 *
 * @param limitSeconds The reference limit of the stage, in seconds.
 * @param elapsedSeconds The charged seconds of the attempt.
 * @returns True when the attempt passed the reference limit.
 */
export declare function exceededSoftLimit(limitSeconds: number, elapsedSeconds: number): boolean;
/** The smallest accepted setup credit, in seconds. */
export declare const MIN_SETUP_CREDIT_SECONDS = 0;
/** The largest accepted setup credit, in seconds. */
export declare const MAX_SETUP_CREDIT_SECONDS = 7200;
/** The smallest accepted factor of one soft time limit. */
export declare const MIN_ACCEPTED_TIME_LIMIT_FACTOR = 0.1;
/** The largest accepted factor of one soft time limit. */
export declare const MAX_ACCEPTED_TIME_LIMIT_FACTOR = 20;
/** The smallest accepted network latency, in milliseconds. */
export declare const MIN_ACCEPTED_LATENCY_MILLISECONDS = 0.1;
/** The largest accepted network latency, in milliseconds. */
export declare const MAX_ACCEPTED_LATENCY_MILLISECONDS = 100000;
/** The smallest accepted inference speed, in tokens per second. */
export declare const MIN_ACCEPTED_TOKENS_PER_SECOND = 1;
/** The largest accepted inference speed, in tokens per second. */
export declare const MAX_ACCEPTED_TOKENS_PER_SECOND = 100000;
/** The smallest accepted normal quantile of the stability test. */
export declare const MIN_ACCEPTED_CONFIDENCE_QUANTILE = 0;
/** The largest accepted normal quantile of the stability test. */
export declare const MAX_ACCEPTED_CONFIDENCE_QUANTILE = 5;
/**
 * Normalize the time limit policy of one read-only configuration.
 *
 * Each field falls back to the packaged default when it is absent or outside its accepted range.
 * The two factors are ordered, so a hand-edited file cannot invert the range.
 */
export declare function normalizeTimeLimitPolicy(value: unknown, fallback: TimeLimitPolicy): TimeLimitPolicy;
