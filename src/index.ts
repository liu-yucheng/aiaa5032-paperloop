// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * DeepSeek Harness entry point for the AIAA5032 PaperLoop plugin.
 *
 * The plugin adds nine tools, a short system-prompt section, and the
 * `/paperloop` command family with nine commands. Cordis needs every host service that the
 * plugin reads to appear in `inject`.
 */

import path from "node:path";

import z from "@deepseek-ai/schemastery";

import {
  BACKWARD_COMMAND_NAME,
  CLEAR_APPDATA_COMMAND_NAME,
  COMMAND_NAME,
  EXPORT_APPDATA_COMMAND_NAME,
  FEEDBACK_COMMAND_NAME,
  HELP_COMMAND_NAME,
  IMPORT_APPDATA_COMMAND_NAME,
  RESUME_COMMAND_NAME,
  CORE_PROMPT,
  PLUGIN_NAME,
  PLUGIN_VERSION,
  SPLIT_COMMAND,
  SPLIT_COMMAND_SPEC,
  SPLIT_IDS,
} from "./constants.js";
import type {
  AgentSession,
  AttachmentReference,
  AttachmentsService,
  CommandInvocation,
  CommandResult,
  ContentBlock,
  PluginContext,
  SessionTitleService,
} from "./dsh.js";
import type { AppDataInventory, FeedbackItem, ForwardOptions, Split } from "./types.js";
import type { AppDataExportResult, AppDataImportResult } from "./appDataArchive.js";
import { PaperLoopError, isRecord } from "./errors.js";
import {
  extractLanguageSpecification,
  parseSplitArguments,
  extractTopicsArgument,
  splitCommandArguments,
  splitFlags,
} from "./arguments.js";
import {
  CLEAR_APPDATA_COMMAND_USAGE,
  EXPORT_APPDATA_COMMAND_USAGE,
  HELP_COMMAND_USAGE,
  IMPORT_APPDATA_COMMAND_USAGE,
  HELP_TOPIC_IDS,
  answerHelpQuestion,
  normalizeHelpTopics,
  renderHelpIndex,
  renderHelpTopicFallback,
} from "./help.js";
import { PaperLoopService } from "./service.js";
import { registerSettingsBridge } from "./settingsBridge.js";
import { readSpeedProfileInput, readStageTimeLimitOverrides } from "./timeLimits.js";
import { readRollbackStreakOverride } from "./rollbackPolicy.js";
import { registerTools } from "./tools.js";

/** The Cordis plugin name. */
export const name = PLUGIN_NAME;

/**
 * Plugin configuration.
 *
 * An empty `appDataRoot` selects `~/.dsh-aiaa5032-paperloop`. Each stage
 * time-limit field is a float in seconds. A value of 0 selects the default
 * from `configs_ro/v<N>/rsi.json`. `validationRollbackStreak` is a whole
 * number of consecutive worse validation passes. A value of 0 selects the
 * default from `configs_ro/v<N>/paperloop.json`. `latencyMilliseconds` and
 * `tokensPerSecond` describe the machine of this session: the plugin scales
 * each soft time limit by the ratio of these values to the anchor of 15
 * milliseconds and 200 tokens per second. A value of 0 selects the anchor.
 * Set `evaluatorOneShotEnabled` to true to accept scoped prompt refinements in a one-shot pass.
 * This opt-in policy preserves the native loss schedule and the read-only constitution.
 * The settings page and the host settings service own every volatile field.
 */
export const Config = z.object({
  appDataRoot: z.string().default("").volatile(),
  stageRuntimeSetupSeconds: z.number().default(0).volatile(),
  stageReproductionCodeSeconds: z.number().default(0).volatile(),
  stageReproductionReportSeconds: z.number().default(0).volatile(),
  stageExplorationCodeSeconds: z.number().default(0).volatile(),
  stageInnovationCodeSeconds: z.number().default(0).volatile(),
  stageInnovationReportSeconds: z.number().default(0).volatile(),
  stageSelfEvaluationSeconds: z.number().default(0).volatile(),
  stageSelfEvolutionSeconds: z.number().default(0).volatile(),
  validationRollbackStreak: z.number().default(0).volatile(),
  latencyMilliseconds: z.number().default(0).volatile(),
  tokensPerSecond: z.number().default(0).volatile(),
  evaluatorOneShotEnabled: z.boolean().default(false),
});

/** Host services that the plugin reads. Cordis requires them in `inject`. */
export const inject = [
  "tools",
  "systemPrompt",
  "subagents",
  "workingDirectory",
  "commands",
];

/** Register the PaperLoop tools, commands, and the optional prompt. */
export function apply(ctx: PluginContext, config?: unknown): void {
  const service = new PaperLoopService(
    ctx,
    () => readAppDataRoot(config),
    () => readStageTimeLimitOverrides(config),
    () => readRollbackStreakOverride(config),
    () => readSpeedProfileInput(config),
    () => readEvaluatorOneShotEnabled(config),
  );

  ctx.effect(() => {
    const disposers = registerTools(ctx, service);
    return () => {
      for (const dispose of disposers) {
        dispose();
      }
    };
  }, "paperloop-tools");

  if (ctx.systemPrompt !== undefined) {
    const systemPrompt = ctx.systemPrompt;
    ctx.effect(
      () =>
        systemPrompt.section({
          name: "paperloop",
          order: 60,
          text: CORE_PROMPT,
        }),
      "paperloop-system-prompt",
    );
  }

  if (ctx.commands !== undefined) {
    const commands = ctx.commands;
    ctx.effect(() => {
      const disposers = [
        commands.register({
          name: COMMAND_NAME,
          description:
            "Run a PaperLoop pass. Usage: /paperloop forward|validate|test <paper.pdf ...>, " +
            "/paperloop feedback --session=<id> --feedback=<text>, " +
            "/paperloop backward [session ...], or /paperloop resume [session].",
          input: {
            hint:
              "forward|validate|test <pdf ...> | feedback ... | backward [session ...] | " +
              "resume [session]",
            attachments: true,
          },
          handler: (invocation: CommandInvocation) =>
            handleMainCommand(service, ctx, invocation),
        }),
        ...SPLIT_IDS.map((split) =>
          commands.register({
            name: SPLIT_COMMAND_SPEC[split].name,
            description: SPLIT_COMMAND_SPEC[split].description,
            input: { hint: "<paper.pdf ...>", attachments: true },
            handler: (invocation: CommandInvocation) =>
              handleSplit(service, ctx, split, invocation.rawInput, invocation),
          }),
        ),
        commands.register({
          name: "paperloop_train",
          description: "Train on each paper and apply its measured changes before the next paper.",
          input: {hint:"<paper.pdf ...>",attachments:true},
          handler: (invocation: CommandInvocation) => handleTrain(service,ctx,invocation.rawInput,invocation),
        }),
        commands.register({
          name: FEEDBACK_COMMAND_NAME,
          description:
            "Inject human feedback into pending sessions. The pass appends each feedback to " +
            "evals/pending/<session>/feedback.json, re-runs the evaluator, and rewrites " +
            "evolutions/pending/<session>/plan.json. It changes no parameter.",
          input: { hint: "--session=<id> --feedback=<text> [...]" },
          handler: (invocation: CommandInvocation) =>
            handleFeedback(service, ctx, invocation.rawInput, invocation),
        }),
        commands.register({
          name: BACKWARD_COMMAND_NAME,
          description:
            "Run the training backward pass: apply pending evolution plans with stage 7. " +
            "Run it without arguments to list the pending sessions.",
          input: { hint: "[session ... | --all]" },
          handler: (invocation: CommandInvocation) =>
            handleBackward(service, ctx, invocation.rawInput, invocation),
        }),
        commands.register({
          name: RESUME_COMMAND_NAME,
          description:
            "Continue one stopped session from the stage where it stopped. A manual interrupt " +
            "and a network failure record no human intervention. The pass keeps every stage " +
            "that already has an ok status.",
          input: { hint: "[<index|session_id>] [--stage <stage_id>]" },
          handler: (invocation: CommandInvocation) =>
            handleResume(service, ctx, invocation.rawInput, invocation),
        }),
        commands.register({
          name: HELP_COMMAND_NAME,
          description:
            "Print the PaperLoop command list with the live app-data state. Add --topics to " +
            "ask a subagent for a detailed page on those topics.",
          input: { hint: "[--topics <topic>[,<topic>...]]" },
          handler: (invocation: CommandInvocation) =>
            handleHelp(service, ctx, invocation.rawInput, invocation),
        }),
        commands.register({
          name: CLEAR_APPDATA_COMMAND_NAME,
          description:
            "Delete the PaperLoop app data and copy the packaged seed back into it. No option " +
            "prints what a reset would delete. Add --yes to run the reset.",
          input: { hint: "[--yes]" },
          handler: (invocation: CommandInvocation) =>
            handleClearAppData(service, ctx, invocation.rawInput, invocation),
        }),
        commands.register({
          name: IMPORT_APPDATA_COMMAND_NAME,
          description:
            "Check one app-data ZIP file or directory, and then apply it to the PaperLoop " +
            "app-data directory. An invalid or incompatible source changes no file.",
          input: { hint: "<app-data.zip|app-data-directory>" },
          handler: (invocation: CommandInvocation) =>
            handleImportAppData(service, ctx, invocation.rawInput, invocation),
        }),
        commands.register({
          name: EXPORT_APPDATA_COMMAND_NAME,
          description:
            "Package the PaperLoop app-data directory into one ZIP file in the current " +
            "workspace, named <timestamp>_paperloop-app-data.zip.",
          input: { hint: "" },
          handler: (invocation: CommandInvocation) =>
            handleExportAppData(service, ctx, invocation.rawInput, invocation),
        }),
      ];
      return () => {
        for (const dispose of disposers) {
          dispose();
        }
      };
    }, "paperloop-command");
  }

  registerSettingsBridge(ctx, service);

  ctx.logger?.info(`PaperLoop plugin ${PLUGIN_VERSION} is ready.`);
}

/**
 * Run one `/paperloop` input.
 *
 * The first argument selects the action. A reference marker in front of a path is not part of
 * the path, so the function splits the arguments with
 * {@link splitCommandArguments}.
 */
async function handleMainCommand(
  service: PaperLoopService,
  ctx: PluginContext,
  invocation: CommandInvocation,
): Promise<CommandResult> {
  const tokens = splitCommandArguments(invocation.rawInput);
  const action = tokens[0] ?? "";
  const rest = tokens.slice(1);
  if (action === "train") return handleTrain(service, ctx, rest.join(" "), invocation);
  const split = MAIN_ACTION[action];
  if (split !== undefined) {
    return handleSplit(service, ctx, split, rest.join(" "), invocation);
  }
  if (action === "backward" || action === "b") {
    return handleBackward(service, ctx, rest.join(" "), invocation);
  }
  if (action === "resume" || action === "r") {
    return handleResume(service, ctx, rest.join(" "), invocation);
  }
  if (action === "feedback" || action === "fb") {
    return handleFeedback(service, ctx, rest.join(" "), invocation);
  }
  if (action === "help" || action === "h" || action === "?") {
    return handleHelp(service, ctx, rest.join(" "), invocation);
  }
  if (action === "clear" || action === "clear_appdata" || action === "reset") {
    return handleClearAppData(service, ctx, rest.join(" "), invocation);
  }
  if (action === "import" || action === "import_appdata") {
    return handleImportAppData(service, ctx, rest.join(" "), invocation);
  }
  if (action === "export" || action === "export_appdata") {
    return handleExportAppData(service, ctx, rest.join(" "), invocation);
  }
  return {
    kind: "error",
    text:
      `Unknown action: ${action}. Use "/paperloop forward <paper.pdf ...>", ` +
      `"/paperloop validate <paper.pdf ...>", "/paperloop test <paper.pdf ...>", ` +
      `"/paperloop feedback --session=<id> --feedback=<text>", ` +
      `"/paperloop backward [session ...]", "/paperloop resume [session] [--stage <id>]", ` +
      `"/paperloop help [<question>]", "/paperloop clear [--yes]", ` +
      `"/paperloop import <app-data.zip|app-data-directory>", or "/paperloop export".`,
  };
}

/** Execute a forward and its own backward for each paper, in the order supplied by the caller. */
async function handleTrain(service: PaperLoopService, ctx: PluginContext, raw: string,
  invocation: CommandInvocation): Promise<CommandResult> {
  try {
    const parsed = parseSplitArguments(splitCommandArguments(raw));
    const attached = attachedHostPaths(ctx, invocation).map((paper) => ({paper}));
    const items = [...parsed.items, ...attached];
    if (parsed.problems.length) {
      return {kind:"error", text:parsed.problems.join(String.fromCharCode(10))};
    }
    const language = parsed.language;
    if (!items.length) return {kind:"success", text:"/paperloop_train <paper.pdf ...>"};
    const messages: string[] = [];
    for (const item of items) {
      if (invocation.signal.aborted) {
        return {kind:"error", text:[...messages, "Training cancelled."].join("\n")};
      }
      const papers = [item.paper];
      const pass = await service.forward(
        invocation.agent,{papers,items:[item],language}, invocation.signal);
      messages.push(pass.message);
      const completed = pass.sessions.filter(s => s.status === "ok").map(s => s.sessionId);
      if (!completed.length) {
        const failures = pass.sessions.map(s => s.error || s.summary);
        return {kind:"error", text:[...messages, ...failures].join("\n")};
      }
      const backward = await service.backward(
        invocation.agent, {sessionIds:completed, appData:pass.appData}, invocation.signal);
      messages.push(backward.message);
      if (!backward.sessions.length || backward.sessions.some(s => s.status !== "ok")) {
        const failures = backward.sessions.map(s => s.error || s.summary);
        return {kind:"error", text:[...messages, ...failures].join("\n")};
      }
    }
    return await titled(ctx,invocation,"/paperloop_train",raw,{kind:"success",text:messages.join("\n")});
  } catch (error) { return {kind:"error",text:errorMessage(error)}; }
}

/** The main-command action of each split. An empty action selects the training split. */
const MAIN_ACTION: Readonly<Record<string, Split>> = {
  "": "train",
  f: "train",
  forward: "train",
  validate: "validation",
  validation: "validation",
  v: "validation",
  test: "test",
  t: "test",
};

/**
 * Run one split command.
 *
 * The paper list is the command text plus the resolved composer attachments. A file attachment
 * that the attachment store cannot map to a host path is an error, because a silent drop would
 * start a pass without the paper.
 */
async function handleSplit(
  service: PaperLoopService,
  ctx: PluginContext,
  split: Split,
  rawInput: string,
  invocation: CommandInvocation,
): Promise<CommandResult> {
  try {
    const parsed = parseSplitArguments(splitCommandArguments(rawInput));
    if (parsed.problems.length > 0) {
      return { kind: "error", text: parsed.problems.join(String.fromCharCode(10)) };
    }
    const attached = attachedHostPaths(ctx, invocation).map((paper) => ({ paper }));
    const items = [...parsed.items, ...attached];
    if (items.length === 0) {
      return { kind: "success", text: splitUsage(split) };
    }
    const papers = items.map((item) => item.paper);
    const options: ForwardOptions = parsed.language === undefined
      ? { papers, items }
      : { papers, items, language: parsed.language };
    const startedAt = Date.now();
    const result =
      split === "train"
        ? await service.forward(invocation.agent, options, invocation.signal)
        : split === "validation"
          ? await service.validate(invocation.agent, options, invocation.signal)
          : await service.test(invocation.agent, options, invocation.signal);
    const lines: string[] = [result.message];
    lines.push(elapsedLine(startedAt));
    if (result.loss !== null) {
      lines.push(`Loss: ${result.loss.toFixed(4)}`);
    }
    for (const session of result.sessions) {
      lines.push(
        `${session.sessionId}: ${session.status}. Workspace: ${session.workspace}`,
      );
      if (session.error !== "") {
        lines.push(`Error: ${session.error}`);
      }
    }
    lines.push(`App data: ${result.appData}`);
    return await titled(ctx, invocation, SPLIT_COMMAND[split], rawInput, {
      kind: "success",
      text: lines.join("\n"),
    });
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

async function handleBackward(
  service: PaperLoopService,
  ctx: PluginContext,
  rawInput: string,
  invocation: CommandInvocation,
): Promise<CommandResult> {
  const refused = refuseAttachments(invocation, BACKWARD_COMMAND_NAME);
  if (refused !== undefined) {
    return { kind: "error", text: refused };
  }
  const tokens = splitCommandArguments(rawInput);
  const all = tokens.includes("--all");
  const sessionIds = tokens.filter((token) => !token.startsWith("--"));
  try {
    const startedAt = Date.now();
    const result = await service.backward(
      invocation.agent,
      { sessionIds, all },
      invocation.signal,
    );
    const lines: string[] = [result.message];
    lines.push(elapsedLine(startedAt));
    if (result.asked && result.pending.length > 0) {
      lines.push("Pending evolution plans:");
      for (const item of result.pending) {
        lines.push(`- ${item.index}: ${item.sessionId}: ${item.topic}`);
      }
      lines.push(
        `Run "/paperloop_backward <index|session_id> ..." or "/paperloop_backward --all" ` +
          "to apply one.",
      );
    }
    for (const session of result.sessions) {
      lines.push(
        `${session.sessionId}: ${session.status}. Configuration v${session.configVersion}.`,
      );
      if (session.error !== "") {
        lines.push(`Error: ${session.error}`);
      }
    }
    return await titled(ctx, invocation, BACKWARD_COMMAND_NAME, rawInput, {
      kind: "success",
      text: lines.join("\n"),
    });
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

/**
 * Run one manual resume.
 *
 * The arguments are an optional session selector and an optional `--stage` value. The command
 * reports the stage that it continued and the status of the pass.
 */
async function handleResume(
  service: PaperLoopService,
  ctx: PluginContext,
  rawInput: string,
  invocation: CommandInvocation,
): Promise<CommandResult> {
  const refused = refuseAttachments(invocation, RESUME_COMMAND_NAME);
  if (refused !== undefined) {
    return { kind: "error", text: refused };
  }
  const tokens = splitCommandArguments(rawInput);
  let stage = "";
  const plain: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (token === "--stage") {
      stage = tokens[index + 1] ?? "";
      index += 1;
      continue;
    }
    if (token.startsWith("--stage=")) {
      stage = token.slice("--stage=".length);
      continue;
    }
    plain.push(token);
  }
  const sessionId = plain.join(" ").trim();
  try {
    const startedAt = Date.now();
    const result = await service.resume(
      invocation.agent,
      { sessionId, stage },
      invocation.signal,
    );
    const lines: string[] = [result.message];
    lines.push(elapsedLine(startedAt));
    for (const session of result.sessions) {
      lines.push(
        `${session.sessionId}: ${session.status} at ${result.stage || "(no stage)"}.`,
      );
      if (session.error !== "") {
        lines.push(`Error: ${session.error}`);
      }
    }
    lines.push(`App data: ${result.appData}`);
    return await titled(ctx, invocation, RESUME_COMMAND_NAME, rawInput, {
      kind: "success",
      text: lines.join("\n"),
    });
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

async function handleFeedback(
  service: PaperLoopService,
  ctx: PluginContext,
  rawInput: string,
  invocation: CommandInvocation,
): Promise<CommandResult> {
  const refused = refuseAttachments(invocation, FEEDBACK_COMMAND_NAME);
  if (refused !== undefined) {
    return { kind: "error", text: refused };
  }
  try {
    const items = parseFeedbackPairs(splitCommandArguments(rawInput));
    const startedAt = Date.now();
    const result = await service.feedback(invocation.agent, { items }, invocation.signal);
    const lines: string[] = [result.message];
    lines.push(elapsedLine(startedAt));
    if (result.asked) {
      lines.push(
        "Usage: /paperloop_feedback --session=<index|session_id> --feedback=<text> " +
          "[--session=<index|session_id> --feedback=<text> ...].",
      );
    }
    for (const session of result.sessions) {
      lines.push(
        `${session.sessionId}: ${session.status}. Feedback ${session.feedbackId || "(none)"}. ` +
          `Loss ${session.loss === null ? "none" : session.loss.toFixed(4)}.`,
      );
      if (session.error !== "") {
        lines.push(`Error: ${session.error}`);
      }
    }
    lines.push(`App data: ${result.appData}`);
    return await titled(ctx, invocation, FEEDBACK_COMMAND_NAME, rawInput, {
      kind: "success",
      text: lines.join("\n"),
    });
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

/**
 * Pair each `--session=<id>` option with the `--feedback=<text>` that follows.
 *
 * A feedback text without a session is an error, because the plugin must know
 * which pending gradient the feedback edits.
 */
function parseFeedbackPairs(tokens: readonly string[]): FeedbackItem[] {
  const items: FeedbackItem[] = [];
  let sessionId = "";
  for (const token of tokens) {
    if (token.startsWith("--session=")) {
      sessionId = token.slice("--session=".length).trim();
      if (sessionId === "") {
        throw new PaperLoopError("INVALID_ARGUMENT", "A --session option needs an identifier.");
      }
      items.push({ sessionId, feedback: "" });
      continue;
    }
    if (token.startsWith("--feedback=")) {
      const feedback = token.slice("--feedback=".length).trim();
      if (feedback === "") {
        throw new PaperLoopError("INVALID_ARGUMENT", "A --feedback option needs a text.");
      }
      if (sessionId === "") {
        throw new PaperLoopError(
          "INVALID_ARGUMENT",
          "A --feedback option needs a --session option before it.",
        );
      }
      const index = items.length - 1;
      items[index] = { sessionId, feedback };
      continue;
    }
    throw new PaperLoopError(
      "INVALID_ARGUMENT",
      `Unknown feedback option: ${token}. Use --session=<id> and --feedback=<text>.`,
    );
  }
  const empty = items.find((item) => item.feedback === "");
  if (empty !== undefined) {
    throw new PaperLoopError(
      "INVALID_ARGUMENT",
      `The session ${empty.sessionId} has no --feedback option.`,
    );
  }
  return items;
}

/**
 * Format the measured wall time of one command as one metric line.
 *
 * The value is the duration of the service call that the command waits for. A human compares two
 * runs with it, and the PaperLoop command card shows it.
 */
function elapsedLine(startedAt: number): string {
  const seconds = (Date.now() - startedAt) / 1000;
  return `Elapsed: ${seconds.toFixed(1)}s`;
}


/**
 * Give the session a title after the first PaperLoop command of that session.
 *
 * The host derives a session title from a human prompt only. A session that holds command results
 * only never receives a human prompt, so the host leaves it untitled and the session list shows no
 * name. The command therefore names the session. An existing title is never replaced, and a
 * failure to write the title never fails the command.
 */
async function titled(
  ctx: PluginContext,
  invocation: CommandInvocation | undefined,
  commandName: string,
  rawInput: string,
  result: CommandResult,
): Promise<CommandResult> {
  if (result.kind !== "success" || invocation === undefined) {
    return result;
  }
  const lines: string[] = [];
  const notice = await announceRun(ctx, invocation, commandName, result);
  if (notice !== undefined) {
    lines.push(notice);
  }
  const title = titleSession(ctx, invocation.agent.session, commandName, rawInput);
  if (title !== undefined) {
    lines.push(title);
  }
  if (lines.length === 0) {
    return result;
  }
  return {
    kind: "success" as const,
    text: [result.text ?? "", ...lines].join("\n").trim(),
  };
}

/** Length ceiling of one command notice on the session surface. */
const NOTICE_LENGTH = 120;

/**
 * Write one short notice about a finished command on the session surface.
 *
 * The command lifecycle events are log-only, so a client without a live session stream renders
 * the result card only after the next window pull. One surface message makes the run visible at
 * once. The notice is one line of at most 120 characters, because the model reads it.
 *
 * @param ctx - the plugin context, for the failure warning.
 * @param invocation - the command invocation that names the session.
 * @param commandName - the name of the command without the leading slash.
 * @param result - the command result whose first line becomes the notice.
 * @returns undefined on success, or one diagnostic line for the result text on failure.
 */
async function announceRun(
  ctx: PluginContext,
  invocation: CommandInvocation,
  commandName: string,
  result: CommandResult,
): Promise<string | undefined> {
  const session = invocation.agent.session;
  if (session === undefined || typeof session.append !== "function") {
    return undefined;
  }
  if (!hasSurfaceHead(session)) {
    return undefined;
  }
  const text = result.text ?? "";
  if (text.trim().length === 0) {
    return undefined;
  }
  try {
    session.append(
      "user/message",
      {
        id: `paperloop-notice-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        role: "user",
        content: [{ type: "text", text: noticeText(commandName, text) }],
        source: { kind: "paperloop-command", form: "notice" },
      },
      { surfaceOp: "append" },
    );
    return undefined;
  } catch (error) {
    const message = errorMessage(error);
    ctx.logger?.warn(`PaperLoop: the surface notice was not written: ${message}`);
    return `Surface notice: not written (${message})`;
  }
}

/**
 * Report whether the session already carries the protected system head of its surface.
 *
 * The session format requires the first surface event of a session to be the protected
 * `system/message` head that the host writes when the first turn starts. A surface event that
 * arrives before that head makes the stored log unreadable, so a notice waits for the head.
 *
 * @param session - the session of the running command.
 * @returns true when the log already holds a system message.
 */
function hasSurfaceHead(session: AgentSession): boolean {
  if (typeof session.snapshotEvents !== "function") {
    return false;
  }
  try {
    return session.snapshotEvents().some((event) => event.type === "system/message");
  } catch {
    return false;
  }
}


/**
 * Build the one-line notice of one command run.
 *
 * @param commandName - the name of the command without the leading slash.
 * @param text - the command result text; only its first non-empty line is used.
 * @returns the notice, shortened to {@link NOTICE_LENGTH} characters.
 */
function noticeText(commandName: string, text: string): string {
  const first = text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0) ?? "";
  const head = `PaperLoop /${commandName}: `;
  const room = Math.max(0, NOTICE_LENGTH - head.length);
  return first.length <= room ? `${head}${first}` : `${head}${first.slice(0, Math.max(0, room - 1))}…`;
}

/**
 * Name the session of one command run, so the session list shows it.
 *
 * The function prefers the title service, because it normalizes the text and pins the title.
 * A profile can omit the service, so the function also appends the log-only `session/title`
 * event directly. It returns one diagnostic line when no title was written.
 *
 * @param ctx - the plugin context that owns the title service.
 * @param session - the session of the running command, if the host exposes it.
 * @param commandName - the command that ran.
 * @param rawInput - the command text that the human typed.
 * @returns the diagnostic line, or undefined when the title is written or already set.
 */
function titleSession(
  ctx: PluginContext,
  session: AgentSession | undefined,
  commandName: string,
  rawInput: string,
): string | undefined {
  if (session === undefined) {
    return "Session title: not written (the command has no session)";
  }
  const title = sessionTitleText(commandName, rawInput);
  const titles = ctx.get<SessionTitleService>("sessionTitle");
  const failures: string[] = [];
  if (titles !== undefined) {
    try {
      if (titles.get(session) !== undefined) {
        return undefined;
      }
      titles.rename(session, title);
      return undefined;
    } catch (error) {
      failures.push(errorMessage(error));
    }
  }
  if (typeof session.append === "function") {
    try {
      session.append("session/title", { title, messageSeqs: [], source: { kind: "user" } });
      return undefined;
    } catch (error) {
      failures.push(errorMessage(error));
    }
  } else if (titles === undefined) {
    failures.push("the session exposes no title writer");
  }
  const detail = failures.length === 0 ? "the title writer did nothing" : failures.join("; ");
  ctx.logger?.warn("PaperLoop: the session title was not written: " + detail);
  return "Session title: not written (" + detail + ")";
}

/**
 * Read the session title of one command.
 *
 * The title carries the command name and the file name of the first path argument, without the
 * `.pdf` suffix. The title stops at 64 characters, because a session list shows a short name.
 */
function sessionTitleText(commandName: string, rawInput: string): string {
  const first = splitCommandArguments(rawInput).find((token) => !token.startsWith("--"));
  const stem = first === undefined ? "" : path.basename(first).replace(/\.pdf$/iu, "");
  const shown = stem.length > 48 ? `${stem.slice(0, 48)}...` : stem;
  const title = shown === "" ? `PaperLoop: ${commandName}` : `PaperLoop: ${commandName} ${shown}`;
  return title.length > 64 ? `${title.slice(0, 64)}...` : title;
}

/** The usage text of one split command. The text names both input styles. */
function splitUsage(split: Split): string {
  const name = SPLIT_COMMAND_SPEC[split].name;
  return (
    `/${name} needs one or more paper PDF files. Attach a PDF to the command, ` +
    `or type the path: /${name} <paper.pdf ...>. ` +
    "Name a canonical rubric for one paper with `--paper=<paper.pdf>` followed by " +
    "`--rubrics=<rubric.json>`, so each paper keeps its own reference."
  );
}

/**
 * Refuse the composer attachments of a command whose grammar cannot use them.
 *
 * The composer keeps the attachments when the handler reports an error, so a refusal loses no
 * file. A silent drop would lose the file instead.
 */
function refuseAttachments(
  invocation: CommandInvocation | undefined,
  commandName: string,
): string | undefined {
  const count = (invocation?.attachments ?? []).length;
  if (count === 0) {
    return undefined;
  }
  return (
    `/${commandName} does not accept attachments. Remove the attachment, ` +
    "or attach the paper to /paperloop_forward."
  );
}

/**
 * Resolve the composer attachments of one command invocation to host file paths.
 *
 * The host owns the attachment bytes, and the reference carries no path, so the function asks
 * the attachment store. An image attachment is not a paper file and is an error.
 */
function attachedHostPaths(ctx: PluginContext, invocation: CommandInvocation): string[] {
  const blocks = invocation.attachments ?? [];
  if (blocks.length === 0) {
    return [];
  }
  const store = ctx.get<AttachmentsService>("attachments");
  const paths: string[] = [];
  for (const block of blocks) {
    if (block.type === "image") {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        "An image attachment is not a paper file. Attach a PDF.",
      );
    }
    const reference = attachmentReference(block);
    if (reference === undefined) {
      continue;
    }
    const hostPath = store?.fileHostPath(reference);
    if (hostPath === undefined) {
      throw new PaperLoopError(
        "INVALID_ARGUMENT",
        `The attachment ${reference.name} has no host file path. Type the paper path instead.`,
      );
    }
    paths.push(hostPath);
  }
  return paths;
}

/** Read the attachment reference of one file block, or `undefined` when the block carries none. */
function attachmentReference(block: ContentBlock): AttachmentReference | undefined {
  if (block.type !== "file") {
    return undefined;
  }
  const value: unknown = block.attachment;
  if (!isRecord(value)) {
    return undefined;
  }
  const attachmentId = value["attachmentId"];
  const name = value["name"];
  if (typeof attachmentId !== "string" || typeof name !== "string") {
    return undefined;
  }
  const bytes = value["bytes"];
  return { attachmentId, name, bytes: typeof bytes === "number" ? bytes : 0 };
}

/** Answer one `/paperloop_help` input with the live app-data state. */
async function handleHelp(
  service: PaperLoopService,
  ctx: PluginContext,
  rawInput: string,
  invocation?: CommandInvocation,
): Promise<CommandResult> {
  const refused = refuseAttachments(invocation, HELP_COMMAND_NAME);
  if (refused !== undefined) {
    return { kind: "error", text: refused };
  }
  try {
    const { topics, words } = extractTopicsArgument(splitCommandArguments(rawInput));
    if (topics === undefined) {
      const snapshot = await service.helpSnapshot();
      return await titled(ctx, invocation, HELP_COMMAND_NAME, rawInput, {
        kind: "success",
        text: answerHelpQuestion(words.join(" "), snapshot),
      });
    }
    const accepted = normalizeHelpTopics(topics);
    if (accepted.topics.length === 0) {
      return await titled(ctx, invocation, HELP_COMMAND_NAME, rawInput, {
        kind: "error",
        text:
          `No accepted topic in "${topics}". The topics are: ${HELP_TOPIC_IDS.join(", ")}.`,
      });
    }
    const signal = invocation?.signal ?? new AbortController().signal;
    try {
      const text = await service.helpTopics(accepted.topics, invocation?.agent, signal);
      return await titled(ctx, invocation, HELP_COMMAND_NAME, rawInput, {
        kind: "success",
        text,
      });
    } catch (error) {
      const snapshot = await service.helpSnapshot();
      const note =
        `The detailed page is unavailable: ${errorMessage(error)}
` +
        renderHelpTopicFallback(accepted.topics, snapshot);
      return await titled(ctx, invocation, HELP_COMMAND_NAME, rawInput, {
        kind: "success",
        text: note,
      });
    }
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

/**
 * Answer one `/paperloop_clear_appdata` input.
 *
 * No option prints what a reset would delete and changes nothing. `--yes` deletes the
 * app-data directory and copies the packaged seed back into it.
 */
async function handleClearAppData(
  service: PaperLoopService,
  _ctx: PluginContext,
  rawInput: string,
  invocation?: CommandInvocation,
): Promise<CommandResult> {
  const refused = refuseAttachments(invocation, CLEAR_APPDATA_COMMAND_NAME);
  if (refused !== undefined) {
    return { kind: "error", text: refused };
  }
  const { flags } = splitFlags(splitCommandArguments(rawInput));
  const unknown = flags.filter((flag) => flag !== "--yes");
  if (unknown.length > 0) {
    return {
      kind: "error",
      text: `Unknown option: ${unknown[0]}. ${CLEAR_APPDATA_COMMAND_USAGE}`,
    };
  }
  const confirmed = flags.includes("--yes");
  try {
    if (!confirmed) {
      const inventory = await service.appDataInventory();
      return { kind: "success", text: renderAppDataPreview(inventory) };
    }
    const inventory = await service.factoryResetAppData();
    return {
      kind: "success",
      text: [
        "PaperLoop factory reset is complete.",
        `App data: ${inventory.appData}`,
        `Parameters: v0. Sessions: ${inventory.sessions}. ` +
          `Pending gradients: ${inventory.pendingEvolutions}.`,
        "Start a new pass with `/paperloop_forward <paper.pdf>`.",
      ].join("\n"),
    };
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

/**
 * Answer one `/paperloop_import_appdata` input.
 *
 * The input names one app-data ZIP file or one app-data directory. The handler inspects the
 * source first, and it applies the source only when the source is valid and compatible
 * PaperLoop app data. It then reports the applied tree to the chat.
 */
async function handleImportAppData(
  service: PaperLoopService,
  _ctx: PluginContext,
  rawInput: string,
  invocation?: CommandInvocation,
): Promise<CommandResult> {
  const refused = refuseAttachments(invocation, IMPORT_APPDATA_COMMAND_NAME);
  if (refused !== undefined) {
    return { kind: "error", text: refused };
  }
  if (invocation === undefined) {
    return { kind: "error", text: IMPORT_APPDATA_COMMAND_USAGE };
  }
  const { flags, words } = splitFlags(splitCommandArguments(rawInput));
  if (flags.length > 0) {
    return {
      kind: "error",
      text: `Unknown option: ${flags[0]}. ${IMPORT_APPDATA_COMMAND_USAGE}`,
    };
  }
  if (words.length !== 1 || (words[0] ?? "").trim() === "") {
    return { kind: "error", text: IMPORT_APPDATA_COMMAND_USAGE };
  }
  try {
    const result = await service.importAppData(invocation.agent, words[0] ?? "");
    return { kind: "success", text: renderImportReport(result) };
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

/**
 * Answer one `/paperloop_export_appdata` input.
 *
 * The input takes no argument. The handler packages the app data into one ZIP file in the
 * workspace of the session, and it states the file path in the chat.
 */
async function handleExportAppData(
  service: PaperLoopService,
  _ctx: PluginContext,
  rawInput: string,
  invocation?: CommandInvocation,
): Promise<CommandResult> {
  const refused = refuseAttachments(invocation, EXPORT_APPDATA_COMMAND_NAME);
  if (refused !== undefined) {
    return { kind: "error", text: refused };
  }
  if (invocation === undefined) {
    return { kind: "error", text: EXPORT_APPDATA_COMMAND_USAGE };
  }
  const { flags, words } = splitFlags(splitCommandArguments(rawInput));
  if (flags.length > 0 || words.length > 0) {
    return { kind: "error", text: EXPORT_APPDATA_COMMAND_USAGE };
  }
  try {
    const result = await service.exportAppData(invocation.agent);
    return { kind: "success", text: renderExportReport(result) };
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

/** Render the confirmation of one import. */
function renderImportReport(result: AppDataImportResult): string {
  const report = result.report;
  const replaced = result.replaced
    ? "The import replaced the earlier app data of this machine."
    : "The import created the app data of this machine.";
  return [
    "PaperLoop app data is imported.",
    `Source: ${result.source}`,
    `App data: ${result.appData}`,
    `Parameters: v${Math.max(0, report.parameterVersion)}. ` +
      `Schema: ${report.schemaVersion}. Sessions: ${report.sessions}. ` +
      `Evaluations: ${report.evaluations}. Pending gradients: ${report.pendingEvolutions}.`,
    `Files written: ${result.written}.`,
    replaced,
    "The next pass reads the imported parameters and the imported ledgers.",
  ].join("\n");
}

/** Render the confirmation of one export. */
function renderExportReport(result: AppDataExportResult): string {
  const lines = [
    "PaperLoop app data is exported.",
    `The exported app data is here: ${result.file}`,
    `App data: ${result.appData}`,
    `Files: ${result.entries}. Source size: ${formatBytes(result.bytes)}. ` +
      `Archive size: ${formatBytes(result.archiveBytes)}.`,
  ];
  if (result.skippedCache) {
    lines.push("The archive leaves out the shared download cache, because a pass rebuilds it.");
  }
  return lines.join("\n");
}

/** Format one byte count with one decimal place and one unit. */
function formatBytes(value: number): string {
  const units = ["bytes", "kB", "MB", "GB", "TB"];
  let size = Math.max(0, value);
  let index = 0;
  while (size >= 1000 && index < units.length - 1) {
    size /= 1000;
    index += 1;
  }
  return index === 0 ? `${Math.round(size)} ${units[index]}` : `${size.toFixed(1)} ${units[index]}`;
}

/** Render the preview of a factory reset. */
function renderAppDataPreview(inventory: AppDataInventory): string {
  if (!inventory.exists) {
    return [
      "PaperLoop factory reset preview",
      "",
      `App data: ${inventory.appData}`,
      "The directory does not exist. A reset creates it from the packaged seed.",
      "",
      "Run `/paperloop_clear_appdata --yes` to confirm. No file changed yet.",
    ].join("\n");
  }
  return [
    "PaperLoop factory reset preview",
    "",
    `App data: ${inventory.appData}`,
    `Delete: ${inventory.sessions} sessions, ${inventory.evaluations} evaluation records, ` +
      `${inventory.pendingEvolutions} pending gradients, ` +
      `${inventory.appliedEvolutions} applied gradients, ` +
      `${inventory.parameterVersions} parameter versions.`,
    "The reset copies the packaged seed back into the directory. It leaves no session,",
    "loss, gradient, or parameter history.",
    "",
    "Run `/paperloop_clear_appdata --yes` to confirm. No file changed yet.",
  ].join("\n");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The PaperLoop command failed.";
}

/** Read `appDataRoot` from the plugin config. A volatile field is a getter. */
function readAppDataRoot(config: unknown): string {
  if (!isRecord(config)) {
    return "";
  }
  const raw = config["appDataRoot"];
  if (typeof raw === "string") {
    return raw;
  }
  if (isRecord(raw) && typeof raw["get"] === "function") {
    const value = (raw["get"] as () => unknown)();
    return typeof value === "string" ? value : "";
  }
  return "";
}

/** Read the explicit one-shot flag. A missing value preserves the default policy. */
function readEvaluatorOneShotEnabled(config: unknown): boolean {
  return isRecord(config) && config["evaluatorOneShotEnabled"] === true;
}
