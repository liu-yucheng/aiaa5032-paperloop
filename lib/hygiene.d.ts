import { type PaperLoopLayout } from "./paths.js";
/** The maximum number of leftover paths that one scan reports. */
export declare const MAX_LEFTOVER_PATHS = 20;
/**
 * Directory names that the scan never enters and never reports.
 *
 * A version-control directory and an editor directory are not scratch space. The scan skips them
 * for speed and to avoid a false failure on the copy of a paper repository.
 */
export declare const IGNORED_DIRECTORY_NAMES: readonly string[];
/**
 * Directory names that hold a cache, a virtual environment, or a scratch copy without a dot.
 *
 * A Python or a JavaScript runtime creates these names on its own, so the rule of the dot
 * directory cannot cover them.
 */
export declare const NON_DOT_DIRECTORY_NAMES: readonly string[];
/** File names that hold a scratch artifact, whatever their directory. */
export declare const TEMPORARY_FILE_NAMES: readonly string[];
/** File name suffixes that hold a scratch artifact, whatever their directory. */
export declare const TEMPORARY_FILE_SUFFIXES: readonly string[];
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
export declare function isIgnoredDirectoryName(name: string): boolean;
/** Tell whether a directory name is temporary. */
export declare function isTemporaryDirectoryName(name: string): boolean;
/** Tell whether a file name is a scratch artifact. */
export declare function isTemporaryFileName(name: string): boolean;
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
export declare function protectedHygienePaths(layout: PaperLoopLayout): string[];
/**
 * Return the directories that the scan covers.
 *
 * The scan covers the whole paper sub-workspace of the session. A temporary path outside the six
 * task trees is also a temporary path of the workspace, so one root covers every write of a
 * subagent. The scan skips the ignored directory names.
 */
export declare function hygieneRoots(layout: PaperLoopLayout): string[];
/** List the leftover temporary paths under the named roots. */
export declare function temporaryLeftovers(roots: readonly string[], limit?: number, protectedPaths?: readonly string[]): Promise<TemporaryLeftover[]>;
/** Return the leftover temporary paths of one session workspace. */
export declare function workspaceLeftovers(layout: PaperLoopLayout, limit?: number): Promise<TemporaryLeftover[]>;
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
export declare function deleteLeftovers(layout: PaperLoopLayout): Promise<string[]>;
/**
 * Return the problems of the workspace hygiene of one session.
 *
 * The result is empty when the workspace holds no leftover path. Each entry is a short phrase
 * that names the leftover paths, so a stage gate can add it to its list of missing artifacts.
 */
export declare function workspaceHygieneProblems(layout: PaperLoopLayout): Promise<string[]>;
/** Format the leftover paths as one sentence fragment. */
export declare function formatLeftovers(leftovers: readonly TemporaryLeftover[]): string;
