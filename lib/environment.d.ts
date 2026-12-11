import { type PaperLoopLayout } from "./paths.js";
/** The largest file that the boundary scan reads, in bytes. */
export declare const MAX_SCANNED_FILE_SIZE = 262144;
/** The largest number of files that the boundary scan reads. */
export declare const MAX_SCANNED_FILES = 500;
/** The file name suffixes that the boundary scan reads. */
export declare const SCANNED_FILE_SUFFIXES: readonly string[];
/** The names of the environment variables that name a write path of a tool. */
export declare const BOUNDARY_VARIABLE_NAMES: readonly string[];
/** One environment variable that the plugin sets for a session. */
export interface SessionEnvironmentVariable {
    /** The name of the environment variable. */
    readonly name: string;
    /** The absolute value, with forward slashes. */
    readonly value: string;
    /** One sentence that states what the variable controls. */
    readonly purpose: string;
}
/** The result of one cleanup of the temporary paths of a session. */
export interface SessionCleanupResult {
    /** True when the plugin deleted the temporary root of the session. */
    readonly removedEnvironmentRoot: boolean;
    /** The removed workspace-relative paths, with forward slashes. */
    readonly removedWorkspacePaths: readonly string[];
}
/**
 * Return the environment variables of one session.
 *
 * Every value is inside the temporary root of the session. The plugin uses one short root, so a
 * deep paper path cannot exceed the path-length limit of a Windows device. The list covers the
 * Python package manager, the Python interpreter, the model and kernel caches of the common
 * machine-learning library, and the package manager of another language.
 */
export declare function sessionEnvironmentVariables(layout: PaperLoopLayout): SessionEnvironmentVariable[];
/**
 * Render the environment variables as shell commands.
 *
 * The result holds one `export` line for the Bash shell and one `$env:` line for PowerShell. A
 * subagent runs the commands before the first command that installs a package.
 */
export declare function renderSessionEnvironmentCommands(layout: PaperLoopLayout): string;
/**
 * Create the three environment roots of one session.
 *
 * The function creates the runtime root of the paper workspace, the shared cache root of the
 * app data, and the temporary root of the session. A second call is safe.
 *
 * The function does not create the shared virtual environment itself. The `uv sync` command
 * creates it, and an empty directory at that path would confuse `uv`.
 */
export declare function prepareSessionEnvironment(layout: PaperLoopLayout): Promise<void>;
/**
 * Delete the temporary root of one session.
 *
 * The function deletes only a path that is a direct child of the temporary directory of the
 * system and whose name starts with the temporary prefix, so a wrong layout cannot delete a user
 * directory. The result reports whether the root existed.
 *
 * The function never deletes the runtime root or the shared cache root, because both roots must
 * serve the next pass.
 */
export declare function removeSessionEnvironment(layout: PaperLoopLayout): Promise<boolean>;
/**
 * Delete the temporary root of one session and each leftover path of the paper workspace.
 *
 * The plugin calls this function after the stage sequence of a pass, so the pass leaves no
 * temporary path on disk. The function is safe when the directories are absent. The function
 * keeps the shared runtime directory, because a stage subagent writes the runtime manifest and
 * the runtime record, and the shared environment belongs to the subagents of the pass.
 */
export declare function cleanupSessionTemporaryPaths(layout: PaperLoopLayout): Promise<SessionCleanupResult>;
/**
 * Return the paths outside the write roots that a workspace file names.
 *
 * The scan reads the text files of the paper workspace and reports each assignment of a
 * boundary variable whose value is not inside the paper workspace, the app data directory, or
 * the session temporary root. An indirect value, for example `%LOCALAPPDATA%/uv`, is also a note,
 * because the plugin cannot verify an indirect value and the value usually points in the user
 * profile.
 *
 * The report is advisory. The runner records each entry as a stage note, and the audit renders
 * each entry as an advisory row. The plugin does not fail a stage because of an entry.
 *
 * The result is empty when the workspace names no such path. Each entry is one sentence.
 */
export declare function externalEnvironmentProblems(layout: PaperLoopLayout): Promise<string[]>;
/**
 * Tell whether a path value stays inside the write roots of one session.
 *
 * A relative value is inside the paper workspace, because a subagent runs there. An indirect
 * value, for example `%LOCALAPPDATA%/uv`, is never inside a write root, because the plugin cannot
 * verify the expanded path and the expansion usually points at the user profile.
 */
export declare function isInsideWriteRoots(layout: PaperLoopLayout, value: string): boolean;
