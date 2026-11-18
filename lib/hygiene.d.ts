import type { PaperLoopLayout } from "./paths.js";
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
 * Return the directories that the scan covers.
 *
 * The scan covers the original code tree, the three code task trees, and the two report trees. It
 * does not cover the original paper directory, because that directory holds the input PDF only.
 */
export declare function hygieneRoots(layout: PaperLoopLayout): string[];
/** List the leftover temporary paths under the named roots. */
export declare function temporaryLeftovers(roots: readonly string[]): Promise<TemporaryLeftover[]>;
/** Return the leftover temporary paths of one session workspace. */
export declare function workspaceLeftovers(layout: PaperLoopLayout): Promise<TemporaryLeftover[]>;
/**
 * Return the problems of the workspace hygiene of one session.
 *
 * The result is empty when the workspace holds no leftover path. Each entry is a short phrase
 * that names the leftover paths, so a stage gate can add it to its list of missing artifacts.
 */
export declare function workspaceHygieneProblems(layout: PaperLoopLayout): Promise<string[]>;
/** Format the leftover paths as one sentence fragment. */
export declare function formatLeftovers(leftovers: readonly TemporaryLeftover[]): string;
