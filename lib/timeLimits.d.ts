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
 * The hard time limit is this multiple of the soft time limit.
 *
 * The soft limit is the value that the settings page and `rsi.json` define. A stage may
 * finish after the soft limit and keep its result. The plugin stops a stage at the hard
 * limit and starts one fresh attempt.
 */
export declare const HARD_TIME_LIMIT_FACTOR = 2;
/** The soft limit, the hard limit, and the overrun window of one stage. */
export interface StageTimeBudget {
    /** The announced limit of the stage, in seconds. */
    readonly softSeconds: number;
    /** The limit at which the plugin stops the stage, in seconds. */
    readonly hardSeconds: number;
    /** The seconds that a stage may spend between the soft limit and the hard limit. */
    readonly overrunSeconds: number;
}
/**
 * Resolve both time limits of one stage.
 *
 * @param stage The stage identifier.
 * @param rsi The read-only run configuration.
 * @param overrides The settings values that a human set for this machine.
 * @returns The soft limit, the hard limit, and the overrun window, in seconds.
 */
export declare function resolveStageTimeBudget(stage: StageId, rsi: Pick<RsiConfig, "stageTimeLimitSeconds">, overrides?: Partial<Record<StageId, number>>, factor?: number): StageTimeBudget;
/**
 * The smallest useful time limit of each stage in seconds.
 *
 * The plugin does not start a stage when less than this time remains in the pass. A stage that
 * starts with a smaller limit cannot finish, and the stop would record a failure that the agent
 * did not cause.
 */
export declare const MINIMUM_STAGE_SECONDS: Readonly<Record<StageId, number>>;
/**
 * Return the smallest useful time limit of one stage.
 *
 * @param stage The stage identifier.
 * @returns The minimum in seconds.
 */
export declare function minimumStageSeconds(stage: StageId): number;
/**
 * Return the hard time limit that belongs to one soft time limit.
 *
 * @param softSeconds The soft time limit, in seconds.
 * @returns The hard time limit, in seconds. It is twice the soft limit.
 */
export declare function hardTimeLimit(softSeconds: number): number;
/** Tell whether an attempt spent more time than the soft limit allows. */
export declare function exceededSoftLimit(budget: StageTimeBudget, elapsedSeconds: number): boolean;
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
