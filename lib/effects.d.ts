import type { AppliedChangeRecord, AppliedPlanRecord, EffectRecord, Split } from "./types.js";
/** The metrics that a plan may name as a target. */
export declare const TARGET_METRIC_IDS: readonly string[];
/** The direction that improves each metric. */
export declare const METRIC_DIRECTIONS: Readonly<Record<string, "up" | "down">>;
/** One scorecard together with the split and the version that produced it. */
export interface ScorecardSample {
    readonly researchPairKey?: string;
    readonly split: Split;
    readonly sessionId: string;
    readonly configVersion: number | null;
    readonly generatedAt: string;
    readonly metrics: ReadonlyMap<string, number>;
}
/** Return true when a value is one of the target metric identifiers. */
export declare function isTargetMetric(value: string): boolean;
/** Read the scorecards of every split under one app data directory. */
export declare function readScorecards(appData: string): Promise<ScorecardSample[]>;
/** Return the mean value of one metric over the latest passes of one split. */
export declare function metricAverage(appData: string, metric: string, split: Split, limit?: number): Promise<number | null>;
/** Append one applied plan to the app data record. */
export declare function appendAppliedPlan(appData: string, plan: AppliedPlanRecord): Promise<void>;
/** Read the applied plans of one app data directory. */
export declare function readAppliedPlans(appData: string): Promise<AppliedPlanRecord[]>;
/** Read the measured effects of one app data directory. */
export declare function readEffects(appData: string): Promise<EffectRecord[]>;
/**
 * Write one pending effect for each change of one applied plan.
 *
 * The effect holds the value of the target metric before the change. The value after the
 * change stays null until a pass of the same split runs on the new parameters version.
 */
export declare function appendPendingEffects(appData: string, plan: AppliedPlanRecord, split: Split): Promise<EffectRecord[]>;
/**
 * Fill the value after each pending effect that the new parameters version affects.
 *
 * An effect becomes measurable when the split that it targets holds a scorecard of a
 * version at or above the version that the change produced. The pass writes the measured
 * value and states whether the metric moved in the intended direction.
 */
export declare function resolvePendingEffects(appData: string, split: Split, configVersion: number): Promise<EffectRecord[]>;
/** Render the effect table as one short line for each effect. */
export declare function formatEffects(effects: readonly EffectRecord[]): string;
/** Convert one plan change record to a typed change. */
export declare function readPlanChange(appData: string, change: unknown, source?: {
    sessionId: string;
    baseVersion: number;
}): Promise<AppliedChangeRecord | undefined>;
/**
 * Build the learning evidence lines for one session.
 *
 * The lines hold the loss breakdown of the last pass and the measured effect of each
 * earlier change. The Evaluator and the Evolver read the lines, so a claim of improvement
 * must match a measured number.
 */
export declare function learningEvidence(appData: string, sessionId: string, stallLimit: number, split?: Split): Promise<string[]>;
/** Render one effect as one line. */
export declare function formatEffect(effect: EffectRecord): string;
