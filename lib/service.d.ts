import type { Agent, PluginContext } from "./dsh.js";
import type { AuditResult, BackwardOptions, BackwardResult, ConfigResult, ForwardOptions, ForwardResult, SettingsInfo, StageId, StatusResult } from "./types.js";
export declare class PaperLoopService {
    private readonly ctx;
    private readonly readConfiguredRoot;
    private readonly readTimeLimits;
    constructor(ctx: PluginContext, readConfiguredRoot?: () => string, readTimeLimits?: () => Partial<Record<StageId, number>>);
    /** Run stages 1 to 6 for each paper PDF. */
    forward(agent: Agent, options: ForwardOptions, signal: AbortSignal): Promise<ForwardResult>;
    /** Apply pending evolution plans with stage 7. */
    backward(agent: Agent, options: BackwardOptions, signal: AbortSignal): Promise<BackwardResult>;
    /** Report the pending evolutions and the latest session. */
    status(agent: Agent, appDataInput: string): Promise<StatusResult>;
    /** Recompute the deterministic audit of one session. */
    audit(agent: Agent, appDataInput: string, sessionId?: string): Promise<AuditResult>;
    /** Read, validate, list, or write a configuration. */
    config(agent: Agent, action: string, appDataInput: string, subagentInput: string, valueJson: string): Promise<ConfigResult>;
    /** Return the app-data roots and the stage time limits for the settings page. */
    settingsInfo(): Promise<SettingsInfo>;
    /** Create the app-data directory from the seed when it is absent or empty. */
    seedConfiguredAppData(): Promise<void>;
    /** Delete the configured app-data directory and copy the seed into its place. */
    resetConfiguredAppData(): Promise<void>;
    /** Delete the configured app-data directory. The next access copies the seed. */
    clearConfiguredAppData(): Promise<void>;
    private forwardOne;
    private backwardOne;
    private publishEvolution;
    private tryAudit;
    private writeSessionRecord;
    private showConfig;
    private validateAll;
    private listPendingEvolutions;
    private selectPending;
    private lastSession;
    private requireSession;
    private layoutForSession;
    private requirePaper;
    private resolveRepository;
    private uniqueSessionId;
    private baseLayout;
    private ensureDirectories;
    private resolveAppDataPath;
    private configuredAppData;
    private stageTimeLimitDefaults;
    private requireBaseDirectory;
}
/** Return the app-data directory name for documentation and tests. */
export declare const APP_DATA_NAME = ".dsh-aiaa5032-paperloop";
