// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Stage orchestration with bounded retries and durable state. */

import { createHash } from "node:crypto";
import path from "node:path";

import {
  DIRECTION_TAIL_CHARACTERS,
  FORWARD_PASS_SECONDS,
  INSTRUCTION_PAGE_EXTENSION,
  INTERVENTION_LABELS,
  INTERVENTION_WEIGHTS,
  ASSET_ANIMATION_MAX_FPS,
  ASSET_ANIMATION_MAX_HEIGHT,
  ASSET_ANIMATION_MAX_SECONDS,
  ASSET_ANIMATION_MAX_WIDTH,
  ASSET_IMAGE_MAX_HEIGHT,
  ASSET_IMAGE_MAX_WIDTH,
  MAX_REPAIR_PASSES,
  PROMPTS_FILE_NAME,
  REPORT_HTML_FILE_NAME,
  REPORT_MINIMUM_BYTES,
  REPRODUCTION_FINGERPRINT_FILE_NAME,
  SCALE_FLAGS,
  STAGE_BY_ID,
  STAGE_IDS,
  STAGE_INDEX,
  STATE_SCHEMA_VERSION,
  SUBAGENT_NAMES,
  defaultSubagentConfig,
  isCoderSourcePath,
} from "./constants.js";
import { PaperLoopError, errorMessage, isRecord } from "./errors.js";
import {
  ensureDir,
  fileSha256,
  listFiles,
  pathExists,
  ASSET_EXTENSIONS,
  readJsonFile,
  readTextFile,
  validateAsset,
  validateHtmlPage,
  validatePdf,
  writeJsonFile,
  type AssetLimits,
} from "./files.js";
import {
  latestVersion,
  loadSubagentConfig,
  nextVersion,
  readSubagentConfigAtVersion,
} from "./config.js";
import type { Agent, PluginContext } from "./dsh.js";
import { DEFAULT_EVALUATOR_WEIGHTS, weightStepProblems } from "./weights.js";
import { validateSelfEvaluation } from "./evaluation.js";
import { externalEnvironmentProblems } from "./environment.js";
import { workspaceHygieneProblems } from "./hygiene.js";
import type { PaperLoopLayout } from "./paths.js";
import { rubricStageLines, type ReferencedRubric } from "./rubrics.js";
import { toPromptPath } from "./paths.js";
import { recordResearchObservation, researchFeedback, RESEARCH_POLICY_CONTEXT } from "./researchObservation.js";
import { applyResearchTrial, runResearchTrial, type ResearchTrial } from "./researchLearning.js";
import { learningEvidence } from "./effects.js";
import { renderStagePrompt } from "./prompts.js";
import {
  appendOnlyProblems,
  appendedStatementCount,
  defaultLevelOneWeights,
  levelWeightProblems,
  normalizePromptStatements,
  readConstitution,
  readLossDefinitions,
  samplingProblems,
  statementIdentityProblems,
} from "./constitution.js";
import { readLevelWeights } from "./lossLevels.js";
import { parseJsonc } from "./jsonc.js";
import { runtimeRequiredFiles } from "./runtime.js";
import {
  chargedSeconds,
  resolveSpeedProfile,
  resolveTimeLimitPolicy,
  scaleTimeLimit,
  type ResolvedTimeLimitPolicy,
  type SpeedProfileInput,
} from "./speedProfile.js";
import { runStageSubagent } from "./subagents.js";
import {
  MIN_STAGE_TIME_LIMIT_SECONDS,
  exceededSoftLimit,
  formatTimeLimit,
  minimumStageSeconds,
  resolveStageTimeBudget,
  type StageTimeBudget,
} from "./timeLimits.js";
import type {
  ExplorationDecision,
  FeedbackRecord,
  Intervention,
  InterventionKind,
  PaperLoopConfig,
  ParsedStageResult,
  RunResult,
  RunState,
  RsiConfig,
  SpeedProfile,
  StageAttempt,
  StageDefinition,
  StageExecutionResult,
  StageId,
  PromptStatement,
  SubagentName,
  StageInterruption,
  StageRecord,
  StageStatus,
  StageValidation,
  TimeLimitEvent,
} from "./types.js";

export interface RunnerOptions {
  /** Select the caller one-shot policy without changing the native loss schedule. */
  readonly evaluatorOneShotEnabled?: boolean;
  /** The rubric that the caller referenced for this paper. Absent when the caller names none. */
  readonly rubric?: ReferencedRubric;
  readonly ctx: PluginContext;
  readonly agent: Agent;
  readonly layout: PaperLoopLayout;
  readonly rsi: RsiConfig;
  readonly paperloop: PaperLoopConfig;
  readonly state: RunState;
  readonly signal: AbortSignal;
  readonly force: boolean;
  /** Settings overrides for the stage time limits, in seconds. */
  readonly timeLimitOverrides?: Partial<Record<StageId, number>>;
  /**
   * The machine speed of this pass.
   *
   * A missing value uses the anchor profile, so the shipped time limits apply unchanged. A
   * session records the resolved profile in its state, so a reader can tell which limits applied.
   */
  readonly speedProfileInput?: SpeedProfileInput;
  /** Human feedback that the evaluator must address in this pass. */
  readonly feedback?: readonly FeedbackRecord[];
  /**
   * The wall-clock budget of this pass, in seconds.
   *
   * A missing value uses `FORWARD_PASS_SECONDS`. A backward pass passes
   * `BACKWARD_PASS_SECONDS`. A validation pass and a test pass pass a shorter budget, because
   * neither writes a gradient.
   */
  readonly deadlineSeconds?: number;
  /**
   * The stage that a manual resume continues.
   *
   * The runner adds a resume section to the prompt of that stage and it offers the subagent
   * session of the earlier attempt to the provider. Every later stage runs as usual.
   */
  readonly resumeFrom?: ResumePoint;
}

/** The point where a manual resume continues a session. */
export interface ResumePoint {
  readonly stage: StageId;
  /** The subagent session of the interrupted attempt. An empty string means none. */
  readonly childId: string;
  /** The subagent provider of the interrupted attempt. An empty string means none. */
  readonly provider: string;
  /** The cause of the stop: a manual interrupt or an automatic failure. */
  readonly interruption: StageInterruption;
  /** The human message that the resume prompt must carry. */
  readonly reason: string;
}

/** Create the initial record map for a new session. */
export function initialStageRecords(): Record<StageId, StageRecord> {
  const records = {} as Record<StageId, StageRecord>;
  for (const id of STAGE_IDS) {
    records[id] = emptyStageRecord(id);
  }
  return records;
}

/** Build one empty stage record. */
export function emptyStageRecord(id: StageId): StageRecord {
  return {
    id,
    status: "pending",
    attempts: 0,
    startedAt: "",
    finishedAt: "",
    summary: "",
    error: "",
    artifacts: [],
    childId: "",
    provider: "",
    interruption: "",
    resumes: 0,
    repairs: 0,
    overrunSeconds: 0,
  };
}

/** Fill the resume fields of a record that an earlier plugin version wrote. */
function normalizeStageRecord(value: unknown, id: StageId): StageRecord {
  const record = isRecord(value) ? value : {};
  const status = typeof record["status"] === "string" ? (record["status"] as StageStatus) : "pending";
  return {
    id,
    status,
    attempts: typeof record["attempts"] === "number" ? record["attempts"] : 0,
    startedAt: typeof record["startedAt"] === "string" ? record["startedAt"] : "",
    finishedAt: typeof record["finishedAt"] === "string" ? record["finishedAt"] : "",
    summary: typeof record["summary"] === "string" ? record["summary"] : "",
    error: typeof record["error"] === "string" ? record["error"] : "",
    artifacts: stringArray(record["artifacts"]),
    childId: typeof record["childId"] === "string" ? record["childId"] : "",
    provider: typeof record["provider"] === "string" ? record["provider"] : "",
    interruption:
      record["interruption"] === "manual" ||
      record["interruption"] === "network" ||
      record["interruption"] === "automatic"
        ? record["interruption"]
        : "",
    resumes: typeof record["resumes"] === "number" ? record["resumes"] : 0,
    repairs: typeof record["repairs"] === "number" ? record["repairs"] : 0,
    overrunSeconds: typeof record["overrunSeconds"] === "number" ? record["overrunSeconds"] : 0,
  };
}

/** Read the recorded time limit events of a state that an earlier version wrote. */
function normalizeTimeLimitEvents(value: unknown): TimeLimitEvent[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const events: TimeLimitEvent[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) {
      continue;
    }
    const stage = raw["stage"];
    const outcome = raw["outcome"];
    if (typeof stage !== "string" || (outcome !== "kept" && outcome !== "stopped")) {
      continue;
    }
    events.push({
      stage: stage as StageId,
      attempt: typeof raw["attempt"] === "number" ? raw["attempt"] : 0,
      softSeconds: typeof raw["softSeconds"] === "number" ? raw["softSeconds"] : 0,
      hardSeconds: typeof raw["hardSeconds"] === "number" ? raw["hardSeconds"] : 0,
      elapsedSeconds: typeof raw["elapsedSeconds"] === "number" ? raw["elapsedSeconds"] : 0,
      outcome,
      at: typeof raw["at"] === "string" ? raw["at"] : "",
    });
  }
  return events;
}

/** Build a fresh session state. */
export async function createRunState(
  layout: PaperLoopLayout,
  paper: string,
  repo: string,
  topic: string,
  paperFileName: string,
  language: string,
): Promise<RunState> {
  const now = new Date().toISOString();
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    sessionId: layout.sessionId,
    status: "running",
    appData: layout.appData,
    workspace: layout.workspace,
    paper,
    paperFileName,
    repo,
    topic,
    language,
    // The run state names the parameters version that exists on disk, so the
    // split ledger, the checkpoint, and the change record of a pass all agree.
    configVersion: Math.max(0, await latestVersion(layout.configsReadWrite)),
    evaluationDirectory: layout.evaluationDirectory,
    evolutionDirectory: layout.evolutionDirectory,
    createdAt: now,
    updatedAt: now,
    currentStage: "",
    stages: initialStageRecords(),
    interventions: [],
    timeLimitEvents: [],
    notes: [],
  };
}

/** Read the session state. Return undefined when the file is absent or invalid. */
export async function readRunState(layout: PaperLoopLayout): Promise<RunState | undefined> {
  const value = await readJsonFile<RunState>(layout.currentRunFile);
  if (value === undefined || !isRecord(value) || value.schemaVersion !== STATE_SCHEMA_VERSION) {
    return undefined;
  }
  if (typeof value.sessionId !== "string" || !isRecord(value.stages)) {
    return undefined;
  }
  const stages = {} as Record<StageId, StageRecord>;
  for (const id of STAGE_IDS) {
    stages[id] = normalizeStageRecord(value.stages[id], id);
  }
  return { ...value, stages, timeLimitEvents: normalizeTimeLimitEvents(value.timeLimitEvents) };
}

/** Save the session state. */
export async function saveRunState(layout: PaperLoopLayout, state: RunState): Promise<void> {
  await ensureDir(layout.state);
  await writeJsonFile(layout.currentRunFile, state);
}

/** Read the exploration decision. Return undefined when the file is absent. */
export async function readExplorationDecision(
  layout: PaperLoopLayout,
): Promise<ExplorationDecision | undefined> {
  const value = await readJsonFile<unknown>(layout.explorationDecision);
  if (!isRecord(value)) {
    return undefined;
  }
  const round = typeof value["round"] === "number" ? value["round"] : Number.NaN;
  if (!Number.isFinite(round)) {
    return undefined;
  }
  return {
    schemaVersion: 1,
    round,
    exploreMore: value["exploreMore"] === true,
    selectedDirection:
      typeof value["selectedDirection"] === "string" ? value["selectedDirection"] : "",
    reason: typeof value["reason"] === "string" ? value["reason"] : "",
  };
}

/** Return the current wall-clock time, in seconds. */
function clockSeconds(): number {
  return Date.now() / 1000;
}

/** Run a list of stages for one session. */
export class PaperLoopRunner {
  private readonly options: RunnerOptions;
  private readonly startedAtSeconds: number;
  /** The resolved machine profile that scales each soft time limit. */
  private readonly speed: SpeedProfile;
  /** The resolved time limit policy of this pass. */
  private readonly timeLimitPolicy: ResolvedTimeLimitPolicy;
  /** The setup credit that each stage has earned, in seconds. */
  private readonly setupCredits = new Map<StageId, number>();
  private initialConfigVersion = 0;
  private explorationRound = 0;
  private explorationSeconds = 0;
  private explorationStopped = false;

  constructor(options: RunnerOptions) {
    this.options = options;
    this.startedAtSeconds = clockSeconds();
    this.timeLimitPolicy = resolveTimeLimitPolicy(options.rsi);
    this.speed = resolveSpeedProfile(
      options.speedProfileInput ?? { latencyMilliseconds: 0, tokensPerSecond: 0 },
      this.timeLimitPolicy,
    );
    options.state.speedProfile = this.speed;
  }

  /** Execute the given stages in order and return the pass summary. */
  async run(stages: readonly StageDefinition[]): Promise<RunResult> {
    const { state } = this.options;
    this.initialConfigVersion = await latestVersion(this.options.layout.configsReadWrite);
    state.status = "running";
    state.updatedAt = new Date().toISOString();
    await saveRunState(this.options.layout, state);

    const managesExploration = stages.some(stage => stage.id === "reproduction_report");
    const queue = stages.filter(stage => !managesExploration || stage.id !== "exploration_code");
    const resumed = this.options.resumeFrom?.stage;
    if (resumed === "exploration_code" || resumed === "reproduction_report") {
      const history = path.join(
        this.options.layout.history,
        state.sessionId,
        STAGE_BY_ID[resumed].historyName + ".json",
      );
      const attempts = await readJsonFile<{ round?: number }[]>(history);
      const decision = await readExplorationDecision(this.options.layout);
      const lastRound = Array.isArray(attempts) ? attempts.at(-1)?.round : undefined;
      this.explorationRound = lastRound ?? Math.max(0, (decision?.round ?? -1) + 1);
    }
    let executed = 0;
    for (let index = 0; index < queue.length; index += 1) {
      const stage = queue[index];
      if (stage === undefined) {
        break;
      }
      if (this.options.signal.aborted) {
        state.status = "cancelled";
        break;
      }
      const existing = state.stages[stage.id];
      if (isExplorationStage(stage.id) && this.explorationStopped) {
        continue;
      }
      const repeatedRound = isRoundStage(stage.id) && this.explorationRound > 0;
      if (!this.options.force && !repeatedRound && existing.status === "ok") {
        continue;
      }
      if (isDisabled(stage, this.options.rsi)) {
        this.markSkipped(stage, disabledReason(stage, this.options.rsi));
        await saveRunState(this.options.layout, state);
        continue;
      }
      if (this.isBeyondDeadline()) {
        state.status = "pending";
        state.notes.push(
          `The pass used its ${this.deadlineSeconds()}-second wall-clock budget before ` +
            `${stage.id}. Run /paperloop_resume to continue from this stage.`,
        );
        break;
      }
      const remainingSeconds = this.remainingSeconds();
      const minimumSeconds = minimumStageSeconds(stage.id);
      if (remainingSeconds < minimumSeconds) {
        state.status = "pending";
        state.notes.push(
          `The pass stopped before ${stage.id}: ${Math.max(0, Math.round(remainingSeconds))} ` +
            `seconds remains of the ${this.deadlineSeconds()}-second wall-clock budget, and the ` +
            `stage needs at least ${minimumSeconds} seconds. Run /paperloop_resume to continue ` +
            `from this stage.`,
        );
        await saveRunState(this.options.layout, state);
        break;
      }
      state.currentStage = stage.id;
      state.updatedAt = new Date().toISOString();
      await saveRunState(this.options.layout, state);

      const startedAt = clockSeconds();
      const record = await this.runStage(stage);
      if (isRoundStage(stage.id)) {
        this.explorationSeconds += clockSeconds() - startedAt;
      }
      executed += 1;
      state.stages[stage.id] = record;
      state.updatedAt = new Date().toISOString();
      await saveRunState(this.options.layout, state);

      if (record.status === "blocked") {
        state.status = "blocked";
        break;
      }
      if (record.status === "pending") {
        state.status = "pending";
        break;
      }
      if (record.status === "failed" || record.status === "cancelled") {
        state.status = record.status;
        break;
      }
      if (record.status !== "ok") {
        continue;
      }
      if (stage.id === "exploration_code") {
        queue.splice(index + 1, 0, STAGE_BY_ID["reproduction_report"]);
      }
      if (stage.id === "reproduction_report") {
        const decision = await readExplorationDecision(this.options.layout);
        const nextRound = this.explorationRound + 1;
        const wantsRound = decision !== undefined && decision.exploreMore;
        if (!wantsRound) {
          const reason =
            decision === undefined
              ? "The reproduction analysis wrote no decision file, so the plugin runs no exploration round."
              : "The exploration analysis selected no further round, so the plugin stops the loop.";
          if (this.explorationRound === 0) {
            this.skipExplorationStages(reason);
          }
          state.notes.push(reason);
          await saveRunState(this.options.layout, state);
        } else if (
          nextRound <= this.options.rsi.maxExplorationRounds &&
          this.explorationSeconds < this.options.rsi.explorationBudgetSeconds &&
          !this.isBeyondDeadline()
        ) {
          this.explorationRound = nextRound;
          queue.splice(index + 1, 0, STAGE_BY_ID["exploration_code"]);
          state.notes.push(`The plugin starts exploration round ${nextRound}.`);
          await saveRunState(this.options.layout, state);
        } else if (wantsRound) {
          state.notes.push(
            `The plugin stops the exploration loop after round ${this.explorationRound}: ` +
              `the round limit is ${this.options.rsi.maxExplorationRounds}, the exploration ` +
              `budget is ${this.options.rsi.explorationBudgetSeconds} seconds, and the ` +
              `wall-clock limit is ${this.deadlineSeconds()} seconds.`,
          );
          await saveRunState(this.options.layout, state);
        }
      }
    }

    state.currentStage = "";
    if (state.status === "running") {
      state.status = "ok";
    }
    state.updatedAt = new Date().toISOString();
    await saveRunState(this.options.layout, state);

    const stageResults = stages.map((stage) => toExecutionResult(state.stages[stage.id]));
    const completed = stageResults.filter((result) => result.status === "ok").length;
    const stopped = stageResults.find(
      (result) => result.status === "blocked" || result.status === "failed",
    );
    const summary =
      state.status === "ok"
        ? `The pass completed ${completed} of ${stages.length} stages and ran ${executed} stage pass(es).`
        : `The pass ended ${state.status} after ${completed} of ${stages.length} stages. ` +
          `Stopped stage: ${stopped?.summary ?? "none"}.`;

    return {
      ok: state.status === "ok",
      status: state.status,
      sessionId: state.sessionId,
      workspace: state.workspace,
      stages: stageResults,
      currentStage: stopped?.stage ?? "",
      summary,
    };
  }

  private markSkipped(stage: StageDefinition, reason: string): void {
    const now = new Date().toISOString();
    this.options.state.stages[stage.id] = {
      ...emptyStageRecord(stage.id),
      status: "skipped",
      startedAt: now,
      finishedAt: now,
      summary: reason,
    };
  }

  private skipExplorationStages(reason: string): void {
    this.explorationStopped = true;
    for (const id of ["exploration_code"] as const) {
      const record = this.options.state.stages[id];
      if (record.status !== "ok") {
        this.markSkipped(STAGE_BY_ID[id], reason);
      }
    }
  }

  /**
   * Return the wall-clock budget of this pass, in seconds.
   *
   * The budget describes the anchor machine, so the pass multiplies it by the same speed factor
   * that scales each stage limit. A slower machine gets a longer pass and a faster machine gets a
   * shorter pass, and the two limits stay consistent.
   */
  private deadlineSeconds(): number {
    const configured = this.options.deadlineSeconds;
    const base =
      typeof configured === "number" && Number.isFinite(configured) && configured > 0
        ? configured
        : FORWARD_PASS_SECONDS;
    return scaleTimeLimit(base, this.speed.factor);
  }

  /**
   * Cut a stage time limit to the wall clock that the pass has left.
   *
   * The pass wall clock is a hard limit. A stage limit that is longer than the remaining
   * budget would let one stage overshoot the pass, so the smaller value wins.
   */
  private clampToDeadline(timeLimitSeconds: number): number {
    const remainingSeconds = this.deadlineSeconds() - (clockSeconds() - this.startedAtSeconds);
    if (remainingSeconds <= 0) {
      return MIN_STAGE_TIME_LIMIT_SECONDS;
    }
    return Math.max(
      MIN_STAGE_TIME_LIMIT_SECONDS,
      Math.min(timeLimitSeconds, Math.floor(remainingSeconds)),
    );
  }

  /** Return the wall-clock seconds that remain in this pass. */
  private remainingSeconds(): number {
    return this.deadlineSeconds() - (clockSeconds() - this.startedAtSeconds);
  }

  private isBeyondDeadline(): boolean {
    return clockSeconds() - this.startedAtSeconds > this.deadlineSeconds();
  }

  /**
   * Run one stage with attempts, repair passes, and the two time limits.
   *
   * A repair pass continues the same subagent session with the rules that the validator
   * found missing. A repair pass is not an attempt, so it costs no retry. A stage that
   * finishes after the soft time limit keeps its result and records one time limit event.
   * A stage that reaches the hard time limit starts one fresh attempt.
   */
  private async runStage(stage: StageDefinition): Promise<StageRecord> {
    const { state, rsi } = this.options;
    const maxAttempts = Math.max(1, rsi.maxRetries + 1);
    const previous = state.stages[stage.id] ?? emptyStageRecord(stage.id);
    const record: StageRecord = {
      ...emptyStageRecord(stage.id),
      status: "running",
      startedAt: new Date().toISOString(),
      childId: previous.childId,
      provider: previous.provider,
      resumes: previous.resumes,
      repairs: previous.repairs,
      overrunSeconds: previous.overrunSeconds,
    };
    const nextConfigVersion =
      stage.id === "self_evolve" ? await nextVersion(this.options.layout.configsReadWrite) : 0;
    const resumePoint = this.resumePointFor(stage.id);

    let timeLimitStop = false;
    for (let attemptNumber = 1; attemptNumber <= maxAttempts; attemptNumber += 1) {
      if (this.options.signal.aborted) {
        record.status = "cancelled";
        record.interruption = "manual";
        record.error = "The human interrupted the session.";
        break;
      }
      if (attemptNumber > 1 && this.isBeyondDeadline()) {
        record.status = "failed";
        record.interruption = "automatic";
        record.error =
          `The pass reached its ${this.deadlineSeconds()}-second wall-clock budget before ` +
          `attempt ${attemptNumber}.`;
        break;
      }
      const layout = this.options.layout;
      const config =
        stage.subagent === "researcher"
          ? ((await readSubagentConfigAtVersion(layout, "researcher", state.configVersion)) ??
            defaultSubagentConfig("researcher"))
          : ((await loadSubagentConfig(layout, stage.subagent)).value ??
            defaultSubagentConfig(stage.subagent));
      const constitution = (
        await readConstitution(
          this.options.layout,
          this.options.layout.configsReadOnlyVersion,
          stage.subagent,
          config.title,
        )
      ).value;
      const budget = this.stageBudget(stage.id);
      const resumed = attemptNumber === 1 && resumePoint !== undefined;
      let repairPass = 0;
      let missingRules: readonly string[] = [];
      let resumeChildId = resumed ? (resumePoint?.childId ?? "") : "";

      let researchTrial: ResearchTrial | undefined;
      if (stage.id === "self_eval" && layout.split === "train" && rsi.self_evolution_enabled) {
        const replaySeconds = Math.min(
          120,
          Math.max(0, this.remainingSeconds() - budget.hardSeconds),
        );
        const deadline = Date.now() + replaySeconds * 1000;
        researchTrial = await runResearchTrial(layout, state, async (role, prompt) => {
          const available = Math.floor((deadline - Date.now()) / 1000);
          if (available < 1 || this.options.signal.aborted) {
            throw new Error("Learning replay budget ended.");
          }
          const roleConfig =
            (await readSubagentConfigAtVersion(layout, role, state.configVersion)) ??
            defaultSubagentConfig(role);
          const cwd = path.join(layout.temporaryRoot, "researcher-replay");
          await ensureDir(cwd);
          const response = await runStageSubagent({
            cwd,
            ctx: this.options.ctx,
            parent: this.options.agent,
            stage: STAGE_BY_ID[role === "researcher" ? "reproduction_report" : "self_evolve"],
            config: roleConfig,
            layout,
            paperloop: this.options.paperloop,
            signal: this.options.signal,
            prompt,
            timeLimitSeconds: Math.min(available, 60),
          });
          return response.structured ?? response.resultText;
        });
      }
      for (;;) {
        const learning = isEvaluationStage(stage.id)
          ? await learningEvidence(
              this.options.layout.appData,
              state.sessionId,
              rsi.evaluation.stallStreakLimit,
              layout.split,
            )
          : undefined;
        if (learning) {
          const feedback = await researchFeedback(layout.evaluationDirectory);
          learning.push(...feedback.lines);
          const trial =
            researchTrial ??
            (await readJsonFile<ResearchTrial>(
              path.join(layout.evaluationDirectory, "researcher-learning", "trial.json"),
            ));
          if (trial) {
            learning.push(
              "Autonomous Researcher trial: " +
                JSON.stringify({
                  status: trial.status,
                  reason: trial.reason,
                  rule: trial.rule,
                  before: trial.before,
                  attempts: trial.attempts,
                }) +
                ". The host manages the Researcher revision for measured trials. " +
                "Use the recorded result and preserve other roles.",
            );
          }

          if (!trial && feedback.value !== null && feedback.value < 1 && layout.split === "train") {
            learning.push(RESEARCH_POLICY_CONTEXT);
            learning.push("For a Researcher comparison miss, propose one prompt edit tied to the recorded error. " +
              "Name the recorded source to use and the condition for withholding a claim. " +
              "Target research_verified_comparison_rate, then repeat the same Coder inputs to test the edit.");
          }
        }
        const prompt = renderStagePrompt({
          stage,
          config,
          constitution,
          rsi,
          paperloop: this.options.paperloop,
          layout: this.options.layout,
          sessionId: state.sessionId,
          configVersion: state.configVersion,
          nextConfigVersion,
          evaluatorOneShotEnabled: this.options.evaluatorOneShotEnabled === true,
          ...(this.options.rubric === undefined
            ? {}
            : { rubricLines: rubricStageLines(this.options.rubric, stage.id) }),
          attempt: attemptNumber,
          maxAttempts,
          timeLimitSeconds: budget.softSeconds,
          hardTimeLimitSeconds: budget.hardSeconds,
          paper: state.paper,
          split: this.options.layout.split,
          feedback: this.options.feedback ?? [],
          repository: state.repo,
          previousStages: this.previousStages(stage.id),
          interventions: state.interventions,
          timeLimitEvents: state.timeLimitEvents,
          ...(learning === undefined ? {} : { learning }),
          extraNotes: this.attemptNotes(stage, attemptNumber, record),
          explorationRound: isRoundStage(stage.id) ? this.explorationRound : undefined,
          language: state.language,
          ...(resumed && repairPass === 0 && resumePoint !== undefined
            ? { resume: resumePoint }
            : {}),
          ...(repairPass > 0 ? { repair: { pass: repairPass, missing: missingRules } } : {}),
        });
        const passLabel =
          repairPass > 0 ? `repair pass ${repairPass}` : `attempt ${attemptNumber}/${maxAttempts}`;
        this.log(`${stage.id}: ${passLabel} started with ${config.name} configuration.`);
        const startedAt = new Date().toISOString();
        const startedAtSeconds = clockSeconds();
        record.attempts = attemptNumber;
        let attempt: StageAttempt;
        let requestRepair = false;
        let hardStop = false;
        let stoppedEarly = false;
        try {
          const outcome = await runStageSubagent({
            ctx: this.options.ctx,
            parent: this.options.agent,
            stage,
            config,
            paperloop: this.options.paperloop,
            layout: this.options.layout,
            prompt,
            timeLimitSeconds: budget.hardSeconds,
            signal: this.options.signal,
            resumeChildId,
          });
          record.childId = outcome.childId;
          record.provider = outcome.provider;
          resumeChildId = outcome.childId;
          const durationSeconds = this.elapsedSeconds(startedAtSeconds);
          const parsed = parseStageResult(outcome.structured, outcome.resultText);
          const setupSeconds = parsed.setupSeconds;
          const measuredSeconds = this.chargeSetup(stage.id, durationSeconds, setupSeconds);
          if (stage.id === "self_evolve" && parsed.status === "OK") {
            await applyResearchTrial(layout, state.sessionId, this.initialConfigVersion, nextConfigVersion);
          }
          const validation = await this.validateStage(stage);
          const status = combineStatus(parsed, validation);
          attempt = {
            attempt: attemptNumber,
            status,
            startedAt,
            endedAt: new Date().toISOString(),
            durationSeconds,
            setupSeconds,
            measuredSeconds,
            childId: outcome.childId,
            provider: outcome.provider,
            summary: parsed.summary,
            error: status === "ok" ? "" : parsed.retryReason,
            resultText: truncate(outcome.resultText, 4000),
            tokenUsage: outcome.tokenUsage,
          };
          record.artifacts = parsed.artifacts;
          if (status === "ok") {
            if (stage.id === "reproduction_report") {
              await recordResearchObservation(layout, state, config, this.explorationRound, prompt);
            }
            record.status = "ok";
            record.interruption = "";
            record.summary = parsed.summary;
            state.notes.push(...parsed.notes);
            record.overrunSeconds = this.recordKeptOverrun(
              stage.id,
              attemptNumber,
              budget,
              measuredSeconds,
              setupSeconds,
            );
          } else if (status === "blocked") {
            record.status = "blocked";
            record.interruption = "automatic";
            record.summary = parsed.summary;
            record.error = parsed.retryReason;
          } else if (
            !validation.passed &&
            parsed.status !== "BLOCKED" &&
            repairPass < MAX_REPAIR_PASSES &&
            !this.isBeyondDeadline()
          ) {
            repairPass += 1;
            record.repairs += 1;
            missingRules = validation.missing;
            record.status = "running";
            record.summary = parsed.summary;
            record.error = validation.summary;
            requestRepair = true;
          } else {
            record.status = attemptNumber < maxAttempts ? "retry" : "failed";
            record.interruption = "automatic";
            record.summary = parsed.summary;
            record.error = validation.passed
              ? parsed.retryReason
              : `${parsed.retryReason} ${validation.summary}`.trim();
          }
        } catch (error) {
          const message = errorMessage(error);
          const cause = classifyStop(error, this.options.signal.aborted);
          stoppedEarly = cause !== "automatic";
          hardStop = error instanceof PaperLoopError && error.code === "STAGE_TIMEOUT";
          timeLimitStop = timeLimitStop || hardStop;
          const elapsedSeconds = this.elapsedSeconds(startedAtSeconds);
          if (hardStop) {
            this.recordTimeLimitEvent(stage.id, attemptNumber, budget, elapsedSeconds, "stopped");
            resumeChildId = "";
          }
          attempt = {
            attempt: attemptNumber,
            status:
              cause === "manual"
                ? "cancelled"
                : hardStop || stoppedEarly || attemptNumber >= maxAttempts
                  ? "failed"
                  : "retry",
            startedAt,
            endedAt: new Date().toISOString(),
            durationSeconds: elapsedSeconds,
            setupSeconds: 0,
            measuredSeconds: elapsedSeconds,
            childId: record.childId,
            provider: record.provider,
            summary: "",
            error: message,
            resultText: "",
          };
          record.status = attempt.status;
          record.summary =
            cause === "manual"
              ? "The human interrupted the stage."
              : cause === "network"
                ? `The stage stopped on a network failure: ${message}`
                : hardStop
                  ? `The stage reached its hard time limit of ${budget.hardSeconds} seconds ` +
                    `and the plugin starts one fresh attempt.`
                  : `The stage stopped with an error: ${message}`;
          record.error = message;
          record.interruption = hardStop ? "automatic" : cause;
        }
        await this.writeHistory(stage, attempt);
        this.log(`${stage.id}: ${passLabel} ended ${attempt.status}.`);
        if (requestRepair) {
          state.notes.push(
            `${stage.id} attempt ${attemptNumber} received repair pass ${repairPass} ` +
              `for the missing rules: ${missingRules.join("; ")}`,
          );
          await saveRunState(this.options.layout, state);
          continue;
        }
        if (hardStop && attemptNumber < maxAttempts) {
          state.notes.push(
            `${stage.id} attempt ${attemptNumber} reached its hard time limit, so the plugin ` +
              `starts a fresh attempt.`,
          );
          await saveRunState(this.options.layout, state);
        }
        if (stoppedEarly) {
          break;
        }
        if (record.status === "retry") {
          state.notes.push(`${stage.id} attempt ${attemptNumber} asked for a retry: ${record.error}`);
          await saveRunState(this.options.layout, state);
        }
        break;
      }
      if (record.status === "retry") {
        continue;
      }
      break;
    }

    record.finishedAt = new Date().toISOString();
    if (timeLimitStop && record.status === "failed") {
      record.status = "pending";
      record.summary =
        `The stage reached the wall-clock budget at ${record.error}. The pass stops and ` +
        `/paperloop_resume continues from this stage.`;
    }
    const countsAsIntervention =
      !timeLimitStop && (record.interruption === "" || record.interruption === "automatic");
    if ((record.status === "blocked" || record.status === "failed") && countsAsIntervention) {
      record.interruption = "automatic";
      this.recordIntervention(stage.id, record.error);
    }
    return record;
  }

  /** Return the soft and the hard time limit of one stage, cut to the pass deadline. */
  private stageBudget(stageId: StageId): StageTimeBudget {
    const resolved = resolveStageTimeBudget(
      stageId,
      this.options.rsi,
      this.options.timeLimitOverrides ?? {},
      this.speed.factor,
    );
    const credit = this.setupCredits.get(stageId) ?? 0;
    const hardSeconds = this.clampToDeadline(resolved.hardSeconds + credit);
    const softSeconds = Math.max(
      MIN_STAGE_TIME_LIMIT_SECONDS,
      Math.min(resolved.softSeconds + credit, hardSeconds),
    );
    return { softSeconds, hardSeconds, overrunSeconds: hardSeconds - softSeconds };
  }

  /**
   * Name each score weight that the new parameters version moves too far.
   *
   * The largest accepted change of one weight is `evaluation.maxWeightStep` in
   * `configs_ro/v<N>/rsi.json`. The plugin stops an evolution that exceeds the step, because
   * the step keeps one version inside a range that a human set.
   */
  /**
   * Report each way in which one new parameters version leaves its constitution.
   *
   * The check covers the three quantities that the Evolver may move: the prompt statements, the
   * sampling values, and the loss weights. The prompt list is append-only. A sampling value stays
   * inside its range and moves by at most its step. A loss weight moves by at most its step and
   * the weights of one level sum to one.
   *
   * @param version The new parameters version.
   * @returns One problem for each violation.
   */
  private async revisionProblems(version: number): Promise<string[]> {
    const layout = this.options.layout;
    const definitions = (
      await readLossDefinitions(layout, layout.configsReadOnlyVersion)
    ).value;
    const problems: string[] = [...(await this.weightStepProblems(version))];
    const previousWeights = await readLevelWeights(
      layout,
      this.initialConfigVersion,
      definitions.levelThree,
      defaultLevelOneWeights(),
    );
    const nextWeights = await readLevelWeights(
      layout,
      version,
      definitions.levelThree,
      defaultLevelOneWeights(),
    );
    problems.push(
      ...levelWeightProblems(
        previousWeights.levelOne,
        nextWeights.levelOne,
        definitions.levelOneMaxStep,
        "the level-1 weights",
      ),
    );
    for (const name of SUBAGENT_NAMES) {
      const constitution = (
        await readConstitution(layout, layout.configsReadOnlyVersion, name, name)
      ).value;
      const nextConfig = await readSubagentConfigAtVersion(layout, name, version);
      const previousConfig = await readSubagentConfigAtVersion(
        layout,
        name,
        this.initialConfigVersion,
      );
      if (nextConfig === undefined) {
        problems.push(`the ${name} configuration is absent in v${version}`);
        continue;
      }
      if (previousConfig !== undefined) {
        problems.push(
          ...samplingProblems(previousConfig.sampling, nextConfig.sampling, constitution.samplingLimits),
        );
      }
      problems.push(
        ...levelWeightProblems(
          previousWeights.levelTwo[name],
          nextWeights.levelTwo[name],
          constitution.lossWeightMaxStep,
          `the level-2 weights of ${name}`,
        ),
      );
      const nextStatements = await this.readStatements(version, name);
      const previousStatements = await this.readStatements(this.initialConfigVersion, name);
      problems.push(...appendOnlyProblems(previousStatements, nextStatements));
      problems.push(...statementIdentityProblems(nextStatements));
      const appended = appendedStatementCount(previousStatements, nextStatements);
      if (appended > constitution.maxPromptAppendCount) {
        problems.push(
          `the ${name} prompt list appended ${appended} statements and the constitution allows ${constitution.maxPromptAppendCount}`,
        );
      }
    }
    return problems;
  }

  /**
   * Read the prompt statements of one subagent at one parameters version.
   *
   * @param version The parameters version.
   * @param name The subagent name.
   * @returns The statements, in file order.
   */
  private async readStatements(
    version: number,
    name: SubagentName,
  ): Promise<readonly PromptStatement[]> {
    const file = path.join(
      this.options.layout.configsReadWrite,
      `v${version}`,
      name,
      PROMPTS_FILE_NAME,
    );
    const text = await readTextFile(file).catch(() => "");
    if (text.trim() === "") {
      return [];
    }
    const parsed = parseJsonc(text, file);
    if (parsed.problems.length > 0 || parsed.value === null || typeof parsed.value !== "object") {
      return [];
    }
    return normalizePromptStatements((parsed.value as Record<string, unknown>)["statements"]);
  }

  private async weightStepProblems(version: number): Promise<string[]> {
    const next = await readSubagentConfigAtVersion(this.options.layout, "evaluator", version);
    const previous = await readSubagentConfigAtVersion(
      this.options.layout,
      "evaluator",
      this.initialConfigVersion,
    );
    if (next === undefined || previous === undefined) {
      return [];
    }
    const problems = weightStepProblems(
      previous.weights ?? DEFAULT_EVALUATOR_WEIGHTS,
      next.weights ?? DEFAULT_EVALUATOR_WEIGHTS,
      this.options.rsi.evaluation.maxWeightStep,
    );
    return problems.map((problem) => `the evaluator ${problem}`);
  }

  /** Return the seconds that one attempt took, rounded to one decimal place. */
  private elapsedSeconds(startedAtSeconds: number): number {
    return Math.round((clockSeconds() - startedAtSeconds) * 10) / 10;
  }

  /** Append one time limit event to the session state. */
  private recordTimeLimitEvent(
    stage: StageId,
    attempt: number,
    budget: StageTimeBudget,
    elapsedSeconds: number,
    outcome: "kept" | "stopped",
    setupSeconds?: number,
  ): void {
    this.options.state.timeLimitEvents.push({
      stage,
      attempt,
      softSeconds: budget.softSeconds,
      hardSeconds: budget.hardSeconds,
      elapsedSeconds,
      ...(setupSeconds === undefined || setupSeconds <= 0 ? {} : { setupSeconds }),
      outcome,
      at: new Date().toISOString(),
    });
  }

  /**
   * Record one kept overrun and return its length.
   *
   * @returns The seconds that the stage spent after the soft time limit. Zero means the
   *     stage finished inside the soft limit.
   */
  private recordKeptOverrun(
    stage: StageId,
    attempt: number,
    budget: StageTimeBudget,
    measuredSeconds: number,
    setupSeconds: number,
  ): number {
    if (!exceededSoftLimit(budget, measuredSeconds)) {
      return 0;
    }
    this.recordTimeLimitEvent(stage, attempt, budget, measuredSeconds, "kept", setupSeconds);
    return Math.round((measuredSeconds - budget.softSeconds) * 10) / 10;
  }

  /**
   * Exclude the reported setup time from the time that one attempt charges.
   *
   * The shared runtime removes most dependency work, so a stage that still downloads reports the
   * seconds in `setup_seconds`. The plugin does not charge that time to the limit, and it raises
   * the limit of the next attempt of the same stage by the same amount, because the download is
   * now cached. The credit is capped by the policy, so a wrong report cannot remove the limit.
   */
  private chargeSetup(stage: StageId, durationSeconds: number, setupSeconds: number): number {
    const charged = chargedSeconds(durationSeconds, setupSeconds, this.timeLimitPolicy);
    if (setupSeconds <= 0) {
      return charged;
    }
    const earned = Math.min(setupSeconds, this.timeLimitPolicy.setupCreditSeconds);
    const total = Math.min(
      this.timeLimitPolicy.setupCreditSeconds,
      (this.setupCredits.get(stage) ?? 0) + earned,
    );
    this.setupCredits.set(stage, Math.round(total * 10) / 10);
    this.options.state.notes.push(
      `The plugin did not charge ${formatTimeLimit(earned)} of setup time of ${stage} to the ` +
        `stage limit. The next attempt of ${stage} may run ${formatTimeLimit(total)} longer.`,
    );
    return charged;
  }

  /** Return the resume point of one stage. */
  private resumePointFor(stageId: StageId): ResumePoint | undefined {
    const point = this.options.resumeFrom;
    return point !== undefined && point.stage === stageId ? point : undefined;
  }

  private async validateStage(stage: StageDefinition): Promise<StageValidation> {
    const layout = this.options.layout;
    const limits: AssetLimits = {
      maxImageWidth: ASSET_IMAGE_MAX_WIDTH,
      maxImageHeight: ASSET_IMAGE_MAX_HEIGHT,
      maxAnimationWidth: ASSET_ANIMATION_MAX_WIDTH,
      maxAnimationHeight: ASSET_ANIMATION_MAX_HEIGHT,
      maxAnimationSeconds: ASSET_ANIMATION_MAX_SECONDS,
      maxAnimationFramesPerSecond: ASSET_ANIMATION_MAX_FPS,
    };
    const missing: string[] = [];
    switch (stage.id) {
      case "runtime_setup": {
        await requireSupportedSource(layout.originalSource, "the original code source files", missing);
        if (!(await pathExists(layout.runtimeManifest))) {
          missing.push("the shared runtime manifest at `runtime/pyproject.toml`");
        }
        for (const script of runtimeRequiredFiles(layout)) {
          if (script.endsWith(".sh") && !(await pathExists(script))) {
            missing.push(`the activation script \`${path.basename(script)}\` in a code directory`);
          }
        }
        if (!(await mainScriptAcceptsScales(layout.originalMainScript))) {
          missing.push("main.py in the original code root with the three scale flags");
        }
        if (!(await pathExists(layout.originalNotes))) {
          missing.push("RUNTIME_NOTES.md");
        }
        const minimal = await readJsonFile<Record<string, unknown>>(layout.originalMinimalRun);
        if (minimal === undefined) {
          missing.push("minimal_run.json");
        } else {
          if (minimal["scale"] !== "minimal") {
            missing.push("a minimal_run.json record with scale \"minimal\"");
          }
          const seconds = minimal["seconds"];
          if (typeof seconds !== "number" || seconds > this.options.rsi.minimalScaleSeconds) {
            missing.push(
              `a minimal_run.json run time at or below ${this.options.rsi.minimalScaleSeconds} seconds`,
            );
          }
          if (minimal["exitCode"] !== 0) {
            missing.push("a minimal_run.json record with exitCode 0");
          }
          if (!hasDeviceSupport(minimal)) {
            missing.push("minimal_run.json deviceSupport with cpu and cpu+gpu");
          }
          if (!usesUv(minimal)) {
            missing.push("minimal_run.json uv.used true");
          }
        }
        if (!(await hasValidPaper(layout.originalPaper))) {
          missing.push("a paper PDF in the original paper directory");
        }
        break;
      }
      case "reproduction_code": {
        await requireSupportedSource(layout.reproductionSource, "reproduction source files", missing);
        await requireDocsEntry(
          layout.reproductionDocs,
          "reproduction documentation index.html",
          missing,
        );
        const manifest = await readJsonFile<Record<string, unknown>>(
          path.join(layout.reproductionCode, "run_manifest.json"),
        );
        if (manifest === undefined) {
          missing.push("run_manifest.json");
        } else {
          missing.push(...manifestProblems(manifest, {
            runs: 2,
            direction: false,
            minimalSeconds: this.options.rsi.minimalScaleSeconds,
          }));
        }
        if (missing.length === 0) {
          await writeJsonFile(path.join(layout.reproductionCode, REPRODUCTION_FINGERPRINT_FILE_NAME), {
            schemaVersion: 1,
            fingerprint: await reproductionFingerprint(layout.reproductionCode),
          });
        }
        break;
      }
      case "reproduction_report": {
        await requireReport(layout.reproductionReport, "reproduction report", missing);
        if (!(await reportEndsWithDirection(layout.reproductionReport))) {
          missing.push(
            "a final heading in the reproduction report that contains the words exploration direction",
          );
        }
        const decision = await readExplorationDecision(layout);
        if (decision === undefined) {
          missing.push("exploration/directions/decision.json");
        } else if (decision.round !== this.explorationRound) {
          missing.push(`an exploration decision with round ${this.explorationRound}`);
        } else if (
          decision.exploreMore &&
          !(await pathExists(
            path.join(layout.explorationInstructions, instructionFileName(decision.round + 1)),
          ))
        ) {
          missing.push(
            `exploration/instructions/${instructionFileName(decision.round + 1)} for the next ` +
              "round",
          );
        }
        missing.push(
          ...(await assetProblems(
            layout.reproductionAssets,
            layout.reproductionAssetIndex,
            layout.reproductionReport,
            "reproduction",
            limits,
          )),
        );
        break;
      }
      case "exploration_code": {
        await requireSupportedSource(layout.explorationSource, "exploration source files", missing);
        await requireDocsEntry(
          layout.explorationDocs,
          "exploration documentation index.html",
          missing,
        );
        const instruction = path.join(
          layout.explorationInstructions,
          instructionFileName(this.explorationRound),
        );
        if (!(await pathExists(instruction))) {
          missing.push(`exploration/instructions/${instructionFileName(this.explorationRound)}`);
        }
        const manifest = await readJsonFile<Record<string, unknown>>(
          path.join(layout.explorationCode, "run_manifest.json"),
        );
        if (manifest === undefined) {
          missing.push("run_manifest.json");
        } else {
          missing.push(...manifestProblems(manifest, {
            runs: 1,
            direction: true,
            minimalSeconds: this.options.rsi.minimalScaleSeconds,
          }));
        }
        missing.push(...(await reproductionChanges(layout)));
        break;
      }
      case "innovation_code": {
        await requireSupportedSource(layout.innovationSource, "innovation source files", missing);
        await requireDocsEntry(
          layout.innovationDocs,
          "innovation documentation index.html",
          missing,
        );
        const manifest = await readJsonFile<Record<string, unknown>>(
          path.join(layout.innovationCode, "run_manifest.json"),
        );
        if (manifest === undefined) {
          missing.push("run_manifest.json");
        } else {
          missing.push(...manifestProblems(manifest, {
            runs: 2,
            direction: true,
            minimalSeconds: this.options.rsi.minimalScaleSeconds,
          }));
        }
        missing.push(...(await reproductionChanges(layout)));
        break;
      }
      case "innovation_report": {
        await requireReport(layout.innovationReport, "innovation report", missing);
        if (!(await reportDistinguishesDirection(layout.innovationReport))) {
          missing.push(
            "an innovation report section that names the original paper direction and the innovation direction",
          );
        }
        missing.push(
          ...(await assetProblems(
            layout.innovationAssets,
            layout.innovationAssetIndex,
            layout.innovationReport,
            "innovation",
            limits,
          )),
        );
        break;
      }
      case "self_eval": {
        const evalFiles = ["evals.json", "evals.md", "gradient.json"];
        let complete = true;
        for (const file of evalFiles) {
          const candidate = path.join(layout.evaluationDirectory, file);
          if (!(await pathExists(candidate))) {
            missing.push(file);
            complete = false;
          }
        }
        if (complete) {
          missing.push(...(await validateSelfEvaluation(layout)));
          missing.push(...(await requireFeedbackCoverage(layout, this.options.feedback ?? [])));
        }
        break;
      }
      case "self_evolve": {
        const latest = await latestVersion(layout.configsReadWrite);
        if (latest <= this.initialConfigVersion) {
          missing.push(
            `a new configuration revision after v${this.initialConfigVersion}`,
          );
          break;
        }
        const revision = path.join(layout.configsReadWrite, `v${latest}`);
        if (!(await pathExists(path.join(revision, "EVOLUTION.md")))) {
          missing.push("EVOLUTION.md in the new configuration revision");
        }
        for (const name of SUBAGENT_NAMES) {
          for (const file of ["config.json", "prompt.md", PROMPTS_FILE_NAME]) {
            const candidate = path.join(revision, name, file);
            if (!(await pathExists(candidate))) {
              missing.push(`${name}/${file} in the new configuration revision`);
            }
          }
        }
        missing.push(...(await this.revisionProblems(latest)));
        break;
      }
      default:
        break;
    }
    missing.push(...(await workspaceHygieneProblems(layout)));
    missing.push(...(await externalEnvironmentProblems(layout)));
    return {
      passed: missing.length === 0,
      summary:
        missing.length === 0
          ? `The required artifacts of ${stage.id} are present.`
          : `Missing: ${missing.join(", ")}.`,
      missing,
    };
  }

  private previousStages(current: StageId): StageRecord[] {
    const currentIndex = STAGE_INDEX[current];
    return STAGE_IDS.filter((id) => STAGE_INDEX[id] < currentIndex).map(
      (id) => this.options.state.stages[id],
    );
  }

  private attemptNotes(
    stage: StageDefinition,
    attemptNumber: number,
    record: StageRecord,
  ): string[] {
    const notes: string[] = [];
    if (attemptNumber > 1) {
      notes.push(
        `This is attempt ${attemptNumber}. The previous attempt did not produce a valid result. ` +
          `The plugin validation reported: ${record.error}`,
      );
    }
    if (isExplorationStage(stage.id)) {
      notes.push(`This is exploration round ${this.explorationRound}.`);
    }
    if (stage.id === "self_eval") {
      notes.push(
        `Write evals.json, evals.md, and gradient.json to ` +
          `\`${toPromptPath(this.options.layout.evaluationDirectory)}\`.`,
      );
      const feedback = this.options.feedback ?? [];
      if (feedback.length > 0) {
        notes.push(
          `This pass must answer ${feedback.length} human feedback record(s): ` +
            `${feedback.map((record) => record.id).join(", ")}. ` +
            "Name each identifier in the feedback array of gradient.json.",
        );
      }
    }
    if (stage.id === "self_evolve") {
      notes.push(
        `Read the pending plan in \`${toPromptPath(this.options.layout.evolutionDirectory)}\`. ` +
          `Write the next configuration to a new revision under ` +
          `\`${toPromptPath(this.options.layout.configsReadWrite)}\`.`,
      );
    }
    return notes;
  }

  private recordIntervention(stage: StageId, reason: string): void {
    const { state } = this.options;
    const kind = inferInterventionKind(reason);
    const event: Intervention = {
      kind,
      stage,
      at: new Date().toISOString(),
      reason: truncate(reason, 500),
      weight: INTERVENTION_WEIGHTS[kind],
    };
    state.interventions.push(event);
    state.notes.push(`${INTERVENTION_LABELS[kind]} recorded at ${stage}: ${event.reason}`);
  }

  private async writeHistory(stage: StageDefinition, attempt: StageAttempt): Promise<void> {
    const directory = path.join(this.options.layout.history, this.options.state.sessionId);
    await ensureDir(directory);
    const file = path.join(directory, `${stage.historyName}.json`);
    const previous = (await readJsonFile<unknown[]>(file)) ?? [];
    const entries = Array.isArray(previous) ? previous : [];
    entries.push({
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId: this.options.state.sessionId,
      stage: stage.id,
      subagent: stage.subagent,
      round: isRoundStage(stage.id) ? this.explorationRound : undefined,
      ...attempt,
    });
    await writeJsonFile(file, entries);
  }

  private log(message: string): void {
    this.options.ctx.logger?.info(`[paperloop] ${message}`);
  }
}

/** Tell whether a stage belongs to the exploration round. */
export function isExplorationStage(id: StageId): boolean {
  return id === "exploration_code";
}

/**
 * Reports whether one stage runs again inside an exploration round.
 *
 * The Researcher writes the exploration analysis as the last part of its stage, so a round runs
 * the Coder stage and then the Researcher stage again.
 *
 * @param id The identifier of the stage.
 * @returns True when the stage belongs to the exploration loop.
 */
function isRoundStage(id: StageId): boolean {
  return id === "exploration_code" || id === "reproduction_report";
}

function isDisabled(stage: StageDefinition, rsi: RsiConfig): boolean {
  if (stage.id === "self_eval") {
    return !rsi.self_evaluation_enabled;
  }
  if (stage.id === "self_evolve") {
    return !rsi.self_evolution_enabled;
  }
  return false;
}

function disabledReason(stage: StageDefinition, rsi: RsiConfig): string {
  if (stage.id === "self_eval") {
    return "Self-evaluation is disabled in the read-only rsi.json.";
  }
  if (stage.id === "self_evolve") {
    return rsi.self_evaluation_enabled
      ? "Self-evolution is disabled in the read-only rsi.json."
      : "Self-evolution requires self-evaluation.";
  }
  return `${stage.id} is disabled.`;
}

/**
 * Check that the gradient answers every human feedback record.
 *
 * The rule keeps human feedback inside the loop. A feedback record without an
 * entry in the gradient is a lost signal, so the stage fails instead.
 */
async function requireFeedbackCoverage(
  layout: PaperLoopLayout,
  feedback: readonly FeedbackRecord[],
): Promise<string[]> {
  if (feedback.length === 0) {
    return [];
  }
  const value = await readJsonFile<unknown>(path.join(layout.evaluationDirectory, "gradient.json"));
  const entries = isRecord(value) && Array.isArray(value["feedback"]) ? value["feedback"] : [];
  const named = new Set<string>();
  for (const entry of entries) {
    if (isRecord(entry) && typeof entry["feedback_id"] === "string") {
      named.add(entry["feedback_id"]);
    }
  }
  const problems: string[] = [];
  for (const record of feedback) {
    if (!named.has(record.id)) {
      problems.push(`a gradient.json feedback entry for ${record.id}`);
    }
  }
  return problems;
}

async function requireSupportedSource(
  directory: string,
  label: string,
  missing: string[],
): Promise<void> {
  const files = await listFiles(directory);
  const supported = files.some((file) => isCoderSourcePath(file.relativePath));
  if (!supported) {
    missing.push(label);
  }
}

async function requireDocsEntry(directory: string, label: string, missing: string[]): Promise<void> {
  if (!(await pathExists(path.join(directory, "index.html")))) {
    missing.push(label);
  }
}

/**
 * Require one standalone report page with the configured typography.
 *
 * @param directory The report directory.
 * @param label The task name that the messages name.
 * @param missing The list that receives each missing item.
 */
async function requireReport(
  directory: string,
  label: string,
  missing: string[],
): Promise<void> {
  const page = await validateHtmlPage(path.join(directory, REPORT_HTML_FILE_NAME), REPORT_MINIMUM_BYTES);
  if (!page.valid) {
    missing.push(`${label} report.html (${page.reason})`);
  }
  missing.push(...(await pageTypographyProblems(directory, label)));
}

/**
 * Name each typography rule that one report page does not follow.
 *
 * A page must declare the body font Cambria, the code font Cascadia Mono, the math font XITS,
 * and it must render its mathematics with KaTeX.
 *
 * @param directory The report directory.
 * @param label The task name that the messages name.
 * @returns The list of missing typography rules.
 */
async function pageTypographyProblems(directory: string, label: string): Promise<string[]> {
  let text = "";
  try {
    text = await readTextFile(path.join(directory, REPORT_HTML_FILE_NAME));
  } catch {
    return [];
  }
  const problems: string[] = [];
  for (const [name, token] of [
    ["Cambria", "Cambria"],
    ["Cascadia Mono", "Cascadia Mono"],
    ["XITS", "XITS"],
    ["KaTeX", "katex"],
  ] as const) {
    if (!text.toLowerCase().includes(token.toLowerCase())) {
      problems.push(`the ${name} typography rule in the ${label} report.html`);
    }
  }
  return problems;
}

/** Describe the problems of a run manifest. */
export function manifestProblems(
  manifest: Record<string, unknown>,
  expectation: {
    readonly runs: number;
    readonly direction: boolean;
    readonly minimalSeconds: number;
  },
): string[] {
  const problems: string[] = [];
  const runs = Array.isArray(manifest["runs"]) ? (manifest["runs"] as unknown[]) : [];
  if (runs.length < expectation.runs) {
    problems.push(`run_manifest.json with ${expectation.runs} run record(s)`);
  }
  const first = isRecord(runs[0]) ? runs[0] : undefined;
  if (first === undefined || first["scale"] !== "minimal") {
    problems.push("a first run at minimal scale in run_manifest.json");
  }
  if (expectation.runs >= 2 && !isRecord(runs[1])) {
    problems.push("a second run record in run_manifest.json");
  }
  for (const [index, run] of runs.entries()) {
    if (!isRecord(run)) {
      continue;
    }
    if (run["scale"] !== "minimal") {
      problems.push(
        `run ${index + 1} of run_manifest.json at minimal scale, because every subagent runs ` +
          "the minimal scale only",
      );
      continue;
    }
    const seconds = run["seconds"];
    if (typeof seconds !== "number" || seconds > expectation.minimalSeconds) {
      problems.push(
        `run ${index + 1} of run_manifest.json at or below ${expectation.minimalSeconds} seconds`,
      );
    }
    if (run["exitCode"] !== 0) {
      problems.push(`run ${index + 1} of run_manifest.json with exitCode 0`);
    }
  }
  if (!hasDeviceSupport(manifest)) {
    problems.push("run_manifest.json deviceSupport with cpu and cpu+gpu");
  }
  if (!usesUv(manifest)) {
    problems.push("run_manifest.json uv.used true");
  }
  if (expectation.direction) {
    const direction = manifest["exploration_direction"] ?? manifest["innovation_direction"];
    if (typeof direction !== "string" || direction.trim() === "") {
      problems.push("a direction field in run_manifest.json");
    }
  }
  if (manifest["scale"] === "full") {
    problems.push("no full-scale run");
  }
  return problems;
}

/** Tell whether a manifest declares both device classes. */
function hasDeviceSupport(manifest: Record<string, unknown>): boolean {
  const support = manifest["deviceSupport"];
  if (!Array.isArray(support)) {
    return false;
  }
  const names = support.map((entry) => String(entry).trim().toLowerCase());
  return (
    names.some((name) => name === "cpu") &&
    names.some((name) => name === "cpu+gpu" || name === "cpu and gpu")
  );
}

/** Tell whether a manifest records uv. */
function usesUv(manifest: Record<string, unknown>): boolean {
  const uv = manifest["uv"];
  if (isRecord(uv)) {
    return uv["used"] === true;
  }
  return uv === true;
}

/** Tell whether an entry script accepts the three scale flags. */
async function mainScriptAcceptsScales(file: string): Promise<boolean> {
  if (!(await pathExists(file))) {
    return false;
  }
  const text = await readTextFile(file);
  return Object.values(SCALE_FLAGS).every((flag) => text.includes(flag));
}

/** Tell whether the report ends with the selected exploration direction. */
async function reportEndsWithDirection(directory: string): Promise<boolean> {
  try {
    const text = await readTextFile(path.join(directory, REPORT_HTML_FILE_NAME));
    const tail = text.length <= DIRECTION_TAIL_CHARACTERS
      ? text
      : text.slice(text.length - DIRECTION_TAIL_CHARACTERS);
    return /exploration\s+direction/i.test(tail);
  } catch {
    return false;
  }
}

/** Tell whether the innovation report distinguishes both directions. */
async function reportDistinguishesDirection(directory: string): Promise<boolean> {
  try {
    const text = await readTextFile(path.join(directory, REPORT_HTML_FILE_NAME));
    return /innovation\s+direction/i.test(text) && /original\s+paper/i.test(text);
  } catch {
    return false;
  }
}

/** Compute the fingerprint of the reproduction code tree. */
export async function reproductionFingerprint(directory: string): Promise<string> {
  const files = (await listFiles(directory)).sort((left, right) =>
    left.relativePath < right.relativePath ? -1 : 1,
  );
  const hash = createHash("sha256");
  for (const entry of files) {
    if (entry.relativePath === REPRODUCTION_FINGERPRINT_FILE_NAME) {
      continue;
    }
    hash.update(entry.relativePath);
    hash.update(await fileSha256(entry.absolutePath));
  }
  return hash.digest("hex");
}

/** Report a changed reproduction code tree after an earlier stage wrote it. */
export async function reproductionChanges(layout: PaperLoopLayout): Promise<string[]> {
  const record = await readJsonFile<Record<string, unknown>>(
    path.join(layout.reproductionCode, REPRODUCTION_FINGERPRINT_FILE_NAME),
  );
  if (record === undefined) {
    return [];
  }
  const recorded = record["fingerprint"];
  if (typeof recorded !== "string") {
    return ["a reproduction code fingerprint record with a fingerprint string"];
  }
  const current = await reproductionFingerprint(layout.reproductionCode);
  if (current === recorded) {
    return [];
  }
  return ["an unchanged reproduction code tree"];
}

/** Return the file name of one instruction page. */
function instructionFileName(round: number): string {
  return `round_${round}${INSTRUCTION_PAGE_EXTENSION}`;
}

/**
 * Checks the asset index of one report.
 *
 * The index gives every asset one title. One item is the front page. The report page must embed
 * every asset as a base64 data URI, and it must contain the title and the file name of every
 * asset.
 *
 * @param indexFile The path of the `assets.json` index.
 * @param reportDirectory The directory of the report page.
 * @param prefix The task name that the messages name.
 * @param assetFiles The relative paths of the asset files on disk.
 * @returns The list of missing or invalid items.
 */
async function assetIndexProblems(
  indexFile: string,
  reportDirectory: string,
  prefix: string,
  assetFiles: readonly string[],
): Promise<string[]> {
  const problems: string[] = [];
  const index = await readJsonFile<Record<string, unknown>>(indexFile);
  if (index === undefined) {
    problems.push(`${prefix} report assets/assets.json with one title for each asset file`);
    return problems;
  }
  const items = Array.isArray(index["items"]) ? index["items"] : [];
  const titled = new Map<string, string>();
  for (const item of items) {
    if (!isRecord(item)) {
      continue;
    }
    const file = typeof item["file"] === "string" ? item["file"].trim() : "";
    const title = typeof item["title"] === "string" ? item["title"].trim() : "";
    if (file.length > 0 && title.length > 0) {
      titled.set(file, title);
    }
  }
  for (const file of assetFiles) {
    if (!titled.has(file)) {
      problems.push(`an asset title for ${file} in ${prefix} report assets/assets.json`);
    }
  }
  if (!items.some((item) => isRecord(item) && item["frontpage"] === true)) {
    problems.push(`${prefix} report assets/assets.json with one item that has frontpage true`);
  }
  const report = await readTextFile(path.join(reportDirectory, REPORT_HTML_FILE_NAME));
  if (report === undefined) {
    return problems;
  }
  const embedded = (report.toLowerCase().match(/data:image\//g) ?? []).length;
  if (embedded < assetFiles.length) {
    problems.push(
      `${assetFiles.length} base64 data URI value(s) in the ${prefix} report.html, because the ` +
        `page embeds ${embedded}`,
    );
  }
  for (const [file, title] of titled) {
    if (!report.includes(file)) {
      problems.push(`the file name ${file} in the ${prefix} report page`);
    }
    if (!report.includes(title)) {
      problems.push(`the asset title ${title} in the ${prefix} report page`);
    }
  }
  return problems;
}

/**
 * Describe the problems of one report asset directory.
 *
 * @param directory The asset directory of the report.
 * @param indexFile The path of the `assets.json` index.
 * @param reportDirectory The directory of the report page.
 * @param prefix The task name that the messages name.
 * @param limits The pixel, duration, and frame rate limits.
 * @returns The list of missing or invalid items.
 */
async function assetProblems(
  directory: string,
  indexFile: string,
  reportDirectory: string,
  prefix: string,
  limits: AssetLimits,
): Promise<string[]> {
  const problems: string[] = [];
  const files = await listFiles(directory);
  const assets = files.filter((file) =>
    ASSET_EXTENSIONS.includes(path.extname(file.relativePath).toLowerCase()),
  );
  if (assets.length === 0) {
    problems.push(`one or more figure or animation files in the ${prefix} assets directory`);
  }
  for (const asset of assets) {
    const check = await validateAsset(asset.absolutePath, limits);
    if (!check.valid) {
      problems.push(`${asset.relativePath}: ${check.reason}`);
    }
  }
  const names = assets.map((file) => file.relativePath);
  problems.push(...(await assetIndexProblems(indexFile, reportDirectory, prefix, names)));
  return problems;
}

async function directoryHasFile(directory: string): Promise<boolean> {
  return (await listFiles(directory)).length > 0;
}

/** Return true when the paper directory holds at least one valid PDF. */
async function hasValidPaper(directory: string): Promise<boolean> {
  for (const file of await listFiles(directory)) {
    if (!file.relativePath.toLowerCase().endsWith(".pdf")) {
      continue;
    }
    if ((await validatePdf(file.absolutePath)).valid) {
      return true;
    }
  }
  return false;
}

/** Parse the fenced JSON block or the structured result of a stage. */
export function parseStageResult(structured: unknown, text: string): ParsedStageResult {
  const candidate = isRecord(structured) ? structured : extractJsonBlock(text);
  if (candidate === undefined) {
    return {
      status: "RETRY",
      summary: firstLine(text) || "The subagent returned no result object.",
      artifacts: [],
      notes: [],
      setupSeconds: 0,
      retryReason: "The final message did not contain the required JSON result block.",
    };
  }
  const rawStatus = typeof candidate["status"] === "string" ? candidate["status"].toUpperCase() : "";
  const status =
    rawStatus === "OK" || rawStatus === "BLOCKED" || rawStatus === "RETRY" ? rawStatus : "RETRY";
  return {
    status,
    summary:
      typeof candidate["summary"] === "string" && candidate["summary"].trim() !== ""
        ? candidate["summary"].trim()
        : firstLine(text),
    artifacts: stringArray(candidate["artifacts"]),
    notes: stringArray(candidate["notes"]),
    setupSeconds: readSetupSeconds(candidate),
    retryReason:
      typeof candidate["retry_reason"] === "string"
        ? candidate["retry_reason"]
        : typeof candidate["retryReason"] === "string"
          ? candidate["retryReason"]
          : status === "OK"
            ? ""
            : "The stage did not state a reason.",
  };
}

/**
 * Read the setup seconds of one stage result.
 *
 * The stage result states the seconds that it spent on a dependency download or an install. A
 * missing, negative, or non-numeric value counts as zero, so a wrong report cannot remove the
 * time limit.
 */
function readSetupSeconds(candidate: Record<string, unknown>): number {
  const raw = candidate["setup_seconds"] ?? candidate["setupSeconds"];
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return Math.round(raw * 10) / 10;
}

function extractJsonBlock(text: string): Record<string, unknown> | undefined {
  const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const body = blocks[index]?.[1] ?? "";
    try {
      const parsed: unknown = JSON.parse(body);
      if (isRecord(parsed) && "status" in parsed) {
        return parsed;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

function combineStatus(parsed: ParsedStageResult, validation: StageValidation): StageStatus {
  if (parsed.status === "BLOCKED") {
    return "blocked";
  }
  if (!validation.passed) {
    return "retry";
  }
  return parsed.status === "OK" ? "ok" : "retry";
}

/**
 * Classify the cause of a stopped attempt.
 *
 * A manual interrupt and a network failure are not human interventions. They stay resumable
 * and they add no weight to the intervention burden. Every other stop is an automatic stop.
 */
export function classifyStop(error: unknown, aborted: boolean): StageInterruption {
  if (aborted) {
    return "manual";
  }
  if (error instanceof PaperLoopError && error.code === "SUBAGENT_FAILED") {
    const cause = `${error.message} ${error.cause instanceof Error ? error.cause.message : ""}`;
    if (isNetworkFailure(cause)) {
      return "network";
    }
  }
  if (error instanceof Error && isNetworkFailure(error.message)) {
    return "network";
  }
  return "automatic";
}

/** The network failure patterns that the plugin treats as no human intervention. */
const NETWORK_FAILURE_PATTERN =
  /(econnreset|econnrefused|econnaborted|etimedout|enotfound|eai_again|epipe|enetunreach|ehostunreach|socket hang up|fetch failed|network error|network is unreachable|connection reset|connection refused|temporary failure in name resolution|tls handshake|502 bad gateway|503 service unavailable|504 gateway timeout)/i;

/** Tell whether one message describes a network failure. */
export function isNetworkFailure(message: string): boolean {
  return NETWORK_FAILURE_PATTERN.test(message);
}

function inferInterventionKind(reason: string): InterventionKind {
  const text = reason.toLowerCase();
  if (text.includes("time limit") || text.includes("parameter")) {
    return "parameter_override";
  }
  if (text.includes("crash") || text.includes("stopped") || text.includes("exceeded")) {
    return "agent_crash";
  }
  if (text.includes("environment") || text.includes("dependency") || text.includes("install")) {
    return "environment_fault";
  }
  if (text.includes("rollback")) {
    return "rollback";
  }
  if (text.includes("edit") || text.includes("content")) {
    return "content_edit";
  }
  return "missing_link";
}

function toExecutionResult(record: StageRecord): StageExecutionResult {
  return {
    stage: record.id,
    status: record.status,
    attempts: record.attempts,
    summary: record.summary,
    error: record.error,
  };
}

function firstLine(text: string): string {
  return text.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 3)}...`;
}

/** Return true when self-evolution is requested without self-evaluation. */
export function evolutionNeedsEvaluation(rsi: RsiConfig): boolean {
  return rsi.self_evolution_enabled && !rsi.self_evaluation_enabled;
}

/** Return true for the two stages that read the learning evidence. */
function isEvaluationStage(stageId: string): boolean {
  return stageId === "self_eval" || stageId === "self_evolve";
}
