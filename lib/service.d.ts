/** High-level PaperLoop operations used by the five tools. */
import type { Agent, PluginContext } from "./dsh.js";
import type { AuditResult, ConfigResult, RunOptions, RunResult, SettingsInfo, SetupOptions, SetupResult, StageId, StatusResult } from "./types.js";
export declare class PaperLoopService {
    private readonly ctx;
    private readonly readConfiguredRoot;
    private readonly readTimeLimits;
    constructor(ctx: PluginContext, readConfiguredRoot?: () => string, readTimeLimits?: () => Partial<Record<StageId, number>>);
    /** Create the app-data tree and the first configuration revision. */
    setup(agent: Agent, options: SetupOptions): Promise<SetupResult>;
    /** Run the seven stages, a slice, or a resume of an interrupted run. */
    run(agent: Agent, options: RunOptions, signal: AbortSignal): Promise<RunResult>;
    /** Report the current run and the artifact checks. */
    status(agent: Agent, appDataInput: string): Promise<StatusResult>;
    /** Recompute the deterministic audit. */
    audit(agent: Agent, appDataInput: string): Promise<AuditResult>;
    /** Read, validate, list, or write a configuration. */
    config(agent: Agent, action: string, appDataInput: string, subagentInput: string, valueJson: string): Promise<ConfigResult>;
    private showConfig;
    private validateAll;
    private dryRun;
    private materializePaper;
    private resolveRepository;
    /** Return the app-data roots and the stage time limits for the settings page. */
    settingsInfo(): Promise<SettingsInfo>;
    /** Read the per-stage defaults from the selected `rsi.json`, or use the built-in values. */
    private stageTimeLimitDefaults;
    /** Create the app-data directory from the seed when it is absent or empty. */
    seedConfiguredAppData(): Promise<void>;
    /** Delete the configured app-data directory and copy the seed into its place. */
    resetConfiguredAppData(): Promise<void>;
    /** Delete the configured app-data directory. The next access copies the seed. */
    clearConfiguredAppData(): Promise<void>;
    private requireBaseDirectory;
    private prepareAppData;
    private requireLayout;
    private layoutFromAppData;
}
/** Return the app-data directory name for documentation and tests. */
export declare const APP_DATA_NAME = ".dsh-aiaa5032-paperloop";
