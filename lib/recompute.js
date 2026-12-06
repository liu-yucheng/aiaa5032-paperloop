// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/**
 * Recalculation of a stored loss record.
 *
 * The plugin measures every aspect from an artifact of the session. A release may correct one
 * measurement, and a corrected measurement changes the loss of a session that finished earlier.
 * A recalculation reads the stored record, measures the artifacts of the session with the
 * measurement code of this release, and writes the corrected record. It keeps the short-run
 * reading, the weights, the prompt growth, and the shot count of the stored record, so only the
 * aspects that the correction touches move. The written record names the release that measured it.
 *
 * The recalculation never runs a stage and never calls a model. It reports the change of each
 * aspect, so a reader can see which correction moved which number.
 */
import path from "node:path";
import { readdir } from "node:fs/promises";
import { loadRsiConfig } from "./config.js";
import { CHECKPOINT_FILE_NAME } from "./constants.js";
import { readLossDefinitions } from "./constitution.js";
import { PLUGIN_VERSION } from "./constants.js";
import { readJsonFile, writeJsonFile } from "./files.js";
import { applyReferenceLoss, levelsPath, rebuildLevelsRecord } from "./lossLevels.js";
import { readSplitLosses, writeLossRecord } from "./optimizer.js";
import { buildLayout } from "./paths.js";
/** The name of each evaluation directory that holds a stored record. */
const SPLIT_DIRECTORY_NAMES = {
    applied: "train",
    pending: "train",
    tested: "test",
    validated: "validation",
};
/**
 * Return the highest version of the read-only configuration tree.
 *
 * @param appData The app-data directory.
 * @returns The version.
 */
async function readOnlyVersion(appData) {
    const root = path.join(appData, "configs_ro");
    let entries = [];
    try {
        entries = await readdir(root);
    }
    catch {
        return 0;
    }
    const versions = entries
        .map((entry) => /^v(\d+)$/u.exec(entry))
        .filter((match) => match !== null)
        .map((match) => Number(match[1]));
    return versions.length === 0 ? 0 : Math.max(...versions);
}
/**
 * List the stored records that a recalculation can rebuild.
 *
 * @param appData The app-data directory.
 * @param sessionIds The session identifiers to keep, or undefined for every session.
 * @returns The targets, in directory order.
 */
async function listTargets(appData, sessionIds) {
    const wanted = sessionIds === undefined ? undefined : new Set(sessionIds);
    const root = path.join(appData, "evals");
    let directories = [];
    try {
        directories = await readdir(root);
    }
    catch {
        return [];
    }
    const targets = [];
    for (const splitDirectory of directories.sort()) {
        const split = SPLIT_DIRECTORY_NAMES[splitDirectory];
        if (split === undefined) {
            continue;
        }
        let sessions = [];
        try {
            sessions = await readdir(path.join(root, splitDirectory));
        }
        catch {
            continue;
        }
        for (const sessionId of sessions.sort()) {
            if (sessionId.startsWith("_")) {
                continue;
            }
            if (wanted !== undefined && !wanted.has(sessionId)) {
                continue;
            }
            const directory = path.join(root, splitDirectory, sessionId);
            const stored = await readJsonFile(levelsPath(directory));
            if (stored === undefined) {
                continue;
            }
            targets.push({ directory, splitDirectory, split, sessionId });
        }
    }
    return targets;
}
/**
 * Read the session state of one stored session.
 *
 * @param appData The app-data directory.
 * @param sessionId The session identifier.
 * @returns The workspace, the parameters version, and the paper key of the session, or undefined.
 */
async function readSessionFacts(appData, sessionId) {
    const state = await readJsonFile(path.join(appData, "sessions", sessionId, "state.json"));
    if (state === undefined) {
        return undefined;
    }
    const workspace = state["workspace"];
    if (typeof workspace !== "string" || workspace === "") {
        return undefined;
    }
    const version = state["configVersion"];
    return { workspace, configVersion: typeof version === "number" ? version : 0 };
}
/**
 * Count the papers that one evaluation directory holds.
 *
 * @param appData The app-data directory.
 * @param split The split of the directory.
 * @returns The number of distinct papers, at least one.
 */
async function countPapers(appData, split) {
    const history = await readSplitLosses(appData, split);
    const keys = new Set(history.map((record) => record.paperKey ?? record.sessionId));
    return Math.max(1, keys.size);
}
/**
 * Build the layout of one stored record.
 *
 * @param appData The app-data directory.
 * @param target The target.
 * @param workspace The workspace of the session.
 * @param version The read-only parameters version.
 * @returns The layout, with the evaluation directory of the stored record.
 */
function layoutOf(appData, target, workspace, version) {
    const layout = buildLayout(appData, workspace, version, target.sessionId, target.split);
    return { ...layout, evaluationDirectory: target.directory };
}
/**
 * Read the creation time of each stored parameters version.
 *
 * @param layout The layout of the session.
 * @returns A map from a version to its creation time, in milliseconds.
 */
async function readVersionTimes(layout) {
    const times = new Map();
    let entries = [];
    try {
        entries = await readdir(layout.configsReadWrite);
    }
    catch {
        return times;
    }
    for (const entry of entries) {
        const match = /^v(\d+)$/u.exec(entry);
        if (match === null) {
            continue;
        }
        const version = Number(match[1]);
        const checkpoint = await readJsonFile(path.join(layout.configsReadWrite, entry, CHECKPOINT_FILE_NAME));
        const at = checkpoint?.at;
        const time = typeof at === "string" ? Date.parse(at) : Number.NaN;
        if (!Number.isNaN(time)) {
            times.set(version, time);
        }
    }
    return times;
}
/**
 * Return the highest parameters version that existed when a record measured the Evolver.
 *
 * A version that a later session writes cannot change the loss of an earlier session. The
 * recalculation therefore reads only the versions that the checkpoint times place before the
 * record. A version without a readable time stays visible.
 *
 * @param layout The layout of the session.
 * @param at The time of the record.
 * @returns The highest visible version, or undefined to read every version.
 */
async function versionCapAt(layout, at) {
    const recordedAt = typeof at === "string" ? Date.parse(at) : Number.NaN;
    if (Number.isNaN(recordedAt)) {
        return undefined;
    }
    const times = await readVersionTimes(layout);
    let cap = -1;
    for (const [version, time] of times) {
        if (time <= recordedAt) {
            cap = Math.max(cap, version);
        }
    }
    return cap < 0 ? undefined : cap;
}
/**
 * Measure one stored record again.
 *
 * @param appData The app-data directory.
 * @param target The target.
 * @param version The read-only parameters version.
 * @param at The clock of the recalculation.
 * @returns The rebuilt record, or undefined when the session holds no state record.
 */
async function measureOne(appData, target, version, at) {
    const facts = await readSessionFacts(appData, target.sessionId);
    if (facts === undefined) {
        return undefined;
    }
    const layout = layoutOf(appData, target, facts.workspace, version);
    const previous = await readJsonFile(levelsPath(target.directory));
    const loss = await readJsonFile(path.join(target.directory, "loss.json"));
    if (previous === undefined || loss === undefined) {
        return undefined;
    }
    const definitions = (await readLossDefinitions(layout, version)).value;
    const policy = (await loadRsiConfig(layout)).value.evaluation;
    const papers = await countPapers(appData, target.split);
    const cap = await versionCapAt(layout, loss.at);
    const state = cap === undefined
        ? { configVersion: facts.configVersion }
        : { configVersion: facts.configVersion, configVersionCap: cap };
    const levels = await rebuildLevelsRecord({
        layout,
        state,
        definitions: definitions.levelThree,
        recorded: previous,
        policy,
        papers,
        at,
    });
    return { target, layout, previous, levels, loss, policy, papers };
}
/**
 * Write the corrected training loss into the checkpoint of the session.
 *
 * The Evolver writes one checkpoint for each session that runs a backward pass. The checkpoint
 * records the training loss that drove the gradient. A recalculation corrects that number, so the
 * parameter record and the evaluation record agree.
 *
 * @param layout The layout of the session.
 * @param sessionId The session identifier.
 * @param loss The corrected level-1 loss.
 * @returns The name of the checkpoint directory, or undefined when no checkpoint names the session.
 */
async function refreshCheckpoint(layout, sessionId, loss) {
    let entries = [];
    try {
        entries = await readdir(layout.configsReadWrite);
    }
    catch {
        return undefined;
    }
    for (const entry of entries.sort()) {
        if (!/^v\d+$/u.test(entry)) {
            continue;
        }
        const file = path.join(layout.configsReadWrite, entry, CHECKPOINT_FILE_NAME);
        const checkpoint = await readJsonFile(file);
        if (checkpoint === undefined || checkpoint["sessionId"] !== sessionId) {
            continue;
        }
        if (checkpoint["trainingLoss"] === loss) {
            return entry;
        }
        await writeJsonFile(file, { ...checkpoint, trainingLoss: loss });
        return entry;
    }
    return undefined;
}
/**
 * Compare the stored reading of one session with the rebuilt reading.
 *
 * @param measured The rebuilt record.
 * @param levels The final record that the recalculation writes.
 * @returns The change of each aspect.
 */
function aspectChanges(measured, levels) {
    const changes = [];
    for (const entry of levels.levelTwo) {
        const stored = measured.previous.levelTwo.find((item) => item.subagent === entry.subagent);
        for (const aspect of entry.aspects) {
            const before = stored?.aspects.find((item) => item.aspect === aspect.aspect);
            changes.push({
                subagent: entry.subagent,
                aspect: aspect.aspect,
                ...(before === undefined ? {} : { before: before.quality }),
                after: aspect.quality,
                detail: aspect.detail,
            });
        }
    }
    return changes;
}
/**
 * Recalculate the stored loss record of every selected session.
 *
 * The run measures every session before it writes one record, because the stored change of a
 * session names the loss of a reference session. It then applies the corrected reference loss and
 * writes `levels.json` and `loss.json`.
 *
 * @param options The inputs of the run.
 * @returns The outcome of every recalculated session.
 */
export async function recomputeLosses(options) {
    const at = options.at ?? new Date().toISOString();
    const version = await readOnlyVersion(options.appData);
    const targets = await listTargets(options.appData, options.sessionIds);
    const measured = [];
    for (const target of targets) {
        const record = await measureOne(options.appData, target, version, at);
        if (record !== undefined) {
            measured.push(record);
        }
    }
    const table = new Map();
    for (const entry of measured) {
        const paperKey = entry.loss.paperKey ?? "";
        table.set(`${entry.target.splitDirectory}|${entry.loss.configVersion}|${paperKey}`, entry.levels.levelOne.loss);
    }
    const outcomes = [];
    for (const entry of measured) {
        let levels = entry.levels;
        const referenceVersion = levels.levelOne.referenceVersion;
        if (referenceVersion >= 0) {
            const paperKey = entry.loss.paperKey ?? "";
            const key = `${entry.target.splitDirectory}|${referenceVersion}|${paperKey}`;
            const referenceLoss = table.get(key);
            if (referenceLoss !== undefined) {
                levels = applyReferenceLoss(levels, referenceLoss, entry.policy, entry.papers);
            }
        }
        const changes = aspectChanges(entry, levels);
        const changed = changes.filter((change) => change.before === undefined || change.before !== change.after);
        let checkpoint;
        if (options.dryRun !== true) {
            await writeJsonFile(levelsPath(entry.target.directory), levels);
            await writeLossRecord(entry.target.directory, {
                ...entry.loss,
                loss: levels.levelOne.loss,
                levels,
                measurementRevision: PLUGIN_VERSION,
                recomputedAt: at,
            });
            checkpoint = await refreshCheckpoint(entry.layout, entry.target.sessionId, levels.levelOne.loss);
        }
        outcomes.push({
            sessionId: entry.target.sessionId,
            split: entry.target.split,
            directory: entry.target.directory,
            before: entry.previous.levelOne.loss,
            after: levels.levelOne.loss,
            aspects: changes,
            changed,
            ...(checkpoint === undefined ? {} : { checkpoint }),
        });
    }
    return outcomes;
}
