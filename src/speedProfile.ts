// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Machine speed profile of one PaperLoop pass.
 *
 * A stage time limit describes the work of one stage on one machine. The same work takes longer on
 * a slower machine, because the subagent waits for the network and for the model. The shipped time
 * limits describe one machine profile: a 15 millisecond round trip and an average inference speed
 * of 200 tokens per second.
 *
 * This module expresses the time limit of a stage as one factor times the shipped limit. The factor
 * is affine in the two profile values, so a machine that is twice as slow gets a limit of the
 * shipped limit times the sum of the two sensitivity terms, and a machine at the anchor gets a
 * factor of exactly 1.0.
 *
 * ```text
 * factor = 1
 *        + latencySensitivity        * (latency / latencyAnchor - 1)
 *        + tokensPerSecondSensitivity * (tokensPerSecondAnchor / tokensPerSecond - 1)
 * ```
 *
 * The token term uses the ratio of the anchor speed to the measured speed, so an inference speed
 * of half the anchor adds one full unit to the factor, as a latency of twice the anchor does.
 *
 * The factor is clamped to a policy range. The range keeps one wrong setting from removing the
 * limit or from removing the pass deadline.
 */

import {
  DEFAULT_LATENCY_ANCHOR_MILLISECONDS,
  DEFAULT_LATENCY_SENSITIVITY,
  DEFAULT_SETUP_CREDIT_SECONDS,
  DEFAULT_TOKENS_PER_SECOND_ANCHOR,
  DEFAULT_TOKENS_PER_SECOND_SENSITIVITY,
  MAXIMUM_TIME_LIMIT_FACTOR,
  MINIMUM_TIME_LIMIT_FACTOR,
} from "./constants.js";
import type { RsiConfig, SpeedProfile, SpeedProfileSource, TimeLimitPolicy } from "./types.js";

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
export const MINIMUM_LATENCY_MILLISECONDS = 0.1;

/** The largest accepted network latency, in milliseconds. */
export const MAXIMUM_LATENCY_MILLISECONDS = 100_000;

/** The smallest accepted inference speed, in tokens per second. */
export const MINIMUM_TOKENS_PER_SECOND = 1;

/** The largest accepted inference speed, in tokens per second. */
export const MAXIMUM_TOKENS_PER_SECOND = 100_000;

/**
 * Resolve the time limit policy of one reading.
 *
 * The function reads `rsi.timeLimits` and fills each missing or invalid value from the plugin
 * default. It reports one note for each value that it replaced, so a reader can tell a policy
 * value from a default value.
 */
export function resolveTimeLimitPolicy(rsi: RsiConfig): ResolvedTimeLimitPolicy {
  const notes: string[] = [];
  const source = rsi.timeLimits;
  const latencyAnchorMilliseconds = readPositive(
    source?.latencyAnchorMilliseconds,
    DEFAULT_LATENCY_ANCHOR_MILLISECONDS,
    "latencyAnchorMilliseconds",
    notes,
  );
  const tokensPerSecondAnchor = readPositive(
    source?.tokensPerSecondAnchor,
    DEFAULT_TOKENS_PER_SECOND_ANCHOR,
    "tokensPerSecondAnchor",
    notes,
  );
  const latencySensitivity = readNonNegative(
    source?.latencySensitivity,
    DEFAULT_LATENCY_SENSITIVITY,
    "latencySensitivity",
    notes,
  );
  const tokensPerSecondSensitivity = readNonNegative(
    source?.tokensPerSecondSensitivity,
    DEFAULT_TOKENS_PER_SECOND_SENSITIVITY,
    "tokensPerSecondSensitivity",
    notes,
  );
  const setupCreditSeconds = readNonNegative(
    source?.setupCreditSeconds,
    DEFAULT_SETUP_CREDIT_SECONDS,
    "setupCreditSeconds",
    notes,
  );
  const minimumFactor = readPositive(
    source?.minimumFactor,
    MINIMUM_TIME_LIMIT_FACTOR,
    "minimumFactor",
    notes,
  );
  const maximumFactor = readPositive(
    source?.maximumFactor,
    MAXIMUM_TIME_LIMIT_FACTOR,
    "maximumFactor",
    notes,
  );
  const orderedMinimum = Math.min(minimumFactor, maximumFactor);
  const orderedMaximum = Math.max(minimumFactor, maximumFactor);
  if (orderedMinimum !== minimumFactor || orderedMaximum !== maximumFactor) {
    notes.push("The policy swapped its minimum factor and its maximum factor to order the pair.");
  }
  return {
    latencyAnchorMilliseconds,
    tokensPerSecondAnchor,
    latencySensitivity,
    tokensPerSecondSensitivity,
    setupCreditSeconds,
    minimumFactor: orderedMinimum,
    maximumFactor: orderedMaximum,
    notes,
  };
}

/**
 * Resolve the speed profile of one pass.
 *
 * A zero input value means that the caller set no value, so the function uses the anchor value and
 * reports the source `anchor`. A value inside the accepted range reports the source `setting`.
 */
export function resolveSpeedProfile(
  input: SpeedProfileInput,
  policy: ResolvedTimeLimitPolicy,
): SpeedProfile {
  const latency = readSpeedValue(
    input.latencyMilliseconds,
    MINIMUM_LATENCY_MILLISECONDS,
    MAXIMUM_LATENCY_MILLISECONDS,
  );
  const speed = readSpeedValue(
    input.tokensPerSecond,
    MINIMUM_TOKENS_PER_SECOND,
    MAXIMUM_TOKENS_PER_SECOND,
  );
  const latencyMilliseconds = latency ?? policy.latencyAnchorMilliseconds;
  const tokensPerSecond = speed ?? policy.tokensPerSecondAnchor;
  const latencySource: SpeedProfileSource = latency === undefined ? "anchor" : "setting";
  const tokensPerSecondSource: SpeedProfileSource = speed === undefined ? "anchor" : "setting";
  return {
    latencyMilliseconds,
    tokensPerSecond,
    latencySource,
    tokensPerSecondSource,
    factor: timeLimitFactor(latencyMilliseconds, tokensPerSecond, policy),
    at: new Date().toISOString(),
  };
}

/**
 * Return the factor of one soft time limit.
 *
 * The function never returns a value outside the policy range, so one extreme setting cannot
 * remove the limit or the pass deadline.
 */
export function timeLimitFactor(
  latencyMilliseconds: number,
  tokensPerSecond: number,
  policy: TimeLimitPolicy,
): number {
  const latencyTerm =
    policy.latencySensitivity * (latencyMilliseconds / policy.latencyAnchorMilliseconds - 1);
  const speedTerm =
    policy.tokensPerSecondSensitivity * (policy.tokensPerSecondAnchor / tokensPerSecond - 1);
  const raw = 1 + latencyTerm + speedTerm;
  const clamped = Math.min(policy.maximumFactor, Math.max(policy.minimumFactor, raw));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Return one soft time limit after the speed factor.
 *
 * A factor of exactly 1.0 returns the limit unchanged, so an anchored machine reproduces the
 * shipped limits without a rounding step.
 */
export function scaleTimeLimit(seconds: number, factor: number): number {
  if (!Number.isFinite(factor) || factor === 1) {
    return seconds;
  }
  return Math.max(1, Math.round(seconds * factor));
}

/**
 * Return the seconds that one stage attempt charges to its time limit.
 *
 * A stage reports the seconds that it spent on a dependency download or an install. The plugin
 * does not charge that time to the limit, because the shared runtime removes most of that work.
 * The credit is capped, so a wrong report cannot remove the limit.
 */
export function chargedSeconds(
  elapsedSeconds: number,
  setupSeconds: number | undefined,
  policy: TimeLimitPolicy,
): number {
  if (setupSeconds === undefined || !Number.isFinite(setupSeconds) || setupSeconds <= 0) {
    return elapsedSeconds;
  }
  const credit = Math.min(setupSeconds, policy.setupCreditSeconds, elapsedSeconds);
  return Math.max(0, elapsedSeconds - credit);
}

/** Read a positive number, and report one note when the value is absent or invalid. */
function readPositive(
  value: number | undefined,
  fallback: number,
  field: string,
  notes: string[],
): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    notes.push(`The policy field \`${field}\` was absent or invalid, so the default applies.`);
    return fallback;
  }
  return value;
}

/** Read a non-negative number, and report one note when the value is absent or invalid. */
function readNonNegative(
  value: number | undefined,
  fallback: number,
  field: string,
  notes: string[],
): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    notes.push(`The policy field \`${field}\` was absent or invalid, so the default applies.`);
    return fallback;
  }
  return value;
}

/** Read one speed value inside its range. Return `undefined` when the value is absent. */
function readSpeedValue(
  value: number,
  minimum: number,
  maximum: number,
): number | undefined {
  if (!Number.isFinite(value) || value <= 0) {
    return undefined;
  }
  return Math.min(maximum, Math.max(minimum, value));
}
