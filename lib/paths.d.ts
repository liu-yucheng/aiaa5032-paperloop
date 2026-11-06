/** Path resolution and containment checks for one PaperLoop app-data tree. */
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
export declare function isInside(root: string, candidate: string): boolean;
/** Compare two paths with the case rules of the current platform. */
export declare function samePath(left: string, right: string): boolean;
/**
 * Resolve the app-data root.
 *
 * A relative value resolves against the session base directory and must stay
 * inside it. An absolute value may point outside the session workspace, because
 * the default root lives in the user home directory and the plugin setting can
 * select another global location.
 */
export declare function resolveAppData(appDataInput: string, baseDirectory: string): string;
/** Return the default app-data path in the user home directory. */
export declare function defaultAppData(): string;
/**
 * Resolve the reproduction workspace.
 *
 * Without a session base directory, a relative path resolves against the
 * app-data root, and the workspace must stay inside that root. With a session
 * base directory, a relative path resolves against the session workspace
 * instead. This lets a user keep app data and the reproduction workspace in
 * separate sibling directories.
 */
export declare function resolveWorkspace(appData: string, workspaceInput?: string, baseDirectory?: string): string;
/**
 * Build the full path layout for one app-data root and workspace.
 *
 * A version of 0 or higher selects `configs_ro/v<N>/`. A negative version
 * selects the legacy `configs_ro/` root, which the service migrates to v0.
 * The service selects the latest version before it loads a configuration.
 */
export declare function buildLayout(appData: string, workspace: string, configsReadOnlyVersion?: number): PaperLoopLayout;
/** Reject a relative path that can escape its base directory. */
export declare function assertSafeRelativePath(relativePath: string): string;
/** Join a safe relative path to a base path and verify the result. */
export declare function joinInside(base: string, relativePath: string): string;
/** Format a path for a prompt. Typst and Python both accept forward slashes. */
export declare function toPromptPath(value: string): string;
/** Return true when the value looks like a network or Git URL instead of a path. */
export declare function isRemoteLocation(value: string): boolean;
