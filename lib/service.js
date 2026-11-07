// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** High-level PaperLoop operations used by the five tools. */
import { promises as fs } from "node:fs";
import path from "node:path";
import { APP_DATA_DIRECTORY_NAME, DEFAULT_PAPERLOOP_CONFIG, DEFAULT_RSI_CONFIG, DEFAULT_STAGE_TIME_LIMITS, STAGE_BY_ID, STAGE_IDS, STAGE_INDEX, SUBAGENT_NAMES, STATE_SCHEMA_VERSION, defaultSubagentConfig, } from "./constants.js";
import { latestVersion, loadAllSubagentConfigs, loadPaperLoopConfig, loadRsiConfig, loadSubagentConfig, nextVersion, normalizeRsiConfig, normalizeSubagentConfig, validatePaperLoopConfig, validateRsiConfig, validateSubagentConfig, writeSubagentConfigRevision, } from "./config.js";
import { PaperLoopError, errorMessage } from "./errors.js";
import { ensureDir, pathExists, readJsonFile, writeJsonFile, writeTextFile } from "./files.js";
import { buildLayout, isInside, isRemoteLocation, resolveAppData, samePath, resolveWorkspace, toPromptPath, } from "./paths.js";
import { clearAppData, defaultAppDataRoot, defaultSeedDirectory, ensureAppDataSeed, normalizeAppDataRoot, resetAppData, } from "./seed.js";
import { renderAppReadme, renderSubagentConfigMarkdown } from "./prompts.js";
import { PaperLoopRunner, createRunState, readRunState, saveRunState } from "./runner.js";
import { inspectArtifacts, runAudit } from "./audit.js";
import { STAGE_TIME_LIMIT_SETTINGS, resolveStageTimeLimit, } from "./timeLimits.js";
export class PaperLoopService {
    ctx;
    readConfiguredRoot;
    readTimeLimits;
    constructor(ctx, readConfiguredRoot = () => "", readTimeLimits = () => ({})) {
        this.ctx = ctx;
        this.readConfiguredRoot = readConfiguredRoot;
        this.readTimeLimits = readTimeLimits;
    }
    /** Create the app-data tree and the first configuration revision. */
    async setup(agent, options) {
        const base = await this.requireBaseDirectory(agent);
        const prepared = await this.prepareAppData(base, options.appData);
        const appData = prepared.appData;
        const workspace = resolveWorkspace(appData, options.workspace, base);
        const layout = buildLayout(appData, workspace);
        const inputFileExists = await pathExists(layout.inputFile);
        if (inputFileExists && !options.force) {
            throw new PaperLoopError("ALREADY_INITIALIZED", `The app data is already initialized: ${appData}. Use force to rewrite the input.`);
        }
        const paper = await this.materializePaper(appData, options.paper ?? "", base);
        const repo = await this.resolveRepository(options.repo ?? "", base);
        if (paper === "" || repo === "") {
            throw new PaperLoopError("INVALID_ARGUMENT", "paperloop_setup needs a paper PDF or URL and a repository URL or local path.");
        }
        const language = options.language === "zh" ? "zh" : "en";
        const created = [];
        const directories = [
            layout.appData,
            layout.workspace,
            layout.configsReadOnlyRoot,
            layout.configsReadWrite,
            layout.evals,
            layout.history,
            layout.state,
            layout.originalPaper,
            layout.originalCode,
            layout.originalSource,
            layout.reproductionCode,
            layout.reproductionSource,
            layout.reproductionOutput,
            layout.reproductionReport,
            layout.reproductionMedia,
            layout.innovationCode,
            layout.innovationSource,
            layout.innovationOutput,
            layout.innovationReport,
            layout.innovationMedia,
        ];
        for (const directory of directories) {
            if (!(await pathExists(directory))) {
                await ensureDir(directory);
                created.push(toPromptPath(directory));
            }
        }
        const readOnlyVersion = Math.max(0, await latestVersion(layout.configsReadOnlyRoot));
        const configLayout = buildLayout(appData, workspace, readOnlyVersion);
        if (!(await pathExists(configLayout.configsReadOnly))) {
            await ensureDir(configLayout.configsReadOnly);
            created.push(toPromptPath(configLayout.configsReadOnly));
        }
        const legacyRsi = path.join(layout.configsReadOnlyRoot, "rsi.json");
        const legacyPaperloop = path.join(layout.configsReadOnlyRoot, "paperloop.json");
        if (!(await pathExists(configLayout.rsiConfig)) && (await pathExists(legacyRsi))) {
            await fs.copyFile(legacyRsi, configLayout.rsiConfig);
        }
        if (!(await pathExists(configLayout.paperloopConfig)) && (await pathExists(legacyPaperloop))) {
            await fs.copyFile(legacyPaperloop, configLayout.paperloopConfig);
        }
        if (!(await pathExists(configLayout.rsiConfig))) {
            await writeJsonFile(configLayout.rsiConfig, DEFAULT_RSI_CONFIG);
            created.push(toPromptPath(configLayout.rsiConfig));
        }
        if (!(await pathExists(configLayout.paperloopConfig))) {
            await writeJsonFile(configLayout.paperloopConfig, DEFAULT_PAPERLOOP_CONFIG);
            created.push(toPromptPath(configLayout.paperloopConfig));
        }
        const configVersion = Math.max(0, await latestVersion(layout.configsReadWrite));
        const revision = path.join(layout.configsReadWrite, `v${configVersion}`);
        for (const name of SUBAGENT_NAMES) {
            const existing = await pathExists(path.join(revision, name, "config.json"));
            if (existing && !options.force) {
                continue;
            }
            const config = defaultSubagentConfig(name);
            await writeSubagentConfigRevision(revision, config, renderSubagentConfigMarkdown(config));
            created.push(toPromptPath(path.join(revision, name, "config.json")));
        }
        const stored = {
            schemaVersion: STATE_SCHEMA_VERSION,
            paper,
            repo,
            workspace,
            language,
            createdAt: new Date().toISOString(),
        };
        await writeJsonFile(layout.inputFile, stored);
        created.push(toPromptPath(layout.inputFile));
        const rsi = (await loadRsiConfig(configLayout)).value;
        const paperloop = (await loadPaperLoopConfig(configLayout)).value;
        await writeTextFile(configLayout.appReadme, renderAppReadme(configLayout, rsi, paperloop));
        created.push(toPromptPath(configLayout.appReadme));
        return {
            ok: true,
            appData: toPromptPath(layout.appData),
            workspace: toPromptPath(layout.workspace),
            configVersion,
            created,
            notes: [
                "The paper is stored inside the app data directory when it is a local file.",
                `The core reads configs_ro/v${readOnlyVersion}. The Evolver writes configs_rw/v<N>.`,
                "The Runtime subagent copies the paper PDF to workspace/original/paper.",
                ...(prepared.seeded
                    ? ["The app data was copied from the packaged default_app_data seed."]
                    : []),
            ],
        };
    }
    /** Run the seven stages, a slice, or a resume of an interrupted run. */
    async run(agent, options, signal) {
        const base = await this.requireBaseDirectory(agent);
        const layout = await this.requireLayout(agent, options.appData);
        const rsi = (await loadRsiConfig(layout)).value;
        const paperloop = (await loadPaperLoopConfig(layout)).value;
        const stages = selectStages(options.from, options.through);
        if (stages.length === 0) {
            throw new PaperLoopError("INVALID_ARGUMENT", "The requested stage range is empty.");
        }
        let state = await readRunState(layout);
        if (state !== undefined && state.status === "running" && !options.resume) {
            throw new PaperLoopError("RUN_IN_PROGRESS", "A run is already marked running. Use resume to continue it, or force to start a new run.");
        }
        const input = await readJsonFile(layout.inputFile);
        const paper = options.paper !== undefined
            ? await this.materializePaper(layout.appData, options.paper, base)
            : (state?.paper ?? input?.paper ?? "").trim();
        const repo = options.repo !== undefined
            ? await this.resolveRepository(options.repo, base)
            : (state?.repo ?? input?.repo ?? "").trim();
        if (paper === "" || repo === "") {
            throw new PaperLoopError("INVALID_ARGUMENT", "The run needs a paper and a repository. Pass them to paperloop_run or to paperloop_setup.");
        }
        if (options.dryRun) {
            return this.dryRun(layout, state, stages, paper, repo, rsi.self_evaluation_enabled);
        }
        if (state === undefined || (!options.resume && !options.force)) {
            state = await createRunState(layout, paper, repo, paperloop.language);
        }
        else {
            state.paper = paper;
            state.repo = repo;
            state.updatedAt = new Date().toISOString();
            if (options.force) {
                for (const stage of stages) {
                    state.stages[stage.id] = {
                        id: stage.id,
                        status: "pending",
                        attempts: [],
                        startedAt: "",
                        endedAt: "",
                        summary: "",
                        error: "",
                    };
                }
            }
        }
        if (options.force) {
            state.status = "running";
        }
        await saveRunState(layout, state);
        const runner = new PaperLoopRunner({
            ctx: this.ctx,
            agent,
            layout,
            rsi,
            paperloop,
            state,
            signal,
            force: options.force ?? false,
            timeLimitOverrides: this.readTimeLimits(),
        });
        const result = await runner.run(stages);
        try {
            await runAudit(layout, rsi, paperloop, { run: state });
        }
        catch (error) {
            state.notes.push(`The deterministic audit did not complete: ${errorMessage(error)}`);
            await saveRunState(layout, state);
        }
        return result;
    }
    /** Report the current run and the artifact checks. */
    async status(agent, appDataInput) {
        const base = await this.requireBaseDirectory(agent);
        const prepared = await this.prepareAppData(base, appDataInput);
        const appData = prepared.appData;
        const initialized = await pathExists(path.join(appData, "input.json"));
        if (!initialized) {
            return {
                ok: false,
                initialized: false,
                appData: toPromptPath(appData),
                workspace: toPromptPath(resolveWorkspace(appData, undefined, base)),
                runId: "",
                status: "not_started",
                currentStage: "",
                evalVersion: 0,
                configVersion: 0,
                stages: [],
                interventions: 0,
                artifacts: [],
            };
        }
        const layout = await this.layoutFromAppData(appData, base);
        const paperloop = (await loadPaperLoopConfig(layout)).value;
        const state = await readRunState(layout);
        const artifacts = await inspectArtifacts(layout, paperloop.audit.maxMediaPixels);
        const stages = state === undefined
            ? []
            : STAGE_IDS.map((id) => {
                const record = state.stages[id];
                return {
                    stage: id,
                    status: record.status,
                    attempts: record.attempts,
                    summary: record.summary,
                    error: record.error,
                };
            });
        return {
            ok: state !== undefined,
            initialized: true,
            appData: toPromptPath(layout.appData),
            workspace: toPromptPath(layout.workspace),
            runId: state?.runId ?? "",
            status: state?.status ?? "not_started",
            currentStage: state?.currentStage ?? "",
            evalVersion: state?.evalVersion ?? (await nextVersion(layout.evals)),
            configVersion: state?.configVersion ?? Math.max(0, await latestVersion(layout.configsReadWrite)),
            stages,
            interventions: state?.interventions.length ?? 0,
            artifacts,
        };
    }
    /** Recompute the deterministic audit. */
    async audit(agent, appDataInput) {
        const layout = await this.requireLayout(agent, appDataInput);
        const rsi = (await loadRsiConfig(layout)).value;
        const paperloop = (await loadPaperLoopConfig(layout)).value;
        return runAudit(layout, rsi, paperloop, { writeScorecard: true });
    }
    /** Read, validate, list, or write a configuration. */
    async config(agent, action, appDataInput, subagentInput, valueJson) {
        const base = await this.requireBaseDirectory(agent);
        const prepared = await this.prepareAppData(base, appDataInput);
        const appData = prepared.appData;
        if (!(await pathExists(appData))) {
            throw new PaperLoopError("NOT_INITIALIZED", `The app data is absent: ${appData}`);
        }
        const layout = await this.layoutFromAppData(appData, base);
        const actionName = action.trim().toLowerCase();
        if (actionName === "list") {
            const version = Math.max(0, await latestVersion(layout.configsReadWrite));
            const revision = path.join(layout.configsReadWrite, `v${version}`);
            const files = SUBAGENT_NAMES.map((name) => path.join(revision, name, "config.json")).filter((file) => file !== "");
            return {
                ok: true,
                action: "list",
                version,
                subagent: "",
                files: files.map((file) => toPromptPath(file)),
                configJson: "",
                message: `The latest configuration revision is v${version}.`,
            };
        }
        if (actionName === "validate") {
            const messages = await this.validateAll(layout);
            return {
                ok: messages.length === 0,
                action: "validate",
                version: Math.max(0, await latestVersion(layout.configsReadWrite)),
                subagent: "",
                files: [toPromptPath(layout.rsiConfig), toPromptPath(layout.paperloopConfig)],
                configJson: "",
                message: messages.length === 0
                    ? "Every configuration file is valid."
                    : messages.join(" "),
            };
        }
        const requested = subagentInput.trim();
        if (actionName === "show" || actionName === "") {
            return this.showConfig(layout, requested);
        }
        if (actionName === "write") {
            if (requested === "core" || requested === "") {
                throw new PaperLoopError("INVALID_ARGUMENT", "The core configuration is read-only. Write one subagent configuration instead.");
            }
            if (!SUBAGENT_NAMES.includes(requested)) {
                throw new PaperLoopError("INVALID_ARGUMENT", `Unknown subagent: ${requested}. Use one of: ${SUBAGENT_NAMES.join(", ")}.`);
            }
            if (valueJson.trim() === "") {
                throw new PaperLoopError("INVALID_ARGUMENT", "A write needs a JSON value.");
            }
            let parsed;
            try {
                parsed = JSON.parse(valueJson);
            }
            catch (error) {
                throw new PaperLoopError("INVALID_ARGUMENT", `The value is not valid JSON: ${errorMessage(error)}`);
            }
            const normalized = normalizeSubagentConfig(requested, parsed);
            if (normalized.warnings.length > 0) {
                throw new PaperLoopError("CONFIG_INVALID", `The configuration is invalid: ${normalized.warnings.join(" ")}`);
            }
            const version = Math.max(0, await latestVersion(layout.configsReadWrite)) + 1;
            const revision = path.join(layout.configsReadWrite, `v${version}`);
            await writeSubagentConfigRevision(revision, normalized.value, renderSubagentConfigMarkdown(normalized.value));
            return {
                ok: true,
                action: "write",
                version,
                subagent: requested,
                files: [toPromptPath(path.join(revision, requested, "config.json"))],
                configJson: JSON.stringify(normalized.value, null, 2),
                message: `Wrote ${requested} configuration to v${version}.`,
            };
        }
        throw new PaperLoopError("INVALID_ARGUMENT", `Unknown configuration action: ${action}. Use show, validate, list, or write.`);
    }
    async showConfig(layout, requested) {
        if (requested === "" || requested === "core") {
            const rsi = await loadRsiConfig(layout);
            const paperloop = await loadPaperLoopConfig(layout);
            const value = { rsi: rsi.value, paperloop: paperloop.value };
            return {
                ok: true,
                action: "show",
                version: layout.configsReadOnlyVersion,
                subagent: "core",
                files: [toPromptPath(layout.rsiConfig), toPromptPath(layout.paperloopConfig)],
                configJson: JSON.stringify(value, null, 2),
                message: "The core configuration is read-only.",
            };
        }
        if (!SUBAGENT_NAMES.includes(requested)) {
            throw new PaperLoopError("INVALID_ARGUMENT", `Unknown subagent: ${requested}. Use core or one of: ${SUBAGENT_NAMES.join(", ")}.`);
        }
        const loaded = await loadSubagentConfig(layout, requested);
        return {
            ok: loaded.warnings.length === 0,
            action: "show",
            version: await latestVersion(layout.configsReadWrite),
            subagent: requested,
            files: [toPromptPath(layout.configsReadWrite)],
            configJson: JSON.stringify(loaded.value, null, 2),
            message: loaded.warnings.join(" "),
        };
    }
    async validateAll(layout) {
        const messages = [];
        const rsiRaw = await readJsonFile(layout.rsiConfig);
        messages.push(...validateRsiConfig(rsiRaw ?? normalizeRsiConfig({}).value));
        const paperloopRaw = await readJsonFile(layout.paperloopConfig);
        messages.push(...validatePaperLoopConfig(paperloopRaw ?? DEFAULT_PAPERLOOP_CONFIG));
        const loaded = await loadAllSubagentConfigs(layout);
        for (const name of SUBAGENT_NAMES) {
            messages.push(...validateSubagentConfig(name, loaded.configs[name]));
        }
        messages.push(...loaded.warnings);
        return messages;
    }
    async dryRun(layout, state, stages, paper, repo, selfEvaluationEnabled) {
        return {
            ok: true,
            runId: state?.runId ?? "dry-run",
            status: state?.status ?? "running",
            appData: toPromptPath(layout.appData),
            workspace: toPromptPath(layout.workspace),
            evalVersion: state?.evalVersion ?? Math.max(1, await nextVersion(layout.evals)),
            configVersion: state?.configVersion ?? Math.max(0, await latestVersion(layout.configsReadWrite)),
            currentStage: "",
            stages: stages.map((stage) => ({
                stage: stage.id,
                status: selfEvaluationEnabled || stage.id !== "self_eval" ? "pending" : "skipped",
                attempts: [],
                summary: `Planned: ${stage.summary} (paper: ${paper}, repository: ${repo}).`,
                error: "",
            })),
            summary: "Dry run only. No subagent was started.",
        };
    }
    async materializePaper(appData, paperInput, base) {
        const trimmed = paperInput.trim();
        if (trimmed === "") {
            return "";
        }
        if (isRemoteLocation(trimmed)) {
            return trimmed;
        }
        const source = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
        if (!(await pathExists(source))) {
            throw new PaperLoopError("INVALID_ARGUMENT", `The paper file does not exist: ${source}`);
        }
        const paperDirectory = path.join(appData, "paper");
        await ensureDir(paperDirectory);
        const target = path.join(paperDirectory, path.basename(source));
        if (source !== target) {
            await fs.copyFile(source, target);
        }
        return target;
    }
    async resolveRepository(input, base) {
        const trimmed = input.trim();
        if (trimmed === "" || isRemoteLocation(trimmed)) {
            return trimmed;
        }
        const resolved = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
        if (!(await pathExists(resolved))) {
            throw new PaperLoopError("INVALID_ARGUMENT", `The repository path does not exist: ${resolved}`);
        }
        return resolved;
    }
    /** Return the app-data roots and the stage time limits for the settings page. */
    async settingsInfo() {
        const configuredRoot = this.readConfiguredRoot().trim();
        const effectiveRoot = configuredRoot === "" ? defaultAppDataRoot() : normalizeAppDataRoot(configuredRoot);
        const overrides = this.readTimeLimits();
        const defaults = await this.stageTimeLimitDefaults(effectiveRoot);
        const timeLimits = STAGE_TIME_LIMIT_SETTINGS.map((setting) => ({
            stage: setting.stage,
            setting: setting.key,
            label: setting.label,
            overrideSeconds: overrides[setting.stage] ?? 0,
            defaultSeconds: defaults[setting.stage],
            effectiveSeconds: resolveStageTimeLimit(setting.stage, { stageTimeLimitSeconds: defaults }, overrides),
        }));
        return {
            configuredRoot,
            effectiveRoot: toPromptPath(effectiveRoot),
            defaultRoot: toPromptPath(defaultAppDataRoot()),
            exists: await pathExists(effectiveRoot),
            initialized: await pathExists(path.join(effectiveRoot, "input.json")),
            timeLimits,
        };
    }
    /** Read the per-stage defaults from the selected `rsi.json`, or use the built-in values. */
    async stageTimeLimitDefaults(effectiveRoot) {
        const defaults = { ...DEFAULT_STAGE_TIME_LIMITS };
        const readOnlyRoot = path.join(effectiveRoot, "configs_ro");
        const version = Math.max(0, await latestVersion(readOnlyRoot));
        const layout = buildLayout(effectiveRoot, path.join(effectiveRoot, "workspace"), version);
        const loaded = await loadRsiConfig(layout);
        for (const stage of STAGE_IDS) {
            const value = loaded.value.stageTimeLimitSeconds[stage];
            if (typeof value === "number" && Number.isFinite(value) && value > 0) {
                defaults[stage] = value;
            }
        }
        return defaults;
    }
    /** Create the app-data directory from the seed when it is absent or empty. */
    async seedConfiguredAppData() {
        const configuredRoot = this.readConfiguredRoot().trim();
        const appData = configuredRoot === "" ? defaultAppDataRoot() : normalizeAppDataRoot(configuredRoot);
        await ensureAppDataSeed(appData);
    }
    /** Delete the configured app-data directory and copy the seed into its place. */
    async resetConfiguredAppData() {
        const configuredRoot = this.readConfiguredRoot().trim();
        const appData = configuredRoot === "" ? defaultAppDataRoot() : normalizeAppDataRoot(configuredRoot);
        await resetAppData(appData);
    }
    /** Delete the configured app-data directory. The next access copies the seed. */
    async clearConfiguredAppData() {
        const configuredRoot = this.readConfiguredRoot().trim();
        const appData = configuredRoot === "" ? defaultAppDataRoot() : normalizeAppDataRoot(configuredRoot);
        await clearAppData(appData);
    }
    async requireBaseDirectory(agent) {
        const service = this.ctx.workingDirectory;
        if (service === undefined) {
            throw new PaperLoopError("INVALID_PATH", "The DSH workingDirectory service is not available in this profile.");
        }
        return service.ensure(agent);
    }
    async prepareAppData(base, appDataInput) {
        const explicit = appDataInput.trim();
        const configured = this.readConfiguredRoot().trim();
        let appData;
        if (explicit !== "") {
            appData = resolveAppData(explicit, base);
        }
        else if (configured !== "") {
            appData = normalizeAppDataRoot(configured);
        }
        else {
            appData = defaultAppDataRoot();
        }
        const seedDirectory = defaultSeedDirectory();
        if (samePath(appData, seedDirectory) || isInside(seedDirectory, appData)) {
            throw new PaperLoopError("INVALID_PATH", "The app data path must not be the packaged default_app_data directory or a child of it.");
        }
        const seeded = await ensureAppDataSeed(appData);
        return { base, appData, seeded };
    }
    async requireLayout(agent, appDataInput) {
        const base = await this.requireBaseDirectory(agent);
        const prepared = await this.prepareAppData(base, appDataInput);
        const appData = prepared.appData;
        if (!(await pathExists(path.join(appData, "input.json")))) {
            throw new PaperLoopError("NOT_INITIALIZED", `The app data is not initialized: ${appData}. Call paperloop_setup first.`);
        }
        return this.layoutFromAppData(appData, base);
    }
    async layoutFromAppData(appData, base) {
        const input = await readJsonFile(path.join(appData, "input.json"));
        const workspace = resolveWorkspace(appData, input?.workspace, base);
        const root = path.join(appData, "configs_ro");
        let readOnlyVersion = await latestVersion(root);
        if (readOnlyVersion === 0 &&
            !(await pathExists(path.join(root, "v0"))) &&
            (await pathExists(path.join(root, "rsi.json")))) {
            readOnlyVersion = -1;
        }
        return buildLayout(appData, workspace, readOnlyVersion);
    }
}
function selectStages(from, through) {
    const start = from === undefined ? 0 : STAGE_INDEX[from];
    const end = through === undefined ? STAGE_IDS.length - 1 : STAGE_INDEX[through];
    if (start > end) {
        throw new PaperLoopError("INVALID_ARGUMENT", `The stage range is reversed: from ${from ?? "start"} through ${through ?? "end"}.`);
    }
    return STAGE_IDS.slice(start, end + 1).map((id) => STAGE_BY_ID[id]);
}
/** Return the app-data directory name for documentation and tests. */
export const APP_DATA_NAME = APP_DATA_DIRECTORY_NAME;
