import type { PaperLoopLayout } from "./paths.js";
import type { ArtifactCheck, AuditResult, PaperLoopConfig, RunState, RsiConfig, Scorecard } from "./types.js";
export interface AuditOptions {
    readonly run?: RunState;
    readonly writeScorecard?: boolean;
}
/** The largest accepted width and height of one report image. */
export interface MediaLimits {
    readonly maxWidth: number;
    readonly maxHeight: number;
}
/** Inspect every expected artifact under one session workspace. */
export declare function inspectArtifacts(layout: PaperLoopLayout, limits: MediaLimits): Promise<ArtifactCheck[]>;
/** Run the deterministic audit and write `scores.json` and `scores.md`. */
export declare function runAudit(layout: PaperLoopLayout, rsi: RsiConfig, paperloop: PaperLoopConfig, options?: AuditOptions): Promise<AuditResult>;
/** Render a compact Markdown scorecard. */
export declare function renderAuditMarkdown(scorecard: Scorecard): string;
/** Confirm that a directory exists and is readable. */
export declare function directoryReadable(directory: string): Promise<boolean>;
