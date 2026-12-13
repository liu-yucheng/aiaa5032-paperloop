// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Tool definitions for the forward pass, the backward pass, and inspection. */
import { defineTool } from "@deepseek-ai/dsh-tools";
import { CLEAR_APPDATA_COMMAND_NAME, EXPORT_APPDATA_COMMAND_NAME, FEEDBACK_COMMAND_NAME, HELP_COMMAND_NAME, IMPORT_APPDATA_COMMAND_NAME, SUBAGENT_NAMES, } from "./constants.js";
import { HELP_TOPIC_IDS, answerHelpQuestion, normalizeHelpTopics, renderHelpTopicFallback, } from "./help.js";
import { errorMessage, isRecord } from "./errors.js";
import { PaperLoopService } from "./service.js";
const SUBAGENT_ENUM = ["core", ...SUBAGENT_NAMES];
/** The tool identity of each split. */
const SPLIT_TOOL_SPEC = {
    train: {
        name: "paperloop_forward",
        title: "PaperLoop training forward pass",
        description: "Run the training split: PaperLoop stages 1 to 7 for one or more paper PDF files. " +
            "Each paper gets the paper workspace " +
            "<workspace>/<timestamp>_<paper_stem>_<rerun_count>/. " +
            "The same names identify the session in <app_data>/evals/pending/ and " +
            "<app_data>/evolutions/pending/. The pass uses minimal-scale smoke runs only.",
    },
    validation: {
        name: "paperloop_validate",
        title: "PaperLoop validation forward pass",
        description: "Run the validation split: PaperLoop stages 1 to 7 for one or more paper PDF files, " +
            "without a gradient. The plugin saves the loss to <app_data>/evals/validated/ and then " +
            "keeps or rolls back <app_data>/configs_rw/. A rollback needs three consecutive worse " +
            "passes by default, and the settings page sets that number.",
    },
    test: {
        name: "paperloop_test",
        title: "PaperLoop test forward pass",
        description: "Run the test split: PaperLoop stages 1 to 7 for one or more paper PDF files, without " +
            "a gradient. The plugin saves the loss to <app_data>/evals/tested/ and reports whether " +
            "the current parameters improved.",
    },
};
/** Register all PaperLoop tools and return their disposers. */
export function registerTools(ctx, service = new PaperLoopService(ctx)) {
    return [
        ctx.tools.register(splitTool(service, "train")),
        ctx.tools.register(splitTool(service, "validation")),
        ctx.tools.register(splitTool(service, "test")),
        ctx.tools.register(backwardTool(service)),
        ctx.tools.register(resumeTool(service)),
        ctx.tools.register(feedbackTool(service)),
        ctx.tools.register(statusTool(service)),
        ctx.tools.register(auditTool(service)),
        ctx.tools.register(configTool(service)),
        ctx.tools.register(helpTool(service)),
        ctx.tools.register(clearAppDataTool(service)),
        ctx.tools.register(importAppDataTool(service)),
        ctx.tools.register(exportAppDataTool(service)),
    ];
}
/** Format one loss for a tool render. */
function lossText(value) {
    return typeof value === "number" ? value.toFixed(4) : "none";
}
function splitTool(service, split) {
    const spec = SPLIT_TOOL_SPEC[split];
    return defineTool({
        name: spec.name,
        description: spec.description,
        parameters: {
            papers: {
                type: "array",
                items: { type: "string" },
                required: true,
                description: "One or more local paper PDF paths. Send an empty list to exit.",
            },
            rubrics: {
                type: "array",
                items: { type: "string" },
                description: "Optional canonical rubric JSON paths, in the order of the papers. An empty string " +
                    "keeps the paper of that position without a rubric. The rubric is a reference and " +
                    "not an authority, and a criterion about the paper result is excluded.",
            },
            repo: {
                type: "string",
                description: "Optional Git URL or local path of the original code repository. The Runtime " +
                    "subagent finds the code link in the paper when this is empty.",
            },
            app_data: {
                type: "string",
                description: "The app-data directory. A relative path resolves against the session workspace. " +
                    "Default: the plugin setting, or ~/.dsh-aiaa5032-paperloop.",
            },
            language: {
                type: "string",
                description: "Optional language and style specification of the files under the paper workspace. " +
                    "Default: the language field of paperloop.json, which names ASD-STE100 non-strict " +
                    "mode with academic US English fallback.",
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
                    split: { type: "string" },
                    loss: { type: "number" },
                    sessions: {
                        type: "array",
                        items: {
                            type: "object",
                            additionalProperties: false,
                            properties: {
                                paper: { type: "string" },
                                rubrics: { type: "string" },
                                session_id: { type: "string" },
                                workspace: { type: "string" },
                                status: { type: "string" },
                                evaluation_directory: { type: "string" },
                                evolution_directory: { type: "string" },
                                loss: { type: "number" },
                                stages: {
                                    type: "array",
                                    items: {
                                        type: "object",
                                        additionalProperties: false,
                                        properties: {
                                            stage: { type: "string" },
                                            status: { type: "string" },
                                            summary: { type: "string" },
                                        },
                                    },
                                },
                                summary: { type: "string" },
                                error: { type: "string" },
                            },
                        },
                    },
                    report: { type: "object", additionalProperties: true },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                const sessions = asArray(record["sessions"]);
                const report = isRecord(record["report"]) ? record["report"] : undefined;
                const loss = record["loss"];
                const lines = [stringArg(record, "message", `The ${split} pass finished.`)];
                if (typeof loss === "number") {
                    lines.push(`Loss: ${loss.toFixed(4)}`);
                }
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
                if (report !== undefined) {
                    lines.push(`Decision: ${stringArg(report, "decision", stringArg(report, "verdict", ""))}`);
                }
                return [text(lines.join("\n"))];
            },
        },
        timeoutMs: 7_200_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const agent = requireAgent(exec);
            const papers = stringList(record["papers"]);
            const rubrics = stringList(record["rubrics"]);
            const options = {
                papers,
                items: pairs(papers, rubrics),
                repo: optionalString(record, "repo"),
                appData: optionalString(record, "app_data"),
                language: optionalString(record, "language"),
                force: booleanArg(record, "force", false),
            };
            const result = split === "train"
                ? await service.forward(agent, options, exec.signal)
                : split === "validation"
                    ? await service.validate(agent, options, exec.signal)
                    : await service.test(agent, options, exec.signal);
            return {
                asked: result.asked,
                app_data: result.appData,
                split,
                ...optionalNumber("loss", result.loss),
                sessions: result.sessions.map((session) => ({
                    paper: session.paper,
                    rubrics: session.rubrics,
                    session_id: session.sessionId,
                    workspace: session.workspace,
                    status: session.status,
                    evaluation_directory: session.evaluationDirectory,
                    evolution_directory: session.evolutionDirectory,
                    ...optionalNumber("loss", session.loss),
                    stages: session.stages.map((stage) => ({
                        stage: stage.id,
                        status: stage.status,
                        summary: stage.summary,
                    })),
                    summary: session.summary,
                    error: session.error,
                })),
                report: "report" in result ? (result.report ?? {}) : {},
                message: result.message,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: spec.title,
            kind: "execute",
            rawInput: args,
        }),
    });
}
function backwardTool(service) {
    return defineTool({
        name: "paperloop_backward",
        description: "Apply pending evolution plans with stage 7. The plugin lists the sessions in " +
            "<app_data>/evolutions/pending/ when no selector is given. A selector is a 1-based " +
            "session index or a session identifier. A successful pass updates " +
            "<app_data>/configs_rw/ and moves the plan and the evaluation to applied/.",
        parameters: {
            session_ids: {
                type: "array",
                items: { type: "string" },
                description: "The session indexes or identifiers to apply. Send none to list the candidates.",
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
                    pending: { type: "array", items: { type: "object", additionalProperties: true } },
                    sessions: { type: "array", items: { type: "object", additionalProperties: true } },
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
                            lines.push(`- ${numberArg(item, "index", 0)}: ` +
                                `${stringArg(item, "session_id", "")}: ${stringArg(item, "topic", "")}`);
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
        timeoutMs: 1_800_000,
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
                    index: item.index,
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
function resumeTool(service) {
    return defineTool({
        name: "paperloop_resume",
        description: "Continue one stopped PaperLoop session from the stage where it stopped. A manual " +
            "interrupt and a network failure record no human intervention. The pass keeps every " +
            "stage that already has an ok status and re-runs the stopped stage with a resume prompt.",
        parameters: {
            session_id: {
                type: "string",
                description: "A session identifier or a 1-based session index. Send none for the latest session.",
            },
            stage: {
                type: "string",
                description: "The stage to continue: runtime_setup, reproduction_code, reproduction_report, " +
                    "exploration_code, innovation_code, or innovation_report. Send none for the stage " +
                    "where the session stopped.",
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
                    stage: { type: "string" },
                    sessions: { type: "array", items: { type: "object", additionalProperties: true } },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                return [text(stringArg(record, "message", "The resume pass finished."))];
            },
        },
        timeoutMs: 7_200_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const result = await service.resume(requireAgent(exec), {
                sessionId: optionalString(record, "session_id"),
                stage: optionalString(record, "stage"),
                appData: optionalString(record, "app_data"),
            }, exec.signal);
            return {
                asked: result.asked,
                app_data: result.appData,
                stage: result.stage,
                sessions: result.sessions.map((session) => ({
                    paper: session.paper,
                    rubrics: session.rubrics,
                    session_id: session.sessionId,
                    workspace: session.workspace,
                    status: session.status,
                    evaluation_directory: session.evaluationDirectory,
                    evolution_directory: session.evolutionDirectory,
                    ...optionalNumber("loss", session.loss),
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
            title: "PaperLoop resume pass",
            kind: "execute",
            rawInput: args,
        }),
    });
}
function feedbackTool(service) {
    return defineTool({
        name: FEEDBACK_COMMAND_NAME,
        description: "Inject human feedback into pending sessions. The pass appends each feedback to " +
            "evals/pending/<session>/feedback.json, re-runs the evaluator, and rewrites the plan in " +
            "evolutions/pending/<session>/. The pass changes no parameters version.",
        parameters: {
            items: {
                type: "array",
                required: true,
                description: "One entry per session. Each entry names a pending session and one feedback text.",
                items: {
                    type: "object",
                    additionalProperties: false,
                    properties: {
                        session_id: {
                            type: "string",
                            required: true,
                            description: "A 1-based session index or a session identifier in evals/pending.",
                        },
                        feedback: {
                            type: "string",
                            required: true,
                            description: "The human feedback text. The evaluator reads it as supervision.",
                        },
                    },
                },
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
                    loss: { type: "number" },
                    sessions: { type: "array", items: { type: "object", additionalProperties: true } },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                const lines = [stringArg(record, "message", "The feedback pass finished.")];
                const loss = record["loss"];
                if (typeof loss === "number") {
                    lines.push(`Loss: ${loss.toFixed(4)}`);
                }
                for (const session of asArray(record["sessions"])) {
                    if (!isRecord(session)) {
                        continue;
                    }
                    lines.push(`- ${stringArg(session, "session_id", "(no session)")}: ` +
                        `${stringArg(session, "status", "unknown")}, ` +
                        `feedback ${stringArg(session, "feedback_id", "(none)")}, ` +
                        `loss ${lossText(session["loss"])}`);
                    if (stringArg(session, "error", "") !== "") {
                        lines.push(`  Error: ${stringArg(session, "error", "")}`);
                    }
                }
                return [text(lines.join("\n"))];
            },
        },
        timeoutMs: 7_200_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const items = [];
            for (const entry of asArray(record["items"])) {
                if (!isRecord(entry)) {
                    continue;
                }
                items.push({
                    sessionId: stringArg(entry, "session_id", ""),
                    feedback: stringArg(entry, "feedback", ""),
                });
            }
            const result = await service.feedback(requireAgent(exec), { items, appData: stringArg(record, "app_data", "") }, exec.signal);
            return {
                asked: result.asked,
                app_data: result.appData,
                ...optionalNumber("loss", result.loss),
                sessions: result.sessions.map((session) => ({
                    session_id: session.sessionId,
                    status: session.status,
                    feedback_id: session.feedbackId,
                    ...optionalNumber("loss", session.loss),
                    evaluation_directory: session.evaluationDirectory,
                    evolution_directory: session.evolutionDirectory,
                    summary: session.summary,
                    error: session.error,
                })),
                message: result.message,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop feedback",
            kind: "execute",
            rawInput: args,
        }),
    });
}
function statusTool(service) {
    return defineTool({
        name: "paperloop_status",
        description: "Show the parameters version, the best validation loss, the latest loss of each split, " +
            "the pending gradients, and the latest PaperLoop session. This tool starts no subagent.",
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
                    pending: { type: "array", items: { type: "object", additionalProperties: true } },
                    last_session: { type: "object", additionalProperties: true },
                    training: { type: "object", additionalProperties: true },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                const last = isRecord(record["last_session"]) ? record["last_session"] : undefined;
                const training = isRecord(record["training"]) ? record["training"] : undefined;
                const lines = [stringArg(record, "message", "")];
                if (training !== undefined) {
                    lines.push(`Parameters: v${numberArg(training, "config_version", 0)}`);
                    lines.push(`Best validation loss: ${lossText(training["best_validation_loss"])}`);
                    const lastLoss = isRecord(training["last_loss"]) ? training["last_loss"] : undefined;
                    if (lastLoss !== undefined) {
                        lines.push(`Last loss: train ${lossText(lastLoss["train"])}, ` +
                            `validation ${lossText(lastLoss["validation"])}, ` +
                            `test ${lossText(lastLoss["test"])}`);
                    }
                    const checkpoints = [];
                    for (const entry of asArray(training["checkpoints"])) {
                        if (isRecord(entry)) {
                            checkpoints.push(entry);
                        }
                    }
                    if (checkpoints.length > 0) {
                        lines.push("Checkpoints:");
                        for (const checkpoint of checkpoints.slice(-8)) {
                            lines.push(`- v${numberArg(checkpoint, "version", 0)} (${stringArg(checkpoint, "kind", "")}): ` +
                                `train ${lossText(checkpoint["training_loss"])}, ` +
                                `validation ${lossText(checkpoint["validation_loss"])}`);
                        }
                    }
                }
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
                training: {
                    config_version: result.training.configVersion,
                    ...optionalNumber("best_version", result.training.bestVersion),
                    ...optionalNumber("best_validation_loss", result.training.bestValidationLoss),
                    last_loss: {
                        ...optionalNumber("train", result.training.lastLoss.train),
                        ...optionalNumber("validation", result.training.lastLoss.validation),
                        ...optionalNumber("test", result.training.lastLoss.test),
                    },
                    checkpoints: result.training.checkpoints,
                },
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
        description: "Recompute TCR, HIB, DCC, report render rate, asset validity, and output parity from the " +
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
                    metrics: { type: "array", items: { type: "object", additionalProperties: true } },
                    checks: { type: "array", items: { type: "object", additionalProperties: true } },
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
function helpTool(service) {
    return defineTool({
        name: HELP_COMMAND_NAME,
        description: "Print the PaperLoop command list and the live state of this machine. With topics, a " +
            "subagent writes a detailed page for those topics. Use this tool when the " +
            "/paperloop_help command is not available in the chat session.",
        parameters: {
            topics: {
                type: "string",
                description: "Comma-separated topics for a detailed page: forward, backward, validate, test, " +
                    "feedback, help, clear, settings, scale, layout, exploration, evaluation, " +
                    "evolution, troubleshooting. Empty: the command list.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    text: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                return [text(stringArg(record, "text", ""))];
            },
        },
        timeoutMs: 240_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const raw = stringArg(record, "topics", "").trim();
            const snapshot = await service.helpSnapshot();
            if (raw === "") {
                return { text: answerHelpQuestion("", snapshot) };
            }
            const accepted = normalizeHelpTopics(raw);
            if (accepted.topics.length === 0) {
                return {
                    text: `No accepted topic in "${raw}". The topics are: ${HELP_TOPIC_IDS.join(", ")}.`,
                };
            }
            try {
                return {
                    text: await service.helpTopics(accepted.topics, exec.agent, exec.signal),
                };
            }
            catch (error) {
                return {
                    text: `The detailed page is unavailable: ${errorMessage(error)}
` +
                        renderHelpTopicFallback(accepted.topics, snapshot),
                };
            }
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop help",
            kind: "read",
            rawInput: args,
        }),
    });
}
function clearAppDataTool(service) {
    return defineTool({
        name: CLEAR_APPDATA_COMMAND_NAME,
        description: "Delete the PaperLoop app data and restore the packaged seed. Without confirm, the " +
            "tool reports what a reset would delete and changes nothing. Use this tool when the " +
            "/paperloop_clear_appdata command is not available in the chat session.",
        parameters: {
            confirm: {
                type: "boolean",
                description: "Delete the app data and restore the packaged seed.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    app_data: { type: "string" },
                    confirmed: { type: "boolean" },
                    sessions: { type: "number" },
                    pending_evolutions: { type: "number" },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                return [
                    text([
                        stringArg(record, "message", ""),
                        `App data: ${stringArg(record, "app_data", "")}`,
                    ].join("\n")),
                ];
            },
        },
        timeoutMs: 60_000,
        execute: async (args) => {
            const record = requireRecord(args);
            const confirmed = record["confirm"] === true;
            if (!confirmed) {
                const inventory = await service.appDataInventory();
                return {
                    app_data: inventory.appData,
                    confirmed: false,
                    sessions: inventory.sessions,
                    pending_evolutions: inventory.pendingEvolutions,
                    message: "No file changed. Call this tool with confirm true to reset the app data.",
                };
            }
            const inventory = await service.factoryResetAppData();
            return {
                app_data: inventory.appData,
                confirmed: true,
                sessions: inventory.sessions,
                pending_evolutions: inventory.pendingEvolutions,
                message: "PaperLoop factory reset is complete.",
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop factory reset",
            kind: "edit",
            rawInput: args,
        }),
    });
}
function importAppDataTool(service) {
    return defineTool({
        name: IMPORT_APPDATA_COMMAND_NAME,
        description: "Check one app-data ZIP file or directory, and then apply it to the PaperLoop app-data " +
            "directory. The tool refuses a source that is not valid and compatible PaperLoop app " +
            "data, and it changes no file in that case. Use this tool when the " +
            "/paperloop_import_appdata command is not available in the chat session.",
        parameters: {
            source: {
                type: "string",
                required: true,
                description: "The path of one app-data ZIP file or one app-data directory. A relative path " +
                    "resolves against the session workspace.",
            },
        },
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    app_data: { type: "string" },
                    source: { type: "string" },
                    imported: { type: "boolean" },
                    replaced: { type: "boolean" },
                    sessions: { type: "number" },
                    pending_evolutions: { type: "number" },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                return [
                    text([
                        stringArg(record, "message", ""),
                        `Source: ${stringArg(record, "source", "")}`,
                        `App data: ${stringArg(record, "app_data", "")}`,
                    ].join("\n")),
                ];
            },
        },
        timeoutMs: 300_000,
        execute: async (args, exec) => {
            const record = requireRecord(args);
            const source = stringArg(record, "source", "").trim();
            if (source === "") {
                throw new Error("The tool needs the path of one app-data ZIP file or directory.");
            }
            const result = await service.importAppData(requireAgent(exec), source);
            return {
                app_data: result.appData,
                source: result.source,
                imported: true,
                replaced: result.replaced,
                sessions: result.report.sessions,
                pending_evolutions: result.report.pendingEvolutions,
                message: `PaperLoop app data is imported from ${result.source}. ` +
                    `Files written: ${result.written}.`,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop app data import",
            kind: "edit",
            rawInput: args,
        }),
    });
}
function exportAppDataTool(service) {
    return defineTool({
        name: EXPORT_APPDATA_COMMAND_NAME,
        description: "Package the PaperLoop app-data directory into one ZIP file in the session workspace. " +
            "The file name is <timestamp>_paperloop-app-data.zip. The archive leaves out the " +
            "shared download cache. Use this tool when the /paperloop_export_appdata command is " +
            "not available in the chat session.",
        parameters: {},
        output: {
            schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    app_data: { type: "string" },
                    file: { type: "string" },
                    entries: { type: "number" },
                    bytes: { type: "number" },
                    archive_bytes: { type: "number" },
                    skipped_cache: { type: "boolean" },
                    message: { type: "string" },
                },
            },
            render: (_args, value) => {
                const record = asRecord(value);
                return [
                    text([
                        stringArg(record, "message", ""),
                        `Archive: ${stringArg(record, "file", "")}`,
                        `App data: ${stringArg(record, "app_data", "")}`,
                    ].join("\n")),
                ];
            },
        },
        timeoutMs: 300_000,
        execute: async (_args, exec) => {
            const result = await service.exportAppData(requireAgent(exec));
            return {
                app_data: result.appData,
                file: result.file,
                entries: result.entries,
                bytes: result.bytes,
                archive_bytes: result.archiveBytes,
                skipped_cache: result.skippedCache,
                message: `PaperLoop app data is exported to ${result.file}. ` +
                    `Files: ${result.entries}.`,
            };
        },
        presentCall: (args) => ({
            card: "generic",
            title: "PaperLoop app data export",
            kind: "edit",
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
/**
 * One optional numeric output field.
 *
 * The host accepts lossless JSON only, and an `undefined` property is not lossless JSON. The
 * function returns a fragment with the key when the value is a number, and an empty fragment
 * otherwise, so an absent value omits the key.
 */
function optionalNumber(key, value) {
    return typeof value === "number" ? { [key]: value } : {};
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
/**
 * Pair each paper with the rubric of the same position.
 *
 * An empty rubric keeps the paper without a reference, so a caller can pass one rubric for a
 * second paper and none for the first.
 */
function pairs(papers, rubrics) {
    return papers.map((paper, index) => {
        const rubric = rubrics[index] ?? "";
        return rubric.trim() === "" ? { paper } : { paper, rubrics: rubric };
    });
}
function stringList(value) {
    return Array.isArray(value)
        ? value.filter((item) => typeof item === "string")
        : [];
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
