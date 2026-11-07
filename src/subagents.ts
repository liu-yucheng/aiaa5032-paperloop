// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Subagent activation, provider selection, and bounded execution. */

import { PaperLoopError, errorMessage } from "./errors.js";
import type {
  Agent,
  AgentOptions,
  AgentSessionEvent,
  ContentBlock,
  PluginContext,
  SubagentActivation,
  SubagentProvider,
  SubagentResult,
  TokenUsage,
} from "./dsh.js";
import type { PaperLoopLayout } from "./paths.js";
import type {
  PaperLoopConfig,
  StageDefinition,
  StageTokenUsage,
  SubagentConfig,
  SubagentRunOutcome,
} from "./types.js";

export interface StageSubagentSpec {
  readonly ctx: PluginContext;
  readonly parent: Agent;
  readonly stage: StageDefinition;
  readonly config: SubagentConfig;
  readonly paperloop: PaperLoopConfig;
  readonly layout: PaperLoopLayout;
  readonly prompt: string;
  readonly timeLimitSeconds: number;
  readonly signal: AbortSignal;
}

const PROVIDER_PREFERENCES: readonly string[] = ["task", "general", "default", "spawn"];

/** Start one stage subagent and wait for its bounded result. */
export async function runStageSubagent(spec: StageSubagentSpec): Promise<SubagentRunOutcome> {
  const service = spec.ctx.subagents;
  if (service === undefined) {
    throw new PaperLoopError(
      "SUBAGENT_UNAVAILABLE",
      "The DSH subagents service is not available in this profile.",
    );
  }
  if (spec.signal.aborted) {
    throw new PaperLoopError("SUBAGENT_FAILED", "The run was cancelled before the stage started.");
  }
  const provider = selectProvider(service, spec.paperloop.agentProvider);
  const controller = new AbortController();
  const timeoutMilliseconds = Math.max(1, Math.round(spec.timeLimitSeconds * 1000));
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onParentAbort = (): void => {
    controller.abort(spec.signal.reason);
  };
  spec.signal.addEventListener("abort", onParentAbort, { once: true });

  const startedAt = Date.now();
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error(`The stage exceeded ${spec.timeLimitSeconds} seconds.`));
      reject(
        new PaperLoopError(
          "STAGE_TIMEOUT",
          `The ${spec.stage.title} subagent did not finish within ` +
            `${spec.timeLimitSeconds} seconds.`,
        ),
      );
    }, timeoutMilliseconds);
  });
  const cancelled = new Promise<never>((_resolve, reject) => {
    const fail = (): void => {
      reject(new PaperLoopError("SUBAGENT_FAILED", "The run was cancelled."));
    };
    if (spec.signal.aborted) {
      fail();
      return;
    }
    spec.signal.addEventListener("abort", fail, { once: true });
  });

  try {
    const activation = await Promise.race([
      service.startActivation({
        provider: provider.name,
        label: `PaperLoop ${spec.stage.number}: ${spec.stage.title}`,
        request: {
          cwd: spec.layout.workspace,
          prompt: promptBlocks(spec.prompt),
          parent: spec.parent,
          agentOptions: buildAgentOptions(spec.config),
          maxDepth: 1,
        },
        signal: controller.signal,
        delivery: "caller",
      }),
      deadline,
      cancelled,
    ]);
    try {
      const result = await Promise.race([activation.result, deadline, cancelled]);
      const tokenUsage = collectTokenUsage(spec.ctx, activation.childId);
      return outcome(
        activation.childId,
        provider.name,
        result,
        startedAt,
        timedOut,
        tokenUsage,
      );
    } finally {
      await disposeActivation(activation);
    }
  } catch (error) {
    if (error instanceof PaperLoopError) {
      throw error;
    }
    if (timedOut) {
      throw new PaperLoopError(
        "STAGE_TIMEOUT",
        `The ${spec.stage.title} subagent did not finish within ${spec.timeLimitSeconds} seconds.`,
        { cause: errorMessage(error) },
      );
    }
    throw new PaperLoopError(
      "SUBAGENT_FAILED",
      `The ${spec.stage.title} subagent stopped: ${errorMessage(error)}`,
      { cause: errorMessage(error) },
    );
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    spec.signal.removeEventListener("abort", onParentAbort);
  }
}

/** Dispose an activation without waiting forever on a stuck child. */
async function disposeActivation(activation: SubagentActivation): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      activation.dispose().catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 5_000);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/** Run a prompt through a disposable subagent and return its text. */
export async function runPromptSubagent(
  ctx: PluginContext,
  parent: Agent,
  label: string,
  prompt: string,
  timeoutSeconds: number,
  signal: AbortSignal,
): Promise<string> {
  const service = ctx.subagents;
  if (service === undefined) {
    throw new PaperLoopError("SUBAGENT_UNAVAILABLE", "The DSH subagents service is unavailable.");
  }
  const provider = selectProvider(service, "");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => {
        controller.abort(new Error(`The helper exceeded ${timeoutSeconds} seconds.`));
        reject(new PaperLoopError("SUBAGENT_FAILED", `The helper exceeded ${timeoutSeconds} seconds.`));
      },
      Math.max(30, Math.round(timeoutSeconds)) * 1000,
    );
  });
  const onAbort = (): void => controller.abort(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    const activation = await Promise.race([
      service.startActivation({
        provider: provider.name,
        label,
        request: { prompt: promptBlocks(prompt), parent, maxDepth: 1 },
        signal: controller.signal,
        delivery: "caller",
      }),
      deadline,
    ]);
    try {
      const result = await Promise.race([activation.result, deadline]);
      return extractFinalText(result);
    } finally {
      await disposeActivation(activation);
    }
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    signal.removeEventListener("abort", onAbort);
  }
}

/** Select the configured provider or the first provider that fits a worker. */
export function selectProvider(
  service: NonNullable<PluginContext["subagents"]>,
  requested: string,
): SubagentProvider {
  const configured = requested.trim();
  if (configured !== "") {
    const provider = service.getProvider(configured);
    if (provider === undefined) {
      throw new PaperLoopError(
        "SUBAGENT_UNAVAILABLE",
        `The configured subagent provider "${configured}" is not registered. ` +
          `Available providers: ${service.list().join(", ") || "(none)"}.`,
      );
    }
    return provider;
  }
  const names = service.list();
  for (const name of PROVIDER_PREFERENCES) {
    if (!names.includes(name)) {
      continue;
    }
    const provider = service.getProvider(name);
    if (provider !== undefined) {
      return provider;
    }
  }
  for (const name of names) {
    const provider = service.getProvider(name);
    if (provider === undefined) {
      continue;
    }
    if (!provider.inheritsParentContext && provider.capabilities.agentOptions) {
      return provider;
    }
  }
  for (const name of names) {
    const provider = service.getProvider(name);
    if (provider !== undefined) {
      return provider;
    }
  }
  throw new PaperLoopError("SUBAGENT_UNAVAILABLE", "No DSH subagent provider is registered.");
}

/** Build the optional LLM overrides of one subagent configuration. */
export function buildAgentOptions(config: SubagentConfig): AgentOptions | undefined {
  const options: AgentOptions = {};
  if (config.llm.provider.trim() !== "") {
    options.provider = config.llm.provider.trim();
  }
  if (config.llm.model.trim() !== "") {
    options.model = config.llm.model.trim();
  }
  if (config.llm.reasoningEffort !== "") {
    options.reasoningEffort = config.llm.reasoningEffort;
  }
  if (config.llm.maxTokens > 0) {
    options.maxTokens = config.llm.maxTokens;
  }
  return Object.keys(options).length === 0 ? undefined : options;
}

/** Extract all visible text from a subagent result. */
export function extractFinalText(result: SubagentResult): string {
  return result.output
    .filter((block): block is Extract<ContentBlock, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
}

/** Return true when the provider can return a validated JSON object. */
export function supportsStructuredOutput(provider: SubagentProvider): boolean {
  return provider.capabilities.outputSchema;
}

function promptBlocks(prompt: string): ContentBlock[] {
  return [{ type: "text", text: prompt }];
}

function outcome(
  childId: string,
  provider: string,
  result: SubagentResult,
  startedAt: number,
  timedOut: boolean,
  tokenUsage?: StageTokenUsage,
): SubagentRunOutcome {
  return {
    childId,
    provider,
    resultText: extractFinalText(result),
    structured: result.structured,
    stopReason: result.stopReason,
    diagnostic: result.diagnostic ?? "",
    timedOut,
    durationMilliseconds: Date.now() - startedAt,
    error: result.stopReason === "completed" ? "" : `The subagent stopped with ${result.stopReason}.`,
    tokenUsage,
  };
}

/** Sum the token counts that a child session reported for its assistant messages. */
function collectTokenUsage(ctx: PluginContext, childId: string): StageTokenUsage | undefined {
  let events: readonly AgentSessionEvent[] | undefined;
  try {
    events = ctx.agents?.get(childId)?.session?.events;
  } catch {
    return undefined;
  }
  if (events === undefined) {
    return undefined;
  }
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let reasoningTokens = 0;
  let calls = 0;
  for (const event of events) {
    if (event.type !== "assistant/message") {
      continue;
    }
    const usage = readTokenUsage(event.data);
    if (usage === undefined) {
      continue;
    }
    calls += 1;
    inputTokens += usage.inputTokens;
    outputTokens += usage.outputTokens;
    cacheReadTokens += usage.cacheReadTokens ?? 0;
    cacheWriteTokens += usage.cacheWriteTokens ?? 0;
    reasoningTokens += usage.reasoningTokens ?? 0;
  }
  if (calls === 0) {
    return undefined;
  }
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens,
    totalTokens: inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens,
    calls,
  };
}

/** Read one token usage record from a session event payload. */
function readTokenUsage(data: unknown): TokenUsage | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const usage = (data as { usage?: unknown }).usage;
  if (typeof usage !== "object" || usage === null) {
    return undefined;
  }
  const record = usage as Record<string, unknown>;
  if (record.inputTokens === undefined && record.outputTokens === undefined) {
    return undefined;
  }
  const count = (key: string): number => {
    const value = record[key];
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
  };
  return {
    inputTokens: count("inputTokens"),
    outputTokens: count("outputTokens"),
    cacheReadTokens: count("cacheReadTokens"),
    cacheWriteTokens: count("cacheWriteTokens"),
    reasoningTokens: count("reasoningTokens"),
  };
}
