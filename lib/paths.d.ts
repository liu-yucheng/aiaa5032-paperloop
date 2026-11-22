import type { Split } from "./types.js";
/** The resolved paths of one paper sub-workspace and one session. */
export interface PaperLoopLayout {
    readonly appData: string;
    readonly workspace: string;
    readonly split: Split;
    readonly sessionId: string;
    readonly inputFile: string;
    readonly sessionFile: string;
    readonly configsReadOnlyRoot: string;
    readonly configsReadOnly: string;
    readonly configsReadOnlyVersion: number;
    readonly rsiConfig: string;
    readonly paperloopConfig: string;
    readonly configsReadWrite: string;
    readonly evals: string;
    readonly evalsPending: string;
    readonly evalsApplied: string;
    readonly evalsValidated: string;
    readonly evalsTested: string;
    readonly evolutions: string;
    readonly evolutionsPending: string;
    readonly evolutionsApplied: string;
    readonly evaluationDirectory: string;
    readonly evolutionDirectory: string;
    readonly sessions: string;
    readonly sessionDirectory: string;
    readonly history: string;
    readonly state: string;
    readonly currentRunFile: string;
    /** The temporary root of one session. It lives in the temporary directory of the system. */
    readonly temporaryRoot: string;
    /** The virtual environment of one session. */
    readonly virtualEnvironment: string;
    /** The tool cache of one session. */
    readonly cacheDirectory: string;
    readonly originalPaper: string;
    readonly originalCode: string;
    readonly originalSource: string;
    /** The dependency manifest of the debugged original code. */
    readonly originalManifest: string;
    /** The entry script of the debugged original code. */
    readonly originalMainScript: string;
    /** The machine-readable record of the minimal-scale run of the original code. */
    readonly originalMinimalRun: string;
    /** The notes of the Runtime stage. */
    readonly originalNotes: string;
    readonly reproductionCode: string;
    readonly reproductionSource: string;
    /** The input data of the reproduction task. */
    readonly reproductionInputs: string;
    /** The run output of the reproduction task. */
    readonly reproductionOutputs: string;
    /** The documentation website of the refactored reproduction code. */
    readonly reproductionDocs: string;
    readonly reproductionReport: string;
    /** The directory that holds the figures and the animations of the reproduction report. */
    readonly reproductionAssets: string;
    /** The index of the figures and the animations of the reproduction report. */
    readonly reproductionAssetIndex: string;
    /** The standalone HTML page of the reproduction report. */
    readonly reproductionReportPage: string;
    readonly explorationCode: string;
    readonly explorationSource: string;
    readonly explorationInputs: string;
    readonly explorationOutputs: string;
    /** The documentation website of the exploration code. */
    readonly explorationDocs: string;
    /** The direction files of the exploration loop. */
    readonly explorationDirections: string;
    /** The decision file of the exploration loop. */
    readonly explorationDecision: string;
    /** The next-round directions file of the exploration loop. */
    readonly explorationDirectionsFile: string;
    /** The code instructions that the Researcher writes for the Coder. */
    readonly explorationInstructions: string;
    readonly innovationCode: string;
    readonly innovationSource: string;
    readonly innovationInputs: string;
    readonly innovationOutputs: string;
    /** The documentation website of the refactored innovation code. */
    readonly innovationDocs: string;
    readonly innovationReport: string;
    /** The directory that holds the figures and the animations of the innovation report. */
    readonly innovationAssets: string;
    /** The index of the figures and the animations of the innovation report. */
    readonly innovationAssetIndex: string;
    /** The standalone HTML page of the innovation report. */
    readonly innovationReportPage: string;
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
 * the default root lives in the user home directory.
 */
export declare function resolveAppData(appDataInput: string, baseDirectory: string): string;
/** Return the default app-data path in the user home directory. */
export declare function defaultAppData(): string;
/**
 * Convert one identifier to a single path segment.
 *
 * A session identifier holds a timestamp and a paper stem, so it may hold a character that a
 * filesystem rejects. The function keeps a letter, a digit, a dot, a hyphen, and an underscore,
 * and it replaces every other character with an underscore.
 */
export declare function safePathSegment(identifier: string): string;
/**
 * Build the full path layout for one paper sub-workspace and one session.
 *
 * A version of 0 or higher selects `configs_ro/v<N>/`. A negative version
 * selects the legacy `configs_ro/` root.
 */
export declare function buildLayout(appData: string, workspace: string, configsReadOnlyVersion?: number, sessionId?: string, split?: Split): PaperLoopLayout;
/** Reject a relative path that can escape its base directory. */
export declare function assertSafeRelativePath(relativePath: string): string;
/** Join a safe relative path to a base path and verify the result. */
export declare function joinInside(base: string, relativePath: string): string;
/** Format a path for a prompt. A browser and Python both accept forward slashes. */
export declare function toPromptPath(value: string): string;
/** Return true when the value looks like a network or Git URL instead of a path. */
export declare function isRemoteLocation(value: string): boolean;
