// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/**
 * The loss, the parameter checkpoints, and the split loss history.
 *
 * The three records of the training loop are the loss, the gradient, and the
 * parameters version. The evaluator writes the gradient. This module writes the
 * loss and the parameters metadata. A subagent must not write either one.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { latestVersion } from "./config.js";
import { CHECKPOINT_FILE_NAME, DEFAULT_VALIDATION_ROLLBACK_STREAK, FEEDBACK_FILE_NAME, LOSS_FILE_NAME, SPLIT_EVAL_DIRECTORY, STATE_SCHEMA_VERSION, TEST_HISTORY_FILE_NAME, VALIDATION_HISTORY_FILE_NAME, VALIDATION_TOLERANCE, } from "./constants.js";
import { TASKS } from "./constants.js";
import { isRecord } from "./errors.js";
import { QUALITY_ASPECT_IDS } from "./evaluation.js";
import { DEFAULT_EVALUATOR_WEIGHTS, normalizeEvaluatorWeights, scoreTaskAspects, } from "./weights.js";
import { ensureDir, pathExists, readJsonFile, writeJsonFile } from "./files.js";
import { normalizeRollbackStreak } from "./rollbackPolicy.js";
/**
 * Compute the scalar loss of one evaluation record.
 *
 * Each task record carries five aspect scores: completion, correctness, depth,
 * presentation, and reproducibility. The score of a task uses the weights of the active
 * Evaluator configuration, so one weak aspect lowers the score of the whole task and the
 * loss stays distinguishable between two close runs. A task contributes `1 - score / 5`.
 * A task without five valid aspect scores contributes the maximum loss of 1.0. The loss
 * is the mean of the five contributions, so it stays between 0 and 1.
 *
 * @param document The parsed `evals.json`.
 * @param weights The score weights of the active parameters version.
 * @returns The loss, the number of scored tasks, and the tasks without a score.
 */
export function computeLoss(document, weights = DEFAULT_EVALUATOR_WEIGHTS) {
    const scoresByTask = new Map();
    const aspectsByTask = new Map();
    if (isRecord(document) && Array.isArray(document["tasks"])) {
        for (const raw of document["tasks"]) {
            if (!isRecord(raw)) {
                continue;
            }
            const task = raw["task"];
            const score = taskScore(raw["quality"], weights);
            if (typeof task !== "number" || score === undefined) {
                continue;
            }
            scoresByTask.set(task, score);
            aspectsByTask.set(task, aspectScores(raw["quality"]));
        }
    }
    const unsupportedTasks = [];
    const tasks = [];
    let total = 0;
    for (const task of TASKS) {
        const score = scoresByTask.get(task.number);
        if (score === undefined) {
            unsupportedTasks.push(task.number);
            total += 1;
            tasks.push({
                task: task.number,
                score: 0,
                loss: 1,
                unsupported: true,
                aspects: {},
            });
            continue;
        }
        const clamped = Math.min(5, Math.max(0, score));
        const taskLoss = 1 - clamped / 5;
        total += taskLoss;
        tasks.push({
            task: task.number,
            score: round(clamped, 4),
            loss: round(taskLoss, 4),
            unsupported: false,
            aspects: aspectsByTask.get(task.number) ?? {},
        });
    }
    const losses = tasks.map((task) => task.loss);
    return {
        loss: round(total / TASKS.length, 4),
        scoredTasks: TASKS.length - unsupportedTasks.length,
        unsupportedTasks,
        tasks,
        aspectMeans: meanAspects(tasks),
        spread: round(Math.max(...losses) - Math.min(...losses), 4),
    };
}
/**
 * Read the five aspect scores of one task record.
 *
 * @param value The raw `quality` field of one task record.
 * @returns The aspect scores that are present, clamped to the range from zero to five.
 */
function aspectScores(value) {
    const scores = {};
    if (!isRecord(value)) {
        return scores;
    }
    for (const aspect of QUALITY_ASPECT_IDS) {
        const score = value[aspect];
        if (typeof score === "number" && Number.isFinite(score)) {
            scores[aspect] = Math.min(5, Math.max(0, score));
        }
    }
    return scores;
}
/**
 * Compute the mean score of each aspect over the scored tasks.
 *
 * @param tasks The per-task loss records of one evaluation.
 * @returns The mean score of every aspect that carries at least one score.
 */
function meanAspects(tasks) {
    const sums = {};
    const counts = {};
    for (const task of tasks) {
        if (task.unsupported) {
            continue;
        }
        for (const aspect of QUALITY_ASPECT_IDS) {
            const score = task.aspects[aspect];
            if (score === undefined) {
                continue;
            }
            sums[aspect] = (sums[aspect] ?? 0) + score;
            counts[aspect] = (counts[aspect] ?? 0) + 1;
        }
    }
    const means = {};
    for (const aspect of QUALITY_ASPECT_IDS) {
        const count = counts[aspect] ?? 0;
        if (count > 0) {
            means[aspect] = round((sums[aspect] ?? 0) / count, 4);
        }
    }
    return means;
}
/**
 * Reduce the five aspect scores of one task to one score from 0 to 5.
 *
 * @param value The raw `quality` field of one task record.
 * @param weights The score weights of the active parameters version.
 * @returns The weighted score, or undefined when the field is incomplete.
 */
export function taskScore(value, weights = DEFAULT_EVALUATOR_WEIGHTS) {
    if (!isRecord(value)) {
        return undefined;
    }
    const aspects = [];
    for (const aspect of QUALITY_ASPECT_IDS) {
        const score = value[aspect];
        if (typeof score !== "number" || !Number.isFinite(score)) {
            return undefined;
        }
        aspects.push(Math.min(5, Math.max(0, score)));
    }
    return scoreTaskAspects(aspects, weights);
}
/** Return the mean of the values that are numbers. */
export function meanLoss(values) {
    const present = values.filter((value) => value !== null);
    if (present.length === 0) {
        return null;
    }
    return round(present.reduce((sum, value) => sum + value, 0) / present.length, 4);
}
/** Return the loss file of one evaluation directory. */
export function lossPath(directory) {
    return path.join(directory, LOSS_FILE_NAME);
}
/**
 * Read the loss record of one evaluation directory.
 *
 * A record of an older release holds the scalar loss only. The reader fills the absent
 * parts, so every reader sees one shape and one record never stops a pass.
 *
 * @param directory - the evaluation directory of one session.
 * @returns the loss record, or undefined when the directory holds none.
 */
export async function readLossRecord(directory) {
    const value = await readJsonFile(lossPath(directory));
    if (value === undefined || typeof value["loss"] !== "number") {
        return undefined;
    }
    const tasks = Array.isArray(value["tasks"]) ? value["tasks"] : [];
    const aspectMeans = isRecord(value["aspectMeans"])
        ? value["aspectMeans"]
        : {};
    return {
        schemaVersion: typeof value["schemaVersion"] === "number" ? value["schemaVersion"] : 1,
        sessionId: typeof value["sessionId"] === "string" ? value["sessionId"] : "",
        split: value["split"] ?? "train",
        configVersion: typeof value["configVersion"] === "number" ? value["configVersion"] : 0,
        paperKey: typeof value["paperKey"] === "string" ? value["paperKey"] : undefined,
        loss: value["loss"],
        scoredTasks: typeof value["scoredTasks"] === "number" ? value["scoredTasks"] : tasks.length,
        unsupportedTasks: Array.isArray(value["unsupportedTasks"])
            ? value["unsupportedTasks"]
            : [],
        tasks,
        aspectMeans,
        aspectWeights: isRecord(value["aspectWeights"])
            ? normalizeEvaluatorWeights(value["aspectWeights"], DEFAULT_EVALUATOR_WEIGHTS)
            : DEFAULT_EVALUATOR_WEIGHTS,
        spread: typeof value["spread"] === "number" ? value["spread"] : 0,
        learning: isRecord(value["learning"])
            ? value["learning"]
            : undefined,
        at: typeof value["at"] === "string" ? value["at"] : "",
    };
}
/** Write the loss record of one evaluation directory. */
export async function writeLossRecord(directory, record) {
    await writeJsonFile(lossPath(directory), record);
}
/** Return the feedback file of one evaluation directory. */
export function feedbackPath(directory) {
    return path.join(directory, FEEDBACK_FILE_NAME);
}
/** Read the human feedback records of one evaluation directory, oldest first. */
export async function readFeedbackRecords(directory) {
    const value = await readJsonFile(feedbackPath(directory));
    if (!Array.isArray(value)) {
        return [];
    }
    const records = [];
    for (const entry of value) {
        if (!isRecord(entry) || typeof entry["id"] !== "string" || typeof entry["text"] !== "string") {
            continue;
        }
        records.push(entry);
    }
    return records;
}
/** Append one human feedback record and return the stored record. */
export async function appendFeedback(directory, sessionId, text) {
    const records = await readFeedbackRecords(directory);
    const record = {
        schemaVersion: STATE_SCHEMA_VERSION,
        id: `fb${String(records.length + 1).padStart(3, "0")}`,
        sessionId,
        text,
        at: new Date().toISOString(),
    };
    await writeJsonFile(feedbackPath(directory), [...records, record]);
    return record;
}
/** Read every loss record of one split, oldest first. */
export async function readSplitLosses(appData, split) {
    const directory = path.join(appData, "evals", SPLIT_EVAL_DIRECTORY[split]);
    const entries = await listDirectories(directory);
    const records = [];
    for (const entry of entries) {
        const record = await readLossRecord(path.join(directory, entry));
        if (record !== undefined) {
            records.push(record);
        }
    }
    return records.sort((left, right) => left.at.localeCompare(right.at));
}
/** Return the mean loss of every record from a lower parameters version. */
export function lossBeforeVersion(records, configVersion) {
    return meanLoss(records
        .filter((record) => record.configVersion < configVersion)
        .map((record) => record.loss));
}
/** Return the mean loss of the lowest recorded parameters version. */
export function baselineLoss(records) {
    if (records.length === 0) {
        return null;
    }
    const lowest = Math.min(...records.map((record) => record.configVersion));
    return meanLoss(records
        .filter((record) => record.configVersion === lowest)
        .map((record) => record.loss));
}
/** Return the checkpoint file of one parameters version. */
export function checkpointPath(appData, version) {
    return path.join(appData, "configs_rw", `v${version}`, CHECKPOINT_FILE_NAME);
}
/** Read the checkpoint of one parameters version. */
export async function readCheckpoint(appData, version) {
    const value = await readJsonFile(checkpointPath(appData, version));
    if (value !== undefined && typeof value["version"] === "number") {
        return value;
    }
    if (!(await pathExists(path.join(appData, "configs_rw", `v${version}`)))) {
        return undefined;
    }
    return {
        schemaVersion: STATE_SCHEMA_VERSION,
        version,
        parent: version === 0 ? null : version - 1,
        kind: version === 0 ? "seed" : "manual",
        sessionId: "",
        trainingLoss: null,
        validationLoss: null,
        note: "This version has no checkpoint file. The plugin inferred it.",
        at: "",
    };
}
/** Read every checkpoint, lowest version first. */
export async function listCheckpoints(appData) {
    const root = path.join(appData, "configs_rw");
    const checkpoints = [];
    for (const entry of await listDirectories(root)) {
        const match = /^v(\d+)$/.exec(entry);
        if (match === null) {
            continue;
        }
        const record = await readCheckpoint(appData, Number(match[1]));
        if (record !== undefined) {
            checkpoints.push(record);
        }
    }
    return checkpoints.sort((left, right) => left.version - right.version);
}
/** Write the checkpoint of one parameters version. */
export async function writeCheckpoint(appData, record) {
    await writeJsonFile(checkpointPath(appData, record.version), record);
}
/** Write the checkpoint of the seed version when it is absent. */
export async function ensureSeedCheckpoint(appData) {
    const file = checkpointPath(appData, 0);
    if (await pathExists(file)) {
        return;
    }
    await writeCheckpoint(appData, {
        schemaVersion: STATE_SCHEMA_VERSION,
        version: 0,
        parent: null,
        kind: "seed",
        sessionId: "",
        trainingLoss: null,
        validationLoss: null,
        note: "The packaged default parameters.",
        at: new Date().toISOString(),
    });
}
/** Record the parameters version that a backward pass wrote. */
export async function writeGradientCheckpoint(appData, version, parent, sessionId, trainingLoss) {
    await writeCheckpoint(appData, {
        schemaVersion: STATE_SCHEMA_VERSION,
        version,
        parent,
        kind: "gradient",
        sessionId,
        trainingLoss,
        validationLoss: null,
        note: `The gradient of session ${sessionId}.`,
        at: new Date().toISOString(),
    });
}
/** Store the mean validation loss of one parameters version. */
export async function recordValidationLoss(appData, version, loss) {
    const record = await readCheckpoint(appData, version);
    if (record === undefined) {
        return;
    }
    await writeCheckpoint(appData, { ...record, validationLoss: loss });
}
/**
 * Copy one parameters version to the next version number.
 *
 * The copy keeps the history. The plugin never deletes a version, so a later
 * pass can still compare the two.
 */
export async function rollbackParameters(appData, targetVersion, sessionId) {
    const source = path.join(appData, "configs_rw", `v${targetVersion}`);
    const version = (await latestVersion(path.join(appData, "configs_rw"))) + 1;
    const target = path.join(appData, "configs_rw", `v${version}`);
    if (!(await pathExists(source))) {
        return targetVersion;
    }
    await ensureDir(target);
    await fs.cp(source, target, {
        recursive: true,
        force: true,
        filter: (entry) => path.basename(entry) !== CHECKPOINT_FILE_NAME,
    });
    await writeCheckpoint(appData, {
        schemaVersion: STATE_SCHEMA_VERSION,
        version,
        parent: targetVersion,
        kind: "rollback",
        sessionId,
        trainingLoss: null,
        validationLoss: null,
        note: `A validation pass restored v${targetVersion}.`,
        at: new Date().toISOString(),
    });
    return version;
}
/** Return the checkpoint with the lowest validation loss. Prefer the newest tie. */
export function bestCheckpoint(checkpoints) {
    const scored = checkpoints.filter((record) => typeof record.validationLoss === "number");
    if (scored.length === 0) {
        return undefined;
    }
    return scored.sort((left, right) => left.validationLoss - right.validationLoss || right.version - left.version)[0];
}
/**
 * Count the validation passes that scored worse in one unbroken run.
 *
 * A pass scores worse when its loss exceeds the loss of the pass before it by
 * more than the tolerance. A rollback ends the run, because the parameters
 * return to an earlier version.
 */
export function worseValidationStreak(points, tolerance = VALIDATION_TOLERANCE) {
    let streak = 0;
    for (let index = 1; index < points.length; index += 1) {
        const previous = points[index - 1];
        const current = points[index];
        streak = current.loss > previous.loss + tolerance ? streak + 1 : 0;
        if (current.decision === "rollback") {
            streak = 0;
        }
    }
    return streak;
}
/**
 * Decide whether a validation pass keeps or rolls back the parameters.
 *
 * The parameters roll back when the loss grows worse for `streakLimit`
 * consecutive passes. The first scored pass sets the baseline. A series that is
 * shorter than two passes is also a baseline, because no pass exists to compare
 * against.
 */
export function decideValidationByStreak(points, streakLimit = DEFAULT_VALIDATION_ROLLBACK_STREAK, tolerance = VALIDATION_TOLERANCE) {
    const limit = normalizeRollbackStreak(streakLimit);
    const worseStreak = worseValidationStreak(points, tolerance);
    if (points.length < 2) {
        return { decision: "baseline", worseStreak: 0, streakLimit: limit };
    }
    return {
        decision: worseStreak >= limit ? "rollback" : "keep",
        worseStreak,
        streakLimit: limit,
    };
}
/** Decide whether a test pass improved on the earlier versions. */
export function decideTestVerdict(runLoss, previousLoss, tolerance = VALIDATION_TOLERANCE) {
    if (runLoss === null || previousLoss === null) {
        return "baseline";
    }
    if (runLoss < previousLoss - tolerance) {
        return "improved";
    }
    if (runLoss > previousLoss + tolerance) {
        return "regressed";
    }
    return "unchanged";
}
/** Read the validation decisions of one app data directory. */
export async function readValidationReports(appData) {
    return readReportList(path.join(appData, "evals", "validated", VALIDATION_HISTORY_FILE_NAME));
}
/** Read the test reports of one app data directory. */
export async function readTestReports(appData) {
    return readReportList(path.join(appData, "evals", "tested", TEST_HISTORY_FILE_NAME));
}
/** Append one validation decision to the split history. */
export async function appendValidationReport(appData, report) {
    await appendReport(path.join(appData, "evals", "validated", VALIDATION_HISTORY_FILE_NAME), report);
}
/** Append one test report to the split history. */
export async function appendTestReport(appData, report) {
    await appendReport(path.join(appData, "evals", "tested", TEST_HISTORY_FILE_NAME), report);
}
/**
 * Replace the validation report of the same session or append a new report.
 *
 * A resumed pass rewrites the report that it produced before the stop, so one pass
 * counts once in the worse streak.
 */
export async function replaceValidationReport(appData, report) {
    await replaceReport(path.join(appData, "evals", "validated", VALIDATION_HISTORY_FILE_NAME), report, (item) => item.configVersion === report.configVersion && sharesSession(item, report));
}
/**
 * Replace the test report of the same session or append a new report.
 *
 * A resumed pass rewrites the report that it produced before the stop, so one pass
 * counts once in the test history.
 */
export async function replaceTestReport(appData, report) {
    await replaceReport(path.join(appData, "evals", "tested", TEST_HISTORY_FILE_NAME), report, (item) => item.configVersion === report.configVersion && sharesSession(item, report));
}
/** Return true when two reports name at least one common session. */
function sharesSession(item, report) {
    const left = item.sessionIds ?? [];
    const right = report.sessionIds ?? [];
    return left.some((sessionId) => right.includes(sessionId));
}
/** Replace the first report that matches, or append the report. */
async function replaceReport(file, report, matches) {
    const existing = await readJsonFile(file);
    const list = Array.isArray(existing) ? existing : [];
    const index = list.findIndex(matches);
    if (index >= 0) {
        list[index] = report;
    }
    else {
        list.push(report);
    }
    await writeJsonFile(file, list);
}
/** Return a rounded number. */
export function round(value, digits = 4) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
}
async function readReportList(file) {
    const value = await readJsonFile(file);
    if (!Array.isArray(value)) {
        return [];
    }
    return value;
}
async function appendReport(file, record) {
    const existing = await readJsonFile(file);
    const list = Array.isArray(existing) ? existing : [];
    list.push(record);
    await writeJsonFile(file, list);
}
async function listDirectories(directory) {
    try {
        const entries = await fs.readdir(directory, { withFileTypes: true });
        return entries
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
            .sort();
    }
    catch {
        return [];
    }
}
