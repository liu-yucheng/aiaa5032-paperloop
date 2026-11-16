import type { Split, StageId } from "./types.js";
/** One stage of one session, with the elapsed time and the configured limit. */
export interface UiStageState {
    readonly id: StageId;
    readonly label: string;
    readonly status: string;
    readonly attempts: number;
    readonly startedAt: string;
    readonly finishedAt: string;
    readonly seconds: number;
    readonly limitSeconds: number;
}
/** One loss value of one split, ordered by its creation time. */
export interface UiLossPoint {
    readonly sessionId: string;
    readonly split: Split;
    readonly configVersion: number;
    readonly loss: number;
    readonly at: string;
}
/** One parameters version. */
export interface UiCheckpoint {
    readonly version: number;
    readonly kind: string;
    readonly trainingLoss: number | null;
    readonly validationLoss: number | null;
    readonly at: string;
}
/** One file that a session wrote. The browser can copy the path. */
export interface UiArtifact {
    readonly label: string;
    readonly path: string;
    readonly bytes: number;
}
/** One session, as the panels show it. */
export interface UiSession {
    readonly sessionId: string;
    readonly topic: string;
    readonly status: string;
    readonly paperFileName: string;
    readonly workspace: string;
    readonly updatedAt: string;
    readonly currentStage: string;
    readonly stages: readonly UiStageState[];
    readonly artifacts: readonly UiArtifact[];
}
/** One evolution plan that waits for a backward pass. */
export interface UiPendingPlan {
    readonly sessionId: string;
    readonly topic: string;
    readonly baseVersion: number | null;
    readonly loss: number | null;
    readonly proposedChanges: readonly string[];
}
/** The number of scored sessions in each split. */
export interface UiSplitCounts {
    readonly pending: number;
    readonly applied: number;
    readonly validated: number;
    readonly tested: number;
}
/** One metric of one scorecard. */
export interface UiMetric {
    readonly name: string;
    readonly value: number;
    readonly target: number;
    readonly unit: string;
    readonly ok: boolean;
    readonly detail: string;
}
/** The deterministic audit of one scored session. */
export interface UiScorecard {
    readonly sessionId: string;
    readonly split: string;
    readonly ok: boolean;
    readonly generatedAt: string;
    readonly metrics: readonly UiMetric[];
}
/** The complete state that the browser panels read in one request. */
export interface UiState {
    readonly appData: string;
    readonly generatedAt: string;
    readonly parametersVersion: number;
    readonly bestVersion: number | null;
    readonly bestValidationLoss: number | null;
    readonly lastLoss: Readonly<Record<Split, number | null>>;
    readonly losses: readonly UiLossPoint[];
    readonly checkpoints: readonly UiCheckpoint[];
    readonly splits: UiSplitCounts;
    readonly pending: readonly UiPendingPlan[];
    readonly sessions: readonly UiSession[];
    readonly running: UiSession | null;
    readonly scorecards: readonly UiScorecard[];
}
/**
 * Read the complete state that the browser panels show.
 *
 * `limits` holds the effective seconds of each stage. The caller reads it from the settings
 * service, so the progress strip compares a stage with the limit that this machine uses.
 */
export declare function readUiState(appData: string, limits?: Readonly<Partial<Record<StageId, number>>>): Promise<UiState>;
