// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Deterministic artifact inspection and metric computation. */

import { promises as fs } from "node:fs";
import path from "node:path";
import { researchFeedback } from "./researchObservation.js";

import {
  ASSET_ANIMATION_MAX_FPS,
  ASSET_ANIMATION_MAX_HEIGHT,
  ASSET_ANIMATION_MAX_SECONDS,
  ASSET_ANIMATION_MAX_WIDTH,
  ASSET_IMAGE_MAX_HEIGHT,
  ASSET_IMAGE_MAX_WIDTH,
  ASSET_INDEX_FILE_NAME,
  DEFAULT_SCALE_SECONDS,
  DIRECTION_TAIL_CHARACTERS,
  MINIMAL_RUN_FILE_NAME,
  PYPROJECT_FILE_NAME,
  REPORT_HTML_FILE_NAME,
  REPORT_MINIMUM_BYTES,
  RUNTIME_ACTIVATION_SHELLS,
  STATE_SCHEMA_VERSION,
  SUBAGENT_NAMES,
} from "./constants.js";
import { isRecord } from "./errors.js";
import { formatLearningLines, readLearningRecord } from "./learning.js";
import { measureConfigsMaturity, measurePromptMaturity } from "./lossMaturity.js";
import {
  ASSET_EXTENSIONS,
  countFiles,
  ensureDir,
  listFiles,
  pathExists,
  readJsonFile,
  readTextFile,
  validateAsset,
  validateHtmlPage,
  validatePdf,
  writeJsonFile,
  writeTextFile,
} from "./files.js";
import { compareEffort, formatMinutes, readEffort, readHumanHours } from "./effort.js";
import type { PaperLoopLayout } from "./paths.js";
import { runtimeActivationScript, toPromptPath } from "./paths.js";
import { externalEnvironmentProblems } from "./environment.js";
import { formatLeftovers, workspaceLeftovers } from "./hygiene.js";
import { readRunState } from "./runner.js";
import type {
  ArtifactCheck,
  AuditResult,
  MetricValue,
  PaperLoopConfig,
  RunState,
  RsiConfig,
  Scorecard,
} from "./types.js";
import type { AssetLimits } from "./files.js";
import { reportDistinguishesDirections } from "./reportText.js";

export interface AuditOptions {
  readonly run?: RunState;
  readonly writeScorecard?: boolean;
}

interface Finding {
  readonly path: string;
  readonly valid: boolean;
  readonly reason: string;
}

/** Read the asset limits of one session from the configuration. */
function assetLimits(paperloop: PaperLoopConfig): AssetLimits {
  return {
    maxImageWidth: paperloop.audit.maxImageWidth,
    maxImageHeight: paperloop.audit.maxImageHeight,
    maxAnimationWidth: paperloop.audit.maxAnimationWidth,
    maxAnimationHeight: paperloop.audit.maxAnimationHeight,
    maxAnimationSeconds: ASSET_ANIMATION_MAX_SECONDS,
    maxAnimationFramesPerSecond: ASSET_ANIMATION_MAX_FPS,
  };
}

/** Inspect every expected artifact under one session workspace. */
export async function inspectArtifacts(
  layout: PaperLoopLayout,
  limits: AssetLimits,
): Promise<ArtifactCheck[]> {
  const checks: ArtifactCheck[] = [];
  const add = (name: string, ok: boolean, detail: string): void => {
    checks.push({ name, ok, detail });
  };

  add("app_data", await pathExists(layout.appData), "The app data directory exists.");

  const leftovers = await workspaceLeftovers(layout);
  add(
    "workspace_hygiene",
    leftovers.length === 0,
    leftovers.length === 0
      ? "No temporary file and no temporary directory remains in the session workspace."
      : `The workspace holds a leftover temporary path: ${formatLeftovers(leftovers)}.`,
  );

  const boundary = await externalEnvironmentProblems(layout);
  checks.push({
    name: "write_boundary",
    ok: boundary.length === 0,
    advisory: true,
    detail:
      boundary.length === 0
        ? "No workspace file points an environment variable outside the write roots."
        : `A workspace file points an environment variable outside the write roots, as an ` +
            `advisory note: ${boundary.join(", ")}.`,
  });

  const input = await readJsonFile<Record<string, unknown>>(layout.inputFile);
  const paper = typeof input?.["paper"] === "string" ? input["paper"].trim() : "";
  add(
    "input",
    paper !== "",
    paper !== ""
      ? "The session input names a paper."
      : "The session input must name a paper.",
  );

  await addOriginalPaperCheck(checks, layout.originalPaper);

  await addFileCheck(checks, "shared_runtime_manifest", layout.runtimeManifest);
  add(
    "shared_runtime_scripts",
    await sharedRuntimeScriptsExist(layout),
    "Each code directory holds the three activation scripts of the shared runtime.",
  );
  await addFileCheck(checks, "original_main_script", layout.originalMainScript);
  await addFileCheck(checks, "original_notes", layout.originalNotes);
  const originalMinimal = await addJsonCheck(
    checks,
    "original_minimal_run",
    layout.originalMinimalRun,
    layout.originalCode,
  );
  add(
    "original_minimal_scale",
    originalMinimal?.["scale"] === "minimal",
    "The runtime manifest records the scale \"minimal\".",
  );
  add(
    "original_environment",
    readEnvironmentOk(originalMinimal),
    "The runtime manifest records uv use and both CPU-only and CPU and GPU support.",
  );
  const originalFixtureOk = await mainScriptMentionsScales(layout.originalMainScript);
  add(
    "original_scale_flags",
    originalFixtureOk,
    "The original entry script accepts the three scale flags.",
  );

  await addDirectoryCheck(checks, "reproduction_code", layout.reproductionSource, 1);
  await addDirectoryCheck(checks, "reproduction_inputs", layout.reproductionInputs, 0);
  await addDirectoryCheck(checks, "reproduction_outputs", layout.reproductionOutputs, 1);
  await addDocsCheck(checks, "reproduction_docs", layout.reproductionDocs);

  await addDirectoryCheck(checks, "exploration_code", layout.explorationSource, 1);
  await addDirectoryCheck(checks, "exploration_outputs", layout.explorationOutputs, 1);
  await addDocsCheck(checks, "exploration_docs", layout.explorationDocs);
  const decision = await addJsonCheck(
    checks,
    "exploration_decision",
    layout.explorationDecision,
    layout.explorationDirections,
  );

  await addDirectoryCheck(checks, "innovation_code", layout.innovationSource, 1);
  await addDirectoryCheck(checks, "innovation_inputs", layout.innovationInputs, 0);
  await addDirectoryCheck(checks, "innovation_outputs", layout.innovationOutputs, 1);
  await addDocsCheck(checks, "innovation_docs", layout.innovationDocs);

  const reproductionManifest = await readManifest(layout.reproductionCode);
  const reproductionRuns = readRuns(reproductionManifest);
  add(
    "reproduction_manifest",
    reproductionManifest !== undefined,
    reproductionManifest === undefined
      ? "run_manifest.json is absent from the reproduction code directory."
      : `run_manifest.json records ${reproductionRuns.length} run(s).`,
  );
  add(
    "reproduction_two_runs",
    reproductionRuns.length >= 2,
    "The reproduction manifest records the minimal run and the second run.",
  );
  add(
    "reproduction_environment",
    readEnvironmentOk(reproductionManifest),
    "The reproduction manifest records uv use and both device classes.",
  );

  const explorationManifest = await readManifest(layout.explorationCode);
  const explorationRuns = readRuns(explorationManifest);
  add(
    "exploration_manifest",
    explorationManifest !== undefined,
    explorationManifest === undefined
      ? "run_manifest.json is absent from the exploration code directory."
      : `run_manifest.json records ${explorationRuns.length} run(s).`,
  );
  add(
    "exploration_single_run",
    explorationRuns.length === 1 && explorationRuns[0]?.scale === "minimal",
    "The exploration manifest records one run at minimal scale.",
  );

  const innovationManifest = await readManifest(layout.innovationCode);
  add(
    "innovation_manifest",
    innovationManifest !== undefined,
    innovationManifest === undefined
      ? "run_manifest.json is absent from the innovation code directory."
      : "run_manifest.json records the innovation direction and the runs.",
  );
  add(
    "innovation_direction",
    nonEmptyString(innovationManifest?.["innovation_direction"]),
    "The innovation manifest names the innovation direction.",
  );
  add(
    "innovation_environment",
    readEnvironmentOk(innovationManifest),
    "The innovation manifest records uv use and both device classes.",
  );

  add(
    "reduced_scale_limit",
    everyReducedRunWithinLimit([...reproductionRuns, ...readRuns(innovationManifest)]),
    `Each reduced run completes within ${DEFAULT_SCALE_SECONDS.reduced} seconds.`,
  );

  await addReportChecks(
    checks,
    "reproduction",
    layout.reproductionReport,
    layout.reproductionAssets,
    limits,
    true,
  );
  await addReportChecks(
    checks,
    "innovation",
    layout.innovationReport,
    layout.innovationAssets,
    limits,
    false,
  );
  add(
    "innovation_distinction",
    await innovationDistinguishes(layout),
    "The innovation report names the original paper direction and the innovation direction.",
  );
  add(
    "direction_round",
    typeof decision?.["round"] === "number",
    "The decision file records the exploration round.",
  );

  const pages = checks.filter(
    (check) => check.name === "reproduction_report" || check.name === "innovation_report",
  );
  const renderRate =
    pages.length === 0 ? 0 : pages.filter((check) => check.ok).length / pages.length;
  add(
    "report_render_rate",
    renderRate >= 0.95,
    `Valid report pages: ${(renderRate * 100).toFixed(0)} percent.`,
  );

  const assetRate = await assetValidityRate(
    [layout.reproductionAssets, layout.innovationAssets],
    limits,
  );
  add(
    "asset_validity_rate",
    assetRate >= 0.95,
    assetRate === 1
      ? "Every asset file is readable and within the configured limits."
      : "At least one asset file is invalid or outside the configured limits.",
  );

  return checks;
}

/** Run the deterministic audit and write `scores.json` and `scores.md`. */
export async function runAudit(
  layout: PaperLoopLayout,
  rsi: RsiConfig,
  paperloop: PaperLoopConfig,
  options: AuditOptions = {},
): Promise<AuditResult> {
  const limits = assetLimits(paperloop);
  const run = options.run ?? (await readRunState(layout));
  const checks = await inspectArtifacts(layout, limits);
  const reproductionManifest = await readManifest(layout.reproductionCode);
  const innovationManifest = await readManifest(layout.innovationCode);
  const parity = readParity(reproductionManifest) ?? readParity(innovationManifest);
  const renderRate = ratio(
    checks.filter(
      (check) =>
        (check.name === "reproduction_report" || check.name === "innovation_report") && check.ok,
    ).length,
    2,
  );
  const assetValidity = await assetValidityRate(
    [layout.reproductionAssets, layout.innovationAssets],
    limits,
  );
  const timeLimitEvents = run?.timeLimitEvents ?? [];
  const version = run?.configVersion ?? layout.configsReadOnlyVersion;
  const promptQualities: number[] = [];
  for (const name of SUBAGENT_NAMES) {
    const measurement = await measurePromptMaturity(layout, version, name);
    promptQualities.push(measurement.quality);
  }
  const configsMaturity = await measureConfigsMaturity(layout, version);
  const promptMaturity = promptQualities.reduce((sum, value) => sum + value, 0)
    / promptQualities.length;
  const keptOverruns = timeLimitEvents.length;

  const metrics: MetricValue[] = [
    metric(
      "prompt_maturity",
      promptMaturity,
      rsi.evaluation.maturityTarget,
      "ratio",
      "The mean share of the append-only prompt growth that the five subagents reach.",
    ),
    metric(
      "configs_maturity",
      configsMaturity.quality,
      rsi.evaluation.maturityTarget,
      "ratio",
      "The share of the read-write configuration growth that the subagents reach.",
    ),
    metric(
      "output_parity_percent",
      parity ?? 100,
      rsi.evaluation.outputParityTargetPercent,
      "percent",
      "No stage claims a reproduced paper result, so parity defaults to 100.",
    ),
    metric(
      "report_render_rate",
      renderRate,
      rsi.evaluation.reportRenderRateTarget,
      "ratio",
      "The share of the two reports that holds a valid standalone HTML page.",
    ),
    metric(
      "asset_validity_rate",
      assetValidity,
      rsi.evaluation.assetValidityRateTarget,
      "ratio",
      "The share of figure and animation files that is readable and within the limits.",
    ),
    metric(
      "soft_limit_overruns",
      keptOverruns,
      0,
      "count",
      "The number of stages that finished after their reference time limit and kept the result.",
    ),
  ];

  const feedback = await researchFeedback(layout.evaluationDirectory);
  if (feedback.value !== null) {
    metrics.push(metric("research_verified_comparison_rate", feedback.value, 1, "ratio",
      "Fraction of supported exploration reviews with a correct measured comparison or justified abstention."));
  }
  const learning = await readLearningRecord(layout.evaluationDirectory);
  const sessionId = run?.sessionId ?? layout.sessionId;
  const effort = await readEffort(layout, sessionId);
  const humanHours = await readHumanHours(layout);
  const comparisons = effort === undefined ? [] : compareEffort(effort, humanHours);
  const required = checks.filter((check) => check.advisory !== true);
  const ok =
    required.every((check) => check.ok) &&
    renderRate >= rsi.evaluation.reportRenderRateTarget &&
    assetValidity >= rsi.evaluation.assetValidityRateTarget;
  const scorecard: Scorecard = {
    sessionId: run?.sessionId ?? layout.sessionId,
    generatedAt: new Date().toISOString(),
    ok,
    metrics,
    artifacts: checks,
    ...(learning === undefined ? {} : { learning }),
    ...(comparisons.length === 0 ? {} : { effort: comparisons }),
  };
  const reportPath = path.join(layout.evaluationDirectory, "scores.json");
  if (options.writeScorecard !== false) {
    await ensureDir(layout.evaluationDirectory);
    await writeJsonFile(path.join(layout.evaluationDirectory, "scores.json"), {
      schemaVersion: STATE_SCHEMA_VERSION,
      kind: "deterministic-audit",
      configVersion: run?.configVersion,
      researchPairKey: feedback.pairKey,
      ...scorecard,
    });
    await writeTextFile(
      path.join(layout.evaluationDirectory, "scores.md"),
      renderAuditMarkdown(scorecard),
    );
  }

  return {
    ok,
    appData: layout.appData,
    sessionId: scorecard.sessionId,
    scorecard,
    reportPath,
    message: ok
      ? "The required artifacts are present and valid."
      : `The audit found ${required.filter((check) => !check.ok).length} failing check(s).`,
  };
}

/**
 * Return the status word of one artifact check for the Markdown scorecard.
 *
 * An advisory check reports an observation, so its row reads `note` when it fails and never
 * reads `fail`.
 */
function checkStatus(check: ArtifactCheck): string {
  if (check.advisory === true) {
    return check.ok ? "pass (advisory)" : "note (advisory)";
  }
  return check.ok ? "pass" : "fail";
}

/** Render a compact Markdown scorecard. */
export function renderAuditMarkdown(scorecard: Scorecard): string {
  const rows = scorecard.artifacts
    .map(
      (check) =>
        `| ${check.name} | ${checkStatus(check)} | ${escapeCell(check.detail)} |`,
    )
    .join("\n");
  const metricRows = scorecard.metrics
    .map(
      (entry) =>
        `| ${entry.name} | ${entry.value.toFixed(3)} | ${entry.target.toFixed(3)} | ` +
        `${entry.unit} | ${entry.ok ? "pass" : "fail"} |`,
    )
    .join("\n");
  const learning = scorecard.learning;
  const effort = scorecard.effort ?? [];
  const effortRows = effort
    .map(
      (entry) =>
        `| ${entry.subagent} | ${entry.attempts} | ${formatMinutes(entry.activeSeconds)} | ` +
        `${formatMinutes(entry.setupSeconds)} | ${entry.humanHours.toFixed(1)} | ` +
        `${entry.ratio === null ? "no value" : entry.ratio.toFixed(1)} |`,
    )
    .join("\n");
  const activeSeconds = effort.reduce((sum, entry) => sum + entry.activeSeconds, 0);
  const humanHours = effort.reduce((sum, entry) => sum + entry.humanHours, 0);
  const effortSection =
    effort.length === 0
      ? []
      : [
          "## Active running time",
          "",
          "| Subagent | Attempts | Active minutes | Setup minutes | " +
            "Human hours (estimate) | Human minutes per active minute |",
          "| --- | --- | --- | --- | --- | --- |",
          effortRows,
          "",
          "The five subagents ran for " +
            `${formatMinutes(activeSeconds)} active minutes, and the self-evaluation estimates ` +
            `${humanHours.toFixed(1)} human hours for the same tasks.`,
          "",
        ];
  return [
    `# Deterministic audit: ${scorecard.sessionId}`,
    "",
    "This file is generated from the files on disk. It does not replace the evaluator report.",
    "",
    "## Metrics",
    "",
    "| Metric | Value | Target | Unit | Result |",
    "| --- | --- | --- | --- | --- |",
    metricRows,
    "",
    "## Checks",
    "",
    "| Check | Result | Detail |",
    "| --- | --- | --- |",
    rows,
    "",
    ...effortSection,
  ].join("\n");
}

/**
 * Tell whether each code directory holds the three activation scripts.
 *
 * The plugin writes the scripts when it prepares the shared runtime, so a missing script means that
 * the runtime preparation did not reach that code directory.
 */
async function sharedRuntimeScriptsExist(layout: PaperLoopLayout): Promise<boolean> {
  for (const codeDirectory of layout.codeDirectories) {
    for (const shell of RUNTIME_ACTIVATION_SHELLS) {
      if (!(await pathExists(runtimeActivationScript(codeDirectory, shell)))) {
        return false;
      }
    }
  }
  return true;
}

function metric(
  name: string,
  value: number,
  target: number,
  unit: MetricValue["unit"],
  detail: string,
): MetricValue {
  return {
    name,
    value: round(value),
    target,
    unit,
    ok: value >= target,
    detail,
  };
}

async function addFileCheck(
  checks: ArtifactCheck[],
  name: string,
  file: string,
): Promise<void> {
  const present = await pathExists(file);
  checks.push({
    name,
    ok: present,
    detail: present
      ? `The file exists at ${toPromptPath(file)}.`
      : `The file is required at ${toPromptPath(file)}.`,
  });
}

async function addJsonCheck(
  checks: ArtifactCheck[],
  name: string,
  file: string,
  fallbackDirectory: string,
): Promise<Record<string, unknown> | undefined> {
  const present = await pathExists(file);
  const value = present
    ? await readJsonFile<unknown>(file)
    : await readJsonFile<unknown>(path.join(fallbackDirectory, path.basename(file)));
  const record = isRecord(value) ? value : undefined;
  checks.push({
    name,
    ok: record !== undefined,
    detail:
      record !== undefined
        ? `The JSON file is readable at ${toPromptPath(file)}.`
        : `The JSON file is required at ${toPromptPath(file)}.`,
  });
  return record;
}

async function addDirectoryCheck(
  checks: ArtifactCheck[],
  name: string,
  directory: string,
  minimumFiles: number,
): Promise<void> {
  const count = await countFiles(directory);
  checks.push({
    name,
    ok: count >= minimumFiles,
    detail:
      count >= minimumFiles
        ? `${count} file(s) are present in ${toPromptPath(directory)}.`
        : `At least ${minimumFiles} file is required in ${toPromptPath(directory)}; found ${count}.`,
  });
}

/**
 * Add one check for a generated documentation website.
 *
 * The check passes when the website has an `index.html` entry.
 */
async function addDocsCheck(
  checks: ArtifactCheck[],
  name: string,
  directory: string,
): Promise<void> {
  const entry = path.join(directory, "index.html");
  const present = await pathExists(entry);
  checks.push({
    name,
    ok: present,
    detail: present
      ? `The documentation website has an entry at ${toPromptPath(entry)}.`
      : `The documentation website needs an entry at ${toPromptPath(entry)}.`,
  });
}

async function addOriginalPaperCheck(
  checks: ArtifactCheck[],
  directory: string,
): Promise<void> {
  const files = await listFiles(directory);
  const pdfs = files.filter((file) => file.relativePath.toLowerCase().endsWith(".pdf"));
  let passed = false;
  let detail = "The original paper directory has no PDF copy.";
  for (const file of pdfs) {
    const result = await validatePdf(file.absolutePath);
    if (result.valid) {
      passed = true;
      detail = `The paper copy is valid: ${file.relativePath}.`;
      break;
    }
    detail = result.reason;
  }
  checks.push({ name: "original_paper", ok: passed, detail });
}

/**
 * Add the checks of one report page and its asset directory.
 *
 * @param checks The artifact checks of this audit.
 * @param prefix The task name that the check name starts with.
 * @param reportDirectory The directory of the report page.
 * @param assetDirectory The directory of the figures and the animations.
 * @param limits The pixel, duration, and frame rate limits.
 * @param requiresDirection True when the report must end with the exploration direction.
 */
async function addReportChecks(
  checks: ArtifactCheck[],
  prefix: string,
  reportDirectory: string,
  assetDirectory: string,
  limits: AssetLimits,
  requiresDirection: boolean,
): Promise<void> {
  const pagePath = path.join(reportDirectory, REPORT_HTML_FILE_NAME);
  const page = await validateHtmlPage(pagePath, REPORT_MINIMUM_BYTES);
  checks.push({
    name: `${prefix}_report`,
    ok: page.valid,
    detail: page.valid
      ? `The report page is valid: ${page.reason}`
      : `${REPORT_HTML_FILE_NAME} is not usable: ${page.reason}`,
  });
  if (requiresDirection) {
    const tail = page.valid ? await readTail(pagePath, DIRECTION_TAIL_CHARACTERS) : "";
    const ok = /exploration\s+direction/i.test(tail);
    checks.push({
      name: `${prefix}_direction`,
      ok,
      detail: ok
        ? "The report ends with the selected exploration direction."
        : "The report must end with a heading that contains the words exploration direction.",
    });
  }
  const files = await listFiles(assetDirectory);
  const assets = files.filter((file) =>
    ASSET_EXTENSIONS.includes(path.extname(file.relativePath).toLowerCase()),
  );
  const findings = await Promise.all(
    assets.map((file) => validateAssetFile(file.absolutePath, file.relativePath, limits)),
  );
  const invalid = findings.find((finding) => !finding.valid);
  checks.push({
    name: `${prefix}_assets`,
    ok: invalid === undefined && assets.length >= 1,
    detail:
      invalid !== undefined
        ? invalid.reason
        : assets.length === 0
          ? "The report needs one or more figure or animation files in the assets directory."
          : `${assets.length} asset file(s) are valid.`,
  });
  const embedded = page.valid ? page.embeddedAssets : 0;
  checks.push({
    name: `${prefix}_asset_embedding`,
    ok: page.valid && embedded >= assets.length && assets.length >= 1,
    detail:
      assets.length === 0
        ? "The report has no asset to embed."
        : embedded >= assets.length
          ? `The page embeds ${embedded} base64 asset(s) for ${assets.length} asset file(s).`
          : `The page embeds ${embedded} base64 asset(s) and the report holds ` +
            `${assets.length} asset file(s).`,
  });
  await addAssetTitleCheck(checks, prefix, assetDirectory, pagePath, assets);
}

/**
 * Check the asset titles of one report.
 *
 * The index gives every asset file one title and one front page. The page must contain the title
 * of every asset file.
 *
 * @param checks The artifact checks of this audit.
 * @param prefix The task name that the check name starts with.
 * @param assetDirectory The directory of the asset files.
 * @param pagePath The path of the report page.
 * @param assetFiles The asset files of the report.
 */
async function addAssetTitleCheck(
  checks: ArtifactCheck[],
  prefix: string,
  assetDirectory: string,
  pagePath: string,
  assetFiles: readonly { readonly relativePath: string }[],
): Promise<void> {
  const index = await readJsonFile<Record<string, unknown>>(
    path.join(assetDirectory, ASSET_INDEX_FILE_NAME),
  );
  const items = Array.isArray(index?.["items"]) ? index["items"] : [];
  const titles = new Map<string, string>();
  let frontpage = false;
  for (const item of items) {
    if (item === null || typeof item !== "object") {
      continue;
    }
    const record = item as Record<string, unknown>;
    const file = typeof record["file"] === "string" ? record["file"] : "";
    const title = typeof record["title"] === "string" ? record["title"] : "";
    if (file !== "" && title !== "") {
      titles.set(file, title);
    }
    if (record["frontpage"] === true) {
      frontpage = true;
    }
  }
  const page = await pathExists(pagePath) ? await readTextFile(pagePath) : "";
  const untitled = assetFiles
    .map((file) => file.relativePath)
    .filter((file) => !titles.has(file));
  const uncited: string[] = [];
  for (const [file, title] of titles) {
    if (page === undefined || !page.includes(title)) {
      uncited.push(file);
    }
  }
  const ok = index !== undefined && frontpage && untitled.length === 0 && uncited.length === 0;
  checks.push({
    name: `${prefix}_asset_titles`,
    ok,
    detail: ok
      ? "Every asset file has one title, one front page, and a title in the report page."
      : index === undefined
        ? "assets/assets.json is absent. The index gives every asset file one title."
        : !frontpage
          ? "assets/assets.json needs one item with frontpage true."
          : untitled.length > 0
            ? `assets/assets.json has no title for ${untitled.join(", ")}.`
            : `The report page does not contain the title of ${uncited.join(", ")}.`,
  });
}

/**
 * Return the share of asset files that is readable and inside the configured limits.
 *
 * @param directories The asset directories of the two reports.
 * @param limits The pixel, duration, and frame rate limits.
 * @returns A value from 0 to 1. A report without an asset file scores 1.
 */
async function assetValidityRate(
  directories: readonly string[],
  limits: AssetLimits,
): Promise<number> {
  let total = 0;
  let valid = 0;
  for (const directory of directories) {
    const files = await listFiles(directory);
    for (const file of files) {
      if (!ASSET_EXTENSIONS.includes(path.extname(file.relativePath).toLowerCase())) {
        continue;
      }
      total += 1;
      const finding = await validateAssetFile(file.absolutePath, file.relativePath, limits);
      if (finding.valid) {
        valid += 1;
      }
    }
  }
  return total === 0 ? 1 : valid / total;
}

/**
 * Validate one asset file and describe the result.
 *
 * @param absolutePath The absolute path of the file.
 * @param relativePath The path of the file inside the asset directory.
 * @param limits The pixel, duration, and frame rate limits.
 * @returns The finding of this file.
 */
async function validateAssetFile(
  absolutePath: string,
  relativePath: string,
  limits: AssetLimits,
): Promise<Finding> {
  const check = await validateAsset(absolutePath, limits);
  return {
    path: relativePath,
    valid: check.valid,
    reason: `${relativePath}: ${check.reason}`,
  };
}

/** Tell whether the innovation report distinguishes both directions. */
async function innovationDistinguishes(layout: PaperLoopLayout): Promise<boolean> {
  const page = path.join(layout.innovationReport, REPORT_HTML_FILE_NAME);
  if (!(await pathExists(page))) {
    return false;
  }
  const text = await readTextFile(page);
  return reportDistinguishesDirections(text);
}

/** Read the final characters of a text file. */
async function readTail(file: string, characters: number): Promise<string> {
  const text = await readTextFile(file);
  return text.length <= characters ? text : text.slice(text.length - characters);
}

/** Read a run manifest and return its run entries. */
function readRuns(
  manifest: Record<string, unknown> | undefined,
): Array<{ scale: string; seconds: number; exitCode: number }> {
  const raw = manifest?.["runs"];
  if (!Array.isArray(raw)) {
    return [];
  }
  const runs: Array<{ scale: string; seconds: number; exitCode: number }> = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    const scale = typeof entry["scale"] === "string" ? entry["scale"] : "";
    const seconds = typeof entry["seconds"] === "number" ? entry["seconds"] : Number.NaN;
    const exitCode = typeof entry["exitCode"] === "number" ? entry["exitCode"] : Number.NaN;
    runs.push({ scale, seconds, exitCode });
  }
  return runs;
}

/** Tell whether the reduced runs respect the 120 second limit. */
function everyReducedRunWithinLimit(
  runs: readonly { readonly scale: string; readonly seconds: number }[],
): boolean {
  const reduced = runs.filter((run) => run.scale === "reduced");
  return reduced.every((run) => Number.isFinite(run.seconds) && run.seconds <= 120);
}

/** Tell whether a manifest records uv and both device classes. */
function readEnvironmentOk(manifest: Record<string, unknown> | undefined): boolean {
  if (manifest === undefined) {
    return false;
  }
  const uv = manifest["uv"];
  const used = isRecord(uv) ? uv["used"] === true : uv === true;
  const support = manifest["deviceSupport"];
  if (!Array.isArray(support)) {
    return false;
  }
  const names = support.map((entry) => String(entry).trim().toLowerCase());
  return used && names.some((name) => name === "cpu") &&
    names.some((name) => name === "cpu+gpu" || name === "cpu and gpu");
}

/** Tell whether a script accepts the three scale flags. */
async function mainScriptMentionsScales(file: string): Promise<boolean> {
  if (!(await pathExists(file))) {
    return false;
  }
  const text = await readTextFile(file);
  return (
    text.includes("--minimal-scale") &&
    text.includes("--reduced-scale") &&
    text.includes("--full-scale")
  );
}

function nonEmptyString(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

async function readManifest(codeDirectory: string): Promise<Record<string, unknown> | undefined> {
  const manifest = await readJsonFile<unknown>(path.join(codeDirectory, "run_manifest.json"));
  return isRecord(manifest) ? manifest : undefined;
}

function readParity(manifest: Record<string, unknown> | undefined): number | undefined {
  if (manifest === undefined) {
    return undefined;
  }
  for (const key of ["output_parity_percent", "parity_percent", "outputParityPercent"]) {
    const value = manifest[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
      return value;
    }
  }
  return undefined;
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function escapeCell(text: string): string {
  return text.replaceAll("|", "\\|").replaceAll("\n", " ");
}

/** Confirm that a directory exists and is readable. */
export async function directoryReadable(directory: string): Promise<boolean> {
  try {
    await fs.access(directory);
    return true;
  } catch {
    return false;
  }
}
