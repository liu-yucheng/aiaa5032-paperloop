/** Domain types shared by the PaperLoop service, runner, and tools. */
export type StageId = "runtime" | "reprod_code" | "reprod_report" | "innov_code" | "innov_report" | "self_eval" | "self_evolve";
export type SubagentName = "runtime" | "coder" | "researcher" | "evaluator" | "evolver";
export type StageStatus = "pending" | "running" | "ok" | "retry" | "blocked" | "skipped" | "failed" | "cancelled";
export type RunStatus = "running" | "completed" | "blocked" | "cancelled" | "failed";
export type InterventionKind = "missing_link" | "environment_fault" | "parameter_override" | "agent_crash" | "content_edit" | "rollback";
/** Token cost of one stage attempt. All counts are non-negative integers. */
export interface StageTokenUsage {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cacheReadTokens: number;
    readonly cacheWriteTokens: number;
    readonly reasoningTokens: number;
    /** Input, cache read, cache write, and output tokens. Reasoning is a subset of output. */
    readonly totalTokens: number;
    /** Number of model calls that reported a token count. */
    readonly calls: number;
}
export interface StageAttempt {
    readonly attempt: number;
    readonly status: StageStatus;
    readonly startedAt: string;
    readonly endedAt: string;
    readonly durationMilliseconds: number;
    readonly childId: string;
    readonly provider: string;
    readonly summary: string;
    readonly error: string;
    readonly resultText: string;
    /** Absent when the host reported no token count for this attempt. */
    readonly tokenUsage?: StageTokenUsage;
}
export interface StageRecord {
    readonly id: StageId;
    status: StageStatus;
    readonly attempts: StageAttempt[];
    startedAt: string;
    endedAt: string;
    summary: string;
    error: string;
}
export interface Intervention {
    readonly id: string;
    readonly kind: InterventionKind;
    readonly stage: StageId;
    readonly at: string;
    readonly minutes: number;
    readonly note: string;
    resolved: boolean;
}
export interface RunState {
    readonly schemaVersion: number;
    readonly runId: string;
    status: RunStatus;
    readonly appData: string;
    readonly workspace: string;
    paper: string;
    repo: string;
    readonly language: string;
    readonly evalVersion: number;
    readonly configVersion: number;
    readonly createdAt: string;
    updatedAt: string;
    currentStage: string;
    readonly stages: Record<StageId, StageRecord>;
    readonly interventions: Intervention[];
    notes: string[];
}
export interface RsiConfig {
    readonly schemaVersion: number;
    readonly self_evaluation_enabled: boolean;
    readonly self_evolution_enabled: boolean;
    readonly maxRetries: number;
    readonly codeTimeLimitSeconds: number;
    /** Default time limit of each stage, in seconds. */
    readonly stageTimeLimitSeconds: Partial<Record<StageId, number>>;
    readonly evaluation: {
        readonly paperCount: number;
        readonly sessionCount: number;
        readonly taskCompletionRateTarget: number;
        readonly reportCompileRateTarget: number;
        readonly mediaValidityRateTarget: number;
        readonly outputParityTargetPercent: number;
        readonly rubricAgreementTarget: number;
    };
}
export interface LlmConfig {
    readonly provider: string;
    readonly model: string;
    readonly reasoningEffort: string;
    readonly maxTokens: number;
    readonly temperature: number;
}
export interface SubagentConfig {
    readonly schemaVersion: number;
    readonly name: SubagentName;
    readonly title: string;
    readonly description: string;
    readonly llm: LlmConfig;
    readonly prompt: {
        readonly role: string;
        readonly task: string;
        readonly extra: string;
    };
    readonly skills: readonly string[];
    readonly tools: readonly string[];
    readonly memories: readonly string[];
}
export interface PaperLoopConfig {
    readonly schemaVersion: number;
    readonly language: string;
    readonly agentProvider: string;
    readonly maxRunMinutes: number;
    readonly audit: {
        readonly runTypst: boolean;
        readonly runMediaScripts: boolean;
        readonly maxMediaPixels: number;
    };
    readonly report: {
        readonly paperSize: string;
        readonly marginMillimeters: number;
        readonly lineSpacing: number;
        readonly citationStyle: string;
    };
}
export interface StageDefinition {
    readonly id: StageId;
    readonly number: number;
    readonly title: string;
    readonly subagent: SubagentName;
    readonly historyName: string;
    readonly timeLimitSeconds: number;
    readonly summary: string;
}
export interface StageValidation {
    readonly passed: boolean;
    readonly summary: string;
    readonly missing: readonly string[];
}
export interface SubagentRunOutcome {
    readonly childId: string;
    readonly provider: string;
    readonly resultText: string;
    readonly structured: unknown;
    readonly stopReason: string;
    readonly diagnostic: string;
    readonly timedOut: boolean;
    readonly durationMilliseconds: number;
    readonly error: string;
    /** Absent when the host reported no token count for this attempt. */
    readonly tokenUsage?: StageTokenUsage;
}
export interface ParsedStageResult {
    readonly status: "OK" | "RETRY" | "BLOCKED";
    readonly summary: string;
    readonly artifacts: readonly string[];
    readonly notes: readonly string[];
    readonly retryReason: string;
}
export interface StageExecutionResult {
    readonly stage: StageId;
    readonly status: StageStatus;
    readonly attempts: readonly StageAttempt[];
    readonly summary: string;
    readonly error: string;
}
export interface AuditCheck {
    readonly name: string;
    readonly kind: "artifact" | "quality" | "info";
    readonly passed: boolean;
    readonly detail: string;
    readonly path: string;
}
export interface AuditMetrics {
    readonly taskCompletionRate: number;
    readonly humanInterventionBurden: number;
    readonly delegationCompletionCostMinutes: number;
    readonly maxDelegationEventMinutes: number;
    readonly outputParityPercent: number;
    readonly reportCompileRate: number;
    readonly mediaValidityRate: number;
    readonly rubricAgreement: number;
}
export interface AuditResult {
    readonly ok: boolean;
    readonly appData: string;
    readonly evalVersion: number;
    readonly checks: readonly AuditCheck[];
    readonly metrics: AuditMetrics;
    readonly scorecardPath: string;
    readonly message: string;
}
export interface SetupResult {
    readonly ok: boolean;
    readonly appData: string;
    readonly workspace: string;
    readonly configVersion: number;
    readonly created: readonly string[];
    readonly notes: readonly string[];
}
export interface RunResult {
    readonly ok: boolean;
    readonly runId: string;
    readonly status: RunStatus;
    readonly appData: string;
    readonly workspace: string;
    readonly evalVersion: number;
    readonly configVersion: number;
    readonly currentStage: string;
    readonly stages: readonly StageExecutionResult[];
    readonly summary: string;
}
export interface StatusResult {
    readonly ok: boolean;
    readonly initialized: boolean;
    readonly appData: string;
    readonly workspace: string;
    readonly runId: string;
    readonly status: RunStatus | "not_started";
    readonly currentStage: string;
    readonly evalVersion: number;
    readonly configVersion: number;
    readonly stages: readonly StageExecutionResult[];
    readonly interventions: number;
    readonly artifacts: readonly AuditCheck[];
}
export interface StageTimeLimitInfo {
    readonly stage: StageId;
    readonly setting: string;
    readonly label: string;
    readonly overrideSeconds: number;
    readonly defaultSeconds: number;
    readonly effectiveSeconds: number;
}
export interface SettingsInfo {
    readonly configuredRoot: string;
    readonly effectiveRoot: string;
    readonly defaultRoot: string;
    readonly exists: boolean;
    readonly initialized: boolean;
    readonly timeLimits: readonly StageTimeLimitInfo[];
}
export interface ConfigResult {
    readonly ok: boolean;
    readonly action: string;
    readonly version: number;
    readonly subagent: string;
    readonly files: readonly string[];
    readonly configJson: string;
    readonly message: string;
}
export interface SetupOptions {
    readonly appData: string;
    readonly workspace?: string;
    readonly paper?: string;
    readonly repo?: string;
    readonly language?: string;
    readonly force?: boolean;
}
export interface RunOptions {
    readonly appData: string;
    readonly from?: StageId;
    readonly through?: StageId;
    readonly resume?: boolean;
    readonly force?: boolean;
    readonly dryRun?: boolean;
    readonly paper?: string;
    readonly repo?: string;
}
export interface StageOptions {
    readonly appData: string;
    readonly stage: StageId;
    readonly paper?: string;
    readonly repo?: string;
}
