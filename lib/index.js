// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/**
 * DeepSeek Harness entry point for the AIAA5032 PaperLoop plugin.
 *
 * The plugin adds eight tools, a short system-prompt section, and the
 * `/paperloop` command family with eight commands. Cordis needs every host service that the plugin reads
 * to appear in `inject`.
 */
import z from "@deepseek-ai/schemastery";
import { BACKWARD_COMMAND_NAME, CLEAR_APPDATA_COMMAND_NAME, COMMAND_NAME, FEEDBACK_COMMAND_NAME, HELP_COMMAND_NAME, CORE_PROMPT, PLUGIN_NAME, PLUGIN_VERSION, SPLIT_COMMAND_SPEC, SPLIT_IDS, } from "./constants.js";
import { PaperLoopError, isRecord } from "./errors.js";
import { splitArguments, splitFlags } from "./arguments.js";
import { CLEAR_APPDATA_COMMAND_USAGE, answerHelpQuestion, renderHelpIndex, } from "./help.js";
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
export function apply(ctx, config) {
    const service = new PaperLoopService(ctx, () => readAppDataRoot(config), () => readStageTimeLimitOverrides(config));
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
        ctx.effect(() => systemPrompt.section({
            name: "paperloop",
            order: 60,
            text: CORE_PROMPT,
        }), "paperloop-system-prompt");
    }
    if (ctx.commands !== undefined) {
        const commands = ctx.commands;
        ctx.effect(() => {
            const disposers = [
                commands.register({
                    name: COMMAND_NAME,
                    description: "Run a PaperLoop pass. Usage: /paperloop forward|validate|test <paper.pdf ...>, " +
                        "/paperloop feedback --session=<id> --feedback=<text>, or " +
                        "/paperloop backward [session ...].",
                    input: {
                        hint: "forward|validate|test <pdf ...> | feedback ... | backward [session ...]",
                        attachments: true,
                    },
                    handler: (invocation) => handleMainCommand(service, invocation),
                }),
                ...SPLIT_IDS.map((split) => commands.register({
                    name: SPLIT_COMMAND_SPEC[split].name,
                    description: SPLIT_COMMAND_SPEC[split].description,
                    input: { hint: "<paper.pdf ...>", attachments: true },
                    handler: (invocation) => handleSplit(service, split, invocation.rawInput, invocation),
                })),
                commands.register({
                    name: FEEDBACK_COMMAND_NAME,
                    description: "Inject human feedback into pending sessions. The pass appends each feedback to " +
                        "evals/pending/<session>/feedback.json, re-runs the evaluator, and rewrites " +
                        "evolutions/pending/<session>/plan.json. It changes no parameter.",
                    input: { hint: "--session=<id> --feedback=<text> [...]" },
                    handler: (invocation) => handleFeedback(service, invocation.rawInput, invocation),
                }),
                commands.register({
                    name: BACKWARD_COMMAND_NAME,
                    description: "Run the training backward pass: apply pending evolution plans with stage 7. " +
                        "Run it without arguments to list the pending sessions.",
                    input: { hint: "[session ... | --all]" },
                    handler: (invocation) => handleBackward(service, invocation.rawInput, invocation),
                }),
                commands.register({
                    name: HELP_COMMAND_NAME,
                    description: "Print the PaperLoop help manual. Pass a question or a topic identifier for one " +
                        "answer. The answer states the live app-data state and the next step.",
                    input: { hint: "[<question> ... | <topic_id>]" },
                    handler: (invocation) => handleHelp(service, invocation.rawInput),
                }),
                commands.register({
                    name: CLEAR_APPDATA_COMMAND_NAME,
                    description: "Delete the PaperLoop app data and copy the packaged seed back into it. No option " +
                        "prints what a reset would delete. Add --yes to run the reset.",
                    input: { hint: "[--yes]" },
                    handler: (invocation) => handleClearAppData(service, invocation.rawInput),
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
async function handleMainCommand(service, invocation) {
    const tokens = splitArguments(invocation.rawInput);
    const action = tokens[0] ?? "";
    const rest = tokens.slice(1);
    const split = MAIN_ACTION[action];
    if (split !== undefined) {
        return handleSplit(service, split, rest.join(" "), invocation);
    }
    if (action === "backward" || action === "b") {
        return handleBackward(service, rest.join(" "), invocation);
    }
    if (action === "feedback" || action === "fb") {
        return handleFeedback(service, rest.join(" "), invocation);
    }
    if (action === "help" || action === "h" || action === "?") {
        return handleHelp(service, rest.join(" "));
    }
    if (action === "clear" || action === "clear_appdata" || action === "reset") {
        return handleClearAppData(service, rest.join(" "));
    }
    return {
        kind: "error",
        text: `Unknown action: ${action}. Use "/paperloop forward <paper.pdf ...>", ` +
            `"/paperloop validate <paper.pdf ...>", "/paperloop test <paper.pdf ...>", ` +
            `"/paperloop feedback --session=<id> --feedback=<text>", ` +
            `"/paperloop backward [session ...]", "/paperloop help [<question>]", or ` +
            `"/paperloop clear [--yes]".`,
    };
}
/** The main-command action of each split. An empty action selects the training split. */
const MAIN_ACTION = {
    "": "train",
    f: "train",
    forward: "train",
    validate: "validation",
    validation: "validation",
    v: "validation",
    test: "test",
    t: "test",
};
async function handleSplit(service, split, rawInput, invocation) {
    const papers = splitArguments(rawInput);
    try {
        const options = { papers };
        const result = split === "train"
            ? await service.forward(invocation.agent, options, invocation.signal)
            : split === "validation"
                ? await service.validate(invocation.agent, options, invocation.signal)
                : await service.test(invocation.agent, options, invocation.signal);
        const lines = [result.message];
        if (result.loss !== null) {
            lines.push(`Loss: ${result.loss.toFixed(4)}`);
        }
        for (const session of result.sessions) {
            lines.push(`${session.sessionId}: ${session.status}. Workspace: ${session.workspace}`);
            if (session.error !== "") {
                lines.push(`Error: ${session.error}`);
            }
        }
        lines.push(`App data: ${result.appData}`);
        return { kind: "success", text: lines.join("\n") };
    }
    catch (error) {
        return { kind: "error", text: errorMessage(error) };
    }
}
async function handleBackward(service, rawInput, invocation) {
    const tokens = splitArguments(rawInput);
    const all = tokens.includes("--all");
    const sessionIds = tokens.filter((token) => !token.startsWith("--"));
    try {
        const result = await service.backward(invocation.agent, { sessionIds, all }, invocation.signal);
        const lines = [result.message];
        if (result.asked && result.pending.length > 0) {
            lines.push("Pending evolution plans:");
            for (const item of result.pending) {
                lines.push(`- ${item.index}: ${item.sessionId}: ${item.topic}`);
            }
            lines.push(`Run "/paperloop_backward <index|session_id> ..." or "/paperloop_backward --all" ` +
                "to apply one.");
        }
        for (const session of result.sessions) {
            lines.push(`${session.sessionId}: ${session.status}. Configuration v${session.configVersion}.`);
            if (session.error !== "") {
                lines.push(`Error: ${session.error}`);
            }
        }
        return { kind: "success", text: lines.join("\n") };
    }
    catch (error) {
        return { kind: "error", text: errorMessage(error) };
    }
}
async function handleFeedback(service, rawInput, invocation) {
    try {
        const items = parseFeedbackPairs(splitArguments(rawInput));
        const result = await service.feedback(invocation.agent, { items }, invocation.signal);
        const lines = [result.message];
        if (result.asked) {
            lines.push("Usage: /paperloop_feedback --session=<index|session_id> --feedback=<text> " +
                "[--session=<index|session_id> --feedback=<text> ...].");
        }
        for (const session of result.sessions) {
            lines.push(`${session.sessionId}: ${session.status}. Feedback ${session.feedbackId || "(none)"}. ` +
                `Loss ${session.loss === null ? "none" : session.loss.toFixed(4)}.`);
            if (session.error !== "") {
                lines.push(`Error: ${session.error}`);
            }
        }
        lines.push(`App data: ${result.appData}`);
        return { kind: "success", text: lines.join("\n") };
    }
    catch (error) {
        return { kind: "error", text: errorMessage(error) };
    }
}
/**
 * Pair each `--session=<id>` option with the `--feedback=<text>` that follows.
 *
 * A feedback text without a session is an error, because the plugin must know
 * which pending gradient the feedback edits.
 */
function parseFeedbackPairs(tokens) {
    const items = [];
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
                throw new PaperLoopError("INVALID_ARGUMENT", "A --feedback option needs a --session option before it.");
            }
            const index = items.length - 1;
            items[index] = { sessionId, feedback };
            continue;
        }
        throw new PaperLoopError("INVALID_ARGUMENT", `Unknown feedback option: ${token}. Use --session=<id> and --feedback=<text>.`);
    }
    const empty = items.find((item) => item.feedback === "");
    if (empty !== undefined) {
        throw new PaperLoopError("INVALID_ARGUMENT", `The session ${empty.sessionId} has no --feedback option.`);
    }
    return items;
}
/** Answer one `/paperloop_help` input with the live app-data state. */
async function handleHelp(service, rawInput) {
    try {
        const snapshot = await service.helpSnapshot();
        return { kind: "success", text: answerHelpQuestion(rawInput, snapshot) };
    }
    catch (error) {
        return { kind: "error", text: errorMessage(error) };
    }
}
/**
 * Answer one `/paperloop_clear_appdata` input.
 *
 * No option prints what a reset would delete and changes nothing. `--yes` deletes the
 * app-data directory and copies the packaged seed back into it.
 */
async function handleClearAppData(service, rawInput) {
    const { flags } = splitFlags(splitArguments(rawInput));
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
    }
    catch (error) {
        return { kind: "error", text: errorMessage(error) };
    }
}
/** Render the preview of a factory reset. */
function renderAppDataPreview(inventory) {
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
function errorMessage(error) {
    return error instanceof Error ? error.message : "The PaperLoop command failed.";
}
/** Read `appDataRoot` from the plugin config. A volatile field is a getter. */
function readAppDataRoot(config) {
    if (!isRecord(config)) {
        return "";
    }
    const raw = config["appDataRoot"];
    if (typeof raw === "string") {
        return raw;
    }
    if (isRecord(raw) && typeof raw["get"] === "function") {
        const value = raw["get"]();
        return typeof value === "string" ? value : "";
    }
    return "";
}
