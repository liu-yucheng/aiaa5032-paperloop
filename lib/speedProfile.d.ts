import type { RsiConfig, SpeedProfile, TimeLimitPolicy } from "./types.js";
/** The two measured machine values of one pass, before the plugin resolves a policy. */
export interface SpeedProfileInput {
    /** The network latency in milliseconds. Zero selects the anchor value. */
    readonly latencyMilliseconds: number;
    /** The inference speed in tokens per second. Zero selects the anchor value. */
    readonly tokensPerSecond: number;
}
/** One resolved time limit policy, with each value inside its accepted range. */
export interface ResolvedTimeLimitPolicy extends TimeLimitPolicy {
    /** One sentence for each condition that a reader must know. */
    readonly notes: readonly string[];
}
/** The smallest accepted network latency, in milliseconds. */
export declare const MINIMUM_LATENCY_MILLISECONDS = 0.1;
/** The largest accepted network latency, in milliseconds. */
export declare const MAXIMUM_LATENCY_MILLISECONDS = 100000;
/** The smallest accepted inference speed, in tokens per second. */
export declare const MINIMUM_TOKENS_PER_SECOND = 1;
/** The largest accepted inference speed, in tokens per second. */
export declare const MAXIMUM_TOKENS_PER_SECOND = 100000;
/**
 * Resolve the time limit policy of one reading.
 *
 * The function reads `rsi.timeLimits` and fills each missing or invalid value from the plugin
 * default. It reports one note for each value that it replaced, so a reader can tell a policy
 * value from a default value.
 */
export declare function resolveTimeLimitPolicy(rsi: RsiConfig): ResolvedTimeLimitPolicy;
/**
 * Resolve the speed profile of one pass.
 *
 * A zero input value means that the caller set no value, so the function uses the anchor value and
 * reports the source `anchor`. A value inside the accepted range reports the source `setting`.
 */
export declare function resolveSpeedProfile(input: SpeedProfileInput, policy: ResolvedTimeLimitPolicy): SpeedProfile;
/**
 * Return the factor of one soft time limit.
 *
 * The function never returns a value outside the policy range, so one extreme setting cannot
 * remove the limit or the pass deadline.
 */
export declare function timeLimitFactor(latencyMilliseconds: number, tokensPerSecond: number, policy: TimeLimitPolicy): number;
/**
 * Return one soft time limit after the speed factor.
 *
 * A factor of exactly 1.0 returns the limit unchanged, so an anchored machine reproduces the
 * shipped limits without a rounding step.
 */
export declare function scaleTimeLimit(seconds: number, factor: number): number;
/**
 * Return the seconds that one stage attempt charges to its time limit.
 *
 * A stage reports the seconds that it spent on a dependency download or an install. The plugin
 * does not charge that time to the limit, because the shared runtime removes most of that work.
 * The credit is capped, so a wrong report cannot remove the limit.
 */
export declare function chargedSeconds(elapsedSeconds: number, setupSeconds: number | undefined, policy: TimeLimitPolicy): number;
