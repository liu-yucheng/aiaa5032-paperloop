// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Tool definitions for the forward pass, the backward pass, and inspection. */
import { defineTool } from "@deepseek-ai/dsh-tools";
import { SUBAGENT_NAMES } from "./constants.js";
import { isRecord } from "./errors.js";
import { PaperLoopService } from "./service.js";
const SUBAGENT_ENUM = ["core", ...SUBAGENT_NAMES];
/** Register all PaperLoop tools and return their disposers. */
export function registerTools(ctx, service = new PaperLoopService(ctx)) {
    return [
        ctx.tools.register(forwardTool(service)),
        ctx.tools.register(backwardTool(service)),
        ctx.tools.register(statusTool(service)),
        ctx.tools.register(auditTool(service)),
        ctx.tools.register(configTool(service)),
    ];
}
function forwardTool(service) {
    return defineTool({
        name: "paperloop_forward",
        description: "Run PaperLoop stages 1 to 6 for one or more paper PDF files. Each paper gets the " +
            "sub-workspace <workspace>/<paper_basename>/. The plugin saves the self-evaluation to " +
            "<app_data>/evals/pending/ and the evolution plan to <app_data>/evolutions/pending/. " +
            "The pass uses minimal-scale smoke runs only.",
        parameters: {
            papers: {
                type: "array",
                items: { type: "string" },
                required: true,
                description: "One or more local paper PDF paths. Send an empty list to exit.",
            },
            repo: {
                type: "string",
                description: "Optional Git URL or local path of the original code repository. The Runtime " +
                    "subagent finds the code link in the paper when this is empty.",
            },
            language: {
                type: "string",
                enum: ["en", "zh"],
                description: "The report language. Default: the value in paperloop.json.",
            },
            app_data: {
                type: "string",
                description: "The app-data directory. A relative path resolves against the session workspace. " +
                    "Default: the plugin setting, or ~/.dsh-aiaa5032-paperloop.",
            },
            force: {
                type: "boolean",
                description: "Rerun a stage that already has an ok status.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    asked: { type: "boolean" },
                    app_data: { type: "string" },
                    sessions: { type: "array", items: { type: "object", additionalProperties: false } },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                const sessions = asArray(record["sessions"]);
                const lines = [stringArg(record, "message", "The forward pass finished.")];
                for (const session of sessions) {
                    if (!isRecord(session)) {
                        continue;
                    }
                    lines.push(`- ${stringArg(session, "session_id", "(no session)")}: ` +
                        `${stringArg(session, "status", "unknown")} at ` +
                        `${stringArg(session, "workspace", "")}`);
                    if (stringArg(session, "error", "") !== "") {
                        lines.push(`  Error: ${stringArg(session, "error", "")}`);
                    }
                }
                return [text(lines.join("\n"))];
            },
        },
        timeoutMs: 1_800_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.forward(requireAgent(exec), {
                papers: stringList(record["papers"]),
                repo: optionalString(record, "repo"),
                language: languageArg(record, "language"),
                appData: optionalString(record, "app_data"),
                force: booleanArg(record, "force", false),
            }, exec.signal);
            return {
                asked: result.asked,
                app_data: result.appData,
                sessions: result.sessions.map((session) => ({
                    paper: session.paper,
                    session_id: session.sessionId,
                    workspace: session.workspace,
                    status: session.status,
                    evaluation_directory: session.evaluationDirectory,
                    evolution_directory: session.evolutionDirectory,
                    stages: session.stages.map((stage) => ({
                        stage: stage.id,
                        status: stage.status,
                        summary: stage.summary,
                    })),
                    summary: session.summary,
                    error: session.error,
                })),
                message: result.message,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop forward pass",
            kind: "execute",
            rawInput: args,
        }),
    });
}
function backwardTool(service) {
    return defineTool({
        name: "paperloop_backward",
        description: "Apply pending evolution plans with stage 7. The plugin lists the sessions in " +
            "<app_data>/evolutions/pending/ when no identifier is given. A successful pass " +
            "updates <app_data>/configs_rw/ and moves the plan and the evaluation to applied/.",
        parameters: {
            session_ids: {
                type: "array",
                items: { type: "string" },
                description: "The session identifiers to apply. Send none to list the candidates.",
            },
            all: {
                type: "boolean",
                description: "Apply every pending evolution plan.",
            },
            app_data: {
                type: "string",
                description: "The app-data directory. Default: the plugin setting.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    asked: { type: "boolean" },
                    app_data: { type: "string" },
                    pending: { type: "array", items: { type: "object", additionalProperties: false } },
                    sessions: { type: "array", items: { type: "object", additionalProperties: false } },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                const pending = asArray(record["pending"]);
                const sessions = asArray(record["sessions"]);
                const lines = [stringArg(record, "message", "The backward pass finished.")];
                if (pending.length > 0) {
                    lines.push("Pending plans:");
                    for (const item of pending) {
                        if (isRecord(item)) {
                            lines.push(`- ${stringArg(item, "session_id", "")}: ${stringArg(item, "topic", "")}`);
                        }
                    }
                }
                for (const session of sessions) {
                    if (isRecord(session)) {
                        lines.push(`- applied ${stringArg(session, "session_id", "")}: ` +
                            `${stringArg(session, "status", "unknown")}, ` +
                            `configuration v${numberArg(session, "config_version", 0)}`);
                    }
                }
                return [text(lines.join("\n"))];
            },
        },
        timeoutMs: 600_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.backward(requireAgent(exec), {
                sessionIds: stringList(record["session_ids"]),
                all: booleanArg(record, "all", false),
                appData: optionalString(record, "app_data"),
            }, exec.signal);
            return {
                asked: result.asked,
                app_data: result.appData,
                pending: result.pending.map((item) => ({
                    session_id: item.sessionId,
                    topic: item.topic,
                    paper: item.paper,
                    workspace: item.workspace,
                    directory: item.directory,
                    evaluation_directory: item.evaluationDirectory,
                    created_at: item.createdAt,
                    proposed_changes: item.proposedChanges,
                })),
                sessions: result.sessions.map((session) => ({
                    session_id: session.sessionId,
                    topic: session.topic,
                    status: session.status,
                    config_version: session.configVersion,
                    summary: session.summary,
                    error: session.error,
                })),
                message: result.message,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop backward pass",
            kind: "execute",
            rawInput: args,
        }),
    });
}
function statusTool(service) {
    return defineTool({
        name: "paperloop_status",
        description: "Show the pending evolution plans and the latest PaperLoop session. This tool does not " +
            "start a subagent.",
        parameters: {
            app_data: {
                type: "string",
                description: "The app-data directory. Default: the plugin setting.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    app_data: { type: "string" },
                    workspace: { type: "string" },
                    pending: { type: "array", items: { type: "object", additionalProperties: false } },
                    last_session: { type: "object", additionalProperties: true },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                const last = isRecord(record["last_session"]) ? record["last_session"] : undefined;
                const lines = [stringArg(record, "message", "")];
                if (last !== undefined) {
                    lines.push(`Last session: ${stringArg(last, "session_id", "")}`);
                    lines.push(`Status: ${stringArg(last, "status", "")}`);
                    lines.push(`Workspace: ${stringArg(last, "workspace", "")}`);
                }
                return [text(lines.join("\n"))];
            },
        },
        timeoutMs: 60_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.status(requireAgent(exec), stringArg(record, "app_data", ""));
            return {
                app_data: result.appData,
                workspace: result.workspace,
                pending: result.pendingEvolutions.map((item) => ({
                    session_id: item.sessionId,
                    topic: item.topic,
                    created_at: item.createdAt,
                    proposed_changes: item.proposedChanges,
                })),
                last_session: result.lastSession ?? {},
                message: result.message,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop status",
            kind: "read",
            rawInput: args,
        }),
    });
}
function auditTool(service) {
    return defineTool({
        name: "paperloop_audit",
        description: "Recompute TCR, HIB, DCC, report compile rate, media validity, and output parity from the " +
            "files on disk. It writes scores.json and scores.md to the session evaluation directory.",
        parameters: {
            app_data: {
                type: "string",
                description: "The app-data directory. Default: the plugin setting.",
            },
            session_id: {
                type: "string",
                description: "The session identifier. Default: the latest session.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    ok: { type: "boolean" },
                    app_data: { type: "string" },
                    session_id: { type: "string" },
                    report_path: { type: "string" },
                    metrics: { type: "array", items: { type: "object", additionalProperties: false } },
                    checks: { type: "array", items: { type: "object", additionalProperties: false } },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                const lines = [stringArg(record, "message", "")];
                for (const metric of asArray(record["metrics"])) {
                    if (isRecord(metric)) {
                        lines.push(`- ${stringArg(metric, "name", "")}: ${numberArg(metric, "value", 0)} ` +
                            `(target ${numberArg(metric, "target", 0)})`);
                    }
                }
                return [text(lines.join("\n"))];
            },
        },
        timeoutMs: 120_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.audit(requireAgent(exec), stringArg(record, "app_data", ""), stringArg(record, "session_id", ""));
            return {
                ok: result.ok,
                app_data: result.appData,
                session_id: result.sessionId,
                report_path: result.reportPath,
                metrics: result.scorecard.metrics.map((metric) => ({
                    name: metric.name,
                    value: metric.value,
                    target: metric.target,
                    unit: metric.unit,
                    ok: metric.ok,
                    detail: metric.detail,
                })),
                checks: result.scorecard.artifacts.map((check) => ({
                    name: check.name,
                    ok: check.ok,
                    detail: check.detail,
                })),
                message: result.message,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "Audit PaperLoop files",
            kind: "read",
            rawInput: args,
        }),
    });
}
function configTool(service) {
    return defineTool({
        name: "paperloop_config",
        description: "Show, validate, list, or write PaperLoop configuration. The core configuration is " +
            "read-only. A write creates the next configuration revision for one subagent.",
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
                description: "The app-data directory. Default: the plugin setting.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    subagent: { type: "string" },
                    version: { type: "number" },
                    value: { type: "object", additionalProperties: true },
                    warnings: { type: "array", items: { type: "string" } },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                return [
                    text([
                        stringArg(record, "message", ""),
                        `Subagent: ${stringArg(record, "subagent", "core")}`,
                        `Configuration revision: v${numberArg(record, "version", 0)}`,
                    ].join("\n")),
                ];
            },
        },
        timeoutMs: 60_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.config(requireAgent(exec), stringArg(record, "action", "show"), stringArg(record, "app_data", ""), stringArg(record, "subagent", ""), stringArg(record, "value", ""));
            return {
                subagent: result.subagent,
                version: result.version,
                value: result.value,
                warnings: result.warnings,
                message: result.message,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop configuration",
            kind: "read",
            rawInput: args,
        }),
    });
}
function requireRecord(args) {
    if (!isRecord(args)) {
        throw new Error("The tool arguments must be an object.");
    }
    return args;
}
function requireAgent(exec) {
    if (exec.agent === undefined) {
        throw new Error("This PaperLoop tool needs an active agent session.");
    }
    return exec.agent;
}
function optionalString(record, key) {
    const value = record[key];
    return typeof value === "string" ? value : "";
}
function stringArg(record, key, fallback) {
    const value = record[key];
    return typeof value === "string" ? value : fallback;
}
function booleanArg(record, key, fallback) {
    const value = record[key];
    return typeof value === "boolean" ? value : fallback;
}
function numberArg(record, key, fallback) {
    const value = record[key];
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function stringList(value) {
    return Array.isArray(value)
        ? value.filter((item) => typeof item === "string")
        : [];
}
function languageArg(record, key) {
    const value = record[key];
    return value === "en" || value === "zh" ? value : undefined;
}
function asRecord(value) {
    return isRecord(value) ? value : {};
}
function asArray(value) {
    return Array.isArray(value) ? value : [];
}
function text(value) {
    return { type: "text", text: value };
}
