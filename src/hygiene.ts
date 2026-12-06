// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Workspace hygiene check of a PaperLoop session.
 *
 * A subagent keeps a scratch file under a dot directory and deletes it before it returns. The
 * plugin cannot trust that report, so this module scans the session workspace and names every
 * leftover. The stage gate of the runner and the artifact audit both call this module.
 *
 * A dot directory is temporary unless its name is in `IGNORED_DIRECTORY_NAMES`. A directory that
 * is not a dot directory is temporary only when its name is in
 * `NON_DOT_DIRECTORY_NAMES`, because a language runtime creates those names without the dot.
 */

import fs from "node:fs/promises";
import path from "node:path";

import { isInside, samePath, type PaperLoopLayout } from "./paths.js";

/** The maximum number of leftover paths that one scan reports. */
export const MAX_LEFTOVER_PATHS = 20;

/**
 * Directory names that the scan never enters and never reports.
 *
 * A version-control directory and an editor directory are not scratch space. The scan skips them
 * for speed and to avoid a false failure on the copy of a paper repository.
 */
export const IGNORED_DIRECTORY_NAMES: readonly string[] = [
  ".circleci",
  ".devcontainer",
  ".git",
  ".github",
  ".gitlab",
  ".hg",
  ".svn",
  ".vscode",
];

/**
 * Directory names that hold a cache, a virtual environment, or a scratch copy without a dot.
 *
 * A Python or a JavaScript runtime creates these names on its own, so the rule of the dot
 * directory cannot cover them.
 */
export const NON_DOT_DIRECTORY_NAMES: readonly string[] = [
  "__pycache__",
  "node_modules",
  "target",
  "venv",
];

/** File names that hold a scratch artifact, whatever their directory. */
export const TEMPORARY_FILE_NAMES: readonly string[] = [
  ".DS_Store",
  "Rplots.pdf",
  "Thumbs.db",
];

/** File name suffixes that hold a scratch artifact, whatever their directory. */
export const TEMPORARY_FILE_SUFFIXES: readonly string[] = [".pyc", ".pyo", ".tmp"];

/** One leftover path of a session workspace. */
export interface TemporaryLeftover {
  /** The workspace-relative path, with forward slashes. A directory ends with a slash. */
  readonly relativePath: string;
  /** The kind of the path. */
  readonly kind: "directory" | "file";
  /** One sentence that states why the scan reports the path. */
  readonly reason: string;
}

/** Tell whether the scan ignores a directory name. */
export function isIgnoredDirectoryName(name: string): boolean {
  return IGNORED_DIRECTORY_NAMES.includes(name);
}

/** Tell whether a directory name is temporary. */
export function isTemporaryDirectoryName(name: string): boolean {
  if (isIgnoredDirectoryName(name)) {
    return false;
  }
  if (name.startsWith(".")) {
    return true;
  }
  return NON_DOT_DIRECTORY_NAMES.includes(name);
}

/** Tell whether a file name is a scratch artifact. */
export function isTemporaryFileName(name: string): boolean {
  const lower = name.toLowerCase();
  if (TEMPORARY_FILE_NAMES.includes(name)) {
    return true;
  }
  return TEMPORARY_FILE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/**
 * Return the paths that the scan never reports and never enters.
 *
 * The app data directory and the session temporary root hold the records of the plugin, so the
 * scan must not report them and the cleanup must not delete them. The paper sub-workspace can be
 * an ancestor of the app data directory when the caller names one directory for both, and the
 * scan of that directory would otherwise report the app data as a temporary dot directory.
 *
 * The runtime directory holds the shared virtual environment of the paper sub-workspace. The name
 * `.venv` makes the environment a temporary directory, but one pass prepares it for every later
 * pass, so the scan must not report it and the cleanup must not delete it.
 */
export function protectedHygienePaths(layout: PaperLoopLayout): string[] {
  return [layout.appData, layout.temporaryRoot, layout.runtimeDirectory];
}

/**
 * Return the directories that the scan covers.
 *
 * The scan covers the whole paper sub-workspace of the session. A temporary path outside the six
 * task trees is also a temporary path of the workspace, so one root covers every write of a
 * subagent. The scan skips the ignored directory names.
 */
export function hygieneRoots(layout: PaperLoopLayout): string[] {
  return [layout.workspace];
}

/** List the leftover temporary paths under the named roots. */
export async function temporaryLeftovers(
  roots: readonly string[],
  limit: number = MAX_LEFTOVER_PATHS,
  protectedPaths: readonly string[] = [],
): Promise<TemporaryLeftover[]> {
  const leftovers: TemporaryLeftover[] = [];
  for (const root of roots) {
    await walk(root, root, leftovers, { limit, protectedPaths });
  }
  leftovers.sort((left, right) =>
    left.relativePath < right.relativePath ? -1 : left.relativePath > right.relativePath ? 1 : 0,
  );
  return leftovers;
}

/** Return the leftover temporary paths of one session workspace. */
export async function workspaceLeftovers(
  layout: PaperLoopLayout,
  limit: number = MAX_LEFTOVER_PATHS,
): Promise<TemporaryLeftover[]> {
  return temporaryLeftovers(hygieneRoots(layout), limit, protectedHygienePaths(layout));
}

/**
 * Delete each leftover temporary path of one session workspace.
 *
 * The plugin calls this function after the stage sequence of a pass, so a temporary path never
 * stays on disk after the pass. The function never deletes a path outside the paper sub-workspace
 * and never reports a protected directory. The result lists the removed workspace-relative paths.
 *
 * The function deletes nothing when the paper sub-workspace is the parent directory of the app data
 * directory. A backward pass uses that fallback when a pending record holds no workspace, and the
 * fallback directory belongs to the host and not to the plugin.
 */
export async function deleteLeftovers(layout: PaperLoopLayout): Promise<string[]> {
  const workspace = path.resolve(layout.workspace);
  if (samePath(workspace, path.dirname(path.resolve(layout.appData)))) {
    return [];
  }
  const removed: string[] = [];
  const leftovers = await workspaceLeftovers(layout, Number.MAX_SAFE_INTEGER);
  for (const leftover of leftovers) {
    const absolute = path.resolve(workspace, leftover.relativePath);
    const relative = path.relative(workspace, absolute);
    if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
      continue;
    }
    try {
      await fs.rm(absolute, { recursive: true, force: true });
      removed.push(leftover.relativePath);
    } catch {
      continue;
    }
  }
  return removed;
}

/**
 * Return the problems of the workspace hygiene of one session.
 *
 * The result is empty when the workspace holds no leftover path. Each entry is a short phrase
 * that names the leftover paths, so a stage gate can add it to its list of missing artifacts.
 */
export async function workspaceHygieneProblems(
  layout: PaperLoopLayout,
): Promise<string[]> {
  const leftovers = await workspaceLeftovers(layout);
  if (leftovers.length === 0) {
    return [];
  }
  return [
    `a workspace without a leftover temporary path (found ${formatLeftovers(leftovers)})`,
  ];
}

/** Format the leftover paths as one sentence fragment. */
export function formatLeftovers(leftovers: readonly TemporaryLeftover[]): string {
  return leftovers.map((leftover) => `\`${leftover.relativePath}\``).join(", ");
}

/** Scan one directory tree and append each leftover path. */
async function walk(
  root: string,
  current: string,
  leftovers: TemporaryLeftover[],
  options: { limit: number; protectedPaths: readonly string[] },
): Promise<void> {
  if (leftovers.length >= options.limit) {
    return;
  }
  let dirents;
  try {
    dirents = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return;
  }
  for (const dirent of dirents) {
    if (leftovers.length >= options.limit) {
      return;
    }
    const absolute = path.join(current, dirent.name);
    const relativePath = path.relative(root, absolute).replaceAll("\\", "/");
    if (dirent.isDirectory()) {
      if (isIgnoredDirectoryName(dirent.name)) {
        continue;
      }
      if (isProtectedPath(absolute, options.protectedPaths)) {
        continue;
      }
      if (isTemporaryDirectoryName(dirent.name)) {
        leftovers.push({
          relativePath: `${relativePath}/`,
          kind: "directory",
          reason: `The directory ${dirent.name} is a temporary directory.`,
        });
        continue;
      }
      await walk(root, absolute, leftovers, options);
      continue;
    }
    if (dirent.isFile() && isTemporaryFileName(dirent.name)) {
      leftovers.push({
        relativePath,
        kind: "file",
        reason: `The file ${dirent.name} is a scratch artifact.`,
      });
    }
  }
}

/** Tell whether a path is a protected path or a child of one. */
function isProtectedPath(candidate: string, protectedPaths: readonly string[]): boolean {
  return protectedPaths.some(
    (protectedPath) => samePath(protectedPath, candidate) || isInside(protectedPath, candidate),
  );
}
