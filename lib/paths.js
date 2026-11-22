// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Path resolution and containment checks for one PaperLoop session. */
import os from "node:os";
import path from "node:path";
import { ASSETS_DIRECTORY_NAME, ASSET_INDEX_FILE_NAME, DECISION_FILE_NAME, DEFAULT_APP_DATA_DIRECTORY, DIRECTIONS_FILE_NAME, INSTRUCTIONS_DIRECTORY_NAME, MAIN_SCRIPT_FILE_NAME, MINIMAL_RUN_FILE_NAME, PYPROJECT_FILE_NAME, REPORT_HTML_FILE_NAME, RUNTIME_NOTES_FILE_NAME, SPLIT_EVAL_DIRECTORY, TEMPORARY_ROOT_PREFIX, } from "./constants.js";
import { PaperLoopError } from "./errors.js";
/** Return true when `candidate` is `root` or a descendant of `root`. */
export function isInside(root, candidate) {
    const relative = path.relative(path.resolve(root), path.resolve(candidate));
    if (relative === "") {
        return true;
    }
    return !relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative);
}
/** Compare two paths with the case rules of the current platform. */
export function samePath(left, right) {
    const normalizedLeft = path.resolve(left);
    const normalizedRight = path.resolve(right);
    if (process.platform === "win32") {
        return normalizedLeft.toLowerCase() === normalizedRight.toLowerCase();
    }
    return normalizedLeft === normalizedRight;
}
/**
 * Resolve the app-data root.
 *
 * A relative value resolves against the session base directory and must stay
 * inside it. An absolute value may point outside the session workspace, because
 * the default root lives in the user home directory.
 */
export function resolveAppData(appDataInput, baseDirectory) {
    const trimmed = appDataInput.trim();
    if (trimmed === "") {
        throw new PaperLoopError("INVALID_ARGUMENT", "The app data path must not be empty.");
    }
    const base = path.resolve(baseDirectory);
    const appData = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
    if (!path.isAbsolute(trimmed) && !isInside(base, appData)) {
        throw new PaperLoopError("INVALID_PATH", `A relative app data path must stay inside the session workspace: ${base}`, { appData, baseDirectory: base });
    }
    if (samePath(base, appData)) {
        throw new PaperLoopError("INVALID_PATH", "The app data path must be a subdirectory, not the session workspace itself.", { appData, baseDirectory: base });
    }
    if (path.parse(appData).root === appData) {
        throw new PaperLoopError("INVALID_PATH", "The app data path must not be a filesystem root.");
    }
    return appData;
}
/** Return the default app-data path in the user home directory. */
export function defaultAppData() {
    return path.join(os.homedir(), DEFAULT_APP_DATA_DIRECTORY);
}
/**
 * Convert one identifier to a single path segment.
 *
 * A session identifier holds a timestamp and a paper stem, so it may hold a character that a
 * filesystem rejects. The function keeps a letter, a digit, a dot, a hyphen, and an underscore,
 * and it replaces every other character with an underscore.
 */
export function safePathSegment(identifier) {
    const segment = identifier.replace(/[^A-Za-z0-9._-]/gu, "_").replace(/^\.+/u, "");
    return segment === "" ? "_session" : segment;
}
/**
 * Build the full path layout for one paper sub-workspace and one session.
 *
 * A version of 0 or higher selects `configs_ro/v<N>/`. A negative version
 * selects the legacy `configs_ro/` root.
 */
export function buildLayout(appData, workspace, configsReadOnlyVersion = 0, sessionId = "_session", split = "train") {
    const configsReadOnlyRoot = path.join(appData, "configs_ro");
    const configsReadOnly = configsReadOnlyVersion < 0
        ? configsReadOnlyRoot
        : path.join(configsReadOnlyRoot, `v${configsReadOnlyVersion}`);
    const evals = path.join(appData, "evals");
    const evolutions = path.join(appData, "evolutions");
    const sessions = path.join(appData, "sessions");
    const sessionDirectory = path.join(sessions, sessionId);
    const temporaryRoot = path.join(os.tmpdir(), `${TEMPORARY_ROOT_PREFIX}${safePathSegment(sessionId)}`);
    return {
        appData,
        workspace,
        split,
        sessionId,
        inputFile: path.join(sessionDirectory, "input.json"),
        sessionFile: path.join(sessionDirectory, "session.json"),
        configsReadOnlyRoot,
        configsReadOnly,
        configsReadOnlyVersion,
        rsiConfig: path.join(configsReadOnly, "rsi.json"),
        paperloopConfig: path.join(configsReadOnly, "paperloop.json"),
        configsReadWrite: path.join(appData, "configs_rw"),
        evals,
        evalsPending: path.join(evals, "pending"),
        evalsApplied: path.join(evals, "applied"),
        evalsValidated: path.join(evals, "validated"),
        evalsTested: path.join(evals, "tested"),
        evolutions,
        evolutionsPending: path.join(evolutions, "pending"),
        evolutionsApplied: path.join(evolutions, "applied"),
        evaluationDirectory: path.join(evals, SPLIT_EVAL_DIRECTORY[split], sessionId),
        evolutionDirectory: path.join(evolutions, "pending", sessionId),
        sessions,
        sessionDirectory,
        history: path.join(appData, "history"),
        state: sessionDirectory,
        currentRunFile: path.join(sessionDirectory, "state.json"),
        temporaryRoot,
        virtualEnvironment: path.join(temporaryRoot, "environment"),
        cacheDirectory: path.join(temporaryRoot, "cache"),
        originalPaper: path.join(workspace, "original", "paper"),
        originalCode: path.join(workspace, "original", "code"),
        originalSource: path.join(workspace, "original", "code", "source"),
        originalManifest: path.join(workspace, "original", "code", PYPROJECT_FILE_NAME),
        originalMainScript: path.join(workspace, "original", "code", MAIN_SCRIPT_FILE_NAME),
        originalMinimalRun: path.join(workspace, "original", "code", MINIMAL_RUN_FILE_NAME),
        originalNotes: path.join(workspace, "original", "code", RUNTIME_NOTES_FILE_NAME),
        reproductionCode: path.join(workspace, "reproduction", "code"),
        reproductionSource: path.join(workspace, "reproduction", "code", "source"),
        reproductionInputs: path.join(workspace, "reproduction", "code", "inputs"),
        reproductionOutputs: path.join(workspace, "reproduction", "code", "outputs"),
        reproductionDocs: path.join(workspace, "reproduction", "code", "docs"),
        reproductionReport: path.join(workspace, "reproduction", "report"),
        reproductionAssets: path.join(workspace, "reproduction", "report", ASSETS_DIRECTORY_NAME),
        reproductionAssetIndex: path.join(workspace, "reproduction", "report", ASSETS_DIRECTORY_NAME, ASSET_INDEX_FILE_NAME),
        reproductionReportPage: path.join(workspace, "reproduction", "report", REPORT_HTML_FILE_NAME),
        explorationCode: path.join(workspace, "exploration", "code"),
        explorationSource: path.join(workspace, "exploration", "code", "source"),
        explorationInputs: path.join(workspace, "exploration", "code", "inputs"),
        explorationOutputs: path.join(workspace, "exploration", "code", "outputs"),
        explorationDocs: path.join(workspace, "exploration", "code", "docs"),
        explorationDirections: path.join(workspace, "exploration", "directions"),
        explorationDecision: path.join(workspace, "exploration", "directions", DECISION_FILE_NAME),
        explorationDirectionsFile: path.join(workspace, "exploration", "directions", DIRECTIONS_FILE_NAME),
        explorationInstructions: path.join(workspace, "exploration", INSTRUCTIONS_DIRECTORY_NAME),
        innovationCode: path.join(workspace, "innovation", "code"),
        innovationSource: path.join(workspace, "innovation", "code", "source"),
        innovationInputs: path.join(workspace, "innovation", "code", "inputs"),
        innovationOutputs: path.join(workspace, "innovation", "code", "outputs"),
        innovationDocs: path.join(workspace, "innovation", "code", "docs"),
        innovationReport: path.join(workspace, "innovation", "report"),
        innovationAssets: path.join(workspace, "innovation", "report", ASSETS_DIRECTORY_NAME),
        innovationAssetIndex: path.join(workspace, "innovation", "report", ASSETS_DIRECTORY_NAME, ASSET_INDEX_FILE_NAME),
        innovationReportPage: path.join(workspace, "innovation", "report", REPORT_HTML_FILE_NAME),
        appReadme: path.join(appData, "README.md"),
    };
}
/** Reject a relative path that can escape its base directory. */
export function assertSafeRelativePath(relativePath) {
    const normalized = relativePath.replaceAll("\\", "/").trim();
    if (normalized === "" || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
        throw new PaperLoopError("INVALID_PATH", `Expected a relative path: ${relativePath}`);
    }
    if (normalized.split("/").includes("..")) {
        throw new PaperLoopError("INVALID_PATH", `The path must not contain "..": ${relativePath}`);
    }
    if (normalized.includes("\0")) {
        throw new PaperLoopError("INVALID_PATH", "The path must not contain a null character.");
    }
    return normalized;
}
/** Join a safe relative path to a base path and verify the result. */
export function joinInside(base, relativePath) {
    const safe = assertSafeRelativePath(relativePath);
    const candidate = path.resolve(base, safe);
    if (!isInside(base, candidate)) {
        throw new PaperLoopError("INVALID_PATH", `The path escapes its base: ${relativePath}`, { base });
    }
    return candidate;
}
/** Format a path for a prompt. A browser and Python both accept forward slashes. */
export function toPromptPath(value) {
    return path.resolve(value).replaceAll("\\", "/");
}
/** Return true when the value looks like a network or Git URL instead of a path. */
export function isRemoteLocation(value) {
    const trimmed = value.trim();
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || /^git@[^:]+:/i.test(trimmed);
}
