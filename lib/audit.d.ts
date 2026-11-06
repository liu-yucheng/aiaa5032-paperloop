/** Deterministic artifact inspection and metric computation. */
import type { PaperLoopLayout } from "./paths.js";
import type { AuditCheck, AuditMetrics, AuditResult, PaperLoopConfig, RunState, RsiConfig } from "./types.js";
export interface AuditOptions {
    readonly run?: RunState;
    readonly writeScorecard?: boolean;
}
/** Inspect every expected artifact under one workspace. */
export declare function inspectArtifacts(layout: PaperLoopLayout, maxMediaPixels: number): Promise<AuditCheck[]>;
/** Run the deterministic audit and write `scores.json` and `scores.md`. */
export declare function runAudit(layout: PaperLoopLayout, rsi: RsiConfig, paperloop: PaperLoopConfig, options?: AuditOptions): Promise<AuditResult>;
/** Render a compact Markdown scorecard. */
export declare function renderAuditMarkdown(metrics: AuditMetrics, checks: readonly AuditCheck[], evalVersion: number): string;
/** Confirm that a directory exists and is readable. */
export declare function directoryReadable(directory: string): Promise<boolean>;
