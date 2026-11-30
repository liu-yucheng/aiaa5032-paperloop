import type { Split, StageId } from "./types.js";
/** The poll interval of the browser panels, in seconds. The panels refresh at least this often. */
export declare const UI_REFRESH_SECONDS = 5;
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
    /** The share of the stage time limit that the stage used, from zero to one. */
    readonly progress: number;
}
/** One loss value of one split, ordered by its creation time. */
export interface UiLossPoint {
    readonly sessionId: string;
    readonly split: Split;
    readonly configVersion: number;
    readonly loss: number;
    readonly at: string;
}
/** The loss of one task inside one pass. */
export interface UiTaskLoss {
    readonly task: number;
    readonly loss: number;
    readonly unsupported: boolean;
}
/** The loss of one pass, split into the part that each task contributes. */
export interface UiLossBreakdown {
    readonly sessionId: string;
    readonly split: Split;
    readonly configVersion: number;
    readonly loss: number;
    readonly spread: number;
    readonly scoredTasks: number;
    readonly tasks: readonly UiTaskLoss[];
    readonly aspectMeans: Readonly<Record<string, number>>;
    readonly at: string;
}
/** One level-2 loss of one subagent inside one reading. */
export interface UiLevelTwo {
    readonly subagent: string;
    readonly loss: number;
    /** The change from the reference version. Absent when no reference exists. */
    readonly delta?: number;
    readonly verdict?: string;
}
/** The three loss levels of one pass. */
export interface UiLevelLoss {
    readonly sessionId: string;
    readonly split: Split;
    readonly configVersion: number;
    /** The level-1 loss: the loss of the whole agentic system. */
    readonly levelOne: number;
    /** The change of the level-1 loss from the reference version. */
    readonly delta?: number;
    readonly verdict?: string;
    readonly levelTwo: readonly UiLevelTwo[];
    /** The number of statements that each subagent appended over its whole life. */
    readonly promptGrowth: Readonly<Record<string, number>>;
    readonly at: string;
}
/** One parameters version. */
export interface UiCheckpoint {
    readonly version: number;
    readonly kind: string;
    readonly parent: number | null;
    readonly sessionId: string;
    readonly trainingLoss: number | null;
    readonly validationLoss: number | null;
    readonly at: string;
}
/** One backward pass: the version that a gradient produced. */
export interface UiBackwardPass {
    readonly sessionId: string;
    readonly fromVersion: number | null;
    readonly toVersion: number;
    readonly trainingLoss: number | null;
    readonly at: string;
    /** The changes that the pass applied, one short line for each. */
    readonly changes: readonly string[];
}
/** One measured effect of one applied change. */
export interface UiEffect {
    readonly sessionId: string;
    readonly split: string;
    readonly subagent: string;
    readonly targetMetric: string;
    readonly expectedDirection: string;
    readonly expectedChange: number;
    readonly before: number | null;
    readonly after: number | null;
    readonly delta: number | null;
    readonly matched: boolean;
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
    readonly split: string;
    readonly status: string;
    readonly paperFileName: string;
    readonly workspace: string;
    readonly updatedAt: string;
    readonly currentStage: string;
    /** The elapsed seconds of the whole pass, from its first stage record to now. */
    readonly elapsedSeconds: number;
    /** The wall clock budget of the pass, in seconds. */
    readonly deadlineSeconds: number;
    readonly stages: readonly UiStageState[];
    readonly artifacts: readonly UiArtifact[];
}
/** One pass that runs now or waits for a resume. */
export interface UiLivePass {
    readonly sessionId: string;
    readonly split: string;
    readonly status: string;
    readonly currentStage: string;
    readonly currentStageLabel: string;
    readonly stageSeconds: number;
    readonly stageLimitSeconds: number;
    readonly stageProgress: number;
    readonly elapsedSeconds: number;
    readonly deadlineSeconds: number;
    readonly passProgress: number;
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
    readonly refreshSeconds: number;
    readonly parametersVersion: number;
    readonly bestVersion: number | null;
    readonly bestValidationLoss: number | null;
    readonly lastLoss: Readonly<Record<Split, number | null>>;
    readonly losses: readonly UiLossPoint[];
    readonly breakdowns: readonly UiLossBreakdown[];
    /** The three loss levels of each pass, oldest first. */
    readonly levels: readonly UiLevelLoss[];
    readonly checkpoints: readonly UiCheckpoint[];
    readonly backwardPasses: readonly UiBackwardPass[];
    readonly effects: readonly UiEffect[];
    readonly splits: UiSplitCounts;
    readonly pending: readonly UiPendingPlan[];
    readonly sessions: readonly UiSession[];
    readonly running: UiSession | null;
    readonly live: readonly UiLivePass[];
    readonly scorecards: readonly UiScorecard[];
    readonly stageOrder: readonly UiStageState[];
    readonly stallLimit: number;
}
/**
 * Read the complete state that the browser panels show.
 *
 * `limits` holds the effective seconds of each stage. The caller reads it from the settings
 * service, so the progress strip compares a stage with the limit that this machine uses.
 * `stallLimit` is the number of consecutive missed changes that counts as a stall.
 */
export declare function readUiState(appData: string, limits?: Readonly<Partial<Record<StageId, number>>>, stallLimit?: number): Promise<UiState>;
/** Return the backward budget in seconds, for the panels that show a backward pass. */
export declare function backwardBudgetSeconds(): number;
