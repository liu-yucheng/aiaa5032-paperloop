// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * DeepSeek Harness entry point for the AIAA5032 PaperLoop plugin.
 *
 * The plugin adds five tools, a short system-prompt section, and the
 * `/paperloop` command. Cordis needs every host service that the plugin reads
 * to appear in `inject`.
 */

import z from "@deepseek-ai/schemastery";

import {
  BACKWARD_COMMAND_NAME,
  CORE_PROMPT,
  FORWARD_COMMAND_NAME,
  PLUGIN_NAME,
  PLUGIN_VERSION,
} from "./constants.js";
import type {
  CommandInvocation,
  CommandResult,
  PluginContext,
} from "./dsh.js";
import { isRecord } from "./errors.js";
import { PaperLoopService } from "./service.js";
import { registerSettingsBridge } from "./settingsBridge.js";
import { readStageTimeLimitOverrides } from "./timeLimits.js";
import { registerTools } from "./tools.js";

/** The Cordis plugin name. */
export const name = PLUGIN_NAME;

/**
 * Plugin configuration.
 *
 * An empty `appDataRoot` selects `~/.dsh-aiaa5032-paperloop`. Each stage
 * time-limit field is a float in seconds. A value of 0 selects the default
 * from `configs_ro/v<N>/rsi.json`. The settings page and the host settings
 * service own every volatile field.
 */
export const Config = z.object({
  appDataRoot: z.string().default("").volatile(),
  stageRuntimeSetupSeconds: z.number().default(0).volatile(),
  stageReproductionCodeSeconds: z.number().default(0).volatile(),
  stageReproductionReportSeconds: z.number().default(0).volatile(),
  stageInnovationCodeSeconds: z.number().default(0).volatile(),
  stageInnovationReportSeconds: z.number().default(0).volatile(),
  stageSelfEvaluationSeconds: z.number().default(0).volatile(),
  stageSelfEvolutionSeconds: z.number().default(0).volatile(),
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
          name: "paperloop",
          description:
            "Run a PaperLoop forward pass or backward pass. Usage: /paperloop forward " +
            "<paper.pdf ...> or /paperloop backward [session ...].",
          input: { hint: "forward <paper.pdf ...> | backward [session ...]", attachments: true },
          handler: (invocation: CommandInvocation) =>
            handleMainCommand(service, invocation),
        }),
        commands.register({
          name: FORWARD_COMMAND_NAME,
          description:
            "Run PaperLoop stages 1 to 6 for one or more paper PDF files. Run it without " +
            "arguments to see the file request.",
          input: { hint: "<paper.pdf ...>", attachments: true },
          handler: (invocation: CommandInvocation) =>
            handleForward(service, invocation.rawInput, invocation),
        }),
        commands.register({
          name: BACKWARD_COMMAND_NAME,
          description:
            "Apply pending PaperLoop evolution plans with stage 7. Run it without arguments " +
            "to list the pending sessions.",
          input: { hint: "[session ... | --all]" },
          handler: (invocation: CommandInvocation) =>
            handleBackward(service, invocation.rawInput, invocation),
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

async function handleMainCommand(
  service: PaperLoopService,
  invocation: CommandInvocation,
): Promise<CommandResult> {
  const tokens = splitArguments(invocation.rawInput);
  const action = tokens[0] ?? "";
  const rest = tokens.slice(1);
  if (action === "forward" || action === "f" || action === "") {
    return handleForward(service, rest.join(" "), invocation);
  }
  if (action === "backward" || action === "b") {
    return handleBackward(service, rest.join(" "), invocation);
  }
  return {
    kind: "error",
    text:
      `Unknown action: ${action}. Use "/paperloop forward <paper.pdf ...>" or ` +
      `"/paperloop backward [session ...]".`,
  };
}

async function handleForward(
  service: PaperLoopService,
  rawInput: string,
  invocation: CommandInvocation,
): Promise<CommandResult> {
  const papers = splitArguments(rawInput);
  try {
    const result = await service.forward(
      invocation.agent,
      { papers },
      invocation.signal,
    );
    const lines: string[] = [result.message];
    for (const session of result.sessions) {
      lines.push(
        `${session.sessionId}: ${session.status}. Workspace: ${session.workspace}`,
      );
      if (session.error !== "") {
        lines.push(`Error: ${session.error}`);
      }
    }
    lines.push(`App data: ${result.appData}`);
    return { kind: "success", text: lines.join("\n") };
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

async function handleBackward(
  service: PaperLoopService,
  rawInput: string,
  invocation: CommandInvocation,
): Promise<CommandResult> {
  const tokens = splitArguments(rawInput);
  const all = tokens.includes("--all");
  const sessionIds = tokens.filter((token) => !token.startsWith("--"));
  try {
    const result = await service.backward(
      invocation.agent,
      { sessionIds, all },
      invocation.signal,
    );
    const lines: string[] = [result.message];
    if (result.asked && result.pending.length > 0) {
      lines.push("Pending evolution plans:");
      for (const item of result.pending) {
        lines.push(`- ${item.sessionId}: ${item.topic}`);
      }
      lines.push(
        `Run "/paperloop_backward <session ...>" or "/paperloop_backward --all" to apply one.`,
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
    return { kind: "success", text: lines.join("\n") };
  } catch (error) {
    return { kind: "error", text: errorMessage(error) };
  }
}

/**
 * Split command input into arguments.
 *
 * A double-quoted or single-quoted segment is one argument. This keeps a PDF
 * path with spaces intact.
 */
function splitArguments(rawInput: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote = "";
  for (const character of rawInput.trim()) {
    if (quote !== "") {
      if (character === quote) {
        quote = "";
      } else {
        current += character;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (/\s/.test(character)) {
      if (current !== "") {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += character;
  }
  if (current !== "") {
    tokens.push(current);
  }
  return tokens;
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
