// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Stage orchestration with bounded retries and durable state. */
import path from "node:path";
import { INTERVENTION_LABELS, INTERVENTION_WEIGHTS, STAGE_IDS, STAGE_INDEX, STATE_SCHEMA_VERSION, SUBAGENT_NAMES, defaultSubagentConfig, isCoderSourcePath, } from "./constants.js";
import { PaperLoopError, errorMessage, isRecord } from "./errors.js";
import { ensureDir, listFiles, pathExists, readJsonFile, readTextFile, validatePdf, writeJsonFile, } from "./files.js";
import { latestVersion, loadSubagentConfig, nextVersion } from "./config.js";
import { validateSelfEvaluation } from "./evaluation.js";
import { toPromptPath } from "./paths.js";
import { renderStagePrompt } from "./prompts.js";
import { runStageSubagent } from "./subagents.js";
import { resolveStageTimeLimit } from "./timeLimits.js";
/** Create the initial record map for a new session. */
export function initialStageRecords() {
    const records = {};
    for (const id of STAGE_IDS) {
        records[id] = {
            id,
            status: "pending",
            attempts: 0,
            startedAt: "",
            finishedAt: "",
            summary: "",
            error: "",
            artifacts: [],
        };
    }
    return records;
}
/** Build a fresh session state. */
export async function createRunState(layout, paper, repo, language, topic, paperFileName) {
    const now = new Date().toISOString();
    return {
        schemaVersion: STATE_SCHEMA_VERSION,
        sessionId: layout.sessionId,
        status: "running",
        appData: layout.appData,
        workspace: layout.workspace,
        paper,
        paperFileName,
        repo,
        topic,
        language,
        configVersion: Math.max(1, await latestVersion(layout.configsReadWrite)),
        evaluationDirectory: layout.evaluationDirectory,
        evolutionDirectory: layout.evolutionDirectory,
        createdAt: now,
        updatedAt: now,
        currentStage: "",
        stages: initialStageRecords(),
        interventions: [],
        notes: [],
    };
}
/** Read the session state. Return undefined when the file is absent or invalid. */
export async function readRunState(layout) {
    const value = await readJsonFile(layout.currentRunFile);
    if (value === undefined || !isRecord(value) || value.schemaVersion !== STATE_SCHEMA_VERSION) {
        return undefined;
    }
    if (typeof value.sessionId !== "string" || !isRecord(value.stages)) {
        return undefined;
    }
    return value;
}
/** Save the session state. */
export async function saveRunState(layout, state) {
    await ensureDir(layout.state);
    await writeJsonFile(layout.currentRunFile, state);
}
/** Run a list of stages for one session. */
export class PaperLoopRunner {
    options;
    startedMilliseconds;
    initialConfigVersion = 0;
    constructor(options) {
        this.options = options;
        this.startedMilliseconds = Date.now();
    }
    /** Execute the given stages in order and return the pass summary. */
    async run(stages) {
        const { state } = this.options;
        this.initialConfigVersion = await latestVersion(this.options.layout.configsReadWrite);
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
                state.stages[stage.id] = {
                    id: stage.id,
                    status: "skipped",
                    attempts: 0,
                    startedAt: new Date().toISOString(),
                    finishedAt: new Date().toISOString(),
                    summary: disabledReason(stage, this.options.rsi),
                    error: "",
                    artifacts: [],
                };
                await saveRunState(this.options.layout, state);
                continue;
            }
            if (this.isBeyondDeadline()) {
                state.status = "failed";
                state.notes.push(`The session exceeded the ${this.options.paperloop.maxRunMinutes}-minute wall-clock budget.`);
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
            if (record.status === "failed" || record.status === "cancelled") {
                state.status = record.status;
                break;
            }
        }
        state.currentStage = "";
        if (state.status === "running") {
            state.status = "ok";
        }
        state.updatedAt = new Date().toISOString();
        await saveRunState(this.options.layout, state);
        const stageResults = stages.map((stage) => toExecutionResult(state.stages[stage.id]));
        const completed = stageResults.filter((result) => result.status === "ok").length;
        const stopped = stageResults.find((result) => result.status === "blocked" || result.status === "failed");
        const summary = state.status === "ok"
            ? `The pass completed ${completed} of ${stages.length} stages.`
            : `The pass ended ${state.status} after ${completed} of ${stages.length} stages. ` +
                `Stopped stage: ${stopped?.summary ?? "none"}.`;
        return {
            ok: state.status === "ok",
            status: state.status,
            sessionId: state.sessionId,
            workspace: state.workspace,
            stages: stageResults,
            currentStage: stopped?.stage ?? "",
            summary,
        };
    }
    isBeyondDeadline() {
        return Date.now() - this.startedMilliseconds > this.options.paperloop.maxRunMinutes * 60_000;
    }
    async runStage(stage) {
        const { state, rsi } = this.options;
        const maxAttempts = Math.max(1, rsi.maxRetries + 1);
        const record = {
            id: stage.id,
            status: "running",
            attempts: 0,
            startedAt: new Date().toISOString(),
            finishedAt: "",
            summary: "",
            error: "",
            artifacts: [],
        };
        const nextConfigVersion = stage.id === "self_evolve" ? await nextVersion(this.options.layout.configsReadWrite) : 0;
        for (let attemptNumber = 1; attemptNumber <= maxAttempts; attemptNumber += 1) {
            if (this.options.signal.aborted) {
                record.status = "cancelled";
                record.error = "The session was cancelled.";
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
                sessionId: state.sessionId,
                configVersion: state.configVersion,
                nextConfigVersion,
                attempt: attemptNumber,
                maxAttempts,
                timeLimitSeconds,
                paper: state.paper,
                split: this.options.layout.split,
                feedback: this.options.feedback ?? [],
                repository: state.repo,
                previousStages: this.previousStages(stage.id),
                interventions: state.interventions,
                extraNotes: this.attemptNotes(stage, attemptNumber, record),
            });
            this.log(`${stage.id}: attempt ${attemptNumber}/${maxAttempts} started with ${config.name} configuration.`);
            const startedAt = new Date().toISOString();
            const startedMilliseconds = Date.now();
            record.attempts = attemptNumber;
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
                const validation = await this.validateStage(stage);
                const status = combineStatus(parsed, validation);
                attempt = {
                    attempt: attemptNumber,
                    status,
                    startedAt,
                    endedAt: new Date().toISOString(),
                    durationMilliseconds: Date.now() - startedMilliseconds,
                    childId: outcome.childId,
                    provider: outcome.provider,
                    summary: parsed.summary,
                    error: status === "ok" ? "" : parsed.retryReason,
                    resultText: truncate(outcome.resultText, 4000),
                    tokenUsage: outcome.tokenUsage,
                };
                record.artifacts = parsed.artifacts;
                if (status === "ok") {
                    record.status = "ok";
                    record.summary = validation.passed ? parsed.summary : validation.summary;
                    state.notes.push(...parsed.notes);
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
                    durationMilliseconds: Date.now() - startedMilliseconds,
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
            await this.writeHistory(stage, attempt);
            this.log(`${stage.id}: attempt ${attemptNumber} ended ${attempt.status}.`);
            if (record.status === "retry") {
                state.notes.push(`${stage.id} attempt ${attemptNumber} asked for a retry: ${record.error}`);
                await saveRunState(this.options.layout, state);
                continue;
            }
            break;
        }
        record.finishedAt = new Date().toISOString();
        if (record.status === "blocked" || record.status === "failed") {
            this.recordIntervention(stage.id, record.error);
        }
        return record;
    }
    async validateStage(stage) {
        const layout = this.options.layout;
        const missing = [];
        switch (stage.id) {
            case "runtime_setup": {
                if (!(await directoryHasFile(layout.originalSource))) {
                    missing.push("the original code source directory");
                }
                const notes = path.join(layout.originalCode, "RUNTIME_NOTES.md");
                if (!(await pathExists(notes))) {
                    missing.push("RUNTIME_NOTES.md");
                }
                const minimal = await readJsonFile(path.join(layout.originalCode, "minimal_run.json"));
                if (minimal === undefined) {
                    missing.push("minimal_run.json");
                }
                else {
                    if (minimal["scale"] !== "minimal") {
                        missing.push("a minimal_run.json record with scale \"minimal\"");
                    }
                    if (typeof minimal["seconds"] !== "number" || minimal["seconds"] > 30) {
                        missing.push("a minimal_run.json run time at or below 30 seconds");
                    }
                }
                if (!(await hasValidPaper(layout.originalPaper))) {
                    missing.push("a paper PDF in the original paper directory");
                }
                break;
            }
            case "reproduction_code": {
                await requireSupportedSource(layout.reproductionSource, "reproduction source files", missing);
                await requireDocsEntry(layout.reproductionDocs, "reproduction documentation index.html", missing);
                const manifest = await readJsonFile(path.join(layout.reproductionCode, "run_manifest.json"));
                if (manifest === undefined) {
                    missing.push("run_manifest.json");
                }
                else if (manifest["scale"] !== "minimal") {
                    missing.push("a run_manifest.json record with scale \"minimal\"");
                }
                break;
            }
            case "reproduction_report": {
                await requireReport(layout.reproductionReport, "reproduction report", missing);
                if (!(await reportStatesInnovationDirection(layout.reproductionReport))) {
                    missing.push("an 'Innovation direction' statement in the reproduction report");
                }
                break;
            }
            case "innovation_code": {
                await requireSupportedSource(layout.innovationSource, "innovation source files", missing);
                await requireDocsEntry(layout.innovationDocs, "innovation documentation index.html", missing);
                const manifest = await readJsonFile(path.join(layout.innovationCode, "run_manifest.json"));
                if (manifest === undefined) {
                    missing.push("run_manifest.json");
                }
                else {
                    if (manifest["scale"] !== "minimal") {
                        missing.push("a run_manifest.json record with scale \"minimal\"");
                    }
                    if (typeof manifest["innovation_direction"] !== "string" ||
                        manifest["innovation_direction"].trim() === "") {
                        missing.push("the innovation_direction in run_manifest.json");
                    }
                }
                break;
            }
            case "innovation_report":
                await requireReport(layout.innovationReport, "innovation report", missing);
                break;
            case "self_eval": {
                const evalFiles = ["evals.json", "evals.md", "rubrics.json", "gradient.json"];
                let complete = true;
                for (const file of evalFiles) {
                    const candidate = path.join(layout.evaluationDirectory, file);
                    if (!(await pathExists(candidate))) {
                        missing.push(file);
                        complete = false;
                    }
                }
                if (complete) {
                    missing.push(...(await validateSelfEvaluation(layout)));
                    missing.push(...(await requireFeedbackCoverage(layout, this.options.feedback ?? [])));
                }
                break;
            }
            case "self_evolve": {
                const latest = await latestVersion(layout.configsReadWrite);
                if (latest <= this.initialConfigVersion) {
                    missing.push(`a new configuration revision after v${this.initialConfigVersion}`);
                    break;
                }
                const revision = path.join(layout.configsReadWrite, `v${latest}`);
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
            notes.push(`Write evals.json, evals.md, rubrics.json, and gradient.json to ` +
                `\`${toPromptPath(this.options.layout.evaluationDirectory)}\`.`);
            const feedback = this.options.feedback ?? [];
            if (feedback.length > 0) {
                notes.push(`This pass must answer ${feedback.length} human feedback record(s): ` +
                    `${feedback.map((record) => record.id).join(", ")}. ` +
                    "Name each identifier in the feedback array of gradient.json.");
            }
        }
        if (stage.id === "self_evolve") {
            notes.push(`Read the pending plan in \`${toPromptPath(this.options.layout.evolutionDirectory)}\`. ` +
                `Write the next configuration to a new revision under ` +
                `\`${toPromptPath(this.options.layout.configsReadWrite)}\`.`);
        }
        return notes;
    }
    recordIntervention(stage, reason) {
        const { state } = this.options;
        const kind = inferInterventionKind(reason);
        const event = {
            kind,
            stage,
            at: new Date().toISOString(),
            reason: truncate(reason, 500),
            weight: INTERVENTION_WEIGHTS[kind],
        };
        state.interventions.push(event);
        state.notes.push(`${INTERVENTION_LABELS[kind]} recorded at ${stage}: ${event.reason}`);
    }
    async writeHistory(stage, attempt) {
        const directory = path.join(this.options.layout.history, this.options.state.sessionId);
        await ensureDir(directory);
        const file = path.join(directory, `${stage.historyName}.json`);
        const previous = (await readJsonFile(file)) ?? [];
        const entries = Array.isArray(previous) ? previous : [];
        entries.push({
            schemaVersion: STATE_SCHEMA_VERSION,
            sessionId: this.options.state.sessionId,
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
/**
 * Check that the gradient answers every human feedback record.
 *
 * The rule keeps human feedback inside the loop. A feedback record without an
 * entry in the gradient is a lost signal, so the stage fails instead.
 */
async function requireFeedbackCoverage(layout, feedback) {
    if (feedback.length === 0) {
        return [];
    }
    const value = await readJsonFile(path.join(layout.evaluationDirectory, "gradient.json"));
    const entries = isRecord(value) && Array.isArray(value["feedback"]) ? value["feedback"] : [];
    const named = new Set();
    for (const entry of entries) {
        if (isRecord(entry) && typeof entry["feedback_id"] === "string") {
            named.add(entry["feedback_id"]);
        }
    }
    const problems = [];
    for (const record of feedback) {
        if (!named.has(record.id)) {
            problems.push(`a gradient.json feedback entry for ${record.id}`);
        }
    }
    return problems;
}
async function requireSupportedSource(directory, label, missing) {
    const files = await listFiles(directory);
    const supported = files.some((file) => isCoderSourcePath(file.relativePath));
    if (!supported) {
        missing.push(label);
    }
}
async function requireDocsEntry(directory, label, missing) {
    if (!(await pathExists(path.join(directory, "index.html")))) {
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
async function reportStatesInnovationDirection(directory) {
    try {
        const text = await readTextFile(path.join(directory, "report.typ"));
        return /innovation\s+direction/i.test(text);
    }
    catch {
        return false;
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
/** Return true when self-evolution is requested without self-evaluation. */
export function evolutionNeedsEvaluation(rsi) {
    return rsi.self_evolution_enabled && !rsi.self_evaluation_enabled;
}
