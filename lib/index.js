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
import { CORE_PROMPT, PLUGIN_NAME, PLUGIN_VERSION } from "./constants.js";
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
    stageRuntimeSeconds: z.number().default(0).volatile(),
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
/** Register the PaperLoop tools and the optional prompt and command. */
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
        ctx.effect(() => commands.register({
            name: "paperloop",
            description: "Show PaperLoop status or audit. Usage: /paperloop status [app_data] or " +
                "/paperloop audit [app_data].",
            input: { hint: "status [app_data] | audit [app_data]" },
            handler: (invocation) => handleCommand(service, invocation),
        }), "paperloop-command");
    }
    registerSettingsBridge(ctx, service);
    ctx.logger?.info(`PaperLoop plugin ${PLUGIN_VERSION} is ready.`);
}
async function handleCommand(service, invocation) {
    const tokens = invocation.rawInput.trim().split(/\s+/).filter((token) => token !== "");
    const action = tokens[0] ?? "status";
    const appData = tokens[1] ?? "";
    try {
        if (action === "status") {
            const result = await service.status(invocation.agent, appData);
            const lines = [
                result.initialized ? `PaperLoop status: ${result.status}.` : "PaperLoop is not initialized.",
                `App data: ${result.appData}`,
                `Current stage: ${result.currentStage === "" ? "none" : result.currentStage}`,
                ...result.stages.map((stage) => `- ${stage.stage}: ${stage.status}. ${stage.summary || stage.error}`.trim()),
            ];
            return { kind: "success", text: lines.join("\n") };
        }
        if (action === "audit") {
            const result = await service.audit(invocation.agent, appData);
            return {
                kind: "success",
                text: [
                    `PaperLoop audit: ${result.ok ? "pass" : "review"}. ${result.message}`,
                    `TCR: ${result.metrics.taskCompletionRate.toFixed(3)}`,
                    `HIB: ${result.metrics.humanInterventionBurden.toFixed(2)}`,
                    `Output parity: ${result.metrics.outputParityPercent.toFixed(2)} percent`,
                    `Scorecard: ${result.scorecardPath}`,
                ].join("\n"),
            };
        }
        return {
            kind: "error",
            text: `Unknown action: ${action}. Use status or audit.`,
        };
    }
    catch (error) {
        return {
            kind: "error",
            text: error instanceof Error ? error.message : "The PaperLoop command failed.",
        };
    }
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
