/** Subagent activation, provider selection, and bounded execution. */
import { PaperLoopError, errorMessage } from "./errors.js";
const PROVIDER_PREFERENCES = ["task", "general", "default", "spawn"];
/** Start one stage subagent and wait for its bounded result. */
export async function runStageSubagent(spec) {
    const service = spec.ctx.subagents;
    if (service === undefined) {
        throw new PaperLoopError("SUBAGENT_UNAVAILABLE", "The DSH subagents service is not available in this profile.");
    }
    if (spec.signal.aborted) {
        throw new PaperLoopError("SUBAGENT_FAILED", "The run was cancelled before the stage started.");
    }
    const provider = selectProvider(service, spec.paperloop.agentProvider);
    const controller = new AbortController();
    const timeoutMilliseconds = Math.max(1, Math.round(spec.timeLimitSeconds * 1000));
    let timedOut = false;
    let timer;
    const onParentAbort = () => {
        controller.abort(spec.signal.reason);
    };
    spec.signal.addEventListener("abort", onParentAbort, { once: true });
    const startedAt = Date.now();
    const deadline = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error(`The stage exceeded ${spec.timeLimitSeconds} seconds.`));
            reject(new PaperLoopError("STAGE_TIMEOUT", `The ${spec.stage.title} subagent did not finish within ` +
                `${spec.timeLimitSeconds} seconds.`));
        }, timeoutMilliseconds);
    });
    const cancelled = new Promise((_resolve, reject) => {
        const fail = () => {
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
            return outcome(activation.childId, provider.name, result, startedAt, timedOut);
        }
        finally {
            await disposeActivation(activation);
        }
    }
    catch (error) {
        if (error instanceof PaperLoopError) {
            throw error;
        }
        if (timedOut) {
            throw new PaperLoopError("STAGE_TIMEOUT", `The ${spec.stage.title} subagent did not finish within ${spec.timeLimitSeconds} seconds.`, { cause: errorMessage(error) });
        }
        throw new PaperLoopError("SUBAGENT_FAILED", `The ${spec.stage.title} subagent stopped: ${errorMessage(error)}`, { cause: errorMessage(error) });
    }
    finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
        spec.signal.removeEventListener("abort", onParentAbort);
    }
}
/** Dispose an activation without waiting forever on a stuck child. */
async function disposeActivation(activation) {
    let timer;
    try {
        await Promise.race([
            activation.dispose().catch(() => undefined),
            new Promise((resolve) => {
                timer = setTimeout(resolve, 5_000);
            }),
        ]);
    }
    finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
    }
}
/** Run a prompt through a disposable subagent and return its text. */
export async function runPromptSubagent(ctx, parent, label, prompt, timeoutSeconds, signal) {
    const service = ctx.subagents;
    if (service === undefined) {
        throw new PaperLoopError("SUBAGENT_UNAVAILABLE", "The DSH subagents service is unavailable.");
    }
    const provider = selectProvider(service, "");
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            controller.abort(new Error(`The helper exceeded ${timeoutSeconds} seconds.`));
            reject(new PaperLoopError("SUBAGENT_FAILED", `The helper exceeded ${timeoutSeconds} seconds.`));
        }, Math.max(30, Math.round(timeoutSeconds)) * 1000);
    });
    const onAbort = () => controller.abort(signal.reason);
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
        }
        finally {
            await disposeActivation(activation);
        }
    }
    finally {
        if (timer !== undefined) {
            clearTimeout(timer);
        }
        signal.removeEventListener("abort", onAbort);
    }
}
/** Select the configured provider or the first provider that fits a worker. */
export function selectProvider(service, requested) {
    const configured = requested.trim();
    if (configured !== "") {
        const provider = service.getProvider(configured);
        if (provider === undefined) {
            throw new PaperLoopError("SUBAGENT_UNAVAILABLE", `The configured subagent provider "${configured}" is not registered. ` +
                `Available providers: ${service.list().join(", ") || "(none)"}.`);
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
export function buildAgentOptions(config) {
    const options = {};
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
export function extractFinalText(result) {
    return result.output
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n")
        .trim();
}
/** Return true when the provider can return a validated JSON object. */
export function supportsStructuredOutput(provider) {
    return provider.capabilities.outputSchema;
}
function promptBlocks(prompt) {
    return [{ type: "text", text: prompt }];
}
function outcome(childId, provider, result, startedAt, timedOut) {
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
    };
}
