// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** High-level PaperLoop forward and backward operations. */

import { promises as fs } from "node:fs";
import path from "node:path";

import {
  DEFAULT_PAPERLOOP_CONFIG,
  DEFAULT_RSI_CONFIG,
  DEFAULT_STAGE_TIME_LIMITS,
  FORWARD_STAGE_IDS,
  STAGE_BY_ID,
  STAGE_IDS,
  STATE_SCHEMA_VERSION,
  SUBAGENT_NAMES,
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
import { PaperLoopError, errorMessage, isRecord } from "./errors.js";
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
  normalizeAppDataRoot,
  resetAppData,
  seedFileCount,
} from "./seed.js";
import { renderAppReadme, renderSubagentConfigMarkdown } from "./prompts.js";
import { PaperLoopRunner, createRunState, readRunState, saveRunState } from "./runner.js";
import { inspectArtifacts, runAudit } from "./audit.js";
import { STAGE_TIME_LIMIT_SETTINGS } from "./timeLimits.js";
import type {
  AuditResult,
  BackwardOptions,
  BackwardResult,
  BackwardSessionResult,
  ConfigResult,
  ForwardOptions,
  ForwardResult,
  ForwardSessionResult,
  PendingEvolution,
  RunState,
  SettingsInfo,
  SessionRecord,
  StageId,
  StageRecord,
  StatusResult,
  SubagentName,
} from "./types.js";

interface StoredInput {
  readonly schemaVersion: number;
  readonly sessionId: string;
  readonly paper: string;
  readonly paperFileName: string;
  readonly topic: string;
  readonly repo: string;
  readonly workspace: string;
  readonly language: string;
  readonly createdAt: string;
}

export class PaperLoopService {
  private readonly ctx: PluginContext;
  private readonly readConfiguredRoot: () => string;
  private readonly readTimeLimits: () => Partial<Record<StageId, number>>;

  constructor(
    ctx: PluginContext,
    readConfiguredRoot: () => string = () => "",
    readTimeLimits: () => Partial<Record<StageId, number>> = () => ({}),
  ) {
    this.ctx = ctx;
    this.readConfiguredRoot = readConfiguredRoot;
    this.readTimeLimits = readTimeLimits;
  }

  /** Run stages 1 to 6 for each paper PDF. */
  async forward(
    agent: Agent,
    options: ForwardOptions,
    signal: AbortSignal,
  ): Promise<ForwardResult> {
    const base = await this.requireBaseDirectory(agent);
    const appData = await this.resolveAppDataPath(base, options.appData);
    const papers = options.papers.map((paper) => paper.trim()).filter((paper) => paper !== "");
    if (papers.length === 0) {
      return {
        asked: true,
        appData: toPromptPath(appData),
        sessions: [],
        message:
          "PaperLoop forward needs one or more paper PDF files. " +
          "Run `/paperloop forward <paper.pdf> [...]` with the file paths. " +
          "Send no paper file to exit without a change.",
      };
    }
    await ensureAppDataSeed(appData);
    const layoutRoot = await this.baseLayout(appData, base);
    await this.ensureDirectories(layoutRoot);
    const rsi = (await loadRsiConfig(layoutRoot)).value;
    const paperloop = (await loadPaperLoopConfig(layoutRoot)).value;

    const sessions: ForwardSessionResult[] = [];
    for (const paperInput of papers) {
      sessions.push(
        await this.forwardOne(agent, base, appData, layoutRoot, paperInput, options, signal, rsi),
      );
    }
    const completed = sessions.filter((session) => session.status === "ok").length;
    return {
      asked: false,
      appData: toPromptPath(appData),
      sessions,
      message:
        `The forward pass finished ${completed} of ${sessions.length} session(s). ` +
        "Each pending evaluation and evolution plan is recorded in the app data.",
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
    const selected = options.all
      ? pending
      : this.selectPending(pending, options.sessionIds);
    if (selected.length === 0) {
      return {
        asked: true,
        appData: toPromptPath(appData),
        pending,
        sessions: [],
        message:
          "PaperLoop backward needs one or more pending session identifiers. " +
          `Available identifiers: ${pending.map((item) => item.sessionId).join(", ")}. ` +
          "Send no identifier to exit without a change.",
      };
    }

    const sessions: BackwardSessionResult[] = [];
    for (const item of selected) {
      sessions.push(await this.backwardOne(agent, base, appData, item, signal));
    }
    const applied = sessions.filter((session) => session.status === "ok").length;
    return {
      asked: false,
      appData: toPromptPath(appData),
      pending,
      sessions,
      message: `The backward pass applied ${applied} of ${sessions.length} evolution plan(s).`,
    };
  }

  /** Report the pending evolutions and the latest session. */
  async status(agent: Agent, appDataInput: string): Promise<StatusResult> {
    const base = await this.requireBaseDirectory(agent);
    const appData = await this.resolveAppDataPath(base, appDataInput);
    const pending = await this.listPendingEvolutions(appData);
    const lastSession = await this.lastSession(appData);
    const message =
      lastSession === undefined
        ? "No PaperLoop session exists yet. Run `/paperloop forward` with a paper PDF."
        : `The last session is ${lastSession.sessionId} with status ${lastSession.status}. ` +
          `${pending.length} evolution plan(s) wait for a backward pass.`;
    return {
      appData: toPromptPath(appData),
      workspace: toPromptPath(base),
      pendingEvolutions: pending,
      lastSession,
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

  /** Return the app-data roots and the stage time limits for the settings page. */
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
      exists && (await pathExists(path.join(effectiveRoot, "sessions")));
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

  private async forwardOne(
    agent: Agent,
    base: string,
    appData: string,
    layoutRoot: PaperLoopLayout,
    paperInput: string,
    options: ForwardOptions,
    signal: AbortSignal,
    rsi: Awaited<ReturnType<typeof loadRsiConfig>>["value"],
  ): Promise<ForwardSessionResult> {
    const paperloop = (await loadPaperLoopConfig(layoutRoot)).value;
    let source: string;
    try {
      source = await this.requirePaper(paperInput, base);
    } catch (error) {
      return failedForward(paperInput, appData, errorMessage(error));
    }
    const paperFileName = path.basename(source);
    const topic = path.basename(source, path.extname(source));
    const subWorkspace = await uniquePath(path.join(base, topic));
    const sessionId = await this.uniqueSessionId(appData, topic);
    const layout = buildLayout(
      appData,
      subWorkspace,
      layoutRoot.configsReadOnlyVersion,
      sessionId,
    );
    await this.ensureDirectories(layout);

    const target = path.join(layout.originalPaper, paperFileName);
    if (!samePath(source, target)) {
      await fs.copyFile(source, target);
    }
    const repo = await this.resolveRepository(options.repo ?? "", base);
    const language = options.language ?? paperloop.language;
    const stored: StoredInput = {
      schemaVersion: STATE_SCHEMA_VERSION,
      sessionId,
      paper: target,
      paperFileName,
      topic,
      repo,
      workspace: subWorkspace,
      language,
      createdAt: new Date().toISOString(),
    };
    await writeJsonFile(layout.inputFile, stored);

    const state = await createRunState(
      layout,
      target,
      repo,
      language,
      topic,
      paperFileName,
    );
    await saveRunState(layout, state);
    await this.writeSessionRecord(layout, state, "The forward pass started.");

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
      });
      const stages = FORWARD_STAGE_IDS.map((id) => STAGE_BY_ID[id]);
      const result = await runner.run(stages);
      state.status = result.status;
      await saveRunState(layout, state);
      const audit = await this.tryAudit(layout, rsi, paperloop, state);
      await this.writeSessionRecord(
        layout,
        state,
        audit === undefined ? result.summary : `${result.summary} ${audit.message}`,
      );
      if (state.status === "ok") {
        await this.publishEvolution(layout, state, topic);
      }
      return {
        paper: toPromptPath(target),
        sessionId,
        workspace: toPromptPath(subWorkspace),
        status: state.status,
        evaluationDirectory: toPromptPath(layout.evaluationDirectory),
        evolutionDirectory: toPromptPath(layout.evolutionDirectory),
        stages: STAGE_IDS.map((id) => state.stages[id]),
        summary: result.summary,
        error: "",
      };
    } catch (error) {
      state.status = "failed";
      state.notes.push(errorMessage(error));
      await saveRunState(layout, state);
      await this.writeSessionRecord(layout, state, errorMessage(error));
      return {
        paper: toPromptPath(target),
        sessionId,
        workspace: toPromptPath(subWorkspace),
        status: "failed",
        evaluationDirectory: toPromptPath(layout.evaluationDirectory),
        evolutionDirectory: toPromptPath(layout.evolutionDirectory),
        stages: STAGE_IDS.map((id) => state.stages[id]),
        summary: "The forward pass stopped with an error.",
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
      state.status = "running";
      state.stages["self_evolve"] = emptyRecord("self_evolve");
      await saveRunState(layout, state);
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
      });
      const result = await runner.run([STAGE_BY_ID["self_evolve"]]);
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
      const configVersion = Math.max(0, await latestVersion(layout.configsReadWrite));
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

  private async publishEvolution(
    layout: PaperLoopLayout,
    state: RunState,
    topic: string,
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

  private async listPendingEvolutions(appData: string): Promise<PendingEvolution[]> {
    const directory = path.join(appData, "evolutions", "pending");
    const entries = await listDirectories(directory);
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
      pending.push({
        sessionId:
          stringValue(session?.["sessionId"]) ||
          stringValue(plan?.["sessionId"]) ||
          entry,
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

  private selectPending(
    pending: readonly PendingEvolution[],
    sessionIds: readonly string[],
  ): PendingEvolution[] {
    const wanted = sessionIds.map((id) => id.trim()).filter((id) => id !== "");
    return pending.filter((item) =>
      wanted.some(
        (id) =>
          id === item.sessionId ||
          id === path.basename(item.directory) ||
          item.sessionId.startsWith(id),
      ),
    );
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

  private async uniqueSessionId(appData: string, topic: string): Promise<string> {
    const base = `_${timestamp()}_${slug(topic)}`;
    let candidate = base;
    let index = 2;
    while (
      (await pathExists(path.join(appData, "sessions", candidate))) ||
      (await pathExists(path.join(appData, "evals", "pending", candidate)))
    ) {
      candidate = `${base}-${index}`;
      index += 1;
    }
    return candidate;
  }

  private async baseLayout(appData: string, base: string): Promise<PaperLoopLayout> {
    const readOnlyVersion = Math.max(
      0,
      await latestVersion(path.join(appData, "configs_ro")),
    );
    return buildLayout(appData, base, readOnlyVersion, "_session");
  }

  private async ensureDirectories(layout: PaperLoopLayout): Promise<void> {
    const directories = [
      layout.appData,
      layout.workspace,
      layout.configsReadOnlyRoot,
      layout.configsReadWrite,
      layout.evals,
      layout.evalsPending,
      layout.evalsApplied,
      layout.evolutions,
      layout.evolutionsPending,
      layout.evolutionsApplied,
      layout.sessions,
      layout.sessionDirectory,
      layout.history,
      layout.originalPaper,
      layout.originalCode,
      layout.originalSource,
      layout.reproductionCode,
      layout.reproductionSource,
      layout.reproductionOutput,
      layout.reproductionReport,
      layout.reproductionMedia,
      layout.innovationCode,
      layout.innovationSource,
      layout.innovationOutput,
      layout.innovationReport,
      layout.innovationMedia,
      layout.evaluationDirectory,
      layout.evolutionDirectory,
    ];
    for (const directory of directories) {
      await ensureDir(directory);
    }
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
        ),
      );
    }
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

function emptyRecord(id: StageId): StageRecord {
  return {
    id,
    status: "pending",
    attempts: 0,
    startedAt: "",
    finishedAt: "",
    summary: "",
    error: "",
    artifacts: [],
  };
}

function failedForward(paper: string, appData: string, error: string): ForwardSessionResult {
  return {
    paper,
    sessionId: "",
    workspace: appData,
    status: "failed",
    evaluationDirectory: "",
    evolutionDirectory: "",
    stages: [],
    summary: "The plugin rejected the paper before the pass.",
    error,
  };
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

async function uniquePath(candidate: string): Promise<string> {
  let current = candidate;
  let index = 2;
  while (await pathExists(current)) {
    current = `${candidate}-${index}`;
    index += 1;
  }
  return current;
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

function timestamp(): string {
  return new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
}

function slug(text: string): string {
  const value = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return value === "" ? "paper" : value;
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
