// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Path resolution and containment checks for one PaperLoop app-data tree. */

import os from "node:os";
import path from "node:path";

import { PaperLoopError } from "./errors.js";
import { APP_DATA_DIRECTORY_NAME, WORKSPACE_DIRECTORY_NAME } from "./constants.js";

export interface PaperLoopLayout {
  readonly appData: string;
  readonly workspace: string;
  readonly inputFile: string;
  readonly configsReadOnlyRoot: string;
  readonly configsReadOnly: string;
  readonly configsReadOnlyVersion: number;
  readonly rsiConfig: string;
  readonly paperloopConfig: string;
  readonly configsReadWrite: string;
  readonly evals: string;
  readonly history: string;
  readonly state: string;
  readonly currentRunFile: string;
  readonly originalPaper: string;
  readonly originalCode: string;
  readonly originalSource: string;
  readonly reproductionCode: string;
  readonly reproductionSource: string;
  readonly reproductionOutput: string;
  readonly reproductionReport: string;
  readonly reproductionMedia: string;
  readonly innovationCode: string;
  readonly innovationSource: string;
  readonly innovationOutput: string;
  readonly innovationReport: string;
  readonly innovationMedia: string;
  readonly appReadme: string;
}

/** Return true when `candidate` is `root` or a descendant of `root`. */
export function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  if (relative === "") {
    return true;
  }
  return !relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative);
}

/** Compare two paths with the case rules of the current platform. */
export function samePath(left: string, right: string): boolean {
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
 * the default root lives in the user home directory and the plugin setting can
 * select another global location.
 */
export function resolveAppData(appDataInput: string, baseDirectory: string): string {
  const trimmed = appDataInput.trim();
  if (trimmed === "") {
    throw new PaperLoopError("INVALID_ARGUMENT", "The app data path must not be empty.");
  }
  const base = path.resolve(baseDirectory);
  const appData = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
  if (!path.isAbsolute(trimmed) && !isInside(base, appData)) {
    throw new PaperLoopError(
      "INVALID_PATH",
      `A relative app data path must stay inside the session workspace: ${base}`,
      { appData, baseDirectory: base },
    );
  }
  if (samePath(base, appData)) {
    throw new PaperLoopError(
      "INVALID_PATH",
      "The app data path must be a subdirectory, not the session workspace itself.",
      { appData, baseDirectory: base },
    );
  }
  if (path.parse(appData).root === appData) {
    throw new PaperLoopError("INVALID_PATH", "The app data path must not be a filesystem root.");
  }
  return appData;
}

/** Return the default app-data path in the user home directory. */
export function defaultAppData(): string {
  return path.join(os.homedir(), APP_DATA_DIRECTORY_NAME);
}

/**
 * Resolve the reproduction workspace.
 *
 * Without a session base directory, a relative path resolves against the
 * app-data root, and the workspace must stay inside that root. With a session
 * base directory, a relative path resolves against the session workspace
 * instead. This lets a user keep app data and the reproduction workspace in
 * separate sibling directories.
 */
export function resolveWorkspace(
  appData: string,
  workspaceInput?: string,
  baseDirectory?: string,
): string {
  const trimmed = (workspaceInput ?? "").trim();
  const base = baseDirectory === undefined ? path.resolve(appData) : path.resolve(baseDirectory);
  const candidate =
    trimmed === ""
      ? path.resolve(appData, WORKSPACE_DIRECTORY_NAME)
      : path.isAbsolute(trimmed)
        ? path.resolve(trimmed)
        : path.resolve(base, trimmed);
  if (trimmed === "") {
    return candidate;
  }
  if (samePath(candidate, path.resolve(appData))) {
    throw new PaperLoopError(
      "INVALID_PATH",
      "The workspace path must not be the app data path itself.",
      { appData, workspace: candidate },
    );
  }
  const allowed =
    isInside(base, candidate) ||
    isInside(path.resolve(appData), candidate);
  if (!allowed || samePath(base, candidate)) {
    const message =
      baseDirectory === undefined
        ? "The workspace path must be a subdirectory of the app data path."
        : "The workspace path must be a subdirectory of the session workspace or the app data path.";
    throw new PaperLoopError("INVALID_PATH", message, {
      appData,
      baseDirectory: base,
      workspace: candidate,
    });
  }
  return candidate;
}

/**
 * Build the full path layout for one app-data root and workspace.
 *
 * A version of 0 or higher selects `configs_ro/v<N>/`. A negative version
 * selects the legacy `configs_ro/` root, which the service migrates to v0.
 * The service selects the latest version before it loads a configuration.
 */
export function buildLayout(
  appData: string,
  workspace: string,
  configsReadOnlyVersion = 0,
): PaperLoopLayout {
  const configsReadOnlyRoot = path.join(appData, "configs_ro");
  const configsReadOnly =
    configsReadOnlyVersion < 0
      ? configsReadOnlyRoot
      : path.join(configsReadOnlyRoot, `v${configsReadOnlyVersion}`);
  return {
    appData,
    workspace,
    inputFile: path.join(appData, "input.json"),
    configsReadOnlyRoot,
    configsReadOnly,
    configsReadOnlyVersion,
    rsiConfig: path.join(configsReadOnly, "rsi.json"),
    paperloopConfig: path.join(configsReadOnly, "paperloop.json"),
    configsReadWrite: path.join(appData, "configs_rw"),
    evals: path.join(appData, "evals"),
    history: path.join(appData, "history"),
    state: path.join(appData, "state"),
    currentRunFile: path.join(appData, "state", "current.json"),
    originalPaper: path.join(workspace, "original", "paper"),
    originalCode: path.join(workspace, "original", "code"),
    originalSource: path.join(workspace, "original", "code", "source"),
    reproductionCode: path.join(workspace, "reproduction", "code"),
    reproductionSource: path.join(workspace, "reproduction", "code", "source"),
    reproductionOutput: path.join(workspace, "reproduction", "code", "output"),
    reproductionReport: path.join(workspace, "reproduction", "report"),
    reproductionMedia: path.join(workspace, "reproduction", "report", "media"),
    innovationCode: path.join(workspace, "innovation", "code"),
    innovationSource: path.join(workspace, "innovation", "code", "source"),
    innovationOutput: path.join(workspace, "innovation", "code", "output"),
    innovationReport: path.join(workspace, "innovation", "report"),
    innovationMedia: path.join(workspace, "innovation", "report", "media"),
    appReadme: path.join(appData, "README.md"),
  };
}

/** Reject a relative path that can escape its base directory. */
export function assertSafeRelativePath(relativePath: string): string {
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
export function joinInside(base: string, relativePath: string): string {
  const safe = assertSafeRelativePath(relativePath);
  const candidate = path.resolve(base, safe);
  if (!isInside(base, candidate)) {
    throw new PaperLoopError("INVALID_PATH", `The path escapes its base: ${relativePath}`, { base });
  }
  return candidate;
}

/** Format a path for a prompt. Typst and Python both accept forward slashes. */
export function toPromptPath(value: string): string {
  return path.resolve(value).replaceAll("\\", "/");
}

/** Return true when the value looks like a network or Git URL instead of a path. */
export function isRemoteLocation(value: string): boolean {
  const trimmed = value.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || /^git@[^:]+:/i.test(trimmed);
}

