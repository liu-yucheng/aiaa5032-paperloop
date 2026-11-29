import { type RuntimeActivationShell } from "./constants.js";
import { type PaperLoopLayout } from "./paths.js";
/**
 * The longest environment path that the plugin accepts without a warning.
 *
 * A Python 3 interpreter on Windows fails to unpack a package when the path of the environment is
 * deep, because the unpacked file path exceeds the path-length limit of the device. The limit is
 * a warning and not an error, because the limit depends on the packages of one paper.
 */
export declare const MAX_RUNTIME_ENVIRONMENT_PATH_LENGTH = 120;
/** The machine-readable record of one shared runtime. */
export interface RuntimeRecord {
    /** The schema version of the record. */
    readonly schemaVersion: number;
    /**
     * The dependency manifest that the plugin wrote when the runtime directory was new.
     *
     * The value stays the same after a subagent adds a dependency, so the record tells whether the
     * manifest still holds only the plugin defaults.
     */
    readonly initialManifest: string;
    /** The Python requirement that the plugin wrote. */
    readonly requiresPython: string;
    /** The absolute path of the shared virtual environment, with forward slashes. */
    readonly environment: string;
    /** The absolute path of the shared dependency manifest, with forward slashes. */
    readonly manifest: string;
    /** The absolute path of each activation script, with forward slashes. */
    readonly activationScripts: readonly string[];
    /** The time of the first preparation of the runtime directory. */
    readonly createdAt: string;
    /** The time of the last preparation of the runtime directory. */
    readonly updatedAt: string;
}
/** The result of one preparation of a shared runtime. */
export interface RuntimePreparationResult {
    /** True when the function created the dependency manifest. */
    readonly createdManifest: boolean;
    /** True when the function created the shared virtual environment directory. */
    readonly environmentExists: boolean;
    /** The absolute path of each activation script that the function wrote. */
    readonly activationScripts: readonly string[];
    /** One sentence for each condition that a reader must know. */
    readonly notes: readonly string[];
}
/**
 * Return the text of the shared dependency manifest.
 *
 * The manifest declares no dependency. A subagent adds a dependency with
 * `uv add --project <pws>/runtime <package>`, so the manifest and the lock file record every
 * dependency of the paper sub-workspace in one place.
 */
export declare function runtimeManifestText(): string;
/**
 * Return the text of one activation script.
 *
 * The script activates the shared environment of the paper sub-workspace and sets the two
 * variables that `uv` reads. The script holds absolute paths, so a subagent can run it from any
 * directory and the boundary scan can verify each path.
 */
export declare function activationScriptText(layout: PaperLoopLayout, shell: RuntimeActivationShell): string;
/**
 * Prepare the shared runtime of one paper sub-workspace.
 *
 * The function creates the runtime directory, writes the dependency manifest when it is absent,
 * writes the three activation scripts into each code directory, and writes the runtime record.
 * The function never deletes or rewrites a manifest that a subagent extended.
 *
 * The plugin calls this function before the pass clock starts. A second call is safe and cheap.
 */
export declare function prepareSharedRuntime(layout: PaperLoopLayout): Promise<RuntimePreparationResult>;
/**
 * Read the runtime record of one paper sub-workspace.
 *
 * The function returns `undefined` when the record is absent or unreadable, because a missing
 * record only means that the plugin has not prepared the runtime yet.
 */
export declare function readRuntimeRecord(layout: PaperLoopLayout): Promise<RuntimeRecord | undefined>;
/**
 * Return the files that the shared runtime must hold.
 *
 * A stage gate calls this function to report a missing manifest or a missing activation script as
 * a missing artifact instead of a time limit failure.
 */
export declare function runtimeRequiredFiles(layout: PaperLoopLayout): readonly string[];
/** The file names that the runtime directory holds, for one documentation sentence. */
export declare const RUNTIME_FILE_NAMES: readonly string[];
