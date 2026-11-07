// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Seven-stage orchestration with bounded retries and durable state. */
import path from "node:path";
import { INTERVENTION_LABELS, INTERVENTION_WEIGHTS, STAGE_IDS, STAGE_INDEX, STATE_SCHEMA_VERSION, SUBAGENT_NAMES, defaultSubagentConfig, } from "./constants.js";
import { PaperLoopError, errorMessage, isRecord } from "./errors.js";
import { ensureDir, listFiles, pathExists, readJsonFile, validatePdf, writeJsonFile, } from "./files.js";
import { latestVersion, loadSubagentConfig, nextVersion } from "./config.js";
import { toPromptPath } from "./paths.js";
import { renderStagePrompt } from "./prompts.js";
import { runStageSubagent } from "./subagents.js";
import { resolveStageTimeLimit } from "./timeLimits.js";
/** Create the initial record map for a new run. */
export function initialStageRecords() {
    const records = {};
    for (const id of STAGE_IDS) {
        records[id] = {
            id,
            status: "pending",
            attempts: [],
            startedAt: "",
            endedAt: "",
            summary: "",
            error: "",
        };
    }
    return records;
}
/** Build a fresh run state. */
export async function createRunState(layout, paper, repo, language) {
    const evalVersion = Math.max(1, (await latestVersion(layout.evals)) + 1);
    const configVersion = Math.max(1, await latestVersion(layout.configsReadWrite));
    const now = new Date().toISOString();
    return {
        schemaVersion: STATE_SCHEMA_VERSION,
        runId: createRunId(),
        status: "running",
        appData: layout.appData,
        workspace: layout.workspace,
        paper,
        repo,
        language,
        evalVersion,
        configVersion,
        createdAt: now,
        updatedAt: now,
        currentStage: "",
        stages: initialStageRecords(),
        interventions: [],
        notes: [],
    };
}
/** Read the current run state. Return undefined when the file is absent or invalid. */
export async function readRunState(layout) {
    const value = await readJsonFile(layout.currentRunFile);
    if (value === undefined || !isRecord(value) || value.schemaVersion !== STATE_SCHEMA_VERSION) {
        return undefined;
    }
    if (typeof value.runId !== "string" || !isRecord(value.stages)) {
        return undefined;
    }
    return value;
}
/** Save the current run state. */
export async function saveRunState(layout, state) {
    await ensureDir(layout.state);
    await writeJsonFile(layout.currentRunFile, state);
}
/** Run the paper loop for a list of stages. */
export class PaperLoopRunner {
    options;
    startedMs;
    constructor(options) {
        this.options = options;
        this.startedMs = Date.now();
    }
    /** Execute the given stages in order and return the run summary. */
    async run(stages) {
        const { state } = this.options;
        state.status = "running";
        state.updatedAt = new Date().toISOString();
        await saveRunState(this.options.layout, state);
        for (const stage of stages) {
            if (this.options.signal.aborted) {
                state.status = "cancelled";
                break;
            }
            const existing = state.stages[stage.id];
            if (!this.options.force && existing.status === "ok") {
                continue;
            }
            if (isDisabled(stage, this.options.rsi)) {
                const record = {
                    id: stage.id,
                    status: "skipped",
                    attempts: [],
                    startedAt: new Date().toISOString(),
                    endedAt: new Date().toISOString(),
                    summary: disabledReason(stage, this.options.rsi),
                    error: "",
                };
                state.stages[stage.id] = record;
                await saveRunState(this.options.layout, state);
                continue;
            }
            if (this.isBeyondDeadline()) {
                state.status = "failed";
                state.notes.push(`The run exceeded the ${this.options.paperloop.maxRunMinutes}-minute wall-clock budget.`);
                break;
            }
            state.currentStage = stage.id;
            state.updatedAt = new Date().toISOString();
            await saveRunState(this.options.layout, state);
            const record = await this.runStage(stage);
            state.stages[stage.id] = record;
            state.updatedAt = new Date().toISOString();
            await saveRunState(this.options.layout, state);
            if (record.status === "blocked") {
                state.status = "blocked";
                break;
            }
            if (record.status === "failed") {
                state.status = "failed";
                break;
            }
            if (record.status === "cancelled") {
                state.status = "cancelled";
                break;
            }
        }
        state.currentStage = "";
        if (state.status === "running") {
            state.status = "completed";
        }
        state.updatedAt = new Date().toISOString();
        await saveRunState(this.options.layout, state);
        const finalResults = stages.map((stage) => toExecutionResult(state.stages[stage.id]));
        const completed = STAGE_IDS.filter((id) => state.stages[id].status === "ok").length;
        const stoppedAt = STAGE_IDS.map((id) => state.stages[id]).find((record) => record.status === "blocked" || record.status === "failed");
        const summary = state.status === "completed"
            ? `The run completed ${completed} of ${STAGE_IDS.length} stages.`
            : `The run ended ${state.status} after ${completed} of ${STAGE_IDS.length} stages. ` +
                `Stopped stage: ${stoppedAt?.summary ?? "none"}.`;
        return {
            ok: state.status === "completed",
            runId: state.runId,
            status: state.status,
            appData: state.appData,
            workspace: state.workspace,
            evalVersion: state.evalVersion,
            configVersion: state.configVersion,
            currentStage: stoppedAt?.id ?? "",
            stages: finalResults,
            summary,
        };
    }
    isBeyondDeadline() {
        return Date.now() - this.startedMs > this.options.paperloop.maxRunMinutes * 60_000;
    }
    async runStage(stage) {
        const { state, rsi } = this.options;
        const maxAttempts = Math.max(1, rsi.maxRetries + 1);
        const attempts = [];
        const record = {
            id: stage.id,
            status: "running",
            attempts,
            startedAt: new Date().toISOString(),
            endedAt: "",
            summary: "",
            error: "",
        };
        for (let attemptNumber = 1; attemptNumber <= maxAttempts; attemptNumber += 1) {
            if (this.options.signal.aborted) {
                record.status = "cancelled";
                record.error = "The run was cancelled.";
                break;
            }
            const loaded = await loadSubagentConfig(this.options.layout, stage.subagent);
            const config = loaded.value ?? defaultSubagentConfig(stage.subagent);
            const timeLimitSeconds = resolveStageTimeLimit(stage.id, rsi, this.options.timeLimitOverrides ?? {});
            const prompt = renderStagePrompt({
                stage,
                config,
                rsi,
                paperloop: this.options.paperloop,
                layout: this.options.layout,
                runId: state.runId,
                configVersion: state.configVersion,
                attempt: attemptNumber,
                maxAttempts,
                timeLimitSeconds,
                paper: state.paper,
                repository: state.repo,
                previousStages: this.previousStages(stage.id),
                interventions: state.interventions,
                extraNotes: this.attemptNotes(stage, attemptNumber, record),
            });
            this.log(`${stage.id}: attempt ${attemptNumber}/${maxAttempts} started with ${config.name} configuration.`);
            const startedAt = new Date().toISOString();
            const startedMs = Date.now();
            let attempt;
            try {
                const outcome = await runStageSubagent({
                    ctx: this.options.ctx,
                    parent: this.options.agent,
                    stage,
                    config,
                    paperloop: this.options.paperloop,
                    layout: this.options.layout,
                    prompt,
                    timeLimitSeconds,
                    signal: this.options.signal,
                });
                const parsed = parseStageResult(outcome.structured, outcome.resultText);
                const validation = await this.validateStage(stage, state);
                const status = combineStatus(parsed, validation);
                attempt = {
                    attempt: attemptNumber,
                    status,
                    startedAt,
                    endedAt: new Date().toISOString(),
                    durationMilliseconds: Date.now() - startedMs,
                    childId: outcome.childId,
                    provider: outcome.provider,
                    summary: parsed.summary,
                    error: status === "ok" ? "" : parsed.retryReason,
                    resultText: truncate(outcome.resultText, 4000),
                    tokenUsage: outcome.tokenUsage,
                };
                if (status === "ok") {
                    record.status = "ok";
                    record.summary = validation.passed ? parsed.summary : validation.summary;
                }
                else if (status === "blocked") {
                    record.status = "blocked";
                    record.summary = parsed.summary;
                    record.error = parsed.retryReason;
                }
                else {
                    record.status = attemptNumber < maxAttempts ? "retry" : "failed";
                    record.summary = parsed.summary;
                    record.error = validation.passed
                        ? parsed.retryReason
                        : `${parsed.retryReason} ${validation.summary}`.trim();
                }
            }
            catch (error) {
                const message = errorMessage(error);
                const timedOut = error instanceof PaperLoopError && error.code === "STAGE_TIMEOUT";
                attempt = {
                    attempt: attemptNumber,
                    status: timedOut || attemptNumber >= maxAttempts ? "failed" : "retry",
                    startedAt,
                    endedAt: new Date().toISOString(),
                    durationMilliseconds: Date.now() - startedMs,
                    childId: "",
                    provider: "",
                    summary: "",
                    error: message,
                    resultText: "",
                };
                record.status = attempt.status;
                record.summary = `The stage stopped with an error: ${message}`;
                record.error = message;
                if (timedOut) {
                    break;
                }
            }
            attempts.push(attempt);
            await this.writeHistory(stage, attempt);
            this.log(`${stage.id}: attempt ${attemptNumber} ended ${attempt.status}.`);
            if (record.status === "retry") {
                state.notes.push(`${stage.id} attempt ${attemptNumber} asked for a retry: ${record.error}`);
                await saveRunState(this.options.layout, state);
                continue;
            }
            break;
        }
        record.endedAt = new Date().toISOString();
        if (record.status === "blocked") {
            this.recordIntervention(stage.id, record.error);
        }
        else if (record.status === "failed" && record.error !== "") {
            this.recordIntervention(stage.id, record.error);
        }
        return record;
    }
    async validateStage(stage, state) {
        const layout = this.options.layout;
        const missing = [];
        switch (stage.id) {
            case "runtime": {
                if (!(await pathExists(layout.originalSource))) {
                    missing.push("the original code source directory");
                }
                else {
                    const notes = path.join(layout.originalCode, "RUNTIME_NOTES.md");
                    if (!(await pathExists(notes))) {
                        missing.push("RUNTIME_NOTES.md");
                    }
                }
                if (!(await hasValidPaper(layout.originalPaper))) {
                    missing.push("a paper PDF in the original paper directory");
                }
                break;
            }
            case "reprod_code":
                await requireNonEmpty(layout.reproductionSource, "reproduction source files", missing);
                await requireNonEmpty(layout.reproductionOutput, "reproduction output files", missing);
                await requireFile(path.join(layout.reproductionCode, "run_manifest.json"), "run_manifest.json", missing);
                break;
            case "reprod_report":
                await requireReport(layout.reproductionReport, "reproduction report", missing);
                break;
            case "innov_code":
                await requireNonEmpty(layout.innovationSource, "innovation source files", missing);
                await requireNonEmpty(layout.innovationOutput, "innovation output files", missing);
                await requireFile(path.join(layout.innovationCode, "run_manifest.json"), "run_manifest.json", missing);
                break;
            case "innov_report":
                await requireReport(layout.innovationReport, "innovation report", missing);
                break;
            case "self_eval":
                await requireFile(path.join(layout.evals, `v${state.evalVersion}`, "evals.json"), "evals.json", missing);
                break;
            case "self_evolve": {
                const revision = path.join(layout.configsReadWrite, `v${state.configVersion + 1}`);
                if (!(await pathExists(revision))) {
                    missing.push(`configuration revision v${state.configVersion + 1}`);
                    break;
                }
                if (!(await pathExists(path.join(revision, "EVOLUTION.md")))) {
                    missing.push("EVOLUTION.md in the new configuration revision");
                }
                for (const name of SUBAGENT_NAMES) {
                    for (const file of ["config.json", "prompt.md"]) {
                        const candidate = path.join(revision, name, file);
                        if (!(await pathExists(candidate))) {
                            missing.push(`${name}/${file} in the new configuration revision`);
                        }
                    }
                }
                break;
            }
            default:
                break;
        }
        return {
            passed: missing.length === 0,
            summary: missing.length === 0
                ? `The required artifacts of ${stage.id} are present.`
                : `Missing: ${missing.join(", ")}.`,
            missing,
        };
    }
    previousStages(current) {
        const currentIndex = STAGE_INDEX[current];
        return STAGE_IDS.filter((id) => STAGE_INDEX[id] < currentIndex).map((id) => this.options.state.stages[id]);
    }
    attemptNotes(stage, attemptNumber, record) {
        const notes = [];
        if (attemptNumber > 1) {
            notes.push(`This is attempt ${attemptNumber}. The previous attempt did not produce a valid result. ` +
                `The plugin validation reported: ${record.error}`);
        }
        if (stage.id === "self_eval") {
            notes.push(`Write the evaluation to \`${toPromptPath(this.options.layout.evals)}/v${this.options.state.evalVersion}\`.`);
        }
        if (stage.id === "self_evolve") {
            notes.push(`Write the next configuration to a new revision ` +
                `\`${toPromptPath(this.options.layout.configsReadWrite)}/v${this.options.state.configVersion + 1}\`.`);
        }
        return notes;
    }
    recordIntervention(stage, reason) {
        const { state } = this.options;
        const kind = inferInterventionKind(reason);
        const event = {
            id: `int-${Date.now()}-${state.interventions.length + 1}`,
            kind,
            stage,
            at: new Date().toISOString(),
            minutes: 0,
            note: `${INTERVENTION_LABELS[kind]} at ${stage}: ${truncate(reason, 500)}`,
            resolved: false,
        };
        state.interventions.push(event);
        state.notes.push(`Weight ${INTERVENTION_WEIGHTS[kind]} recorded for ${kind} at ${stage}.`);
    }
    async writeHistory(stage, attempt) {
        const directory = path.join(this.options.layout.history, historyFolder(this.options.state));
        await ensureDir(directory);
        const file = path.join(directory, `${stage.historyName}.json`);
        const previous = (await readJsonFile(file)) ?? [];
        const entries = Array.isArray(previous) ? previous : [];
        entries.push({
            schemaVersion: STATE_SCHEMA_VERSION,
            runId: this.options.state.runId,
            stage: stage.id,
            subagent: stage.subagent,
            ...attempt,
        });
        await writeJsonFile(file, entries);
    }
    log(message) {
        this.options.ctx.logger?.info(`[paperloop] ${message}`);
    }
}
function isDisabled(stage, rsi) {
    if (stage.id === "self_eval") {
        return !rsi.self_evaluation_enabled;
    }
    if (stage.id === "self_evolve") {
        return !rsi.self_evolution_enabled;
    }
    return false;
}
function disabledReason(stage, rsi) {
    if (stage.id === "self_eval") {
        return "Self-evaluation is disabled in the read-only rsi.json.";
    }
    if (stage.id === "self_evolve") {
        return rsi.self_evaluation_enabled
            ? "Self-evolution is disabled in the read-only rsi.json."
            : "Self-evolution requires self-evaluation.";
    }
    return `${stage.id} is disabled.`;
}
function isBeyondDeadline(state, maxRunMinutes) {
    const started = Date.parse(state.createdAt);
    return Number.isFinite(started) && Date.now() - started > maxRunMinutes * 60_000;
}
async function requireNonEmpty(directory, label, missing) {
    const check = await directoryHasFile(directory);
    if (!check) {
        missing.push(label);
    }
}
async function requireFile(file, label, missing) {
    if (!(await pathExists(file))) {
        missing.push(label);
    }
}
async function requireReport(directory, label, missing) {
    if (!(await pathExists(path.join(directory, "report.typ")))) {
        missing.push(`${label} report.typ`);
    }
    const pdf = await validatePdf(path.join(directory, "report.pdf"));
    if (!pdf.valid) {
        missing.push(`${label} report.pdf`);
    }
}
async function directoryHasFile(directory) {
    return (await listFiles(directory)).length > 0;
}
/** Return true when the paper directory holds at least one valid PDF. */
async function hasValidPaper(directory) {
    for (const file of await listFiles(directory)) {
        if (!file.relativePath.toLowerCase().endsWith(".pdf")) {
            continue;
        }
        if ((await validatePdf(file.absolutePath)).valid) {
            return true;
        }
    }
    return false;
}
/** Parse the fenced JSON block or the structured result of a stage. */
export function parseStageResult(structured, text) {
    const candidate = isRecord(structured) ? structured : extractJsonBlock(text);
    if (candidate === undefined) {
        return {
            status: "RETRY",
            summary: firstLine(text) || "The subagent returned no result object.",
            artifacts: [],
            notes: [],
            retryReason: "The final message did not contain the required JSON result block.",
        };
    }
    const rawStatus = typeof candidate["status"] === "string" ? candidate["status"].toUpperCase() : "";
    const status = rawStatus === "OK" || rawStatus === "BLOCKED" || rawStatus === "RETRY" ? rawStatus : "RETRY";
    return {
        status,
        summary: typeof candidate["summary"] === "string" && candidate["summary"].trim() !== ""
            ? candidate["summary"].trim()
            : firstLine(text),
        artifacts: stringArray(candidate["artifacts"]),
        notes: stringArray(candidate["notes"]),
        retryReason: typeof candidate["retry_reason"] === "string"
            ? candidate["retry_reason"]
            : typeof candidate["retryReason"] === "string"
                ? candidate["retryReason"]
                : status === "OK"
                    ? ""
                    : "The stage did not state a reason.",
    };
}
function extractJsonBlock(text) {
    const blocks = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
    for (let index = blocks.length - 1; index >= 0; index -= 1) {
        const body = blocks[index]?.[1] ?? "";
        try {
            const parsed = JSON.parse(body);
            if (isRecord(parsed) && "status" in parsed) {
                return parsed;
            }
        }
        catch {
            continue;
        }
    }
    return undefined;
}
function combineStatus(parsed, validation) {
    if (parsed.status === "BLOCKED") {
        return "blocked";
    }
    if (!validation.passed) {
        return "retry";
    }
    return parsed.status === "OK" ? "ok" : "retry";
}
function inferInterventionKind(reason) {
    const text = reason.toLowerCase();
    if (text.includes("time limit") || text.includes("parameter")) {
        return "parameter_override";
    }
    if (text.includes("crash") || text.includes("stopped") || text.includes("exceeded")) {
        return "agent_crash";
    }
    if (text.includes("environment") || text.includes("dependency") || text.includes("install")) {
        return "environment_fault";
    }
    if (text.includes("rollback")) {
        return "rollback";
    }
    if (text.includes("edit") || text.includes("content")) {
        return "content_edit";
    }
    return "missing_link";
}
function toExecutionResult(record) {
    return {
        stage: record.id,
        status: record.status,
        attempts: record.attempts,
        summary: record.summary,
        error: record.error,
    };
}
function createRunId() {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "");
    const random = Math.random().toString(36).slice(2, 8);
    return `run-${stamp}-${random}`;
}
function historyFolder(state) {
    return state.createdAt.replace(/[:.]/g, "-").replace("T", "_").replace("Z", "");
}
function firstLine(text) {
    return text.split("\n").map((line) => line.trim()).find((line) => line !== "") ?? "";
}
function stringArray(value) {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter((item) => typeof item === "string");
}
function truncate(text, limit) {
    return text.length <= limit ? text : `${text.slice(0, limit - 3)}...`;
}
/** Return the number of stages that are not skipped or pending. */
export function isRunFinished(state) {
    return state.status !== "running";
}
/** Return true when self-evolution is requested without self-evaluation. */
export function evolutionNeedsEvaluation(rsi) {
    return rsi.self_evolution_enabled && !rsi.self_evaluation_enabled;
}
