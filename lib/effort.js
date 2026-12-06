// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/**
 * Record how long each subagent runs in one session.
 *
 * The self-evaluation writes the human hours that each task needs. This module records the
 * time that each subagent spends on the same tasks, so a human can compare the two values.
 * The record holds the active seconds of each stage attempt, the setup seconds, and one total
 * for each subagent.
 *
 * @module effort
 */
import path from "node:path";
import { EVALS_FILE_NAME, STAGE_BY_ID, SUBAGENT_NAMES, EFFORT_FILE_NAME } from "./constants.js";
import { ensureDir, readJsonFile, writeJsonFile } from "./files.js";
/** The schema version of the effort record. */
export const EFFORT_SCHEMA_VERSION = 1;
/** Return the file that holds the effort record of one session. */
export function effortPath(layout, sessionId) {
    return path.join(layout.sessions, sessionId, EFFORT_FILE_NAME);
}
/** Read the stored effort record of one session. */
export async function readEffort(layout, sessionId) {
    return await readJsonFile(effortPath(layout, sessionId));
}
/**
 * Return the key of one sample.
 *
 * An attempt replaces the stored attempt of the same stage, round, attempt number, and start time,
 * so a repair pass and a retry each keep their own line.
 */
function sampleKey(sample) {
    return `${sample.stage}#${sample.round ?? 0}#${sample.attempt}#${sample.startedAt}`;
}
/** Round one number to one decimal place. */
function roundSeconds(seconds) {
    return Math.round(seconds * 10) / 10;
}
/** Build the per-subagent totals of one set of samples. */
function summarize(sessionId, updatedAt, samples) {
    const subagents = SUBAGENT_NAMES.map((subagent) => {
        const own = samples.filter((sample) => sample.subagent === subagent);
        return {
            subagent,
            activeSeconds: roundSeconds(own.reduce((sum, sample) => sum + sample.activeSeconds, 0)),
            setupSeconds: roundSeconds(own.reduce((sum, sample) => sum + sample.setupSeconds, 0)),
            attempts: own.length,
            samples: own,
        };
    });
    return {
        schemaVersion: EFFORT_SCHEMA_VERSION,
        sessionId,
        updatedAt,
        subagents,
        activeSeconds: roundSeconds(samples.reduce((sum, sample) => sum + sample.activeSeconds, 0)),
        setupSeconds: roundSeconds(samples.reduce((sum, sample) => sum + sample.setupSeconds, 0)),
        attempts: samples.length,
    };
}
/**
 * Add one sample to an effort record. The function is pure and returns the next record.
 * A sample that matches a stored stage, round, and attempt number replaces that sample.
 *
 * @param previous The stored record, or undefined for the first sample of the session.
 * @param sessionId The session identifier.
 * @param sample The sample to add.
 * @param at The time of this write in ISO 8601 form.
 * @returns The next record.
 */
export function accumulateEffort(previous, sessionId, sample, at) {
    const stored = previous !== undefined && previous.sessionId === sessionId && Array.isArray(previous.subagents)
        ? previous.subagents.flatMap((entry) => (Array.isArray(entry.samples) ? entry.samples : []))
        : [];
    const key = sampleKey(sample);
    const kept = stored.filter((entry) => sampleKey(entry) !== key);
    const samples = [...kept, sample].sort((left, right) => {
        if (left.startedAt !== right.startedAt) {
            return left.startedAt < right.startedAt ? -1 : 1;
        }
        return left.stage === right.stage ? left.attempt - right.attempt : left.stage < right.stage ? -1 : 1;
    });
    return summarize(sessionId, at, samples);
}
/**
 * Add one sample to the session effort record on disk and return the written record.
 *
 * @param layout The layout of the session.
 * @param sessionId The session identifier.
 * @param sample The sample to add.
 * @returns The written record.
 */
export async function recordEffort(layout, sessionId, sample) {
    const previous = await readEffort(layout, sessionId);
    const record = accumulateEffort(previous, sessionId, sample, new Date().toISOString());
    await ensureDir(path.join(layout.sessions, sessionId));
    await writeJsonFile(effortPath(layout, sessionId), record);
    return record;
}
/**
 * Split the human hours of one parsed `evals.json` document by subagent.
 *
 * Each task names its stage, so the function maps the hours of a task to the subagent of that
 * stage. A missing or invalid document yields the zero estimate, and the comparison then reports
 * no ratio.
 *
 * @param document The parsed `evals.json` content.
 * @returns The estimate of the session.
 */
export function humanHoursFromDocument(document) {
    const empty = {
        runtime: 0,
        coder: 0,
        researcher: 0,
        evaluator: 0,
        evolver: 0,
    };
    if (document === null || typeof document !== "object") {
        return { total: 0, bySubagent: empty };
    }
    const tasks = document["tasks"];
    if (!Array.isArray(tasks)) {
        return { total: 0, bySubagent: empty };
    }
    const bySubagent = { ...empty };
    let total = 0;
    for (const entry of tasks) {
        if (entry === null || typeof entry !== "object") {
            continue;
        }
        const task = entry;
        const hours = task["humanHours"];
        if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0) {
            continue;
        }
        const stage = task["stage"];
        const subagent = typeof stage === "string" && stage in STAGE_BY_ID
            ? STAGE_BY_ID[stage].subagent
            : undefined;
        if (subagent === undefined) {
            continue;
        }
        bySubagent[subagent] = roundSeconds(bySubagent[subagent] + hours);
        total = roundSeconds(total + hours);
    }
    return { total, bySubagent };
}
/**
 * Read the human hours of one session from the `evals.json` file.
 *
 * @param layout The layout of the session.
 * @returns The estimate of the session.
 */
export async function readHumanHours(layout) {
    const document = await readJsonFile(path.join(layout.evaluationDirectory, EVALS_FILE_NAME));
    return humanHoursFromDocument(document);
}
/**
 * Compare the active time of each subagent with the human-hour estimate of its tasks.
 *
 * @param record The effort record of the session.
 * @param estimate The human-hour estimate of the session.
 * @returns One comparison for each subagent, in the order of `SUBAGENT_NAMES`.
 */
export function compareEffort(record, estimate) {
    return record.subagents.map((entry) => {
        const humanHours = estimate.bySubagent[entry.subagent] ?? 0;
        const humanMinutes = humanHours * 60;
        const activeMinutes = entry.activeSeconds / 60;
        const ratio = humanMinutes > 0 && activeMinutes > 0 ? Math.round((humanMinutes / activeMinutes) * 10) / 10 : null;
        return {
            subagent: entry.subagent,
            activeSeconds: entry.activeSeconds,
            setupSeconds: entry.setupSeconds,
            attempts: entry.attempts,
            humanHours,
            ratio,
        };
    });
}
/** Format one duration in seconds as minutes with one decimal place. */
export function formatMinutes(seconds) {
    return (seconds / 60).toFixed(1);
}
/**
 * Render the effort of one session as a Markdown table.
 *
 * @param record The effort record of the session.
 * @param comparisons The comparison with the human-hour estimate.
 * @returns The Markdown block: one table of subagents and one sentence for the totals.
 */
export function renderEffortMarkdown(record, comparisons) {
    const lines = [
        "## Active running time",
        "",
        "| Subagent | Attempts | Active minutes | Setup minutes | Human hours (estimate) | Human minutes per active minute |",
        "|---|---|---|---|---|---|",
    ];
    for (const entry of record.subagents) {
        const comparison = comparisons.find((item) => item.subagent === entry.subagent);
        const humanHours = comparison === undefined ? 0 : comparison.humanHours;
        const ratio = comparison?.ratio;
        lines.push(`| ${entry.subagent} | ${entry.attempts} | ${formatMinutes(entry.activeSeconds)} | ` +
            `${formatMinutes(entry.setupSeconds)} | ${humanHours.toFixed(1)} | ` +
            `${ratio === null || ratio === undefined ? "no value" : ratio.toFixed(1)} |`);
    }
    lines.push("");
    lines.push(`The five subagents ran for ${formatMinutes(record.activeSeconds)} active minutes in ` +
        `${record.attempts} attempts, and the setup charge took ` +
        `${formatMinutes(record.setupSeconds)} minutes more. The self-evaluation estimates ` +
        `${formatHumanHourSum(comparisons)} human hours for the same tasks.`);
    return lines.join("\n");
}
/** Sum the human hours of the comparisons and format the value with one decimal place. */
function formatHumanHourSum(comparisons) {
    const total = comparisons.reduce((sum, item) => sum + item.humanHours, 0);
    return total.toFixed(1);
}
