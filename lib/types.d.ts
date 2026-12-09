/** Shared domain types for the PaperLoop plugin. */
import type { TokenUsage } from "./dsh.js";
import type { EffortComparison } from "./effort.js";
import type { PaperLoopLayout } from "./paths.js";
import type { EvaluatorWeights } from "./weights.js";
/** One stage of the PaperLoop workflow. */
export type StageId = "runtime_setup" | "reproduction_code" | "reproduction_report" | "exploration_code" | "innovation_code" | "innovation_report" | "self_eval" | "self_evolve";
/** One subagent that owns a stage. */
export type SubagentName = "runtime" | "coder" | "researcher" | "evaluator" | "evolver";
/** The experiment scale that a main script supports. */
export type ScaleMode = "minimal" | "reduced" | "full";
/** One data split of the training loop. */
export type Split = "train" | "validation" | "test";
/** Where a version of the parameters came from. */
export type CheckpointKind = "seed" | "gradient" | "manual" | "rollback";
/** The outcome of one validation pass. */
export type ValidationDecision = "baseline" | "keep" | "rollback";
/** The outcome of one test pass. */
export type TestVerdict = "baseline" | "improved" | "unchanged" | "regressed";
/** The state of one stage attempt. */
export type StageStatus = "pending" | "running" | "ok" | "retry" | "blocked" | "skipped" | "failed" | "cancelled";
/** The combined state of a session. */
export type RunStatus = "pending" | "running" | "ok" | "blocked" | "failed" | "cancelled";
/** A reason for a human intervention. */
export type InterventionKind = "missing_link" | "environment_fault" | "parameter_override" | "agent_crash" | "content_edit" | "rollback";
/** One stage in the workflow definition. */
export interface StageDefinition {
    readonly id: StageId;
    readonly number: number;
    readonly title: string;
    readonly subagent: SubagentName;
    readonly historyName: string;
    readonly timeLimitSeconds: number;
    readonly summary: string;
}
/** One task of the course project. A task owns one or more stages. */
export interface TaskDefinition {
    readonly number: number;
    readonly title: string;
    readonly stages: readonly StageId[];
}
/** The decision that the reproduction report records for the exploration loop. */
export interface ExplorationDecision {
    readonly schemaVersion: number;
    readonly round: number;
    readonly exploreMore: boolean;
    readonly selectedDirection: string;
    readonly reason: string;
}
/** The model settings of one subagent. */
export interface LlmConfig {
    readonly provider: string;
    readonly model: string;
    readonly reasoningEffort: "low" | "medium" | "high";
    readonly maxTokens: number;
    readonly temperature: number;
}
/** The prompt parts of one subagent configuration. */
export interface SubagentPromptConfig {
    readonly role: string;
    readonly task: string;
    readonly extra: string;
}
/** One versioned subagent configuration. */
export interface SubagentConfig {
    readonly schemaVersion: number;
    readonly name: SubagentName;
    readonly title: string;
    readonly description: string;
    readonly llm: LlmConfig;
    readonly prompt: SubagentPromptConfig;
    readonly skills: readonly string[];
    readonly tools: readonly string[];
    readonly memories: readonly string[];
    /** The score weights of the Evaluator. Absent for every other subagent. */
    readonly weights?: EvaluatorWeights;
    /**
     * The configured value of every OpenAI sampling parameter.
     *
     * The Evolver moves one value by at most the step size that the constitution of the subagent
     * states. A value outside the limits that the constitution states fails validation.
     */
    readonly sampling: SamplingParameters;
    /**
     * The append-only prompt statements of this subagent.
     *
     * The list starts with the statements of the current read-write configuration. The Evolver
     * appends statements and never removes or rewrites one. When two statements contradict, the
     * later statement wins.
     */
    readonly promptStatements: readonly PromptStatement[];
}
/** The evaluation targets and sample counts. */
export interface EvaluationConfig {
    readonly paperCount: number;
    readonly sessionCount: number;
    /** The maturity that the scorecard asks of the prompt and the configuration. */
    readonly maturityTarget: number;
    readonly reportRenderRateTarget: number;
    readonly assetValidityRateTarget: number;
    readonly outputParityTargetPercent: number;
    /** The largest accepted change of one score weight in one parameters version. */
    readonly maxWeightStep: number;
    /**
     * The score weights that turn one evaluation into the scalar loss.
     *
     * These weights are read-only. The loss of two parameters versions is comparable only when
     * both versions use the same weights, so no evolution may move them.
     */
    readonly aspectWeights: EvaluatorWeights;
    /** The number of consecutive applied plans without a measured effect that ends a stall. */
    readonly stallStreakLimit: number;
    /** The number of items that the shrinkage estimate counts as no change. */
    readonly learningPriorItems: number;
    /** The noise floor of one loss reading when no repeated measurement exists. */
    readonly learningNoiseFloor: number;
    /** The smallest number of paired items that can support a stable verdict. */
    readonly learningMinimumPairs: number;
    /** The two-sided normal quantile of the stability test. */
    readonly learningConfidenceQuantile: number;
}
/**
 * The time limit policy of one machine.
 *
 * The plugin scales each soft time limit by one factor. The factor is an affine function of the
 * network latency and of the inference speed, and it is 1.0 at the anchor of the two values.
 * The anchor is the machine profile that the shipped time limits describe.
 */
export interface TimeLimitPolicy {
    /** The network latency of the anchor profile, in milliseconds. */
    readonly latencyAnchorMilliseconds: number;
    /** The inference speed of the anchor profile, in tokens per second. */
    readonly tokensPerSecondAnchor: number;
    /** The factor change per unit of relative latency change. */
    readonly latencySensitivity: number;
    /** The factor change per unit of relative inference speed change. */
    readonly tokensPerSecondSensitivity: number;
    /** The largest setup credit that one stage attempt may claim, in seconds. */
    readonly setupCreditSeconds: number;
    /** The smallest accepted limit factor. */
    readonly minimumFactor: number;
    /** The largest accepted limit factor. */
    readonly maximumFactor: number;
}
/** The read-only research and self-improvement configuration. */
export interface RsiConfig {
    readonly schemaVersion: number;
    readonly self_evaluation_enabled: boolean;
    readonly self_evolution_enabled: boolean;
    readonly maxRetries: number;
    /** The number of exploration rounds that a session may run. The maximum is 3. */
    readonly maxExplorationRounds: number;
    /** The shared time budget of every exploration round in seconds. */
    readonly explorationBudgetSeconds: number;
    /** The time budget of one minimal-scale run. The maximum is 30 seconds. */
    readonly minimalScaleSeconds: number;
    /** The time budget of one reduced-scale run. The maximum is 120 seconds. */
    readonly reducedScaleSeconds: number;
    /** The time budget of a full-scale run. Zero means no limit. */
    readonly fullScaleSeconds: number;
    readonly stageTimeLimitSeconds: Readonly<Record<StageId, number>>;
    /** The time limit policy that scales each soft limit to the machine profile. */
    readonly timeLimits: TimeLimitPolicy;
    readonly evaluation: EvaluationConfig;
}
/** The report settings. */
export interface ReportConfig {
    readonly paperSize: "a4";
    readonly marginMillimeters: number;
    readonly lineSpacing: number;
    readonly citationStyle: "ieee";
}
/** The audit settings. */
export interface AuditConfig {
    readonly runMediaScripts: boolean;
    /** The maximum figure width in pixels. */
    readonly maxImageWidth: number;
    /** The maximum figure height in pixels. */
    readonly maxImageHeight: number;
    /** The maximum animation width in pixels. */
    readonly maxAnimationWidth: number;
    /** The maximum animation height in pixels. */
    readonly maxAnimationHeight: number;
}
/** The validation settings. */
export interface ValidationConfig {
    /**
     * The number of consecutive validation passes that must score worse before
     * the plugin rolls the parameters back. A value of 1 rolls back at the first
     * worse pass.
     */
    readonly rollbackStreak: number;
}
/** The read-only runtime configuration of the plugin. */
export interface PaperLoopConfig {
    readonly schemaVersion: number;
    readonly agentProvider: string;
    /** The default language specification of the files under the paper workspace. */
    readonly language: string;
    readonly validation: ValidationConfig;
    readonly audit: AuditConfig;
    readonly report: ReportConfig;
}
/** One stage record inside a session state. */
/**
 * The cause of a stage that stopped before it finished. An empty string means no stop.
 *
 * A manual interrupt and a network failure are not human interventions. An agent failure and
 * a program failure are human interventions.
 */
export type StageInterruption = "" | "manual" | "network" | "automatic";
export interface StageRecord {
    readonly id: StageId;
    status: StageStatus;
    attempts: number;
    startedAt: string;
    finishedAt: string;
    summary: string;
    error: string;
    artifacts: readonly string[];
    /** The subagent session of the last attempt. An empty string means no attempt yet. */
    childId: string;
    /** The subagent provider of the last attempt. An empty string means no attempt yet. */
    provider: string;
    /**
     * The cause of the last stop.
     *
     * A manual interrupt and a network failure record no human intervention. An automatic
     * stop is an agent failure, a program failure, or a time limit, and it records one.
     */
    interruption: StageInterruption;
    /** The number of manual resumes that this stage received. */
    resumes: number;
    /**
     * The number of repair passes that this stage received.
     *
     * A repair pass continues the same subagent session with the missing validation rules. A
     * repair pass is not an attempt and not a retry.
     */
    repairs: number;
    /** The seconds that the last attempt spent after the soft time limit. Zero means none. */
    overrunSeconds: number;
}
/** One human intervention record. */
export interface Intervention {
    readonly kind: InterventionKind;
    readonly stage: StageId;
    readonly reason: string;
    readonly at: string;
    readonly weight: number;
}
/**
 * One time limit event of one stage.
 *
 * The plugin records an event when a stage finishes after its reference time limit. No limit
 * stops a stage, so an event always means that the stage finished and kept its result.
 */
export interface TimeLimitEvent {
    readonly stage: StageId;
    readonly attempt: number;
    readonly softSeconds: number;
    /** The charged seconds of the attempt. The setup credit is already subtracted. */
    readonly elapsedSeconds: number;
    /** The setup seconds that the stage reported and the plugin excluded. */
    readonly setupSeconds?: number;
    /**
     * `kept` means the stage finished and kept its result.
     *
     * `stopped` appears only in a record of a version that still had a hard time limit.
     */
    readonly outcome: "kept" | "stopped";
    readonly at: string;
}
/** One attempt of one stage. */
export interface StageAttempt {
    readonly attempt: number;
    readonly status: StageStatus;
    readonly startedAt: string;
    readonly endedAt: string;
    /** The wall-clock duration of the attempt, in seconds. */
    readonly durationSeconds: number;
    /** The seconds that the attempt spent on a dependency download or an install. */
    readonly setupSeconds?: number;
    /** The duration that the plugin charges to the time limit, in seconds. */
    readonly measuredSeconds?: number;
    readonly childId: string;
    readonly provider: string;
    readonly summary: string;
    readonly error: string;
    readonly resultText: string;
    readonly tokenUsage?: TokenUsage;
}
/** The token usage of one subagent attempt. */
export type StageTokenUsage = TokenUsage;
/** The result of one subagent activation. */
export interface SubagentRunOutcome {
    readonly childId: string;
    readonly provider: string;
    readonly resultText: string;
    readonly structured: unknown;
    readonly stopReason: string;
    readonly diagnostic: string;
    /** The wall-clock duration of the activation, in seconds. */
    readonly durationSeconds: number;
    readonly error: string;
    readonly tokenUsage?: StageTokenUsage;
}
/** The artifact validation result of one stage. */
export interface StageValidation {
    readonly passed: boolean;
    readonly summary: string;
    readonly missing: readonly string[];
}
/** The parsed structured result of one stage. */
export interface ParsedStageResult {
    readonly status: "OK" | "RETRY" | "BLOCKED";
    readonly summary: string;
    readonly artifacts: readonly string[];
    readonly notes: readonly string[];
    /** The seconds that the stage spent on a dependency download or an install. */
    readonly setupSeconds: number;
    readonly retryReason: string;
}
/** The result of one stage in a run summary. */
export interface StageExecutionResult {
    readonly stage: StageId;
    readonly status: StageStatus;
    readonly attempts: number;
    readonly summary: string;
    readonly error: string;
}
/** The result of one runner pass. */
export interface RunResult {
    readonly ok: boolean;
    readonly status: RunStatus;
    readonly sessionId: string;
    readonly workspace: string;
    readonly stages: readonly StageExecutionResult[];
    readonly currentStage: StageId | "";
    readonly summary: string;
}
/** The durable state of one forward session. */
export interface RunState {
    readonly schemaVersion: number;
    readonly sessionId: string;
    status: RunStatus;
    readonly appData: string;
    readonly workspace: string;
    readonly paper: string;
    readonly paperFileName: string;
    readonly repo: string;
    readonly topic: string;
    readonly language: string;
    configVersion: number;
    evaluationDirectory: string;
    evolutionDirectory: string;
    readonly createdAt: string;
    updatedAt: string;
    currentStage: StageId | "";
    readonly stages: Record<StageId, StageRecord>;
    readonly interventions: Intervention[];
    readonly timeLimitEvents: TimeLimitEvent[];
    /** The machine profile that scaled the time limits of this session. */
    speedProfile?: SpeedProfile;
    notes: string[];
}
/** The machine profile that scales the time limits of one session. */
export interface SpeedProfile {
    /** The network latency, in milliseconds. */
    readonly latencyMilliseconds: number;
    /** The inference speed, in tokens per second. */
    readonly tokensPerSecond: number;
    /** How the plugin obtained the latency value. */
    readonly latencySource: SpeedProfileSource;
    /** How the plugin obtained the inference speed value. */
    readonly tokensPerSecondSource: SpeedProfileSource;
    /** The factor that the profile applies to every soft time limit. */
    readonly factor: number;
    readonly at: string;
}
/** Where one speed profile value came from. */
export type SpeedProfileSource = "setting" | "anchor";
/** The durable record of one completed or blocked session. */
export interface SessionRecord {
    readonly schemaVersion: number;
    readonly sessionId: string;
    readonly topic: string;
    readonly paper: string;
    readonly paperFileName: string;
    readonly workspace: string;
    readonly repo: string;
    readonly status: RunStatus;
    readonly createdAt: string;
    readonly updatedAt: string;
    readonly evaluationDirectory: string;
    readonly evolutionDirectory: string;
    readonly stages: readonly {
        readonly stage: StageId;
        readonly status: StageStatus;
        readonly summary: string;
    }[];
    readonly summary: string;
}
/** One pending evolution plan that the Evolver can apply. */
export interface PendingEvolution {
    /** The 1-based position of the session in creation order. Zero means unknown. */
    readonly index: number;
    readonly sessionId: string;
    readonly topic: string;
    readonly paper: string;
    readonly workspace: string;
    readonly directory: string;
    readonly evaluationDirectory: string;
    readonly createdAt: string;
    readonly proposedChanges: readonly string[];
}
/** The result of selecting pending plans from the selectors of one command. */
export interface PendingSelection {
    /** The plans that exactly one selector named. */
    readonly selected: readonly PendingEvolution[];
    /** One message for each selector that named no plan or more than one plan. */
    readonly problems: readonly string[];
}
/** The loss of one paper in one split. The plugin writes this record as `loss.json`. */
export interface LossRecord {
    readonly schemaVersion: number;
    readonly sessionId: string;
    readonly split: Split;
    /** The parameters version that produced the paper output. */
    readonly configVersion: number;
    /** The identity of the paper. Two records with one key describe one data item. */
    readonly paperKey?: string;
    /** The mean stage loss. Zero is perfect and one is the worst result. */
    readonly loss: number;
    /** The number of the five scored stages that carry a score. */
    readonly scoredTasks: number;
    readonly unsupportedTasks: readonly number[];
    /** The per-task scores that produced the loss. */
    readonly tasks: readonly LossTaskRecord[];
    /** The mean score of each aspect over every scored task. */
    readonly aspectMeans: Readonly<Record<string, number>>;
    /** The score weights that produced the loss. */
    readonly aspectWeights: EvaluatorWeights;
    /** The difference between the worst task loss and the best task loss. */
    readonly spread: number;
    /** The learning representation of the same reading. */
    readonly learning?: LearningRecord;
    /** The three levels of the loss of the same reading. */
    readonly levels?: LossLevelsRecord;
    readonly at: string;
    /** The release that measured a record that the plugin rebuilt from the stored artifacts. */
    readonly measurementRevision?: string;
    /** The time of the rebuild of such a record. */
    readonly recomputedAt?: string;
}
/** The identifier of one capability axis of the learning representation. */
export type LearningCapabilityAxisId = "completion" | "correctness" | "depth" | "presentation" | "reproducibility";
/** One capability axis of the learning representation. */
export interface LearningCapabilityEntry {
    readonly axis: LearningCapabilityAxisId;
    /** The score of the axis from zero to one. */
    readonly score: number;
    /** The weight of the axis in the capability distance. */
    readonly weight: number;
    /** The change of the score against the reference reading, when a pair exists. */
    readonly delta?: number;
}
/** The paired comparison of one reading against one reference version. */
export interface LearningPairedRecord {
    /** The parameters version of the reference reading, or -1 when no pair exists. */
    readonly referenceVersion: number;
    /** The number of papers that carry a reading at both versions. */
    readonly pairs: number;
    /** The mean paired loss change. A negative value is an improvement. */
    readonly rawDelta: number;
    /** The paired change after the shrinkage that the read-only policy sets. */
    readonly shrunkDelta: number;
    /** The number of items that the shrinkage counts as no change. */
    readonly priorItems: number;
}
/** The measured noise of one loss reading. */
export interface LearningNoiseRecord {
    /** The standard deviation of one reading. */
    readonly floor: number;
    /** `measured` uses repeated readings; `policy` uses the value of the read-only policy. */
    readonly source: "measured" | "policy";
    /** The number of repeated readings that produced the value. */
    readonly repeats: number;
}
/** The sample size of one learning reading. */
export interface LearningSamples {
    /** The number of distinct papers in the split. */
    readonly papers: number;
    /** The number of repeated readings of one paper at one version. */
    readonly repeats: number;
}
/** The verdict of the stability test of one reading. */
export type LearningVerdict = "provisional" | "no-change" | "stable-improvement" | "stable-regression";
/** The learning representation of one loss reading. */
export interface LearningRecord {
    readonly schemaVersion: number;
    /** The capability vector. It is the representation of what the agent can do. */
    readonly capability: readonly LearningCapabilityEntry[];
    /** The weighted distance of the capability vector from a perfect vector. */
    readonly capabilityDistance: number;
    readonly paired: LearningPairedRecord;
    readonly noise: LearningNoiseRecord;
    /** The standard error of one reading. */
    readonly standardError: number;
    /** The standard error of the paired change. */
    readonly standardErrorOfDelta: number;
    /** The two-sided confidence level of the verdict, from zero to one. */
    readonly confidence: number;
    readonly verdict: LearningVerdict;
    /** The digest of the score weights that produced this reading. */
    readonly weightsHash: string;
    /** The digest of the rubric that produced this reading. */
    readonly rubricHash: string;
    /** True when the reference reading was rescored under the current weights. */
    readonly recalibrated: boolean;
    /** The mean rubric loss of this reading, from zero to one. */
    readonly rubricLoss: number;
    readonly samples: LearningSamples;
}
/** One scored task inside one loss record. */
export interface LossTaskRecord {
    readonly task: number;
    /** The weighted score of the task, from zero to five. */
    readonly score: number;
    /** The loss of the task, from zero to one. An unsupported task is one. */
    readonly loss: number;
    readonly unsupported: boolean;
    readonly aspects: Readonly<Record<string, number>>;
}
/** One applied plan and the metric that it intended to move. */
export interface AppliedPlanRecord {
    readonly schemaVersion: number;
    readonly sessionId: string;
    readonly topic: string;
    /** The parameters version that the plan was applied to. */
    readonly baseVersion: number;
    readonly configVersion: number;
    readonly appliedAt: string;
    readonly changes: readonly AppliedChangeRecord[];
}
/** One change of one applied plan. */
export interface AppliedChangeRecord {
    /** Digest sequence of the compared evidence. */
    readonly researchPairKey?: string;
    readonly subagent: string;
    readonly change: string;
    /** The audit metric that the change intended to move. */
    readonly targetMetric: string;
    /** The intended direction of the target metric. */
    readonly expectedDirection: "up" | "down";
    /** The expected change of the target metric in its own unit. */
    readonly expectedChange: number;
    /** The value of the target metric before the change. */
    readonly before: number | null;
}
/** The measured effect of one applied change. */
export interface EffectRecord {
    /** Digest sequence required for a Researcher comparison. */
    readonly researchPairKey?: string;
    /** Session that supplied the paired measurement. */
    readonly afterSessionId?: string;
    readonly schemaVersion: number;
    readonly sessionId: string;
    readonly split: Split;
    readonly configVersion: number;
    readonly subagent: string;
    readonly targetMetric: string;
    readonly expectedDirection: "up" | "down";
    readonly expectedChange: number;
    readonly before: number | null;
    readonly after: number | null;
    readonly delta: number | null;
    /** True when the metric moved in the intended direction by the expected amount or more. */
    readonly matched: boolean;
    readonly at: string;
}
/** One immutable version of the parameters in `configs_rw`. */
export interface CheckpointRecord {
    readonly schemaVersion: number;
    readonly version: number;
    /** The version that this version derives from. Null for the seed. */
    readonly parent: number | null;
    readonly kind: CheckpointKind;
    readonly sessionId: string;
    /** The training loss that produced this version. */
    readonly trainingLoss: number | null;
    /** The mean validation loss of this version. Null until a validation pass scores it. */
    readonly validationLoss: number | null;
    readonly note: string;
    readonly at: string;
}
/** The record of one validation pass. */
export interface ValidationReport {
    readonly at: string;
    readonly configVersion: number;
    /** The mean loss of this validation pass. */
    readonly runLoss: number | null;
    readonly bestVersion: number | null;
    readonly bestLoss: number | null;
    readonly decision: ValidationDecision;
    /** The number of consecutive validation passes that scored worse. */
    readonly worseStreak: number;
    /** The streak limit that this pass compared against. */
    readonly streakLimit: number;
    /** The version that a rollback restored, as a new version number. */
    readonly rolledBackTo: number | null;
    readonly sessionIds: readonly string[];
}
/** The record of one test pass. */
export interface TestReport {
    readonly at: string;
    readonly configVersion: number;
    readonly runLoss: number | null;
    /** The mean test loss of every earlier version. */
    readonly previousLoss: number | null;
    /** The mean test loss of the lowest recorded version. */
    readonly baselineLoss: number | null;
    readonly verdict: TestVerdict;
    readonly sessionIds: readonly string[];
}
/** The state of the training loop at the current parameters version. */
export interface TrainingState {
    readonly configVersion: number;
    readonly checkpoints: readonly CheckpointRecord[];
    readonly bestVersion: number | null;
    readonly bestValidationLoss: number | null;
    readonly lastLoss: Readonly<Record<Split, number | null>>;
}
/** One human feedback record. The plugin writes it as `feedback.json`. */
export interface FeedbackRecord {
    readonly schemaVersion: number;
    /** The feedback identifier. It is unique inside one session. */
    readonly id: string;
    readonly sessionId: string;
    /** The exact text that the human sent. */
    readonly text: string;
    readonly at: string;
}
/** One human feedback for one pending session. */
export interface FeedbackItem {
    readonly sessionId: string;
    readonly feedback: string;
}
/** The result of one feedback pass on one session. */
export interface FeedbackSessionResult {
    readonly sessionId: string;
    readonly status: RunStatus;
    /** The identifier of the new feedback record. Empty when the pass failed. */
    readonly feedbackId: string;
    /** The loss after the evaluator read the feedback. */
    readonly loss: number | null;
    readonly evaluationDirectory: string;
    readonly evolutionDirectory: string;
    readonly summary: string;
    readonly error: string;
}
/** The result of one feedback pass. */
export interface FeedbackResult {
    /** True when the request named no session and no feedback. */
    readonly asked: boolean;
    readonly appData: string;
    readonly sessions: readonly FeedbackSessionResult[];
    /** The mean loss of the edited sessions. Null when no session produced a loss. */
    readonly loss: number | null;
    readonly message: string;
}
/** Options for one forward pass. */
export interface ForwardOptions {
    readonly appData?: string;
    readonly papers: readonly string[];
    /**
     * The papers of the pass with their optional rubrics.
     *
     * When the caller names items, the pass uses them and ignores `papers`. A paper without a
     * rubric keeps the behaviour of an earlier release.
     */
    readonly items?: readonly SplitItem[];
    readonly repo?: string;
    readonly language?: string;
    readonly force?: boolean;
}
/** One paper of a split pass, with the optional rubric that the caller referenced for it. */
export interface SplitItem {
    readonly paper: string;
    /** The absolute path of the canonical rubric, when the caller names one. */
    readonly rubrics?: string;
}
/** The result of one paper inside a forward pass. */
export interface ForwardSessionResult {
    readonly paper: string;
    /** The rubric copy, relative to the paper workspace. An empty string means no rubric. */
    readonly rubrics: string;
    readonly sessionId: string;
    readonly workspace: string;
    readonly status: RunStatus;
    readonly evaluationDirectory: string;
    readonly evolutionDirectory: string;
    /** The loss of this paper. Null when the evaluation record is absent or invalid. */
    readonly loss: number | null;
    readonly stages: readonly StageRecord[];
    readonly summary: string;
    readonly error: string;
}
/** The result of a forward pass. */
export interface ForwardResult {
    /** True when the plugin asked for input and made no file change. */
    readonly asked: boolean;
    readonly appData: string;
    readonly split: Split;
    readonly sessions: readonly ForwardSessionResult[];
    /** The mean loss of the papers that carry a loss. */
    readonly loss: number | null;
    readonly message: string;
}
/** The result of a validation pass. */
export interface ValidationResult {
    readonly asked: boolean;
    readonly appData: string;
    readonly sessions: readonly ForwardSessionResult[];
    readonly loss: number | null;
    /** Absent when the plugin asked for input. */
    readonly report?: ValidationReport;
    readonly message: string;
}
/** The result of a test pass. */
export interface TestResult {
    readonly asked: boolean;
    readonly appData: string;
    readonly sessions: readonly ForwardSessionResult[];
    readonly loss: number | null;
    /** Absent when the plugin asked for input. */
    readonly report?: TestReport;
    readonly message: string;
}
/** Options for one feedback pass. */
export interface FeedbackOptions {
    readonly appData?: string;
    readonly items: readonly FeedbackItem[];
}
/** Options for one manual resume of an interrupted session. */
export interface ResumeOptions {
    readonly appData?: string;
    /** A session identifier or a 1-based session index. An empty string selects the latest. */
    readonly sessionId?: string;
    /** The stage to continue. An empty string selects the stage where the session stopped. */
    readonly stage?: string;
}
/** The result of one manual resume. */
export interface ResumeResult {
    readonly asked: boolean;
    readonly appData: string;
    readonly sessions: readonly ForwardSessionResult[];
    /** The stage that the resume continued. An empty string means no stage needed work. */
    readonly stage: StageId | "";
    readonly message: string;
}
/** Options for one backward pass. */
export interface BackwardOptions {
    readonly appData?: string;
    readonly sessionIds: readonly string[];
    readonly all?: boolean;
    readonly force?: boolean;
}
/** One session that the backward pass applied. */
export interface BackwardSessionResult {
    readonly sessionId: string;
    readonly topic: string;
    readonly status: RunStatus;
    readonly configVersion: number;
    readonly summary: string;
    readonly error: string;
}
/** The result of a backward pass. */
export interface BackwardResult {
    /** True when the plugin listed the candidates and made no file change. */
    readonly asked: boolean;
    readonly appData: string;
    readonly pending: readonly PendingEvolution[];
    readonly sessions: readonly BackwardSessionResult[];
    readonly message: string;
}
/** One artifact check. */
export interface ArtifactCheck {
    readonly name: string;
    readonly ok: boolean;
    readonly detail: string;
    /**
     * Whether the check is advisory.
     *
     * An advisory check reports an observation and never fails the audit. The write boundary check
     * is advisory, because a task can need a write outside the roots.
     */
    readonly advisory?: boolean;
}
/** One metric value. */
export interface MetricValue {
    readonly name: string;
    readonly value: number;
    readonly target: number;
    readonly unit: "percent" | "count" | "ratio";
    readonly ok: boolean;
    readonly detail: string;
}
/** One scorecard. */
export interface Scorecard {
    readonly sessionId: string;
    readonly generatedAt: string;
    readonly ok: boolean;
    readonly metrics: readonly MetricValue[];
    readonly artifacts: readonly ArtifactCheck[];
    /** The learning record of this session, when the pass wrote one. */
    readonly learning?: LearningRecord;
    /** The active running time of each subagent and the human-hour estimate. */
    readonly effort?: readonly EffortComparison[];
}
/** The result of an audit. */
export interface AuditResult {
    readonly ok: boolean;
    readonly appData: string;
    readonly sessionId: string;
    readonly scorecard: Scorecard;
    readonly reportPath: string;
    readonly message: string;
}
/** The result of a status query. */
export interface StatusResult {
    readonly appData: string;
    readonly workspace: string;
    readonly pendingEvolutions: readonly PendingEvolution[];
    readonly lastSession?: SessionRecord;
    readonly training: TrainingState;
    readonly message: string;
}
/** The result of a configuration operation. */
export interface ConfigResult {
    readonly subagent: string;
    readonly version: number;
    readonly value: unknown;
    readonly warnings: readonly string[];
    readonly message: string;
}
/** One stage time limit as the settings page shows it. */
export interface TimeLimitInfo {
    readonly stage: StageId;
    readonly label: string;
    readonly overrideSeconds: number;
    readonly defaultSeconds: number;
    readonly effectiveSeconds: number;
}
/** The information that the settings page shows. */
export interface SettingsInfo {
    readonly appDataRoot: string;
    readonly configuredRoot: string;
    readonly effectiveRoot: string;
    readonly defaultRoot: string;
    readonly exists: boolean;
    readonly initialized: boolean;
    readonly seedDirectory: string;
    readonly seedFiles: number;
    readonly stageTimeLimits: Readonly<Record<StageId, number>>;
    readonly timeLimits: readonly TimeLimitInfo[];
    readonly rollback: RollbackInfo;
    readonly budget: TimeBudgetInfo;
    /** The number of consecutive missed changes that counts as a stalled learning loop. */
    readonly stallStreakLimit: number;
}
/** The rollback policy of the validation split. */
export interface RollbackInfo {
    /** The streak threshold from the settings page. A value of 0 means "use the configuration". */
    readonly overrideStreak: number;
    /** The streak threshold from `configs_ro/v<N>/paperloop.json`. */
    readonly defaultStreak: number;
    /** The streak threshold that the next validation pass uses. */
    readonly effectiveStreak: number;
}
/**
 * The reference budgets of the plugin, in seconds.
 *
 * A budget is a plan and a bookmark. No budget stops a subagent, so the numbers tell a human
 * what to expect instead of what the plugin enforces.
 */
export interface TimeBudgetInfo {
    /** The reference wall clock of a forward pass. */
    readonly forwardSeconds: number;
    /** The sum of the effective stage reference limits of stages 1 to 7. */
    readonly stageTotalSeconds: number;
    /** The shared budget of the exploration rounds. */
    readonly explorationSeconds: number;
    /** The reference wall clock of a validation pass. */
    readonly validationSeconds: number;
    /** The reference wall clock of a test pass. */
    readonly testSeconds: number;
}
/** The prompt input of one stage. */
export interface StagePromptInput {
    readonly stage: StageId;
    readonly layout: PaperLoopLayout;
    readonly rsi: RsiConfig;
    readonly paperloop: PaperLoopConfig;
    readonly state: RunState;
    readonly subagent: SubagentConfig;
    readonly previousStages: readonly StageRecord[];
    readonly evaluationDirectory: string;
    readonly evolutionDirectory: string;
}
/** The input of a forward pass that a service method receives. */
export interface ForwardRequest {
    readonly papers: readonly string[];
    readonly repo?: string;
    readonly appData?: string;
    readonly language?: string;
    readonly force?: boolean;
}
/** The input of a backward pass that a service method receives. */
export interface BackwardRequest {
    readonly sessionIds: readonly string[];
    readonly all?: boolean;
    readonly appData?: string;
    readonly force?: boolean;
}
/** The live app-data facts that the help manual reports to the user. */
export interface HelpSnapshot {
    readonly appData: string;
    readonly exists: boolean;
    readonly initialized: boolean;
    readonly parameterVersion: number;
    readonly sessions: number;
    readonly pendingEvolutions: number;
    readonly lastSessionId: string;
    readonly lastSessionStatus: string;
    readonly configuredRoot: string;
    readonly stageTimeLimitSeconds: Readonly<Record<StageId, number>>;
}
/** The content of an app-data directory that a reset would delete. */
export interface AppDataInventory {
    readonly appData: string;
    readonly exists: boolean;
    readonly sessions: number;
    readonly evaluations: number;
    readonly pendingEvolutions: number;
    readonly appliedEvolutions: number;
    readonly parameterVersions: number;
    readonly lastSessionId: string;
}
/** The identifier of one OpenAI sampling parameter. */
export type SamplingParameterId = "temperature" | "topP" | "presencePenalty" | "frequencyPenalty" | "maxTokens" | "n" | "seed" | "logprobs" | "topLogprobs";
/** The configured value of every OpenAI sampling parameter. */
export interface SamplingParameters {
    readonly temperature: number;
    readonly topP: number;
    readonly presencePenalty: number;
    readonly frequencyPenalty: number;
    readonly maxTokens: number;
    readonly n: number;
    readonly seed: number;
    readonly logprobs: number;
    readonly topLogprobs: number;
}
/** The accepted range and the largest accepted move of one sampling parameter. */
export interface SamplingLimit {
    readonly minimum: number;
    readonly maximum: number;
    /** The largest accepted change of the value in one parameters version. */
    readonly maxStep: number;
    /** True when the value must be a whole number. */
    readonly integer: boolean;
}
/** The accepted range and step size of every sampling parameter. */
export type SamplingLimits = Readonly<Record<SamplingParameterId, SamplingLimit>>;
/** One statement of one prompt list. */
export interface PromptStatement {
    /** The stable identifier of the statement. A later statement must not reuse it. */
    readonly id: string;
    /** The statement text. */
    readonly text: string;
    /** The parameters version that added the statement. Version 0 is the seed. */
    readonly addedAtVersion: number;
}
/**
 * The constitution of one subagent.
 *
 * The constitution is read-only. It states the limits that the Evolver must obey and the
 * statements that no evolution may remove. The plugin loads it before it spawns a subagent, so a
 * read-write configuration that leaves its limits fails validation instead of reaching a model.
 */
/** The read-only schedule of the short-run loss of one subagent. */
export interface ShortRunLossSchedule {
    /** The smallest weight of the short-run loss. */
    readonly floor: number;
    /** The largest weight of the short-run loss. */
    readonly ceiling: number;
    /** The weight of the short-run loss of the first shot. */
    readonly initial: number;
    /** The factor that one shot applies to the weight of the short-run loss. */
    readonly decayMultiplierAfterEachShot: number;
    /** The weight of each short-run aspect inside the short-run loss. */
    readonly aspectWeights: LossWeightMap;
}
export interface SubagentConstitution {
    readonly schemaVersion: number;
    readonly name: SubagentName;
    /** The title of the subagent in a report. */
    readonly title: string;
    readonly samplingLimits: SamplingLimits;
    /** The read-only schedule that blends the short-run loss with the long-run loss. */
    readonly shortRunLoss: ShortRunLossSchedule;
    /** The largest number of statements that one subagent may append over its whole life. */
    readonly maxPromptAppendCount: number;
    /** The largest accepted change of one level-2 loss weight in one parameters version. */
    readonly lossWeightMaxStep: number;
    /** The statements that every prompt of the subagent carries. */
    readonly statements: readonly PromptStatement[];
}
/** One measured aspect of the level-3 loss of one subagent. */
export interface LevelThreeAspectDefinition {
    /** The aspect identifier. It is the key of the weight inside the level-2 loss. */
    readonly id: string;
    /** The statement that a reader reads to know what the aspect measures. */
    readonly statement: string;
    /** The identifier of the measurement that the plugin runs. */
    readonly measurement: string;
}
/** The level-3 aspect definitions of every subagent. */
export type LevelThreeDefinitions = Readonly<Record<SubagentName, readonly LevelThreeAspectDefinition[]>>;
/**
 * The definition of the three loss levels.
 *
 * The level-1 weights, the level-2 weights, and the level-3 aspect list are configuration. The
 * read-only definition names the aspects and the largest accepted move of one level-1 weight. A
 * level-1 weight itself lives in the read-write tree, because the Evolver moves it.
 */
export interface LossDefinitionDocument {
    readonly schemaVersion: number;
    /** The largest accepted change of one level-1 weight in one parameters version. */
    readonly levelOneMaxStep: number;
    /** The level-3 aspects of every subagent. */
    readonly levelThree: LevelThreeDefinitions;
}
/** The weights of one level of the loss. */
export type LossWeightMap = Readonly<Record<string, number>>;
/** One measured level-3 aspect. */
export interface LevelThreeReading {
    readonly aspect: string;
    /** The measured quality, from zero to one. A larger value is better. */
    readonly quality: number;
    /** The aspect loss, from zero to one. A smaller value is better. */
    readonly loss: number;
    /** True when the plugin measured the aspect from a file of the session. */
    readonly measured: boolean;
    /** One sentence that states what the plugin found. */
    readonly detail: string;
}
/** The level-2 loss of one subagent and the level-3 readings that produced it. */
export interface LevelTwoReading {
    readonly subagent: SubagentName;
    /** The blended loss of the subagent, from zero to one. */
    readonly loss: number;
    /** The weight of the short-run loss of this shot. */
    readonly shortRunWeight: number;
    /** The short-run loss, which falls as the prompts and the configuration grow. */
    readonly shortRunLoss: number;
    /** The long-run loss, which is the weighted mean of the artifact aspects. */
    readonly longRunLoss: number;
    /** The two short-run readings, in report order. */
    readonly shortRunAspects: readonly LevelThreeReading[];
    readonly weights: LossWeightMap;
    readonly aspects: readonly LevelThreeReading[];
    /** The change from the reference version. Absent when no reference exists. */
    readonly delta?: number;
    readonly shrunkDelta?: number;
    readonly verdict?: LearningVerdict;
}
/** The level-1 loss of the whole agentic system. */
export interface LevelOneReading {
    readonly loss: number;
    readonly weights: LossWeightMap;
    /** The parameters version that the comparison uses, or -1 when no reference exists. */
    readonly referenceVersion: number;
    readonly delta?: number;
    readonly shrunkDelta?: number;
    readonly standardError?: number;
    readonly verdict?: LearningVerdict;
}
/** The three levels of one loss reading. */
export interface LossLevelsRecord {
    readonly schemaVersion: number;
    /** The number of shots that the split already ran before this reading. */
    readonly shots: number;
    readonly levelOne: LevelOneReading;
    readonly levelTwo: readonly LevelTwoReading[];
    /** The number of statements that each subagent appended over its whole life. */
    readonly promptGrowth: Readonly<Record<SubagentName, number>>;
    readonly at: string;
}
