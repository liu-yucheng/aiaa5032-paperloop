import type { AppDataExportResult, AppDataImportResult } from "./appDataArchive.js";
import type { Agent, PluginContext } from "./dsh.js";
import type { SpeedProfileInput } from "./speedProfile.js";
import type { AppDataInventory, AuditResult, BackwardOptions, FeedbackOptions, FeedbackResult, BackwardResult, HelpSnapshot, ConfigResult, ForwardOptions, ForwardResult, ResumeOptions, ResumeResult, SettingsInfo, StageId, StatusResult, TestResult, ValidationResult } from "./types.js";
export declare class PaperLoopService {
    private readonly readEvaluatorOneShotEnabled;
    private readonly ctx;
    private readonly readConfiguredRoot;
    private readonly readTimeLimits;
    private readonly readRollbackStreak;
    private readonly readSpeedProfile;
    constructor(ctx: PluginContext, readConfiguredRoot?: () => string, readTimeLimits?: () => Partial<Record<StageId, number>>, readRollbackStreak?: () => number, readSpeedProfile?: () => SpeedProfileInput, readEvaluatorOneShotEnabled?: () => boolean);
    /** Run the training split: stages 1 to 7, one loss, and one gradient. */
    forward(agent: Agent, options: ForwardOptions, signal: AbortSignal): Promise<ForwardResult>;
    /**
     * Run the validation split and keep or roll back the parameters.
     *
     * The pass writes no gradient. The plugin compares the mean validation loss
     * with the loss of the earlier validation passes. A loss that grows worse for
     * the configured number of consecutive passes triggers a rollback to the best
     * version, as a new version number. The settings page sets that number, and
     * the default is three passes.
     */
    validate(agent: Agent, options: ForwardOptions, signal: AbortSignal): Promise<ValidationResult>;
    /**
     * Return the streak threshold of the next validation pass.
     *
     * Precedence: the settings page, then the read-only paperloop.json, then the
     * built-in default of three passes.
     */
    private rollbackStreak;
    /**
     * Build the chronological validation loss series and end it with this pass.
     *
     * The records of `evals/validated/decisions.json` are the source. When that
     * history holds no scored pass, the scored checkpoints are the fallback, so
     * an app-data directory from an earlier release still compares.
     */
    private validationPoints;
    /**
     * Run the test split and report whether the current parameters improved.
     *
     * The pass writes no gradient and changes no parameter. The report compares
     * the mean test loss against every earlier parameters version.
     */
    test(agent: Agent, options: ForwardOptions, signal: AbortSignal): Promise<TestResult>;
    /** Apply pending evolution plans with stage 7. */
    backward(agent: Agent, options: BackwardOptions, signal: AbortSignal): Promise<BackwardResult>;
    /**
     * Inject human feedback into pending sessions and re-plan their gradients.
     *
     * The pass appends each feedback record to the evaluation directory and
     * re-runs the evaluator with the feedback in its prompt. The plugin then
     * rewrites the plan in `evolutions/pending`. The pass changes no parameter.
     */
    feedback(agent: Agent, options: FeedbackOptions, signal: AbortSignal): Promise<FeedbackResult>;
    /**
     * Continue one stopped session from the stage where it stopped.
     *
     * A manual interrupt and a network failure record no human intervention. The pass keeps
     * every stage that already has an ok status, and it runs the target stage again with a
     * resume prompt that names the earlier subagent session. The pass writes no gradient unless
     * it is a training session that ends with an ok status.
     */
    resume(agent: Agent, options: ResumeOptions, signal: AbortSignal): Promise<ResumeResult>;
    /** Report the pending evolutions and the latest session. */
    status(agent: Agent, appDataInput: string): Promise<StatusResult>;
    /** Recompute the deterministic audit of one session. */
    audit(agent: Agent, appDataInput: string, sessionId?: string): Promise<AuditResult>;
    /** Read, validate, list, or write a configuration. */
    config(agent: Agent, action: string, appDataInput: string, subagentInput: string, valueJson: string): Promise<ConfigResult>;
    /** Return the effective app-data directory as one host path. The browser panels read it. */
    appDataRootPath(): string;
    /** Return the app-data roots, the time limits, and the rollback policy for the settings page. */
    settingsInfo(): Promise<SettingsInfo>;
    /** Create the app-data directory from the seed when it is absent or empty. */
    seedConfiguredAppData(): Promise<void>;
    /** Delete the configured app-data directory and copy the seed into its place. */
    resetConfiguredAppData(): Promise<void>;
    /** Delete the configured app-data directory. The next access copies the seed. */
    clearConfiguredAppData(): Promise<void>;
    /** Return the app-data content that a factory reset would delete. */
    appDataInventory(): Promise<AppDataInventory>;
    /** Delete the app data and copy the packaged seed into its place. */
    factoryResetAppData(): Promise<AppDataInventory>;
    /**
     * Import one app-data ZIP file or directory into the configured app data.
     *
     * A relative source path resolves against the workspace of the session, and it must stay
     * inside that workspace. The import refuses a source that is not valid and compatible
     * PaperLoop app data, and it changes no file in that case.
     */
    importAppData(agent: Agent, source: string): Promise<AppDataImportResult>;
    /**
     * Export the configured app data to one ZIP file in the workspace of the session.
     *
     * The export creates the app data from the packaged seed when the directory is absent, so
     * the archive always holds a complete tree.
     */
    exportAppData(agent: Agent): Promise<AppDataExportResult>;
    /** Return the live facts that the help manual reports. */
    helpSnapshot(): Promise<HelpSnapshot>;
    /**
     * Return the detailed help page of one topic list.
     *
     * The plugin caches the page in `<app_data>/help/<key>.md`. A cached page is returned without a
     * subagent. A new page comes from a subagent, so the content follows the facts of this machine.
     *
     * @param topics The accepted topic identifiers. An empty list means every topic.
     * @param agent The chat agent that the subagent runs under.
     * @param signal The cancellation signal of the command.
     */
    helpTopics(topics: readonly string[], agent: Agent | undefined, signal: AbortSignal): Promise<string>;
    /** Run one split on every paper and return the mean loss. */
    private runSplit;
    /**
     * Run one split on one paper.
     *
     * The paper workspace is `<workspace>/<session_id>/`. The reserved set holds
     * the identifiers of the earlier papers in the same pass, so two papers with
     * the same file name stem never share one identifier.
     */
    private runSplitOne;
    /**
     * Delete the session temporary root and each leftover temporary path of the paper workspace.
     *
     * The pass keeps its stage results when the deletion fails, so the function records the failure
     * in the session notes instead of raising an error. The plugin never deletes a path outside the
     * temporary root of the session and the paper workspace.
     */
    private releaseSession;
    /**
     * Delete the temporary paths of one session when the state is out of scope.
     *
     * A failure of the deletion never hides the original error, so the function discards its own
     * error.
     */
    private discardSessionTemporaryPaths;
    /**
     * Record the plan that a backward pass applied and the metric that it targets.
     *
     * The record holds the value of each target metric before the change. The next pass of
     * the same split measures the value after the change, so the table states whether the
     * change worked instead of asserting it.
     */
    private recordAppliedPlan;
    /**
     * Prepare the shared runtime of the paper workspace before the pass clock starts.
     *
     * One runtime serves every code directory and every later pass, so the preparation happens once
     * and outside every stage time limit. The function records each note in the session state, so a
     * reader can tell a fresh runtime from a reused one.
     */
    private prepareRuntime;
    /**
     * Reduce the evaluation record to one scalar loss and write it.
     *
     * The loss uses the aspect weights of the read-only configuration, so two parameters
     * versions produce comparable numbers. A task that carries no score counts as the worst
     * score. A pass that wrote no evaluation record counts as the worst result, so a failed
     * pass moves the ledger instead of leaving it empty.
     */
    private recordLoss;
    /**
     * Rewrite the split ledger after a resumed pass.
     *
     * The first call of a pass writes the report with the loss it knew. A resumed pass
     * replaces that report with the loss of the completed run, so the validation decision
     * and the test verdict always see a number.
     */
    private recordSplitLedger;
    /**
     * Append one feedback record and re-run the evaluator for one session.
     *
     * The evaluator reads `feedback.json` in its prompt. The stage is valid only
     * when the new gradient names every feedback identifier. The loss is
     * recomputed from the new evaluation record, and the plan is republished.
     */
    private feedbackOne;
    private backwardOne;
    /** Read the parameters versions and the latest loss of each split. */
    private trainingState;
    private publishEvolution;
    private tryAudit;
    private writeSessionRecord;
    private showConfig;
    private validateAll;
    /** List the pending evolution plans with their 1-based session index. */
    private listPendingEvolutions;
    /**
     * Select the pending plans that the selectors name.
     *
     * A selector is a 1-based session index, a full identifier, or the start of
     * an identifier. A selector that names no plan or more than one plan adds one
     * problem message and selects nothing.
     */
    private selectPending;
    private lastSession;
    private requireSession;
    private layoutForSession;
    /**
     * Build the papers of one pass from the caller options.
     *
     * The item list wins when the caller names one, because it pairs each paper with its rubric. A
     * bare paper list keeps the behaviour of an earlier release.
     */
    private splitItems;
    /**
     * Resolve the rubric file that the caller referenced.
     *
     * The file must exist and it must be a JSON object. A missing file is an error, because a silent
     * drop would run the pass without the reference that the caller asked for.
     */
    private requireRubric;
    /**
     * Read the rubric that the first attempt of a session recorded.
     *
     * A resumed session must judge the same reference as the attempt that it continues. A record
     * without a rubric, or a copy that a reader removed, yields no reference.
     */
    private storedRubric;
    private requirePaper;
    private resolveRepository;
    /**
     * Choose the unique identifier of one paper session.
     *
     * The identifier is `<timestamp>_<paper_stem>_<rerun_count>`. The count
     * continues the sequence of the same paper stem in the same workspace, so a
     * repeated pass on one paper never reuses the identifier of an earlier pass.
     */
    private identifySession;
    /** Return the rerun counts of one paper stem in one workspace. */
    private rerunCounts;
    /** Report whether one session identifier already exists in the app data. */
    private sessionIdentifierExists;
    /** Return the 1-based index of every session in creation order. */
    private sessionIndexes;
    /**
     * Build the layout of the app data and the workspace root.
     *
     * The layout holds no real session, so its directory methods describe the
     * root only. Use the layout to read the configuration files.
     */
    private baseLayout;
    /** Create every directory of one session and the app data directories. */
    private ensureDirectories;
    /**
     * Create the app data directories and the configuration files of a split.
     *
     * The method creates no paper workspace directory and no session directory.
     * The workspace root therefore holds only the paper workspaces of the passes.
     */
    private ensureAppDataDirectories;
    /**
     * Create the paper workspace directories and the record directories of one
     * session.
     */
    private ensureSessionDirectories;
    /**
     * Remove the placeholder directories that an earlier plugin version wrote
     * into the workspace root.
     *
     * The method removes a directory only when the directory tree holds no file.
     */
    private removeWorkspacePlaceholders;
    private resolveAppDataPath;
    private configuredAppData;
    private stageTimeLimitDefaults;
    private requireBaseDirectory;
}
/** Return the app-data directory name for documentation and tests. */
export declare const APP_DATA_NAME = ".dsh-aiaa5032-paperloop";
