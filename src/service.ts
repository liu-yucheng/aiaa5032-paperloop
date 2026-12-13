// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** High-level PaperLoop forward and backward operations. */

import { promises as fs } from "node:fs";
import path from "node:path";

import {
  DEFAULT_PAPERLOOP_CONFIG,
  DEFAULT_RSI_CONFIG,
  DEFAULT_STAGE_TIME_LIMITS,
  FORWARD_PASS_SECONDS,
  FORWARD_STAGE_IDS,
  LOSS_RECORD_SCHEMA_VERSION,
  SPLIT_COMMAND,
  SPLIT_DEADLINE_FACTORS,
  SPLIT_EVAL_DIRECTORY,
  STAGE_BY_ID,
  STAGE_IDS,
  STATE_SCHEMA_VERSION,
  SUBAGENT_NAMES,
  TASKS,
  defaultSubagentConfig,
} from "./constants.js";
import {
  latestVersion,
  loadAllSubagentConfigs,
  loadPaperLoopConfig,
  loadRsiConfig,
  loadSubagentConfig,
  normalizeRsiConfig,
  normalizeSubagentConfig,
  validatePaperLoopConfig,
  validateRsiConfig,
  validateSubagentConfig,
  writeSubagentConfigRevision,
} from "./config.js";
import {
  appendAppliedPlan,
  appendPendingEffects,
  readPlanChange,
  resolvePendingEffects,
} from "./effects.js";
import { PaperLoopError, errorMessage, isRecord } from "./errors.js";
import type {
  AppDataExportResult,
  AppDataImportResult,
} from "./appDataArchive.js";
import { exportAppDataArchive, importAppDataArchive } from "./appDataArchive.js";
import {
  ensureDir,
  listFiles,
  pathExists,
  readJsonFile,
  readTextFile,
  validatePdf,
  writeJsonFile,
  writeTextFile,
} from "./files.js";
import type { Agent, PluginContext } from "./dsh.js";
import type { PaperLoopLayout } from "./paths.js";
import {
  buildLayout,
  isInside,
  isRemoteLocation,
  resolveAppData,
  samePath,
  toPromptPath,
} from "./paths.js";
import {
  clearAppData,
  defaultAppDataRoot,
  defaultSeedDirectory,
  ensureAppDataSeed,
  ensureSeededDirectories,
  normalizeAppDataRoot,
  resetAppData,
  seedFileCount,
} from "./seed.js";
import {
  appendFeedback,
  appendTestReport,
  appendValidationReport,
  baselineLoss,
  bestCheckpoint,
  computeLoss,
  decideTestVerdict,
  decideValidationByStreak,
  ensureSeedCheckpoint,
  listCheckpoints,
  lossBeforeVersion,
  meanLoss,
  readFeedbackRecords,
  readLossRecord,
  readSplitLosses,
  readTestReports,
  readValidationReports,
  recordValidationLoss,
  replaceTestReport,
  replaceValidationReport,
  rollbackParameters,
  writeGradientCheckpoint,
  writeLossRecord,
} from "./optimizer.js";
import type { ValidationPoint } from "./optimizer.js";
import {
  buildLearningRecord,
  formatLearningLines,
  hashRubric,
  paperKey,
  referenceReadings,
} from "./learning.js";
import {
  buildLevelsRecord,
  formatLevelLines,
  levelsPath,
  readLevelWeights,
  readPromptGrowth,
} from "./lossLevels.js";
import { readShortRunSchedules } from "./lossMaturity.js";
import {
  defaultLevelOneWeights,
  readLossDefinitions,
} from "./constitution.js";
import { QUALITY_ASPECT_STATEMENTS } from "./evaluation.js";
import { recordEvaluationUpdates } from "./evaluationUpdates.js";
import type { EvaluationDocument } from "./evaluation.js";
import { renderAppReadme, renderSubagentConfigMarkdown } from "./prompts.js";
import {
  placeReferencedRubric,
  readReferencedRubric,
  type ReferencedRubric,
} from "./rubrics.js";
import {
  PaperLoopRunner,
  createRunState,
  emptyStageRecord,
  readRunState,
  saveRunState,
} from "./runner.js";
import type { ResumePoint } from "./runner.js";
import { inspectArtifacts, runAudit } from "./audit.js";
import { cleanupSessionTemporaryPaths, prepareSessionEnvironment } from "./environment.js";
import { prepareSharedRuntime } from "./runtime.js";
import { STAGE_TIME_LIMIT_SETTINGS } from "./timeLimits.js";
import { resolveRollbackStreak } from "./rollbackPolicy.js";
import type { SpeedProfileInput } from "./speedProfile.js";
import {
  HELP_TOPIC_IDS,
  buildHelpPrompt,
  helpCacheFile,
  renderHelpState,
} from "./help.js";
import { runPromptSubagent } from "./subagents.js";
import type {
  AppliedChangeRecord,
  AppliedPlanRecord,
  AppDataInventory,
  AuditResult,
  BackwardOptions,
  FeedbackItem,
  FeedbackOptions,
  FeedbackResult,
  FeedbackSessionResult,
  BackwardResult,
  HelpSnapshot,
  BackwardSessionResult,
  ConfigResult,
  ForwardOptions,
  ForwardResult,
  ForwardSessionResult,
  LossRecord,
  PaperLoopConfig,
  PendingEvolution,
  PendingSelection,
  ResumeOptions,
  ResumeResult,
  RsiConfig,
  TimeBudgetInfo,
  RunState,
  SettingsInfo,
  SessionRecord,
  SplitItem,
  Split,
  StageId,
  StageRecord,
  StatusResult,
  SubagentName,
  TestReport,
  TestResult,
  TrainingState,
  ValidationReport,
  ValidationResult,
} from "./types.js";

interface StoredInput {
  readonly schemaVersion: number;
  readonly sessionId: string;
  readonly paper: string;
  readonly paperFileName: string;
  /** The rubric copy, relative to the paper workspace. An empty string means no rubric. */
  readonly rubrics: string;
  readonly topic: string;
  readonly repo: string;
  readonly workspace: string;
  /** The language specification of the files under the paper workspace. */
  readonly language: string;
  readonly createdAt: string;
}

/** The raw result of one split before the caller builds a report. */
interface SplitRun {
  readonly asked: boolean;
  readonly appDataPath: string;
  readonly sessions: readonly ForwardSessionResult[];
  readonly loss: number | null;
  readonly configVersion: number;
}

export class PaperLoopService {
  private readonly readEvaluatorOneShotEnabled: () => boolean;
  private readonly ctx: PluginContext;
  private readonly readConfiguredRoot: () => string;
  private readonly readTimeLimits: () => Partial<Record<StageId, number>>;
  private readonly readRollbackStreak: () => number;
  private readonly readSpeedProfile: () => SpeedProfileInput;

  constructor(
    ctx: PluginContext,
    readConfiguredRoot: () => string = () => "",
    readTimeLimits: () => Partial<Record<StageId, number>> = () => ({}),
    readRollbackStreak: () => number = () => 0,
    readSpeedProfile: () => SpeedProfileInput = () => ({ latencyMilliseconds: 0, tokensPerSecond: 0 }),
    readEvaluatorOneShotEnabled: () => boolean = () => false,
  ) {
    this.ctx = ctx;
    this.readConfiguredRoot = readConfiguredRoot;
    this.readTimeLimits = readTimeLimits;
    this.readRollbackStreak = readRollbackStreak;
    this.readSpeedProfile = readSpeedProfile;
    this.readEvaluatorOneShotEnabled = readEvaluatorOneShotEnabled;
  }

  /** Run the training split: stages 1 to 7, one loss, and one gradient. */
  async forward(
    agent: Agent,
    options: ForwardOptions,
    signal: AbortSignal,
  ): Promise<ForwardResult> {
    const pass = await this.runSplit(agent, options, "train", signal);
    if (pass.asked) {
      return {
        asked: true,
        appData: toPromptPath(pass.appDataPath),
        split: "train",
        sessions: [],
        loss: null,
        message: noPaperMessage("train"),
      };
    }
    const completed = pass.sessions.filter((session) => session.status === "ok").length;
    return {
      asked: false,
      appData: toPromptPath(pass.appDataPath),
      split: "train",
      sessions: pass.sessions,
      loss: pass.loss,
      message:
        `The training pass finished ${completed} of ${pass.sessions.length} session(s). ` +
        `Each loss is in ${toPromptPath(pass.appDataPath)}/evals/pending. ` +
        `Each gradient is in ${toPromptPath(pass.appDataPath)}/evolutions/pending.`,
    };
  }

  /**
   * Run the validation split and keep or roll back the parameters.
   *
   * The pass writes no gradient. The plugin compares the mean validation loss
   * with the loss of the earlier validation passes. A loss that grows worse for
   * the configured number of consecutive passes triggers a rollback to the best
   * version, as a new version number. The settings page sets that number, and
   * the default is three passes.
   */
  async validate(
    agent: Agent,
    options: ForwardOptions,
    signal: AbortSignal,
  ): Promise<ValidationResult> {
    const pass = await this.runSplit(agent, options, "validation", signal);
    if (pass.asked) {
      return {
        asked: true,
        appData: toPromptPath(pass.appDataPath),
        sessions: [],
        loss: null,
        message: noPaperMessage("validation"),
      };
    }
    const streakLimit = await this.rollbackStreak(pass.appDataPath);
    const best = bestCheckpoint(await listCheckpoints(pass.appDataPath));
    const verdict =
      pass.loss === null
        ? { decision: "baseline" as const, worseStreak: 0, streakLimit }
        : decideValidationByStreak(
            await this.validationPoints(pass.appDataPath, pass.loss, pass.configVersion),
            streakLimit,
          );
    if (pass.loss !== null) {
      await recordValidationLoss(pass.appDataPath, pass.configVersion, pass.loss);
    }
    let report: ValidationReport = {
      at: new Date().toISOString(),
      configVersion: pass.configVersion,
      runLoss: pass.loss,
      bestVersion: best?.version ?? null,
      bestLoss: best?.validationLoss ?? null,
      decision: verdict.decision,
      worseStreak: verdict.worseStreak,
      streakLimit: verdict.streakLimit,
      rolledBackTo: null,
      sessionIds: pass.sessions.map((session) => session.sessionId),
    };
    if (verdict.decision === "rollback" && best !== undefined) {
      const version = await rollbackParameters(pass.appDataPath, best.version, "validation");
      report = { ...report, rolledBackTo: version };
    } else if (verdict.decision === "rollback") {
      report = { ...report, decision: "keep" };
    }
    await appendValidationReport(pass.appDataPath, report);
    return {
      asked: false,
      appData: toPromptPath(pass.appDataPath),
      sessions: pass.sessions,
      loss: pass.loss,
      report,
      message: validationMessage(pass, report),
    };
  }

  /**
   * Return the streak threshold of the next validation pass.
   *
   * Precedence: the settings page, then the read-only paperloop.json, then the
   * built-in default of three passes.
   */
  private async rollbackStreak(appData: string): Promise<number> {
    const layout = buildLayout(appData, appData);
    const configured = (await loadPaperLoopConfig(layout)).value.validation.rollbackStreak;
    return resolveRollbackStreak(this.readRollbackStreak(), configured);
  }

  /**
   * Build the chronological validation loss series and end it with this pass.
   *
   * The records of `evals/validated/decisions.json` are the source. When that
   * history holds no scored pass, the scored checkpoints are the fallback, so
   * an app-data directory from an earlier release still compares.
   */
  private async validationPoints(
    appData: string,
    runLoss: number | null,
    configVersion: number,
  ): Promise<ValidationPoint[]> {
    const points: ValidationPoint[] = [];
    for (const report of await readValidationReports(appData)) {
      if (typeof report.runLoss !== "number" || !Number.isFinite(report.runLoss)) {
        continue;
      }
      points.push({ loss: report.runLoss, decision: report.decision ?? null });
    }
    if (points.length === 0) {
      for (const record of await listCheckpoints(appData)) {
        if (record.version === configVersion) {
          continue;
        }
        if (typeof record.validationLoss !== "number" || !Number.isFinite(record.validationLoss)) {
          continue;
        }
        points.push({ loss: record.validationLoss, decision: null });
      }
    }
    if (runLoss !== null && Number.isFinite(runLoss)) {
      points.push({ loss: runLoss, decision: null });
    }
    return points;
  }

  /**
   * Run the test split and report whether the current parameters improved.
   *
   * The pass writes no gradient and changes no parameter. The report compares
   * the mean test loss against every earlier parameters version.
   */
  async test(
    agent: Agent,
    options: ForwardOptions,
    signal: AbortSignal,
  ): Promise<TestResult> {
    const pass = await this.runSplit(agent, options, "test", signal);
    if (pass.asked) {
      return {
        asked: true,
        appData: toPromptPath(pass.appDataPath),
        sessions: [],
        loss: null,
        message: noPaperMessage("test"),
      };
    }
    const sessionIds = pass.sessions.map((session) => session.sessionId);
    const known = new Set(sessionIds);
    const earlier = (await readSplitLosses(pass.appDataPath, "test")).filter(
      (record) => !known.has(record.sessionId),
    );
    const previousLoss = lossBeforeVersion(earlier, pass.configVersion);
    const report: TestReport = {
      at: new Date().toISOString(),
      configVersion: pass.configVersion,
      runLoss: pass.loss,
      previousLoss,
      baselineLoss: baselineLoss(earlier),
      verdict: decideTestVerdict(pass.loss, previousLoss),
      sessionIds,
    };
    await appendTestReport(pass.appDataPath, report);
    return {
      asked: false,
      appData: toPromptPath(pass.appDataPath),
      sessions: pass.sessions,
      loss: pass.loss,
      report,
      message: testMessage(pass, report),
    };
  }

  /** Apply pending evolution plans with stage 7. */
  async backward(
    agent: Agent,
    options: BackwardOptions,
    signal: AbortSignal,
  ): Promise<BackwardResult> {
    const base = await this.requireBaseDirectory(agent);
    const appData = await this.resolveAppDataPath(base, options.appData);
    const pending = await this.listPendingEvolutions(appData);
    if (pending.length === 0) {
      return {
        asked: false,
        appData: toPromptPath(appData),
        pending: [],
        sessions: [],
        message: "No pending evolution plan exists. Run a forward pass first.",
      };
    }
    const indexes = await this.sessionIndexes(appData);
    const selection: PendingSelection = options.all
      ? { selected: pending, problems: [] }
      : this.selectPending(pending, options.sessionIds, indexes);
    if (selection.selected.length === 0) {
      const problems =
        selection.problems.length === 0 ? "" : `${selection.problems.join(" ")} `;
      return {
        asked: true,
        appData: toPromptPath(appData),
        pending,
        sessions: [],
        message:
          "PaperLoop backward needs one or more pending session indexes or identifiers. " +
          problems +
          `Available selections: ${pending.map(describePending).join("; ")}. ` +
          "Send no selector to exit without a change.",
      };
    }

    const sessions: BackwardSessionResult[] = [];
    for (const item of selection.selected) {
      sessions.push(await this.backwardOne(agent, base, appData, item, signal));
    }
    const applied = sessions.filter((session) => session.status === "ok").length;
    const skipped =
      selection.problems.length === 0 ? "" : ` ${selection.problems.join(" ")}`;
    return {
      asked: false,
      appData: toPromptPath(appData),
      pending,
      sessions,
      message:
        `The backward pass applied ${applied} of ${sessions.length} evolution plan(s).` +
        skipped,
    };
  }

  /**
   * Inject human feedback into pending sessions and re-plan their gradients.
   *
   * The pass appends each feedback record to the evaluation directory and
   * re-runs the evaluator with the feedback in its prompt. The plugin then
   * rewrites the plan in `evolutions/pending`. The pass changes no parameter.
   */
  async feedback(
    agent: Agent,
    options: FeedbackOptions,
    signal: AbortSignal,
  ): Promise<FeedbackResult> {
    const base = await this.requireBaseDirectory(agent);
    const appData = await this.resolveAppDataPath(base, options.appData);
    const items = options.items.filter(
      (item) => item.sessionId.trim() !== "" && item.feedback.trim() !== "",
    );
    if (items.length === 0) {
      return {
        asked: true,
        appData: toPromptPath(appData),
        sessions: [],
        loss: null,
        message: noFeedbackMessage(appData),
      };
    }
    const sessions: FeedbackSessionResult[] = [];
    const indexes = await this.sessionIndexes(appData);
    for (const item of items) {
      let sessionId: string;
      try {
        sessionId = resolveSessionSelector(item.sessionId, indexes);
      } catch (error) {
        sessions.push(failedFeedback(item.sessionId.trim(), errorMessage(error)));
        continue;
      }
      sessions.push(
        await this.feedbackOne(agent, base, appData, { sessionId, feedback: item.feedback }, signal),
      );
    }
    const changed = sessions.filter((session) => session.status === "ok").length;
    return {
      asked: false,
      appData: toPromptPath(appData),
      sessions,
      loss: meanLoss(sessions.map((session) => session.loss)),
      message:
        `The feedback pass rewrote ${changed} of ${sessions.length} pending plan(s) in ` +
        `${toPromptPath(appData)}/evolutions/pending. ` +
        "The pass changed no parameters version.",
    };
  }

  /**
   * Continue one stopped session from the stage where it stopped.
   *
   * A manual interrupt and a network failure record no human intervention. The pass keeps
   * every stage that already has an ok status, and it runs the target stage again with a
   * resume prompt that names the earlier subagent session. The pass writes no gradient unless
   * it is a training session that ends with an ok status.
   */
  async resume(
    agent: Agent,
    options: ResumeOptions,
    signal: AbortSignal,
  ): Promise<ResumeResult> {
    const base = await this.requireBaseDirectory(agent);
    const appData = await this.resolveAppDataPath(base, options.appData);
    const indexes = await this.sessionIndexes(appData);
    const selector = (options.sessionId ?? "").trim();
    const sessionId = selector === "" ? "" : resolveSessionSelector(selector, indexes);
    const record = await this.requireSession(appData, sessionId);
    const split = splitFromEvaluationDirectory(record.evaluationDirectory);
    const layout = buildLayout(
      appData,
      record.workspace,
      await latestVersion(path.join(appData, "configs_ro")),
      record.sessionId,
      split,
    );
    const state = await readRunState(layout);
    if (state === undefined) {
      throw new PaperLoopError(
        "NOT_INITIALIZED",
        `The session state is absent: ${layout.currentRunFile}`,
      );
    }
    const target = resumeTarget(state, (options.stage ?? "").trim());
    const rsi = (await loadRsiConfig(layout)).value;
    const paperloop = (await loadPaperLoopConfig(layout)).value;
    const previous = state.stages[target];
    const resumeRubric = await this.storedRubric(layout);
    const resumeFrom: ResumePoint = {
      stage: target,
      childId: previous.childId,
      provider: previous.provider,
      interruption: previous.interruption,
      reason: resumeReason(previous),
    };
    state.status = "running";
    state.stages[target] = {
      ...emptyStageRecord(target),
      status: "pending",
      resumes: previous.resumes + 1,
      childId: previous.childId,
      provider: previous.provider,
      interruption: previous.interruption,
    };
    state.notes.push(
      `The human resumed the session at ${target}. A manual interrupt and a network failure ` +
        "record no human intervention.",
    );
    await saveRunState(layout, state);

    await prepareSessionEnvironment(layout);
    await this.prepareRuntime(layout, state);
    const startIndex = FORWARD_STAGE_IDS.indexOf(target);
    const stages = FORWARD_STAGE_IDS.slice(startIndex).map((id) => STAGE_BY_ID[id]);
    try {
      const runner = new PaperLoopRunner({
        ctx: this.ctx,
        agent,
        layout,
        rsi,
        paperloop,
        state,
        signal,
        force: false,
        timeLimitOverrides: this.readTimeLimits(),
        speedProfileInput: this.readSpeedProfile(),
        evaluatorOneShotEnabled: this.readEvaluatorOneShotEnabled(),
        ...(resumeRubric === undefined ? {} : { rubric: resumeRubric }),
        resumeFrom,
      });
      const result = await runner.run(stages);
      state.status = result.status;
      await saveRunState(layout, state);
      const audit = await this.tryAudit(layout, rsi, paperloop, state);
      const loss = await this.recordLoss(layout, state, split);
      await resolvePendingEffects(layout.appData, split, state.configVersion);
      await this.recordSplitLedger(layout, state, split, loss);
      await this.writeSessionRecord(
        layout,
        state,
        audit === undefined ? result.summary : `${result.summary} ${audit.message}`,
      );
      if (split === "train" && state.status === "ok") {
        await this.publishEvolution(layout, state, state.topic, loss);
      }
      await this.releaseSession(layout, state);
      return {
        asked: false,
        appData: toPromptPath(appData),
        sessions: [
          {
            paper: toPromptPath(state.paper),
            rubrics: resumeRubric?.relativePath ?? "",
            sessionId: state.sessionId,
            workspace: toPromptPath(state.workspace),
            status: state.status,
            evaluationDirectory: toPromptPath(layout.evaluationDirectory),
            evolutionDirectory: toPromptPath(layout.evolutionDirectory),
            loss,
            stages: STAGE_IDS.map((id) => state.stages[id]),
            summary: result.summary,
            error: "",
          },
        ],
        stage: target,
        message:
          `The resume pass continued ${state.sessionId} at ${target} and ended with status ` +
          `${state.status}. A manual interrupt and a network failure record no human ` +
          "intervention.",
      };
    } catch (error) {
      await this.releaseSession(layout, state);
      state.status = "failed";
      state.notes.push(errorMessage(error));
      await saveRunState(layout, state);
      await this.writeSessionRecord(layout, state, errorMessage(error));
      return {
        asked: false,
        appData: toPromptPath(appData),
        sessions: [
          {
            paper: toPromptPath(state.paper),
            rubrics: resumeRubric?.relativePath ?? "",
            sessionId: state.sessionId,
            workspace: toPromptPath(state.workspace),
            status: "failed",
            evaluationDirectory: toPromptPath(layout.evaluationDirectory),
            evolutionDirectory: toPromptPath(layout.evolutionDirectory),
            loss: null,
            stages: STAGE_IDS.map((id) => state.stages[id]),
            summary: "The resume pass stopped with an error.",
            error: errorMessage(error),
          },
        ],
        stage: target,
        message: `The resume pass stopped with an error: ${errorMessage(error)}`,
      };
    }
  }

  /** Report the pending evolutions and the latest session. */
  async status(agent: Agent, appDataInput: string): Promise<StatusResult> {
    const base = await this.requireBaseDirectory(agent);
    const appData = await this.resolveAppDataPath(base, appDataInput);
    const pending = await this.listPendingEvolutions(appData);
    const lastSession = await this.lastSession(appData);
    const training = await this.trainingState(appData);
    const stoppedAt = lastSession === undefined ? "" : resumableStage(lastSession);
    const message =
      lastSession === undefined
        ? "No PaperLoop session exists yet. Run `/paperloop_forward` with a paper PDF."
        : `The parameters are at v${training.configVersion}. ` +
          `The last session is ${lastSession.sessionId} with status ${lastSession.status}. ` +
          `${pending.length} evolution plan(s) wait for a backward pass.` +
          (stoppedAt === ""
            ? ""
            : ` The session stopped at ${stoppedAt}. Run \`/paperloop_resume\` to continue it ` +
              "from where it left. A manual interrupt and a network failure record no human " +
              "intervention.");
    return {
      appData: toPromptPath(appData),
      workspace: toPromptPath(base),
      pendingEvolutions: pending,
      lastSession,
      training,
      message,
    };
  }

  /** Recompute the deterministic audit of one session. */
  async audit(agent: Agent, appDataInput: string, sessionId = ""): Promise<AuditResult> {
    const base = await this.requireBaseDirectory(agent);
    const appData = await this.resolveAppDataPath(base, appDataInput);
    const item = await this.requireSession(appData, sessionId);
    const layout = await this.layoutForSession(appData, item);
    const rsi = (await loadRsiConfig(layout)).value;
    const paperloop = (await loadPaperLoopConfig(layout)).value;
    return runAudit(layout, rsi, paperloop, { writeScorecard: true });
  }

  /** Read, validate, list, or write a configuration. */
  async config(
    agent: Agent,
    action: string,
    appDataInput: string,
    subagentInput: string,
    valueJson: string,
  ): Promise<ConfigResult> {
    const base = await this.requireBaseDirectory(agent);
    const appData = await this.resolveAppDataPath(base, appDataInput);
    await ensureAppDataSeed(appData);
    const layout = await this.baseLayout(appData, base);
    const actionName = action.trim().toLowerCase();
    if (actionName === "list") {
      const version = Math.max(0, await latestVersion(layout.configsReadWrite));
      const revision = path.join(layout.configsReadWrite, `v${version}`);
      const files = SUBAGENT_NAMES.map((name) =>
        toPromptPath(path.join(revision, name, "config.json")),
      );
      return {
        subagent: "",
        version,
        value: files,
        warnings: [],
        message: `The latest configuration revision is v${version}.`,
      };
    }
    if (actionName === "validate") {
      const messages = await this.validateAll(layout);
      return {
        subagent: "",
        version: Math.max(0, await latestVersion(layout.configsReadWrite)),
        value: null,
        warnings: messages,
        message:
          messages.length === 0
            ? "Every configuration file is valid."
            : messages.join(" "),
      };
    }
    const requested = subagentInput.trim();
    if (actionName === "show" || actionName === "") {
      return this.showConfig(layout, requested);
    }
    if (actionName === "write") {
      if (requested === "core" || requested === "") {
        throw new PaperLoopError(
          "INVALID_ARGUMENT",
          "The core configuration is read-only. Write one subagent configuration instead.",
        );
      }
      if (!SUBAGENT_NAMES.includes(requested as SubagentName)) {
        throw new PaperLoopError(
          "INVALID_ARGUMENT",
          `Unknown subagent: ${requested}. Use one of: ${SUBAGENT_NAMES.join(", ")}.`,
        );
      }
      if (valueJson.trim() === "") {
        throw new PaperLoopError("INVALID_ARGUMENT", "A write needs a JSON value.");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(valueJson);
      } catch (error) {
        throw new PaperLoopError(
          "INVALID_ARGUMENT",
          `The value is not valid JSON: ${errorMessage(error)}`,
        );
      }
      const normalized = normalizeSubagentConfig(requested as SubagentName, parsed);
      if (normalized.warnings.length > 0) {
        throw new PaperLoopError(
          "CONFIG_INVALID",
          `The configuration is invalid: ${normalized.warnings.join(" ")}`,
        );
      }
      const version = Math.max(0, await latestVersion(layout.configsReadWrite)) + 1;
      const revision = path.join(layout.configsReadWrite, `v${version}`);
      await writeSubagentConfigRevision(
        revision,
        normalized.value,
        renderSubagentConfigMarkdown(normalized.value),
      );
      return {
        subagent: requested,
        version,
        value: normalized.value,
        warnings: [],
        message: `Wrote ${requested} configuration to v${version}.`,
      };
    }
    throw new PaperLoopError(
      "INVALID_ARGUMENT",
      `Unknown configuration action: ${action}. Use show, validate, list, or write.`,
    );
  }

  /** Return the effective app-data directory as one host path. The browser panels read it. */
  appDataRootPath(): string {
    return this.configuredAppData();
  }

  /** Return the app-data roots, the time limits, and the rollback policy for the settings page. */
  async settingsInfo(): Promise<SettingsInfo> {
    const configuredRoot = this.readConfiguredRoot().trim();
    const effectiveRoot =
      configuredRoot === "" ? defaultAppDataRoot() : normalizeAppDataRoot(configuredRoot);
    const overrides = this.readTimeLimits();
    const defaults = await this.stageTimeLimitDefaults(effectiveRoot);
    const stageTimeLimits = {} as Record<StageId, number>;
    const timeLimits = STAGE_TIME_LIMIT_SETTINGS.map((setting) => {
      const overrideSeconds = overrides[setting.stage] ?? 0;
      const defaultSeconds = defaults[setting.stage];
      const effectiveSeconds = overrideSeconds > 0 ? overrideSeconds : defaultSeconds;
      stageTimeLimits[setting.stage] = effectiveSeconds;
      return {
        stage: setting.stage,
        label: setting.label,
        overrideSeconds,
        defaultSeconds,
        effectiveSeconds,
      };
    });
    const exists = await pathExists(effectiveRoot);
    const initialized =
      exists && (await listDirectories(path.join(effectiveRoot, "sessions"))).length > 0;
    const layout = buildLayout(effectiveRoot, effectiveRoot);
    const rsi = (await loadRsiConfig(layout)).value;
    const paperloop = (await loadPaperLoopConfig(layout)).value;
    const configuredStreak = paperloop.validation.rollbackStreak;
    const overrideStreak = this.readRollbackStreak();
    return {
      appDataRoot: toPromptPath(effectiveRoot),
      configuredRoot,
      effectiveRoot: toPromptPath(effectiveRoot),
      defaultRoot: toPromptPath(defaultAppDataRoot()),
      exists,
      initialized,
      seedDirectory: toPromptPath(defaultSeedDirectory()),
      seedFiles: await seedFileCount(),
      stageTimeLimits,
      timeLimits,
      rollback: {
        overrideStreak,
        defaultStreak: configuredStreak,
        effectiveStreak: resolveRollbackStreak(overrideStreak, configuredStreak),
      },
      budget: timeBudgetInfo(stageTimeLimits, rsi),
      stallStreakLimit: rsi.evaluation.stallStreakLimit,
    };
  }

  /** Create the app-data directory from the seed when it is absent or empty. */
  async seedConfiguredAppData(): Promise<void> {
    await ensureAppDataSeed(this.configuredAppData());
  }

  /** Delete the configured app-data directory and copy the seed into its place. */
  async resetConfiguredAppData(): Promise<void> {
    await resetAppData(this.configuredAppData());
  }

  /** Delete the configured app-data directory. The next access copies the seed. */
  async clearConfiguredAppData(): Promise<void> {
    await clearAppData(this.configuredAppData());
  }

  /** Return the app-data content that a factory reset would delete. */
  async appDataInventory(): Promise<AppDataInventory> {
    const appData = this.configuredAppData();
    const exists = await pathExists(appData);
    const sessions = await listDirectories(path.join(appData, "sessions"));
    const evaluations =
      (await listDirectories(path.join(appData, "evals", "pending"))).length +
      (await listDirectories(path.join(appData, "evals", "applied"))).length +
      (await listDirectories(path.join(appData, "evals", "validated"))).length +
      (await listDirectories(path.join(appData, "evals", "tested"))).length;
    const pendingEvolutions = (
      await listDirectories(path.join(appData, "evolutions", "pending"))
    ).length;
    const appliedEvolutions = (
      await listDirectories(path.join(appData, "evolutions", "applied"))
    ).length;
    const parameterVersions = await latestVersion(path.join(appData, "configs_rw"));
    const last = await this.lastSession(appData);
    return {
      appData: toPromptPath(appData),
      exists,
      sessions: sessions.length,
      evaluations,
      pendingEvolutions,
      appliedEvolutions,
      parameterVersions: exists ? Math.max(1, parameterVersions) : 0,
      lastSessionId: last?.sessionId ?? "",
    };
  }

  /** Delete the app data and copy the packaged seed into its place. */
  async factoryResetAppData(): Promise<AppDataInventory> {
    await this.resetConfiguredAppData();
    return this.appDataInventory();
  }

  /**
   * Import one app-data ZIP file or directory into the configured app data.
   *
   * A relative source path resolves against the workspace of the session, and it must stay
   * inside that workspace. The import refuses a source that is not valid and compatible
   * PaperLoop app data, and it changes no file in that case.
   */
  async importAppData(agent: Agent, source: string): Promise<AppDataImportResult> {
    const appData = this.configuredAppData();
    const base = await this.requireBaseDirectory(agent);
    const trimmed = source.trim();
    if (trimmed === "") {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "The import needs the path of one app-data ZIP file or one app-data directory.",
      );
    }
    const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
    if (!path.isAbsolute(trimmed) && !isInside(base, resolved)) {
      throw new PaperLoopError(
        "INVALID_PATH",
        `A relative import path must stay inside the workspace: ${base}`,
        { source: trimmed, base },
      );
    }
    return importAppDataArchive(appData, resolved);
  }

  /**
   * Export the configured app data to one ZIP file in the workspace of the session.
   *
   * The export creates the app data from the packaged seed when the directory is absent, so
   * the archive always holds a complete tree.
   */
  async exportAppData(agent: Agent): Promise<AppDataExportResult> {
    const appData = this.configuredAppData();
    const base = await this.requireBaseDirectory(agent);
    return exportAppDataArchive(appData, base);
  }

  /** Return the live facts that the help manual reports. */
  async helpSnapshot(): Promise<HelpSnapshot> {
    const appData = this.configuredAppData();
    const exists = await pathExists(appData);
    const sessions = await listDirectories(path.join(appData, "sessions"));
    const initialized = exists && sessions.length > 0;
    const pending = await this.listPendingEvolutions(appData);
    const last = await this.lastSession(appData);
    const parameterVersion = Math.max(
      0,
      await latestVersion(path.join(appData, "configs_rw")),
    );
    return {
      appData: toPromptPath(appData),
      exists,
      initialized,
      parameterVersion,
      sessions: sessions.length,
      pendingEvolutions: pending.length,
      lastSessionId: last?.sessionId ?? "",
      lastSessionStatus: last?.status ?? "",
      configuredRoot: this.readConfiguredRoot().trim(),
      stageTimeLimitSeconds: await this.stageTimeLimitDefaults(appData),
    };
  }

  /**
   * Return the detailed help page of one topic list.
   *
   * The plugin caches the page in `<app_data>/help/<key>.md`. A cached page is returned without a
   * subagent. A new page comes from a subagent, so the content follows the facts of this machine.
   *
   * @param topics The accepted topic identifiers. An empty list means every topic.
   * @param agent The chat agent that the subagent runs under.
   * @param signal The cancellation signal of the command.
   */
  async helpTopics(
    topics: readonly string[],
    agent: Agent | undefined,
    signal: AbortSignal,
  ): Promise<string> {
    const accepted = topics.length === 0 ? [...HELP_TOPIC_IDS] : [...topics];
    const appData = this.configuredAppData();
    const snapshot = await this.helpSnapshot();
    const cacheFile = helpCacheFile(appData, accepted);
    if (await pathExists(cacheFile)) {
      const cached = (await readTextFile(cacheFile)).trim();
      if (cached !== "") {
        return `${cached}

${renderHelpState(snapshot)}
`;
      }
    }
    if (agent === undefined) {
      throw new PaperLoopError(
        "SUBAGENT_UNAVAILABLE",
        "The detailed help needs a chat agent, because a subagent writes the page.",
      );
    }
    const text = (
      await runPromptSubagent(
        this.ctx,
        agent,
        "PaperLoop help writer",
        buildHelpPrompt(accepted, snapshot),
        HELP_WRITER_TIMEOUT_SECONDS,
        signal,
      )
    ).trim();
    if (text === "") {
      throw new PaperLoopError("SUBAGENT_FAILED", "The help writer returned no text.");
    }
    await ensureDir(path.dirname(cacheFile));
    await writeTextFile(cacheFile, `${text}
`);
    return `${text}

${renderHelpState(snapshot)}
`;
  }

  /** Run one split on every paper and return the mean loss. */
  private async runSplit(
    agent: Agent,
    options: ForwardOptions,
    split: Split,
    signal: AbortSignal,
  ): Promise<SplitRun> {
    const base = await this.requireBaseDirectory(agent);
    const appDataPath = await this.resolveAppDataPath(base, options.appData);
    const items = this.splitItems(options);
    if (items.length === 0) {
      return { asked: true, appDataPath, sessions: [], loss: null, configVersion: 0 };
    }
    await ensureAppDataSeed(appDataPath);
    const layoutRoot = await this.baseLayout(appDataPath, base);
    await this.ensureAppDataDirectories(layoutRoot);
    await this.removeWorkspacePlaceholders(layoutRoot);
    const rsi = (await loadRsiConfig(layoutRoot)).value;

    const sessions: ForwardSessionResult[] = [];
    const reserved = new Set<string>();
    for (const item of items) {
      const result = await this.runSplitOne(
        agent,
        base,
        appDataPath,
        layoutRoot,
        item,
        options,
        split,
        signal,
        rsi,
        reserved,
      );
      if (result.sessionId !== "") {
        reserved.add(result.sessionId);
      }
      sessions.push(result);
    }
    const configVersion = Math.max(0, await latestVersion(layoutRoot.configsReadWrite));
    return {
      asked: false,
      appDataPath,
      sessions,
      loss: meanLoss(sessions.map((session) => session.loss)),
      configVersion,
    };
  }

  /**
   * Run one split on one paper.
   *
   * The paper workspace is `<workspace>/<session_id>/`. The reserved set holds
   * the identifiers of the earlier papers in the same pass, so two papers with
   * the same file name stem never share one identifier.
   */
  private async runSplitOne(
    agent: Agent,
    base: string,
    appDataPath: string,
    layoutRoot: PaperLoopLayout,
    item: SplitItem,
    options: ForwardOptions,
    split: Split,
    signal: AbortSignal,
    rsi: Awaited<ReturnType<typeof loadRsiConfig>>["value"],
    reserved: ReadonlySet<string>,
  ): Promise<ForwardSessionResult> {
    const paperloop = (await loadPaperLoopConfig(layoutRoot)).value;
    const paperInput = item.paper;
    const language = (options.language ?? "").trim() || paperloop.language;
    let source: string;
    try {
      source = await this.requirePaper(paperInput, base);
    } catch (error) {
      return failedPass(paperInput, appDataPath, errorMessage(error));
    }
    const paperFileName = path.basename(source);
    const topic = path.basename(source, path.extname(source));
    const sessionId = await this.identifySession(appDataPath, base, paperFileName, reserved);
    const subWorkspace = path.join(base, sessionId);
    const layout = buildLayout(
      appDataPath,
      subWorkspace,
      layoutRoot.configsReadOnlyVersion,
      sessionId,
      split,
    );
    await this.ensureDirectories(layout);
    await prepareSessionEnvironment(layout);

    const target = path.join(layout.originalPaper, paperFileName);
    if (!samePath(source, target)) {
      await fs.copyFile(source, target);
    }
    let rubric: ReferencedRubric | undefined;
    if (item.rubrics !== undefined && item.rubrics.trim() !== "") {
      try {
        rubric = await placeReferencedRubric(layout, await this.requireRubric(item.rubrics, base));
      } catch (error) {
        return failedPass(paperInput, appDataPath, errorMessage(error));
      }
    }
    const rubricCopy = rubric === undefined ? "" : rubric.relativePath;
    const repo = await this.resolveRepository(options.repo ?? "", base);
    const stored: StoredInput = {
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId,
      paper: target,
      paperFileName,
      rubrics: rubricCopy,
      topic,
      repo,
      workspace: subWorkspace,
      language,
      createdAt: new Date().toISOString(),
    };
    await writeJsonFile(layout.inputFile, stored);

    const state = await createRunState(layout, target, repo, topic, paperFileName, language);
    await saveRunState(layout, state);
    await this.prepareRuntime(layout, state);
    await this.writeSessionRecord(layout, state, `The ${split} pass started.`);

    try {
      const runner = new PaperLoopRunner({
        ctx: this.ctx,
        agent,
        layout,
        rsi,
        paperloop,
        state,
        signal,
        force: options.force ?? false,
        timeLimitOverrides: this.readTimeLimits(),
        speedProfileInput: this.readSpeedProfile(),
        evaluatorOneShotEnabled: this.readEvaluatorOneShotEnabled(),
        ...(rubric === undefined ? {} : { rubric }),
      });
      const stages = FORWARD_STAGE_IDS.map((id) => STAGE_BY_ID[id]);
      const result = await runner.run(stages);
      state.status = result.status;
      await saveRunState(layout, state);
      const audit = await this.tryAudit(layout, rsi, paperloop, state);
      const loss = await this.recordLoss(layout, state, split);
      await resolvePendingEffects(layout.appData, split, state.configVersion);
      await this.writeSessionRecord(
        layout,
        state,
        audit === undefined ? result.summary : `${result.summary} ${audit.message}`,
      );
      if (split === "train" && state.status === "ok") {
        await this.publishEvolution(layout, state, topic, loss);
      }
      await this.releaseSession(layout, state);
      return {
        paper: toPromptPath(target),
        rubrics: rubricCopy,
        sessionId,
        workspace: toPromptPath(subWorkspace),
        status: state.status,
        evaluationDirectory: toPromptPath(layout.evaluationDirectory),
        evolutionDirectory:
          split === "train" ? toPromptPath(layout.evolutionDirectory) : "",
        loss,
        stages: STAGE_IDS.map((id) => state.stages[id]),
        summary: result.summary,
        error: "",
      };
    } catch (error) {
      await this.releaseSession(layout, state);
      state.status = "failed";
      state.notes.push(errorMessage(error));
      await saveRunState(layout, state);
      await this.writeSessionRecord(layout, state, errorMessage(error));
      return {
        paper: toPromptPath(target),
        rubrics: rubricCopy,
        sessionId,
        workspace: toPromptPath(subWorkspace),
        status: "failed",
        evaluationDirectory: toPromptPath(layout.evaluationDirectory),
        evolutionDirectory: "",
        loss: null,
        stages: STAGE_IDS.map((id) => state.stages[id]),
        summary: `The ${split} pass stopped with an error.`,
        error: errorMessage(error),
      };
    }
  }

  /**
   * Delete the session temporary root and each leftover temporary path of the paper workspace.
   *
   * The pass keeps its stage results when the deletion fails, so the function records the failure
   * in the session notes instead of raising an error. The plugin never deletes a path outside the
   * temporary root of the session and the paper workspace.
   */
  private async releaseSession(layout: PaperLoopLayout, state: RunState): Promise<void> {
    try {
      const result = await cleanupSessionTemporaryPaths(layout);
      const notes: string[] = [];
      if (result.removedWorkspacePaths.length > 0) {
        const count = result.removedWorkspacePaths.length;
        notes.push(
          `The plugin deleted ${count} leftover temporary path${count === 1 ? "" : "s"} ` +
            "of the paper workspace.",
        );
      }
      if (result.removedEnvironmentRoot) {
        notes.push("The plugin deleted the session temporary root.");
      }
      if (notes.length === 0) {
        return;
      }
      state.notes.push(...notes);
      await saveRunState(layout, state);
    } catch (error) {
      state.notes.push(`The plugin could not delete a temporary path: ${errorMessage(error)}`);
    }
  }

  /**
   * Delete the temporary paths of one session when the state is out of scope.
   *
   * A failure of the deletion never hides the original error, so the function discards its own
   * error.
   */
  private async discardSessionTemporaryPaths(layout: PaperLoopLayout): Promise<void> {
    try {
      await cleanupSessionTemporaryPaths(layout);
    } catch {
      return;
    }
  }

  /**
   * Record the plan that a backward pass applied and the metric that it targets.
   *
   * The record holds the value of each target metric before the change. The next pass of
   * the same split measures the value after the change, so the table states whether the
   * change worked instead of asserting it.
   */
  private async recordAppliedPlan(
    layout: PaperLoopLayout,
    item: PendingEvolution,
    baseVersion: number,
    configVersion: number,
  ): Promise<void> {
    const planFile = await readJsonFile<Record<string, unknown>>(
      path.join(layout.evolutionDirectory, "plan.json"),
    );
    if (planFile === undefined) {
      return;
    }
    const gradient = isRecord(planFile["plan"]) ? planFile["plan"] : {};
    const rawChanges = Array.isArray(gradient["proposed_changes"])
      ? gradient["proposed_changes"]
      : [];
    const publication = await readJsonFile<{next:number;applied:boolean}>(
      path.join(layout.evaluationDirectory,"researcher-learning","publication.json"));
    const changes: AppliedChangeRecord[] = [];
    for (const raw of rawChanges) {
      // Supervised Researcher publication has its own paired ledger. A generic proposal may differ from it.
      if (publication?.next === configVersion && isRecord(raw) && raw.subagent === "researcher") continue;
      const change = await readPlanChange(layout.appData, raw, { sessionId: item.sessionId, baseVersion });
      if (change !== undefined && change.targetMetric !== "") {
        changes.push(change);
      }
    }
    if (changes.length === 0) {
      return;
    }
    const record: AppliedPlanRecord = {
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId: item.sessionId,
      topic: item.topic,
      baseVersion,
      configVersion,
      appliedAt: new Date().toISOString(),
      changes,
    };
    await appendAppliedPlan(layout.appData, record);
    await appendPendingEffects(layout.appData, record, layout.split);
  }

  /**
   * Prepare the shared runtime of the paper workspace before the pass clock starts.
   *
   * One runtime serves every code directory and every later pass, so the preparation happens once
   * and outside every stage time limit. The function records each note in the session state, so a
   * reader can tell a fresh runtime from a reused one.
   */
  private async prepareRuntime(layout: PaperLoopLayout, state: RunState): Promise<void> {
    const written = await ensureSeededDirectories(layout.appData);
    if (written > 0) {
      state.notes.push(
        `The plugin created ${written} empty ledger directories below ${toPromptPath(layout.appData)}.`,
      );
    }
    const result = await prepareSharedRuntime(layout);
    if (result.createdManifest) {
      state.notes.push(
        `The plugin created the shared runtime manifest at ${toPromptPath(layout.runtimeManifest)}.`,
      );
    }
    for (const note of result.notes) {
      state.notes.push(note);
    }
    await saveRunState(layout, state);
  }

  /**
   * Reduce the evaluation record to one scalar loss and write it.
   *
   * The loss uses the aspect weights of the read-only configuration, so two parameters
   * versions produce comparable numbers. A task that carries no score counts as the worst
   * score. A pass that wrote no evaluation record counts as the worst result, so a failed
   * pass moves the ledger instead of leaving it empty.
   */
  private async recordLoss(
    layout: PaperLoopLayout,
    state: RunState,
    split: Split,
  ): Promise<number | null> {
    const rsi = (await loadRsiConfig(layout)).value;
    const weights = rsi.evaluation.aspectWeights;
    const value = await readJsonFile<unknown>(
      path.join(layout.evaluationDirectory, "evals.json"),
    );
    if (value === undefined) {
      // A session that wrote no evaluation has no quality signal. Recording a synthetic worst
      // loss would let one environment fault roll back a good parameters version, so the split
      // keeps the value of the earlier passes instead.
      return null;
    }
    const computation = computeLoss(value, weights);
    const document = value as EvaluationDocument;
    const history = await readSplitLosses(layout.appData, split);
    const reference = referenceReadings(
      history.filter((record) => record.sessionId !== layout.sessionId),
      state.configVersion,
    );
    const key = paperKey(state.paperFileName);
    const learning = buildLearningRecord({
      document,
      weights,
      paperKey: key,
      configVersion: state.configVersion,
      loss: computation.loss,
      history: [
        ...history,
        {
          schemaVersion: LOSS_RECORD_SCHEMA_VERSION,
          sessionId: layout.sessionId,
          split,
          configVersion: state.configVersion,
          paperKey: key,
          loss: computation.loss,
          scoredTasks: computation.scoredTasks,
          unsupportedTasks: computation.unsupportedTasks,
          tasks: computation.tasks,
          aspectMeans: computation.aspectMeans,
          aspectWeights: weights,
          spread: computation.spread,
          at: new Date().toISOString(),
        },
      ],
      reference: reference.records,
      referenceVersion: reference.version,
      policy: rsi.evaluation,
      rubricHash: hashRubric(QUALITY_ASPECT_STATEMENTS),
    });
    const definitions = (await readLossDefinitions(layout, layout.configsReadOnlyVersion)).value;
    const levelWeights = await readLevelWeights(
      layout,
      state.configVersion,
      definitions.levelThree,
      defaultLevelOneWeights(),
    );
    const promptGrowth = await readPromptGrowth(layout, state.configVersion);
    const shortRunSchedules = await readShortRunSchedules(layout);
    const shots = new Set(
      history
        .filter((entry) => entry.sessionId !== layout.sessionId)
        .map((entry) => entry.sessionId),
    ).size;
    const levels = await buildLevelsRecord({
      layout,
      state,
      definitions: definitions.levelThree,
      levelOneWeights: levelWeights.levelOne,
      levelTwoWeights: levelWeights.levelTwo,
      promptGrowth,
      shortRunSchedules,
      shots,
      policy: rsi.evaluation,
      history,
      paperKey: key,
      configVersion: state.configVersion,
      papers: Math.max(1, new Set(history.map((entry) => entry.paperKey ?? entry.sessionId)).size),
      at: new Date().toISOString(),
    });
    const record: LossRecord = {
      schemaVersion: LOSS_RECORD_SCHEMA_VERSION,
      sessionId: layout.sessionId,
      split,
      configVersion: state.configVersion,
      paperKey: key,
      loss: levels.levelOne.loss,
      scoredTasks: computation.scoredTasks,
      unsupportedTasks: computation.unsupportedTasks,
      tasks: computation.tasks,
      aspectMeans: computation.aspectMeans,
      aspectWeights: weights,
      spread: computation.spread,
      learning,
      levels,
      at: new Date().toISOString(),
    };
    await writeLossRecord(layout.evaluationDirectory, record);
    await writeJsonFile(levelsPath(layout.evaluationDirectory), levels);
    for (const line of formatLearningLines(learning)) {
      state.notes.push(line.replace(/^- /u, ""));
    }
    for (const line of formatLevelLines(levels)) {
      state.notes.push(line);
    }
    await saveRunState(layout, state);
    if (computation.unsupportedTasks.length > 0) {
      state.notes.push(
        `The evaluation does not score task(s) ${computation.unsupportedTasks.join(", ")}, ` +
          "so each of them counts as the worst score.",
      );
      await saveRunState(layout, state);
    }
    return record.loss;
  }

  /**
   * Rewrite the split ledger after a resumed pass.
   *
   * The first call of a pass writes the report with the loss it knew. A resumed pass
   * replaces that report with the loss of the completed run, so the validation decision
   * and the test verdict always see a number.
   */
  private async recordSplitLedger(
    layout: PaperLoopLayout,
    state: RunState,
    split: Split,
    loss: number | null,
  ): Promise<void> {
    if (split === "validation") {
      const streakLimit = await this.rollbackStreak(layout.appData);
      const best = bestCheckpoint(await listCheckpoints(layout.appData));
      const verdict = decideValidationByStreak(
        await this.validationPoints(layout.appData, loss, state.configVersion),
        streakLimit,
      );
      if (loss !== null) {
        await recordValidationLoss(layout.appData, state.configVersion, loss);
      }
      await replaceValidationReport(layout.appData, {
        at: new Date().toISOString(),
        configVersion: state.configVersion,
        runLoss: loss,
        bestVersion: best?.version ?? null,
        bestLoss: best?.validationLoss ?? null,
        decision: verdict.decision,
        worseStreak: verdict.worseStreak,
        streakLimit: verdict.streakLimit,
        rolledBackTo: null,
        sessionIds: [state.sessionId],
      });
      return;
    }
    if (split === "test") {
      const reports = await readTestReports(layout.appData);
      const earlier = reports
        .filter((report) => report.configVersion !== state.configVersion)
        .map((report) => report.runLoss);
      const checkpoints = await listCheckpoints(layout.appData);
      const baseline = checkpoints.length === 0 ? undefined : checkpoints[0];
      await replaceTestReport(layout.appData, {
        at: new Date().toISOString(),
        configVersion: state.configVersion,
        runLoss: loss,
        previousLoss: meanLoss(earlier),
        baselineLoss: baseline?.validationLoss ?? null,
        verdict: decideTestVerdict(loss, meanLoss(earlier)),
        sessionIds: [state.sessionId],
      });
    }
  }

  /**
   * Append one feedback record and re-run the evaluator for one session.
   *
   * The evaluator reads `feedback.json` in its prompt. The stage is valid only
   * when the new gradient names every feedback identifier. The loss is
   * recomputed from the new evaluation record, and the plan is republished.
   */
  private async feedbackOne(
    agent: Agent,
    base: string,
    appData: string,
    item: FeedbackItem,
    signal: AbortSignal,
  ): Promise<FeedbackSessionResult> {
    const sessionId = item.sessionId.trim();
    const text = item.feedback.trim();
    const evaluationDirectory = path.join(appData, "evals", "pending", sessionId);
    try {
      if (!(await pathExists(path.join(evaluationDirectory, "evals.json")))) {
        throw new PaperLoopError(
          "INVALID_ARGUMENT",
          `No pending evaluation record exists for ${sessionId}. ` +
            "Run a training pass first, then send the feedback.",
        );
      }
      const version = await latestVersion(path.join(appData, "configs_ro"));
      const probe = buildLayout(appData, base, version, sessionId, "train");
      const state = await readRunState(probe);
      if (state === undefined) {
        throw new PaperLoopError(
          "NOT_INITIALIZED",
          `The session state is absent: ${probe.currentRunFile}`,
        );
      }
      const layout =
        samePath(state.workspace, probe.workspace)
          ? probe
          : buildLayout(appData, state.workspace, version, sessionId, "train");
      const rsi = (await loadRsiConfig(layout)).value;
      if (!rsi.self_evaluation_enabled) {
        throw new PaperLoopError(
          "SELF_EVALUATION_DISABLED",
          "Human feedback needs the evaluator. Enable self-evaluation first.",
        );
      }
      const paperloop = (await loadPaperLoopConfig(layout)).value;
      const record = await appendFeedback(layout.evaluationDirectory, sessionId, text);
      const feedback = await readFeedbackRecords(layout.evaluationDirectory);
      state.notes.push(`Human feedback ${record.id} was recorded for ${sessionId}.`);
      state.status = "running";
      state.stages["self_eval"] = emptyStageRecord("self_eval");
      await saveRunState(layout, state);
      await prepareSessionEnvironment(layout);
    await this.prepareRuntime(layout, state);
      const rubric = await this.storedRubric(layout);
      const runner = new PaperLoopRunner({
        ctx: this.ctx,
        agent,
        layout,
        rsi,
        paperloop,
        state,
        signal,
        force: true,
        timeLimitOverrides: this.readTimeLimits(),
        speedProfileInput: this.readSpeedProfile(),
        evaluatorOneShotEnabled: this.readEvaluatorOneShotEnabled(),
        feedback,
        ...(rubric === undefined ? {} : { rubric }),
      });
      const result = await runner.run([STAGE_BY_ID["self_eval"]]);
      await this.releaseSession(layout, state);
      const evaluationPath = toPromptPath(layout.evaluationDirectory);
      if (result.status !== "ok") {
        state.status = result.status === "blocked" ? "blocked" : "failed";
        await saveRunState(layout, state);
        return {
          sessionId,
          status: state.status,
          feedbackId: record.id,
          loss: null,
          evaluationDirectory: evaluationPath,
          evolutionDirectory: toPromptPath(layout.evolutionDirectory),
          summary: result.summary,
          error: result.stages.find((stage) => stage.error !== "")?.error ?? "",
        };
      }
      const loss = await this.recordLoss(layout, state, "train");
      state.status = "ok";
      await saveRunState(layout, state);
      await this.publishEvolution(layout, state, state.topic, loss);
      await this.writeSessionRecord(
        layout,
        state,
        `The feedback pass added ${record.id} and rewrote the pending plan.`,
      );
      return {
        sessionId,
        status: "ok",
        feedbackId: record.id,
        loss,
        evaluationDirectory: evaluationPath,
        evolutionDirectory: toPromptPath(layout.evolutionDirectory),
        summary: result.summary,
        error: "",
      };
    } catch (error) {
      await this.discardSessionTemporaryPaths(buildLayout(appData, base, 0, sessionId));
      return {
        sessionId,
        status: "failed",
        feedbackId: "",
        loss: null,
        evaluationDirectory: toPromptPath(evaluationDirectory),
        evolutionDirectory: "",
        summary: "The feedback pass stopped with an error.",
        error: errorMessage(error),
      };
    }
  }

  private async backwardOne(
    agent: Agent,
    base: string,
    appData: string,
    item: PendingEvolution,
    signal: AbortSignal,
  ): Promise<BackwardSessionResult> {
    const layout = buildLayout(
      appData,
      item.workspace === "" ? base : item.workspace,
      await latestVersion(path.join(appData, "configs_ro")),
      item.sessionId,
    );
    try {
      const rsi = (await loadRsiConfig(layout)).value;
      if (!rsi.self_evolution_enabled) {
        throw new PaperLoopError(
          "SELF_EVOLUTION_DISABLED",
          "Self-evolution is disabled in the read-only rsi.json.",
        );
      }
      if (!rsi.self_evaluation_enabled) {
        throw new PaperLoopError(
          "SELF_EVALUATION_DISABLED",
          "Self-evolution requires self-evaluation. Enable self-evaluation first.",
        );
      }
      const paperloop = (await loadPaperLoopConfig(layout)).value;
      const state = await readRunState(layout);
      if (state === undefined) {
        throw new PaperLoopError(
          "NOT_INITIALIZED",
          `The session state is absent: ${layout.currentRunFile}`,
        );
      }
      const parentVersion = state.configVersion;
      state.status = "running";
      state.stages["self_evolve"] = emptyStageRecord("self_evolve");
      await saveRunState(layout, state);
      await prepareSessionEnvironment(layout);
    await this.prepareRuntime(layout, state);
      const rubric = await this.storedRubric(layout);
      const runner = new PaperLoopRunner({
        ctx: this.ctx,
        agent,
        layout,
        rsi,
        paperloop,
        state,
        signal,
        force: true,
        timeLimitOverrides: this.readTimeLimits(),
        speedProfileInput: this.readSpeedProfile(),
        evaluatorOneShotEnabled: this.readEvaluatorOneShotEnabled(),
        ...(rubric === undefined ? {} : { rubric }),
      });
      const result = await runner.run([STAGE_BY_ID["self_evolve"]]);
      await this.releaseSession(layout, state);
      if (result.status !== "ok") {
        return {
          sessionId: item.sessionId,
          topic: item.topic,
          status: result.status,
          configVersion: state.configVersion,
          summary: result.summary,
          error: result.stages.find((stage) => stage.error !== "")?.error ?? "",
        };
      }
      const trainingLoss = (await readLossRecord(layout.evaluationDirectory))?.loss ?? null;
      const configVersion = Math.max(0, await latestVersion(layout.configsReadWrite));
      // The Evolver wrote the new revision during the stage, so the applied record
      // names the version that holds the change and not the version it started from.
      await this.recordAppliedPlan(layout, item, parentVersion, configVersion);
      await recordEvaluationUpdates(layout, parentVersion, configVersion);
      await writeGradientCheckpoint(
        layout.appData,
        configVersion,
        parentVersion,
        item.sessionId,
        trainingLoss,
      );
      state.configVersion = configVersion;
      state.status = "ok";
      const appliedEvaluation = path.join(layout.evalsApplied, item.sessionId);
      const appliedEvolution = path.join(layout.evolutionsApplied, item.sessionId);
      await moveDirectory(layout.evaluationDirectory, appliedEvaluation);
      await moveDirectory(layout.evolutionDirectory, appliedEvolution);
      state.evaluationDirectory = appliedEvaluation;
      state.evolutionDirectory = appliedEvolution;
      await saveRunState(layout, state);
      await this.writeSessionRecord(layout, state, result.summary);
      return {
        sessionId: item.sessionId,
        topic: item.topic,
        status: "ok",
        configVersion,
        summary: result.summary,
        error: "",
      };
    } catch (error) {
      await this.discardSessionTemporaryPaths(layout);
      return {
        sessionId: item.sessionId,
        topic: item.topic,
        status: "failed",
        configVersion: 0,
        summary: "The backward pass stopped with an error.",
        error: errorMessage(error),
      };
    }
  }

  /** Read the parameters versions and the latest loss of each split. */
  private async trainingState(appData: string): Promise<TrainingState> {
    const checkpoints = await listCheckpoints(appData);
    const best = bestCheckpoint(checkpoints);
    return {
      configVersion: Math.max(0, await latestVersion(path.join(appData, "configs_rw"))),
      checkpoints,
      bestVersion: best?.version ?? null,
      bestValidationLoss: best?.validationLoss ?? null,
      lastLoss: {
        train: latestLoss(await readSplitLosses(appData, "train")),
        validation: latestLoss(await readSplitLosses(appData, "validation")),
        test: latestLoss(await readSplitLosses(appData, "test")),
      },
    };
  }

  private async publishEvolution(
    layout: PaperLoopLayout,
    state: RunState,
    topic: string,
    loss: number | null,
  ): Promise<void> {
    const gradient = await readJsonFile<Record<string, unknown>>(
      path.join(layout.evaluationDirectory, "gradient.json"),
    );
    if (gradient === undefined) {
      return;
    }
    await ensureDir(layout.evolutionDirectory);
    await writeJsonFile(path.join(layout.evolutionDirectory, "plan.json"), {
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId: state.sessionId,
      topic,
      paper: state.paper,
      workspace: state.workspace,
      evaluationDirectory: layout.evaluationDirectory,
      baseVersion: state.configVersion,
      loss,
      createdAt: new Date().toISOString(),
      plan: gradient,
    });
    const proposed = proposedChanges(gradient);
    await writeJsonFile(path.join(layout.evolutionDirectory, "session.json"), {
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId: state.sessionId,
      topic,
      paper: state.paper,
      workspace: state.workspace,
      directory: layout.evolutionDirectory,
      evaluationDirectory: layout.evaluationDirectory,
      createdAt: new Date().toISOString(),
      proposedChanges: proposed,
    });
    await writeJsonFile(layout.sessionFile, {
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId: state.sessionId,
      topic,
      paper: state.paper,
      paperFileName: state.paperFileName,
      workspace: state.workspace,
      repo: state.repo,
      status: state.status,
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
      evaluationDirectory: layout.evaluationDirectory,
      evolutionDirectory: layout.evolutionDirectory,
      stages: STAGE_IDS.map((id) => ({
        stage: id,
        status: state.stages[id].status,
        summary: state.stages[id].summary,
      })),
      summary: "The forward pass completed.",
    });
  }

  private async tryAudit(
    layout: PaperLoopLayout,
    rsi: Awaited<ReturnType<typeof loadRsiConfig>>["value"],
    paperloop: Awaited<ReturnType<typeof loadPaperLoopConfig>>["value"],
    state: RunState,
  ): Promise<AuditResult | undefined> {
    try {
      return await runAudit(layout, rsi, paperloop, { run: state });
    } catch (error) {
      state.notes.push(`The deterministic audit did not complete: ${errorMessage(error)}`);
      return undefined;
    }
  }

  private async writeSessionRecord(
    layout: PaperLoopLayout,
    state: RunState,
    summary: string,
  ): Promise<void> {
    const record: SessionRecord = {
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId: state.sessionId,
      topic: state.topic,
      paper: state.paper,
      paperFileName: state.paperFileName,
      workspace: state.workspace,
      repo: state.repo,
      status: state.status,
      createdAt: state.createdAt,
      updatedAt: new Date().toISOString(),
      evaluationDirectory: state.evaluationDirectory,
      evolutionDirectory: state.evolutionDirectory,
      stages: STAGE_IDS.map((id) => ({
        stage: id,
        status: state.stages[id].status,
        summary: state.stages[id].summary,
      })),
      summary,
    };
    await writeJsonFile(layout.sessionFile, record);
  }

  private async showConfig(
    layout: PaperLoopLayout,
    requested: string,
  ): Promise<ConfigResult> {
    if (requested === "" || requested === "core") {
      const rsi = await loadRsiConfig(layout);
      const paperloop = await loadPaperLoopConfig(layout);
      return {
        subagent: "core",
        version: layout.configsReadOnlyVersion,
        value: { rsi: rsi.value, paperloop: paperloop.value },
        warnings: [...rsi.warnings, ...paperloop.warnings],
        message: "The core configuration is read-only.",
      };
    }
    if (!SUBAGENT_NAMES.includes(requested as SubagentName)) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        `Unknown subagent: ${requested}. Use core or one of: ${SUBAGENT_NAMES.join(", ")}.`,
      );
    }
    const loaded = await loadSubagentConfig(layout, requested as SubagentName);
    return {
      subagent: requested,
      version: await latestVersion(layout.configsReadWrite),
      value: loaded.value,
      warnings: loaded.warnings,
      message:
        loaded.warnings.length === 0
          ? `The ${requested} configuration is valid.`
          : loaded.warnings.join(" "),
    };
  }

  private async validateAll(layout: PaperLoopLayout): Promise<string[]> {
    const messages: string[] = [];
    const rsiRaw = await readJsonFile<unknown>(layout.rsiConfig);
    messages.push(...validateRsiConfig(rsiRaw ?? normalizeRsiConfig({}).value));
    const paperloopRaw = await readJsonFile<unknown>(layout.paperloopConfig);
    messages.push(...validatePaperLoopConfig(paperloopRaw ?? DEFAULT_PAPERLOOP_CONFIG));
    const loaded = await loadAllSubagentConfigs(layout);
    for (const name of SUBAGENT_NAMES) {
      messages.push(...validateSubagentConfig(name, loaded.configs[name]));
    }
    messages.push(...loaded.warnings);
    return messages;
  }

  /** List the pending evolution plans with their 1-based session index. */
  private async listPendingEvolutions(appData: string): Promise<PendingEvolution[]> {
    const directory = path.join(appData, "evolutions", "pending");
    const entries = await listDirectories(directory);
    const indexes = await this.sessionIndexes(appData);
    const pending: PendingEvolution[] = [];
    for (const entry of entries) {
      const planFile = path.join(directory, entry, "plan.json");
      const sessionFile = path.join(directory, entry, "session.json");
      if (!(await pathExists(planFile))) {
        continue;
      }
      const plan = await readJsonFile<Record<string, unknown>>(planFile);
      if (plan === undefined) {
        continue;
      }
      const session = await readJsonFile<Record<string, unknown>>(sessionFile);
      const inner = isRecord(plan["plan"]) ? plan["plan"] : plan;
      const proposed =
        session !== undefined ? stringArray(session["proposedChanges"]) : proposedChanges(inner);
      const sessionId =
        stringValue(session?.["sessionId"]) || stringValue(plan?.["sessionId"]) || entry;
      pending.push({
        index: indexes.get(sessionId) ?? indexes.get(entry) ?? 0,
        sessionId,
        topic: stringValue(session?.["topic"]) || stringValue(plan?.["topic"]) || entry,
        paper: stringValue(session?.["paper"]) || stringValue(plan?.["paper"]) || "",
        workspace:
          stringValue(session?.["workspace"]) || stringValue(plan?.["workspace"]) || "",
        directory: path.join(directory, entry),
        evaluationDirectory:
          stringValue(session?.["evaluationDirectory"]) ||
          stringValue(plan?.["evaluationDirectory"]) ||
          "",
        createdAt:
          stringValue(session?.["createdAt"]) || stringValue(plan?.["createdAt"]) || "",
        proposedChanges: proposed,
      });
    }
    return pending.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  /**
   * Select the pending plans that the selectors name.
   *
   * A selector is a 1-based session index, a full identifier, or the start of
   * an identifier. A selector that names no plan or more than one plan adds one
   * problem message and selects nothing.
   */
  private selectPending(
    pending: readonly PendingEvolution[],
    selectors: readonly string[],
    indexes: ReadonlyMap<string, number>,
  ): PendingSelection {
    const selected: PendingEvolution[] = [];
    const problems: string[] = [];
    const wanted = selectors.map((value) => value.trim()).filter((value) => value !== "");
    for (const selector of wanted) {
      let identifier: string;
      try {
        identifier = resolveSessionSelector(selector, indexes);
      } catch (error) {
        problems.push(errorMessage(error));
        continue;
      }
      let matches = pending.filter(
        (item) =>
          item.sessionId === identifier || path.basename(item.directory) === identifier,
      );
      if (matches.length === 0) {
        matches = pending.filter((item) => item.sessionId.startsWith(identifier));
      }
      if (matches.length === 0) {
        problems.push(`No pending evolution plan matches ${selector}.`);
        continue;
      }
      if (matches.length > 1) {
        problems.push(
          `${selector} matches ${matches.length} pending evolution plans: ` +
            `${matches.map((item) => item.sessionId).join(", ")}.`,
        );
        continue;
      }
      const match = matches[0];
      if (match !== undefined && !selected.includes(match)) {
        selected.push(match);
      }
    }
    return { selected, problems };
  }

  private async lastSession(appData: string): Promise<SessionRecord | undefined> {
    const directory = path.join(appData, "sessions");
    const entries = await listDirectories(directory);
    const records: SessionRecord[] = [];
    for (const entry of entries) {
      const record = await readJsonFile<SessionRecord>(
        path.join(directory, entry, "session.json"),
      );
      if (record !== undefined && typeof record.sessionId === "string") {
        records.push(record);
      }
    }
    records.sort((left, right) =>
      (right.updatedAt ?? "").localeCompare(left.updatedAt ?? ""),
    );
    return records[0];
  }

  private async requireSession(
    appData: string,
    sessionId: string,
  ): Promise<SessionRecord> {
    if (sessionId.trim() !== "") {
      const record = await readJsonFile<SessionRecord>(
        path.join(appData, "sessions", sessionId.trim(), "session.json"),
      );
      if (record !== undefined) {
        return record;
      }
    }
    const latest = await this.lastSession(appData);
    if (latest === undefined) {
      throw new PaperLoopError(
        "NOT_INITIALIZED",
        `No PaperLoop session exists in ${appData}. Run a forward pass first.`,
      );
    }
    return latest;
  }

  private async layoutForSession(
    appData: string,
    record: SessionRecord,
  ): Promise<PaperLoopLayout> {
    return buildLayout(
      appData,
      record.workspace,
      await latestVersion(path.join(appData, "configs_ro")),
      record.sessionId,
    );
  }

  /**
   * Build the papers of one pass from the caller options.
   *
   * The item list wins when the caller names one, because it pairs each paper with its rubric. A
   * bare paper list keeps the behaviour of an earlier release.
   */
  private splitItems(options: ForwardOptions): readonly SplitItem[] {
    const named = options.items ?? [];
    const items = named.length > 0
      ? named.map((item) => ({ paper: item.paper.trim(), rubrics: item.rubrics }))
      : options.papers.map((paper) => ({ paper: paper.trim() }));
    return items.filter((item) => item.paper !== "");
  }

  /**
   * Resolve the rubric file that the caller referenced.
   *
   * The file must exist and it must be a JSON object. A missing file is an error, because a silent
   * drop would run the pass without the reference that the caller asked for.
   */
  private async requireRubric(rubricInput: string, base: string): Promise<string> {
    const trimmed = rubricInput.trim();
    if (isRemoteLocation(trimmed)) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "PaperLoop needs a local rubric JSON file, not a URL.",
      );
    }
    const source = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
    if (!(await pathExists(source))) {
      throw new PaperLoopError("INVALID_ARGUMENT", `The rubric file does not exist: ${source}`);
    }
    return source;
  }

  /**
   * Read the rubric that the first attempt of a session recorded.
   *
   * A resumed session must judge the same reference as the attempt that it continues. A record
   * without a rubric, or a copy that a reader removed, yields no reference.
   */
  private async storedRubric(layout: PaperLoopLayout): Promise<ReferencedRubric | undefined> {
    const stored = await readJsonFile<Record<string, unknown>>(layout.inputFile);
    const value = stored?.["rubrics"];
    if (typeof value !== "string" || value.trim() === "") {
      return undefined;
    }
    const recorded = path.join(layout.workspace, value);
    const candidates = [recorded, path.join(layout.originalRubrics, path.basename(value))];
    for (const candidate of candidates) {
      if (!(await pathExists(candidate))) {
        continue;
      }
      return await readReferencedRubric(candidate, value);
    }
    return undefined;
  }

  private async requirePaper(paperInput: string, base: string): Promise<string> {
    const trimmed = paperInput.trim();
    if (trimmed === "") {
      throw new PaperLoopError("INVALID_ARGUMENT", "The paper path is empty.");
    }
    if (isRemoteLocation(trimmed)) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "PaperLoop needs a local paper PDF file, not a URL.",
      );
    }
    const source = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
    if (!(await pathExists(source))) {
      throw new PaperLoopError("INVALID_ARGUMENT", `The paper file does not exist: ${source}`);
    }
    const check = await validatePdf(source);
    if (!check.valid) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        `The paper file is not a valid PDF: ${check.reason}`,
      );
    }
    return source;
  }

  private async resolveRepository(input: string, base: string): Promise<string> {
    const trimmed = input.trim();
    if (trimmed === "" || isRemoteLocation(trimmed)) {
      return trimmed;
    }
    const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
    if (!(await pathExists(resolved))) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        `The repository path does not exist: ${resolved}`,
      );
    }
    return resolved;
  }

  /**
   * Choose the unique identifier of one paper session.
   *
   * The identifier is `<timestamp>_<paper_stem>_<rerun_count>`. The count
   * continues the sequence of the same paper stem in the same workspace, so a
   * repeated pass on one paper never reuses the identifier of an earlier pass.
   */
  private async identifySession(
    appData: string,
    workspace: string,
    paperFileName: string,
    reserved: ReadonlySet<string>,
  ): Promise<string> {
    const stem = paperStem(paperFileName);
    const prefix = timestamp();
    const counts = await this.rerunCounts(workspace, stem);
    let count = counts.length === 0 ? 0 : Math.max(...counts) + 1;
    for (;;) {
      const candidate = `${prefix}_${stem}_${count}`;
      const taken = await this.sessionIdentifierExists(appData, workspace, candidate);
      if (!reserved.has(candidate) && !taken) {
        return candidate;
      }
      count += 1;
    }
  }

  /** Return the rerun counts of one paper stem in one workspace. */
  private async rerunCounts(workspace: string, stem: string): Promise<number[]> {
    const counts: number[] = [];
    for (const entry of await listDirectories(workspace)) {
      const parts = parseSessionIdentifier(entry);
      if (parts !== undefined && parts.stem === stem) {
        counts.push(parts.rerunCount);
      }
    }
    return counts;
  }

  /** Report whether one session identifier already exists in the app data. */
  private async sessionIdentifierExists(
    appData: string,
    workspace: string,
    identifier: string,
  ): Promise<boolean> {
    const directories = [
      workspace,
      path.join(appData, "sessions"),
      ...Object.values(SPLIT_EVAL_DIRECTORY).map((name) =>
        path.join(appData, "evals", name),
      ),
      path.join(appData, "evolutions", "pending"),
    ];
    for (const directory of directories) {
      if (await pathExists(path.join(directory, identifier))) {
        return true;
      }
    }
    return false;
  }

  /** Return the 1-based index of every session in creation order. */
  private async sessionIndexes(appData: string): Promise<Map<string, number>> {
    const entries = await listDirectories(path.join(appData, "sessions"));
    const indexes = new Map<string, number>();
    entries.forEach((entry, position) => indexes.set(entry, position + 1));
    return indexes;
  }

  /**
   * Build the layout of the app data and the workspace root.
   *
   * The layout holds no real session, so its directory methods describe the
   * root only. Use the layout to read the configuration files.
   */
  private async baseLayout(appData: string, base: string): Promise<PaperLoopLayout> {
    const readOnlyVersion = Math.max(
      0,
      await latestVersion(path.join(appData, "configs_ro")),
    );
    return buildLayout(appData, base, readOnlyVersion, PLACEHOLDER_SESSION_ID);
  }

  /** Create every directory of one session and the app data directories. */
  private async ensureDirectories(layout: PaperLoopLayout): Promise<void> {
    await this.ensureAppDataDirectories(layout);
    await this.ensureSessionDirectories(layout);
  }

  /**
   * Create the app data directories and the configuration files of a split.
   *
   * The method creates no paper workspace directory and no session directory.
   * The workspace root therefore holds only the paper workspaces of the passes.
   */
  private async ensureAppDataDirectories(layout: PaperLoopLayout): Promise<void> {
    const directories = [
      layout.appData,
      layout.configsReadOnlyRoot,
      layout.configsReadWrite,
      layout.evals,
      layout.evolutions,
      layout.sessions,
      layout.history,
    ];
    for (const directory of directories) {
      await ensureDir(directory);
    }
    await ensureSeededDirectories(layout.appData);
    const readOnlyVersion = Math.max(
      0,
      await latestVersion(layout.configsReadOnlyRoot),
    );
    if (!(await pathExists(layout.rsiConfig))) {
      await ensureDir(path.join(layout.configsReadOnlyRoot, `v${readOnlyVersion}`));
      await writeJsonFile(layout.rsiConfig, DEFAULT_RSI_CONFIG);
      await writeJsonFile(layout.paperloopConfig, DEFAULT_PAPERLOOP_CONFIG);
    }
    if (readOnlyVersion === 0) {
      await writeTextFile(
        layout.appReadme,
        renderAppReadme(
          layout,
          (await loadRsiConfig(layout)).value,
          (await loadPaperLoopConfig(layout)).value,
          (await loadSubagentConfig(layout, "evaluator")).value.weights,
        ),
      );
    }
    await ensureSeedCheckpoint(layout.appData);
    const configVersion = Math.max(0, await latestVersion(layout.configsReadWrite));
    const revision = path.join(layout.configsReadWrite, `v${configVersion}`);
    for (const name of SUBAGENT_NAMES) {
      const file = path.join(revision, name, "config.json");
      if (!(await pathExists(file))) {
        const config = defaultSubagentConfig(name);
        await writeSubagentConfigRevision(
          revision,
          config,
          renderSubagentConfigMarkdown(config),
        );
      }
    }
  }

  /**
   * Create the paper workspace directories and the record directories of one
   * session.
   */
  private async ensureSessionDirectories(layout: PaperLoopLayout): Promise<void> {
    const directories = [
      layout.workspace,
      layout.sessionDirectory,
      layout.originalPaper,
      layout.originalCode,
      layout.originalSource,
      layout.reproductionCode,
      layout.reproductionSource,
      layout.reproductionInputs,
      layout.reproductionOutputs,
      layout.reproductionDocs,
      layout.reproductionReport,
      layout.reproductionAssets,
      layout.explorationCode,
      layout.explorationSource,
      layout.explorationInputs,
      layout.explorationOutputs,
      layout.explorationDocs,
      layout.explorationDirections,
      layout.innovationCode,
      layout.innovationSource,
      layout.innovationInputs,
      layout.innovationOutputs,
      layout.innovationDocs,
      layout.innovationReport,
      layout.innovationAssets,
      layout.evaluationDirectory,
    ];
    if (layout.split === "train") {
      directories.push(layout.evolutionDirectory);
    }
    for (const directory of directories) {
      await ensureDir(directory);
    }
  }

  /**
   * Remove the placeholder directories that an earlier plugin version wrote
   * into the workspace root.
   *
   * The method removes a directory only when the directory tree holds no file.
   */
  private async removeWorkspacePlaceholders(layout: PaperLoopLayout): Promise<void> {
    const candidates = [
      path.join(layout.workspace, "original"),
      path.join(layout.workspace, "reproduction"),
      path.join(layout.workspace, "innovation"),
      path.join(layout.sessions, PLACEHOLDER_SESSION_ID),
      ...Object.values(SPLIT_EVAL_DIRECTORY).map((name) =>
        path.join(layout.evals, name, PLACEHOLDER_SESSION_ID),
      ),
      path.join(layout.evolutionsPending, PLACEHOLDER_SESSION_ID),
      path.join(layout.evolutionsApplied, PLACEHOLDER_SESSION_ID),
    ];
    for (const candidate of candidates) {
      if (await isFileFreeTree(candidate)) {
        await fs.rm(candidate, { force: true, recursive: true });
      }
    }
  }

  private async resolveAppDataPath(base: string, appDataInput?: string): Promise<string> {
    const explicit = (appDataInput ?? "").trim();
    const configured = this.readConfiguredRoot().trim();
    let appData: string;
    if (explicit !== "") {
      appData = resolveAppData(explicit, base);
    } else if (configured !== "") {
      appData = normalizeAppDataRoot(configured);
    } else {
      appData = defaultAppDataRoot();
    }
    const seedDirectory = defaultSeedDirectory();
    if (samePath(appData, seedDirectory) || isInside(seedDirectory, appData)) {
      throw new PaperLoopError(
        "INVALID_PATH",
        "The app data path must not be the packaged default_app_data directory or a child of it.",
      );
    }
    return appData;
  }

  private configuredAppData(): string {
    const configuredRoot = this.readConfiguredRoot().trim();
    return configuredRoot === ""
      ? defaultAppDataRoot()
      : normalizeAppDataRoot(configuredRoot);
  }

  private async stageTimeLimitDefaults(
    effectiveRoot: string,
  ): Promise<Record<StageId, number>> {
    const defaults = { ...DEFAULT_STAGE_TIME_LIMITS } as Record<StageId, number>;
    const layout = buildLayout(
      effectiveRoot,
      path.join(effectiveRoot, "workspace"),
      Math.max(0, await latestVersion(path.join(effectiveRoot, "configs_ro"))),
      "_settings",
    );
    const loaded = await loadRsiConfig(layout);
    for (const stage of STAGE_IDS) {
      const value = loaded.value.stageTimeLimitSeconds[stage];
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        defaults[stage] = value;
      }
    }
    return defaults;
  }

  private async requireBaseDirectory(agent: Agent): Promise<string> {
    const service = this.ctx.workingDirectory;
    if (service === undefined) {
      throw new PaperLoopError(
        "INVALID_PATH",
        "The DSH workingDirectory service is not available in this profile.",
      );
    }
    return service.ensure(agent);
  }
}

/** The message of a feedback request without a session and a text. */
/** Return the message of a feedback pass that named no session. */
function noFeedbackMessage(appData: string): string {
  return (
    "PaperLoop feedback needs at least one session and one feedback text. " +
    "Send `/paperloop_feedback --session=<index|session_id> --feedback=<text>`. " +
    `Pending sessions are in ${toPromptPath(appData)}/evals/pending. ` +
    "Send no option to exit without a change."
  );
}

function failedPass(paper: string, appData: string, error: string): ForwardSessionResult {
  return {
    paper,
    rubrics: "",
    sessionId: "",
    workspace: appData,
    status: "failed",
    evaluationDirectory: "",
    evolutionDirectory: "",
    loss: null,
    stages: [],
    summary: "The plugin rejected the paper before the pass.",
    error,
  };
}

/** Return the message that asks for the paper files of one split. */
function noPaperMessage(split: Split): string {
  const name = split === "train" ? "forward" : split === "validation" ? "validate" : "test";
  return (
    `PaperLoop ${name} needs one or more paper PDF files. ` +
    `Run \`${SPLIT_COMMAND[split]} <paper.pdf> [...]\` with the file paths. ` +
    "Send no paper file to exit without a change."
  );
}

/** Return the loss of the newest record. */
function latestLoss(records: readonly LossRecord[]): number | null {
  if (records.length === 0) {
    return null;
  }
  return records[records.length - 1].loss;
}

/** Return the message of one validation pass. */
function validationMessage(pass: SplitRun, report: ValidationReport): string {
  const loss = formatLoss(report.runLoss);
  const scored = `${pass.sessions.length} paper(s) with mean loss ${loss}`;
  const streak =
    `The loss grew worse for ${report.worseStreak} consecutive pass(es) ` +
    `against a rollback limit of ${report.streakLimit}.`;
  if (report.decision === "rollback") {
    return (
      `The validation pass scored ${scored}. ${streak} ` +
      `The best validation loss is ${formatLoss(report.bestLoss)} at v${report.bestVersion}. ` +
      `The plugin rolled the parameters back to a new version v${report.rolledBackTo}.`
    );
  }
  if (report.decision === "baseline") {
    return (
      `The validation pass scored ${scored}. ` +
      `This version is the first scored version, so the plugin keeps it.`
    );
  }
  return (
    `The validation pass scored ${scored}. ${streak} ` +
    `The best validation loss stays ${formatLoss(report.bestLoss)} at v${report.bestVersion}. ` +
    `The plugin keeps the parameters at v${report.configVersion}.`
  );
}

/** Return the message of one test pass. */
function testMessage(pass: SplitRun, report: TestReport): string {
  const scored = `${pass.sessions.length} paper(s) with mean loss ${formatLoss(report.runLoss)}`;
  if (report.verdict === "baseline") {
    return (
      `The test pass scored ${scored}. ` +
      "No earlier version has a test loss, so this pass sets the baseline."
    );
  }
  const comparison = `Earlier versions scored ${formatLoss(report.previousLoss)}.`;
  const verdict =
    report.verdict === "improved"
      ? "The test loss improved."
      : report.verdict === "regressed"
        ? "The test loss regressed."
        : "The test loss did not change beyond the tolerance.";
  return `The test pass scored ${scored}. ${comparison} ${verdict}`;
}

/** Format a loss for a message. */
function formatLoss(value: number | null): string {
  return value === null ? "no loss" : value.toFixed(4);
}

/** Format one pending plan as `<index>: <identifier>` for a message. */
function describePending(item: PendingEvolution): string {
  return `${item.index}: ${item.sessionId}`;
}

function proposedChanges(plan: Record<string, unknown>): string[] {
  const changes = plan["proposed_changes"];
  if (!Array.isArray(changes)) {
    return [];
  }
  return changes.map((change) => {
    if (!isRecord(change)) {
      return String(change);
    }
    return `${stringValue(change["subagent"])}: ${stringValue(change["change"])}`;
  });
}

/** Report whether a directory tree holds no file. A missing directory counts as file-free. */
async function isFileFreeTree(directory: string): Promise<boolean> {
  if (!(await pathExists(directory))) {
    return true;
  }
  return (await listFiles(directory)).length === 0;
}

async function listDirectories(directory: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

async function moveDirectory(source: string, target: string): Promise<void> {
  if (!(await pathExists(source))) {
    return;
  }
  await ensureDir(path.dirname(target));
  if (await pathExists(target)) {
    await fs.rm(target, { recursive: true, force: true });
  }
  try {
    await fs.rename(source, target);
  } catch {
    await fs.cp(source, target, { recursive: true });
    await fs.rm(source, { recursive: true, force: true });
  }
}

/** Return the current time as `YYYYMMDDTHHMMSS`. */
function timestamp(): string {
  return new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
}

/** One parsed session identifier: the timestamp, the paper stem, and the rerun count. */
interface SessionIdentifierParts {
  readonly timestamp: string;
  readonly stem: string;
  readonly rerunCount: number;
}

/** The shape of a session identifier: `<timestamp>_<paper_stem>_<rerun_count>`. */
const SESSION_IDENTIFIER_PATTERN = /^(?<timestamp>\d{8}T\d{6})_(?<stem>.+)_(?<rerunCount>\d+)$/;

/** Split a session identifier into its three parts. Undefined when the name does not match. */
function parseSessionIdentifier(identifier: string): SessionIdentifierParts | undefined {
  const groups = SESSION_IDENTIFIER_PATTERN.exec(identifier)?.groups;
  const time = groups?.["timestamp"];
  const stem = groups?.["stem"];
  const count = groups?.["rerunCount"];
  if (time === undefined || stem === undefined || count === undefined) {
    return undefined;
  }
  return { timestamp: time, stem, rerunCount: Number(count) };
}

/** Return the file name stem of one paper in a form that a directory name accepts. */
function paperStem(paperFileName: string): string {
  const stem = path.basename(paperFileName, path.extname(paperFileName));
  const value = stem
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return value === "" ? "paper" : value;
}

/**
 * Resolve one session selector to an exact session identifier.
 *
 * A selector is a 1-based session index or an identifier. An identifier passes
 * through unchanged.
 */
function resolveSessionSelector(
  selector: string,
  indexes: ReadonlyMap<string, number>,
): string {
  const value = selector.trim();
  if (!/^\d+$/.test(value)) {
    return value;
  }
  const wanted = Number(value);
  for (const [identifier, index] of indexes) {
    if (index === wanted) {
      return identifier;
    }
  }
  throw new PaperLoopError(
    "INVALID_ARGUMENT",
    `No PaperLoop session has the index ${wanted}. ` +
      `The indexes run from 1 to ${indexes.size}.`,
  );
}

/**
 * Choose the stage that a manual resume continues.
 *
 * A named stage wins. Without a name, the target is the first forward stage that did not
 * finish with an ok status.
 */
function resumeTarget(state: RunState, requested: string): StageId {
  const stages = FORWARD_STAGE_IDS.map((id) => state.stages[id]).filter(
    (record) => record !== undefined,
  );
  if (requested !== "") {
    if (requested === "self_evolve") {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "Stage 8 runs in a backward pass. Run `/paperloop_backward` for the pending plan.",
      );
    }
    const named = FORWARD_STAGE_IDS.find((id) => id === requested);
    if (named === undefined) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        `The stage ${requested} is not a forward stage. The forward stages are ` +
          `${FORWARD_STAGE_IDS.join(", ")}.`,
      );
    }
    return named;
  }
  const stopped = stages.find(
    (record) =>
      record.status !== "ok" && record.status !== "skipped",
  );
  if (stopped === undefined) {
    throw new PaperLoopError(
      "INVALID_ARGUMENT",
      `Every forward stage of ${state.sessionId} has an ok status, so no stage needs a ` +
        "resume. Run `/paperloop_forward` to start a new pass.",
    );
  }
  return stopped.id;
}

/** Name the stage where a session stopped and can continue. */
function resumableStage(record: SessionRecord): string {
  const stopped = record.stages.find(
    (stage) => stage.status !== "ok" && stage.status !== "skipped",
  );
  return stopped === undefined ? "" : stopped.stage;
}

/** Build the human message of one resume. */
function resumeReason(record: StageRecord): string {
  const cause =
    record.interruption === "manual"
      ? "The human interrupted the stage."
      : record.interruption === "network"
        ? "The stage stopped on a network failure."
        : "The stage stopped with an error, or it reached its time limit.";
  const detail = record.error !== "" ? record.error : record.summary;
  return detail === "" ? cause : `${cause} The plugin reported: ${detail}`;
}

/** Read the split of one session from its evaluation directory. */
function splitFromEvaluationDirectory(directory: string): Split {
  const normalized = directory.split(path.sep).join("/");
  for (const split of ["validation", "test"] as const) {
    if (normalized.includes(`/evals/${SPLIT_EVAL_DIRECTORY[split]}/`)) {
      return split;
    }
  }
  return "train";
}

/** Return the result of one feedback item that the plugin rejected before a run. */
function failedFeedback(sessionId: string, error: string): FeedbackSessionResult {
  return {
    sessionId,
    status: "failed",
    feedbackId: "",
    loss: null,
    evaluationDirectory: "",
    evolutionDirectory: "",
    summary: "The feedback pass rejected the session selector.",
    error,
  };
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

/** Return the app-data directory name for documentation and tests. */
export const APP_DATA_NAME = ".dsh-aiaa5032-paperloop";

/**
 * Name the session that a root layout uses.
 *
 * A root layout reads the configuration files only. The plugin creates no
 * directory with this name.
 */
const PLACEHOLDER_SESSION_ID = "_session";

/**
 * Return the reference budgets of the plugin, in seconds.
 *
 * The stage total covers stages 1 to 7, because stage 8 runs in a separate backward pass.
 * No budget stops a subagent. The numbers describe the plan of one pass.
 */
function timeBudgetInfo(
    limits: Readonly<Record<StageId, number>>,
    rsi: RsiConfig,
): TimeBudgetInfo {
    const forwardStages = FORWARD_STAGE_IDS.map((id) => limits[id] ?? 0);
    const stageTotalSeconds = roundSeconds(
        forwardStages.reduce((sum, value) => sum + value, 0),
    );
    const explorationSeconds = roundSeconds(Math.max(0, rsi.explorationBudgetSeconds));
    const forwardSeconds = FORWARD_PASS_SECONDS;
    const factor = SPLIT_DEADLINE_FACTORS;
    return {
        forwardSeconds,
        stageTotalSeconds,
        explorationSeconds,
        validationSeconds: roundSeconds(forwardSeconds * factor.validation),
        testSeconds: roundSeconds(forwardSeconds * factor.test),
    };
}

/** Round one duration in seconds to one decimal place. */
function roundSeconds(seconds: number): number {
    return Math.round(seconds * 10) / 10;
}

/** The time limit of one detailed help page, in seconds. */
const HELP_WRITER_TIMEOUT_SECONDS = 180;
