// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

import {
  DEFAULT_STAGE_TIME_LIMITS,
  STAGE_BY_ID,
  STAGE_IDS,
} from "./constants.js";
import { isRecord } from "./errors.js";
import type { RsiConfig, StageId } from "./types.js";

/** The smallest accepted stage time limit, in seconds. */
export const MIN_STAGE_TIME_LIMIT_SECONDS = 1;

/** The largest accepted stage time limit, in seconds. */
export const MAX_STAGE_TIME_LIMIT_SECONDS = 21600;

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
export const STAGE_TIME_LIMIT_SETTING_KEYS: Readonly<Record<StageId, string>> = {
  runtime_setup: "stageRuntimeSetupSeconds",
  reproduction_code: "stageReproductionCodeSeconds",
  reproduction_report: "stageReproductionReportSeconds",
  exploration_code: "stageExplorationCodeSeconds",
  innovation_code: "stageInnovationCodeSeconds",
  innovation_report: "stageInnovationReportSeconds",
  self_eval: "stageSelfEvaluationSeconds",
  self_evolve: "stageSelfEvolutionSeconds",
};

export const STAGE_TIME_LIMIT_SETTINGS: readonly StageTimeLimitSetting[] = STAGE_IDS.map(
  (stage) => ({
    stage,
    key: STAGE_TIME_LIMIT_SETTING_KEYS[stage],
    label: `${STAGE_BY_ID[stage].number}. ${STAGE_BY_ID[stage].title}`,
  }),
);

/** Round a time limit to milliseconds. */
export function roundTimeLimit(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/** Tell whether a value is an accepted stage time limit. */
export function isValidTimeLimit(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_STAGE_TIME_LIMIT_SECONDS &&
    value <= MAX_STAGE_TIME_LIMIT_SECONDS
  );
}

/** Clamp a time limit into the accepted range. */
export function clampTimeLimit(seconds: number): number {
  return roundTimeLimit(
    Math.min(MAX_STAGE_TIME_LIMIT_SECONDS, Math.max(MIN_STAGE_TIME_LIMIT_SECONDS, seconds)),
  );
}

/**
 * Normalize one stage default from rsi.json.
 *
 * A missing or invalid value falls back to the built-in stage default.
 */
export function normalizeStageTimeLimit(stage: StageId, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_STAGE_TIME_LIMITS[stage];
  }
  return clampTimeLimit(value);
}

/**
 * Normalize one settings override.
 *
 * A value of 0 or less means "automatic". The result is never negative.
 */
export function normalizeTimeLimitOverride(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  if (value <= 0) {
    return 0;
  }
  return clampTimeLimit(value);
}

function readConfigNumber(config: unknown, key: string): number | undefined {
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

/**
 * Read the settings overrides from the live plugin configuration.
 *
 * Each schemastery `.volatile()` field resolves to a frozen `{ get() }`
 * reference. This function accepts both the reference and a plain number.
 */
export function readStageTimeLimitOverrides(config: unknown): Partial<Record<StageId, number>> {
  const overrides: Partial<Record<StageId, number>> = {};
  for (const setting of STAGE_TIME_LIMIT_SETTINGS) {
    const value = readConfigNumber(config, setting.key);
    if (value !== undefined && value > 0) {
      overrides[setting.stage] = normalizeTimeLimitOverride(value);
    }
  }
  return overrides;
}

/**
 * Resolve the time limit of one stage.
 *
 * Precedence: plugin settings, then configs_ro/v<N>/rsi.json, then the
 * built-in default.
 */
export function resolveStageTimeLimit(
  stage: StageId,
  rsi: Pick<RsiConfig, "stageTimeLimitSeconds">,
  overrides: Partial<Record<StageId, number>> = {},
): number {
  const override = overrides[stage];
  if (isValidTimeLimit(override)) {
    return roundTimeLimit(override);
  }
  const fromRsi = rsi.stageTimeLimitSeconds?.[stage];
  if (isValidTimeLimit(fromRsi)) {
    return roundTimeLimit(fromRsi);
  }
  return DEFAULT_STAGE_TIME_LIMITS[stage];
}

/** Format a time limit for a prompt or a message. */
export function formatTimeLimit(seconds: number): string {
  return `${roundTimeLimit(seconds)} seconds`;
}

/**
 * The hard time limit is this multiple of the soft time limit.
 *
 * The soft limit is the value that the settings page and `rsi.json` define. A stage may
 * finish after the soft limit and keep its result. The plugin stops a stage at the hard
 * limit and starts one fresh attempt.
 */
export const HARD_TIME_LIMIT_FACTOR = 2;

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
export function resolveStageTimeBudget(
  stage: StageId,
  rsi: Pick<RsiConfig, "stageTimeLimitSeconds">,
  overrides: Partial<Record<StageId, number>> = {},
): StageTimeBudget {
  const softSeconds = resolveStageTimeLimit(stage, rsi, overrides);
  const hardSeconds = Math.min(
    MAX_STAGE_TIME_LIMIT_SECONDS,
    roundTimeLimit(softSeconds * HARD_TIME_LIMIT_FACTOR),
  );
  return {
    softSeconds,
    hardSeconds,
    overrunSeconds: roundTimeLimit(hardSeconds - softSeconds),
  };
}

/**
 * The smallest useful time limit of each stage in seconds.
 *
 * The plugin does not start a stage when less than this time remains in the pass. A stage that
 * starts with a smaller limit cannot finish, and the stop would record a failure that the agent
 * did not cause.
 */
export const MINIMUM_STAGE_SECONDS: Readonly<Record<StageId, number>> = {
  runtime_setup: 60,
  reproduction_code: 90,
  reproduction_report: 90,
  exploration_code: 60,
  innovation_code: 90,
  innovation_report: 60,
  self_eval: 45,
  self_evolve: 45,
};

/**
 * Return the smallest useful time limit of one stage.
 *
 * @param stage The stage identifier.
 * @returns The minimum in seconds.
 */
export function minimumStageSeconds(stage: StageId): number {
  return MINIMUM_STAGE_SECONDS[stage];
}

/**
 * Return the hard time limit that belongs to one soft time limit.
 *
 * @param softSeconds The soft time limit, in seconds.
 * @returns The hard time limit, in seconds. It is twice the soft limit.
 */
export function hardTimeLimit(softSeconds: number): number {
  return Math.min(
    MAX_STAGE_TIME_LIMIT_SECONDS,
    roundTimeLimit(Math.max(0, softSeconds) * HARD_TIME_LIMIT_FACTOR),
  );
}

/** Tell whether an attempt spent more time than the soft limit allows. */
export function exceededSoftLimit(budget: StageTimeBudget, elapsedSeconds: number): boolean {
  return Number.isFinite(elapsedSeconds) && elapsedSeconds > budget.softSeconds;
}
