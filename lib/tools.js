// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Tool definitions for setup, run, status, audit, and configuration. */
import { defineTool } from "@deepseek-ai/dsh-tools";
import { SUBAGENT_NAMES, STAGE_IDS } from "./constants.js";
import { PaperLoopError, isRecord } from "./errors.js";
import { PaperLoopService } from "./service.js";
const STAGE_ENUM = [...STAGE_IDS];
const SUBAGENT_ENUM = ["core", ...SUBAGENT_NAMES];
/** Register all five PaperLoop tools and return their disposers. */
export function registerTools(ctx, service = new PaperLoopService(ctx)) {
    return [
        ctx.tools.register(setupTool(service)),
        ctx.tools.register(runTool(service)),
        ctx.tools.register(statusTool(service)),
        ctx.tools.register(auditTool(service)),
        ctx.tools.register(configTool(service)),
    ];
}
function setupTool(service) {
    return defineTool({
        name: "paperloop_setup",
        description: "Create the PaperLoop app-data tree for one paper. It writes the input record, the " +
            "read-only configuration, and configuration revision 1 for the five subagents. Call " +
            "it once before paperloop_run.",
        parameters: {
            paper: {
                type: "string",
                required: true,
                description: "A local PDF path or a URL of the paper.",
            },
            repo: {
                type: "string",
                required: true,
                description: "A Git URL or a local path of the original code repository.",
            },
            app_data: {
                type: "string",
                description: "The app-data directory. A relative path resolves against the session workspace. " +
                    "An absolute path may point outside it. Default: the plugin setting, or " +
                    "~/.dsh-aiaa5032-paperloop.",
            },
            workspace: {
                type: "string",
                description: "The reproduction workspace. A relative path resolves against the session workspace. " +
                    "It must stay inside the session workspace. Default: <app data>/workspace.",
            },
            language: {
                type: "string",
                enum: ["en", "zh"],
                description: "The report language. Default: en.",
            },
            force: {
                type: "boolean",
                description: "Rewrite the input record and any missing configuration file.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    ok: { type: "boolean" },
                    app_data: { type: "string" },
                    workspace: { type: "string" },
                    config_version: { type: "number" },
                    created: { type: "array", items: { type: "string" } },
                    notes: { type: "array", items: { type: "string" } },
                },
            },
            render: (_args, value) => {
                const result = asSetupResult(value);
                return [
                    text([
                        `PaperLoop setup: ${result.ok ? "complete" : "incomplete"}.`,
                        `App data: ${result.appData}`,
                        `Workspace: ${result.workspace}`,
                        `Configuration revision: v${result.configVersion}`,
                        `Created entries: ${result.created.length}`,
                        ...result.notes.map((note) => `Note: ${note}`),
                    ].join("\n")),
                ];
            },
        },
        timeoutMs: 120_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.setup(requireAgent(exec), {
                appData: stringArg(record, "app_data", ""),
                workspace: optionalString(record, "workspace"),
                paper: stringArg(record, "paper", ""),
                repo: stringArg(record, "repo", ""),
                language: stringArg(record, "language", "en"),
                force: booleanArg(record, "force", false),
            });
            return toSetupJson(result);
        },
        presentCall: (args) => ({
            card: "generic",
            title: "Set up PaperLoop",
            kind: "execute",
            rawInput: args,
        }),
    });
}
function runTool(service) {
    return defineTool({
        name: "paperloop_run",
        description: "Run the seven PaperLoop stages through isolated subagents. Each stage returns OK, " +
            "RETRY, or BLOCKED. A full run can take a long time. Use from and through to run a " +
            "slice, resume to continue an interrupted run, and dry_run to plan without starting a " +
            "subagent.",
        parameters: {
            app_data: {
                type: "string",
                description: "The app-data directory. Default: the configured plugin setting, or ~/.dsh-aiaa5032-paperloop.",
            },
            from: {
                type: "string",
                enum: STAGE_ENUM,
                description: "The first stage to run. Default: runtime.",
            },
            through: {
                type: "string",
                enum: STAGE_ENUM,
                description: "The last stage to run. Default: self_evolve.",
            },
            resume: {
                type: "boolean",
                description: "Continue the current run after a cancellation, block, or tool timeout.",
            },
            force: {
                type: "boolean",
                description: "Reset the selected stage records and run them again.",
            },
            dry_run: {
                type: "boolean",
                description: "Return the planned stage list without starting a subagent.",
            },
            paper: {
                type: "string",
                description: "Override the paper path or URL for this run.",
            },
            repo: {
                type: "string",
                description: "Override the repository URL or path for this run.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    ok: { type: "boolean" },
                    run_id: { type: "string" },
                    status: { type: "string" },
                    app_data: { type: "string" },
                    workspace: { type: "string" },
                    eval_version: { type: "number" },
                    config_version: { type: "number" },
                    current_stage: { type: "string" },
                    stages: { type: "array", items: { type: "json" } },
                    summary: { type: "string" },
                },
            },
            render: (_args, value) => {
                const result = asRunResult(value);
                const lines = [
                    `PaperLoop run ${result.runId}: ${result.status}.`,
                    result.summary,
                    `App data: ${result.appData}`,
                    `Evaluation version: v${result.evalVersion}`,
                ];
                for (const stage of result.stages) {
                    lines.push(`- ${stage.stage}: ${stage.status}. ${stage.summary || stage.error}`.trim());
                }
                return [text(lines.join("\n"))];
            },
        },
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.run(requireAgent(exec), {
                appData: stringArg(record, "app_data", ""),
                from: optionalStage(record, "from"),
                through: optionalStage(record, "through"),
                resume: booleanArg(record, "resume", false),
                force: booleanArg(record, "force", false),
                dryRun: booleanArg(record, "dry_run", false),
                paper: optionalString(record, "paper"),
                repo: optionalString(record, "repo"),
            }, exec.signal);
            return toRunJson(result);
        },
        presentCall: (args) => ({
            card: "generic",
            title: "Run PaperLoop",
            kind: "execute",
            rawInput: args,
        }),
    });
}
function statusTool(service) {
    return defineTool({
        name: "paperloop_status",
        description: "Show the current PaperLoop run, the state of each stage, and the artifact checks. " +
            "This tool does not start a subagent.",
        parameters: {
            app_data: {
                type: "string",
                description: "The app-data directory. Default: the configured plugin setting, or ~/.dsh-aiaa5032-paperloop.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    ok: { type: "boolean" },
                    initialized: { type: "boolean" },
                    app_data: { type: "string" },
                    workspace: { type: "string" },
                    run_id: { type: "string" },
                    status: { type: "string" },
                    current_stage: { type: "string" },
                    eval_version: { type: "number" },
                    config_version: { type: "number" },
                    stages: { type: "array", items: { type: "json" } },
                    interventions: { type: "number" },
                    artifacts: { type: "array", items: { type: "json" } },
                },
            },
            render: (_args, value) => {
                const result = asStatusResult(value);
                const lines = [
                    `PaperLoop status: ${result.initialized ? result.status : "not initialized"}.`,
                    `App data: ${result.appData}`,
                ];
                if (result.runId !== "") {
                    lines.push(`Run: ${result.runId}`);
                }
                if (result.currentStage !== "") {
                    lines.push(`Current stage: ${result.currentStage}`);
                }
                lines.push(`Interventions: ${result.interventions}`);
                for (const stage of result.stages) {
                    lines.push(`- ${stage.stage}: ${stage.status}. ${stage.summary || stage.error}`.trim());
                }
                const failed = result.artifacts.filter((check) => !check.passed);
                if (failed.length > 0) {
                    lines.push(`Artifact checks that failed: ${failed.map((check) => check.name).join(", ")}`);
                }
                return [text(lines.join("\n"))];
            },
        },
        timeoutMs: 60_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.status(requireAgent(exec), stringArg(record, "app_data", ""));
            return toStatusJson(result);
        },
    });
}
function auditTool(service) {
    return defineTool({
        name: "paperloop_audit",
        description: "Recompute TCR, HIB, DCC, report compile rate, media validity, and output parity from " +
            "the files on disk. It writes scores.json and scores.md to the current evaluation " +
            "version. It does not edit the evaluator report.",
        parameters: {
            app_data: {
                type: "string",
                description: "The app-data directory. Default: the configured plugin setting, or ~/.dsh-aiaa5032-paperloop.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    ok: { type: "boolean" },
                    app_data: { type: "string" },
                    eval_version: { type: "number" },
                    metrics: { type: "json" },
                    checks: { type: "array", items: { type: "json" } },
                    scorecard_path: { type: "string" },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const result = asAuditResult(value);
                const metrics = result.metrics;
                return [
                    text([
                        `PaperLoop audit: ${result.ok ? "pass" : "review"}. ${result.message}`,
                        `TCR: ${metrics.taskCompletionRate.toFixed(3)}`,
                        `HIB: ${metrics.humanInterventionBurden.toFixed(2)}`,
                        `DCC mean: ${metrics.delegationCompletionCostMinutes.toFixed(2)} minutes`,
                        `DCC maximum: ${metrics.maxDelegationEventMinutes.toFixed(2)} minutes`,
                        `Output parity: ${metrics.outputParityPercent.toFixed(2)} percent`,
                        `Report compile rate: ${metrics.reportCompileRate.toFixed(3)}`,
                        `Media validity rate: ${metrics.mediaValidityRate.toFixed(3)}`,
                        `Rubric coverage: ${metrics.rubricAgreement.toFixed(3)}`,
                        `Scorecard: ${result.scorecardPath}`,
                    ].join("\n")),
                ];
            },
        },
        timeoutMs: 180_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.audit(requireAgent(exec), stringArg(record, "app_data", ""));
            return toAuditJson(result);
        },
    });
}
function configTool(service) {
    return defineTool({
        name: "paperloop_config",
        description: "Show, validate, list, or write PaperLoop configuration. The core configuration is " +
            "read-only. A write creates the next configuration revision and applies only to the " +
            "selected subagent.",
        parameters: {
            action: {
                type: "string",
                enum: ["show", "validate", "list", "write"],
                required: true,
                description: "The configuration action.",
            },
            subagent: {
                type: "string",
                enum: SUBAGENT_ENUM,
                description: "The subagent to show or write. Use core for the read-only view.",
            },
            value: {
                type: "string",
                description: "A JSON object for the write action.",
            },
            app_data: {
                type: "string",
                description: "The app-data directory. Default: the configured plugin setting, or ~/.dsh-aiaa5032-paperloop.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    ok: { type: "boolean" },
                    action: { type: "string" },
                    version: { type: "number" },
                    subagent: { type: "string" },
                    files: { type: "array", items: { type: "string" } },
                    config_json: { type: "string" },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const result = asConfigResult(value);
                return [
                    text([
                        `PaperLoop configuration: ${result.action} ${result.ok ? "complete" : "review"}.`,
                        result.message,
                        result.version > 0 ? `Version: v${result.version}` : "",
                        result.subagent !== "" ? `Subagent: ${result.subagent}` : "",
                        ...result.files.map((file) => `File: ${file}`),
                    ]
                        .filter((line) => line !== "")
                        .join("\n")),
                ];
            },
        },
        timeoutMs: 60_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.config(requireAgent(exec), stringArg(record, "action", "show"), stringArg(record, "app_data", ""), stringArg(record, "subagent", ""), stringArg(record, "value", ""));
            return toConfigJson(result);
        },
    });
}
function requireAgent(exec) {
    if (exec.agent === undefined) {
        throw new PaperLoopError("INVALID_ARGUMENT", "PaperLoop tools need an agent session with a working directory.");
    }
    return exec.agent;
}
function requireRecord(args) {
    if (!isRecord(args)) {
        throw new PaperLoopError("INVALID_ARGUMENT", "The tool arguments must be an object.");
    }
    return args;
}
function stringArg(record, key, fallback) {
    const value = record[key];
    return typeof value === "string" ? value : fallback;
}
function optionalString(record, key) {
    const value = record[key];
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
}
function booleanArg(record, key, fallback) {
    const value = record[key];
    return typeof value === "boolean" ? value : fallback;
}
function optionalStage(record, key) {
    const value = record[key];
    return typeof value === "string" && STAGE_IDS.includes(value)
        ? value
        : undefined;
}
function text(value) {
    return { type: "text", text: value };
}
function asRecord(value) {
    return isRecord(value) ? value : {};
}
function asSetupResult(value) {
    const record = asRecord(value);
    return {
        ok: record["ok"] === true,
        appData: stringArg(record, "app_data", ""),
        workspace: stringArg(record, "workspace", ""),
        configVersion: numberArg(record, "config_version", 0),
        created: stringList(record["created"]),
        notes: stringList(record["notes"]),
    };
}
function asRunResult(value) {
    const record = asRecord(value);
    return {
        ok: record["ok"] === true,
        runId: stringArg(record, "run_id", ""),
        status: record["status"] ?? "failed",
        appData: stringArg(record, "app_data", ""),
        workspace: stringArg(record, "workspace", ""),
        evalVersion: numberArg(record, "eval_version", 0),
        configVersion: numberArg(record, "config_version", 0),
        currentStage: stringArg(record, "current_stage", ""),
        stages: Array.isArray(record["stages"])
            ? record["stages"].map((stage) => {
                const item = asRecord(stage);
                return {
                    stage: item["stage"] ?? "runtime",
                    status: item["status"] ?? "pending",
                    attempts: [],
                    summary: stringArg(item, "summary", ""),
                    error: stringArg(item, "error", ""),
                };
            })
            : [],
        summary: stringArg(record, "summary", ""),
    };
}
function asStatusResult(value) {
    const record = asRecord(value);
    return {
        ok: record["ok"] === true,
        initialized: record["initialized"] === true,
        appData: stringArg(record, "app_data", ""),
        workspace: stringArg(record, "workspace", ""),
        runId: stringArg(record, "run_id", ""),
        status: record["status"] ?? "not_started",
        currentStage: stringArg(record, "current_stage", ""),
        evalVersion: numberArg(record, "eval_version", 0),
        configVersion: numberArg(record, "config_version", 0),
        stages: Array.isArray(record["stages"])
            ? record["stages"].map((stage) => {
                const item = asRecord(stage);
                return {
                    stage: item["stage"] ?? "runtime",
                    status: item["status"] ?? "pending",
                    attempts: [],
                    summary: stringArg(item, "summary", ""),
                    error: stringArg(item, "error", ""),
                };
            })
            : [],
        interventions: numberArg(record, "interventions", 0),
        artifacts: Array.isArray(record["artifacts"])
            ? record["artifacts"].map((check) => {
                const item = asRecord(check);
                return {
                    name: stringArg(item, "name", ""),
                    kind: item["kind"] ?? "artifact",
                    passed: item["passed"] === true,
                    detail: stringArg(item, "detail", ""),
                    path: stringArg(item, "path", ""),
                };
            })
            : [],
    };
}
function asAuditResult(value) {
    const record = asRecord(value);
    const metrics = asRecord(record["metrics"]);
    return {
        ok: record["ok"] === true,
        appData: stringArg(record, "app_data", ""),
        evalVersion: numberArg(record, "eval_version", 0),
        checks: [],
        metrics: {
            taskCompletionRate: numberArg(metrics, "taskCompletionRate", 0),
            humanInterventionBurden: numberArg(metrics, "humanInterventionBurden", 0),
            delegationCompletionCostMinutes: numberArg(metrics, "delegationCompletionCostMinutes", 0),
            maxDelegationEventMinutes: numberArg(metrics, "maxDelegationEventMinutes", 0),
            outputParityPercent: numberArg(metrics, "outputParityPercent", 0),
            reportCompileRate: numberArg(metrics, "reportCompileRate", 0),
            mediaValidityRate: numberArg(metrics, "mediaValidityRate", 0),
            rubricAgreement: numberArg(metrics, "rubricAgreement", 0),
        },
        scorecardPath: stringArg(record, "scorecard_path", ""),
        message: stringArg(record, "message", ""),
    };
}
function asConfigResult(value) {
    const record = asRecord(value);
    return {
        ok: record["ok"] === true,
        action: stringArg(record, "action", ""),
        version: numberArg(record, "version", 0),
        subagent: stringArg(record, "subagent", ""),
        files: stringList(record["files"]),
        configJson: stringArg(record, "config_json", ""),
        message: stringArg(record, "message", ""),
    };
}
function numberArg(record, key, fallback) {
    const value = record[key];
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function stringList(value) {
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}
function toSetupJson(result) {
    return {
        ok: result.ok,
        app_data: result.appData,
        workspace: result.workspace,
        config_version: result.configVersion,
        created: result.created,
        notes: result.notes,
    };
}
function toRunJson(result) {
    return {
        ok: result.ok,
        run_id: result.runId,
        status: result.status,
        app_data: result.appData,
        workspace: result.workspace,
        eval_version: result.evalVersion,
        config_version: result.configVersion,
        current_stage: result.currentStage,
        stages: result.stages.map((stage) => ({
            stage: stage.stage,
            status: stage.status,
            summary: stage.summary,
            error: stage.error,
        })),
        summary: result.summary,
    };
}
function toStatusJson(result) {
    return {
        ok: result.ok,
        initialized: result.initialized,
        app_data: result.appData,
        workspace: result.workspace,
        run_id: result.runId,
        status: result.status,
        current_stage: result.currentStage,
        eval_version: result.evalVersion,
        config_version: result.configVersion,
        stages: result.stages.map((stage) => ({
            stage: stage.stage,
            status: stage.status,
            summary: stage.summary,
            error: stage.error,
        })),
        interventions: result.interventions,
        artifacts: result.artifacts.map((check) => ({
            name: check.name,
            kind: check.kind,
            passed: check.passed,
            detail: check.detail,
            path: check.path,
        })),
    };
}
function toAuditJson(result) {
    return {
        ok: result.ok,
        app_data: result.appData,
        eval_version: result.evalVersion,
        metrics: {
            taskCompletionRate: result.metrics.taskCompletionRate,
            humanInterventionBurden: result.metrics.humanInterventionBurden,
            delegationCompletionCostMinutes: result.metrics.delegationCompletionCostMinutes,
            maxDelegationEventMinutes: result.metrics.maxDelegationEventMinutes,
            outputParityPercent: result.metrics.outputParityPercent,
            reportCompileRate: result.metrics.reportCompileRate,
            mediaValidityRate: result.metrics.mediaValidityRate,
            rubricAgreement: result.metrics.rubricAgreement,
        },
        checks: result.checks.map((check) => ({
            name: check.name,
            kind: check.kind,
            passed: check.passed,
            detail: check.detail,
            path: check.path,
        })),
        scorecard_path: result.scorecardPath,
        message: result.message,
    };
}
function toConfigJson(result) {
    return {
        ok: result.ok,
        action: result.action,
        version: result.version,
        subagent: result.subagent,
        files: result.files,
        config_json: result.configJson,
        message: result.message,
    };
}
