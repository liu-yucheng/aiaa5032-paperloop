// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Deterministic artifact inspection and metric computation. */

import { promises as fs } from "node:fs";
import path from "node:path";

import {
  DEFAULT_SCALE_SECONDS,
  MEDIA_INDEX_FILE_NAME,
  DIRECTION_TAIL_CHARACTERS,
  INTERVENTION_WEIGHTS,
  MEDIA_IMAGE_MAX_HEIGHT,
  MEDIA_IMAGE_MAX_WIDTH,
  MEDIA_VIDEO_HEIGHT,
  MEDIA_VIDEO_MAX_SECONDS,
  MEDIA_VIDEO_WIDTH,
  MINIMAL_RUN_FILE_NAME,
  PYPROJECT_FILE_NAME,
  REPORT_PDF_FILE_NAME,
  REPORT_TYP_FILE_NAME,
  STATE_SCHEMA_VERSION,
  TASKS,
} from "./constants.js";
import { isRecord } from "./errors.js";
import {
  countFiles,
  ensureDir,
  listFiles,
  pathExists,
  readJsonFile,
  readTextFile,
  validateMedia,
  validatePdf,
  validateVideo,
  writeJsonFile,
  writeTextFile,
} from "./files.js";
import type { PaperLoopLayout } from "./paths.js";
import { toPromptPath } from "./paths.js";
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

export interface AuditOptions {
  readonly run?: RunState;
  readonly writeScorecard?: boolean;
}

/** The largest accepted width and height of one report image. */
export interface MediaLimits {
  readonly maxWidth: number;
  readonly maxHeight: number;
}

interface Finding {
  readonly path: string;
  readonly valid: boolean;
  readonly reason: string;
}

/** Read the media limits of one session from the configuration. */
function mediaLimits(paperloop: PaperLoopConfig): MediaLimits {
  return {
    maxWidth: paperloop.audit.maxMediaPixels,
    maxHeight: paperloop.audit.maxMediaHeight,
  };
}

/** Inspect every expected artifact under one session workspace. */
export async function inspectArtifacts(
  layout: PaperLoopLayout,
  limits: MediaLimits,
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

  await addFileCheck(checks, "original_pyproject", path.join(layout.originalCode, PYPROJECT_FILE_NAME));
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
    layout.reproductionMedia,
    limits,
    true,
  );
  await addReportChecks(
    checks,
    "innovation",
    layout.innovationReport,
    layout.innovationMedia,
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

  const compiled = checks.filter(
    (check) => check.name === "reproduction_report" || check.name === "innovation_report",
  );
  const compileRate =
    compiled.length === 0 ? 0 : compiled.filter((check) => check.ok).length / compiled.length;
  add(
    "report_compile_rate",
    compileRate >= 0.95,
    `Compiled reports: ${(compileRate * 100).toFixed(0)} percent.`,
  );

  const mediaRate = await mediaValidityRate(
    [layout.reproductionMedia, layout.innovationMedia],
    limits,
  );
  add(
    "media_validity_rate",
    mediaRate >= 0.95,
    mediaRate === 1
      ? "Every media file is readable and within the configured limits."
      : "At least one media file is invalid or outside the configured limits.",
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
  const limits = mediaLimits(paperloop);
  const run = options.run ?? (await readRunState(layout));
  const checks = await inspectArtifacts(layout, limits);
  const reproductionManifest = await readManifest(layout.reproductionCode);
  const innovationManifest = await readManifest(layout.innovationCode);
  const parity = readParity(reproductionManifest) ?? readParity(innovationManifest);
  const interventions = run?.interventions ?? [];
  const hib = interventions.reduce((total, event) => total + INTERVENTION_WEIGHTS[event.kind], 0);
  const durationMinutes = sessionMinutes(run);
  const compileRate = ratio(
    checks.filter(
      (check) =>
        (check.name === "reproduction_report" || check.name === "innovation_report") && check.ok,
    ).length,
    2,
  );
  const mediaValidity = await mediaValidityRate(
    [layout.reproductionMedia, layout.innovationMedia],
    limits,
  );
  const tasksComplete = completedTaskCount(run);

  const metrics: MetricValue[] = [
    metric(
      "task_completion_rate",
      ratio(tasksComplete, TASKS.length),
      rsi.evaluation.taskCompletionRateTarget,
      "ratio",
      "A task is complete when every stage that it owns has an ok or skipped status.",
    ),
    metric(
      "human_intervention_burden",
      hib,
      0,
      "count",
      "The weighted count of recorded human interventions.",
    ),
    metric(
      "delegation_completion_cost_minutes",
      durationMinutes,
      30,
      "count",
      "The wall-clock minutes from session creation to the last update.",
    ),
    metric(
      "output_parity_percent",
      parity ?? 100,
      rsi.evaluation.outputParityTargetPercent,
      "percent",
      "No stage claims a reproduced paper result, so parity defaults to 100.",
    ),
    metric(
      "report_compile_rate",
      compileRate,
      rsi.evaluation.reportCompileRateTarget,
      "ratio",
      "The share of the two reports that has a Typst source and a valid PDF.",
    ),
    metric(
      "media_validity_rate",
      mediaValidity,
      rsi.evaluation.mediaValidityRateTarget,
      "ratio",
      "The share of image and video files that is readable and within the configured limits.",
    ),
  ];

  const ok =
    checks.every((check) => check.ok) &&
    compileRate >= 0.95 &&
    mediaValidity >= 0.95 &&
    durationMinutes <= 30;
  const scorecard: Scorecard = {
    sessionId: run?.sessionId ?? layout.sessionId,
    generatedAt: new Date().toISOString(),
    ok,
    metrics,
    artifacts: checks,
  };
  const reportPath = path.join(layout.evaluationDirectory, "scores.json");
  if (options.writeScorecard !== false) {
    await ensureDir(layout.evaluationDirectory);
    await writeJsonFile(path.join(layout.evaluationDirectory, "scores.json"), {
      schemaVersion: STATE_SCHEMA_VERSION,
      kind: "deterministic-audit",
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
      : `The audit found ${checks.filter((check) => !check.ok).length} failing check(s).`,
  };
}

/** Render a compact Markdown scorecard. */
export function renderAuditMarkdown(scorecard: Scorecard): string {
  const rows = scorecard.artifacts
    .map(
      (check) =>
        `| ${check.name} | ${check.ok ? "pass" : "fail"} | ${escapeCell(check.detail)} |`,
    )
    .join("\n");
  const metricRows = scorecard.metrics
    .map(
      (entry) =>
        `| ${entry.name} | ${entry.value.toFixed(3)} | ${entry.target.toFixed(3)} | ` +
        `${entry.unit} | ${entry.ok ? "pass" : "fail"} |`,
    )
    .join("\n");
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
  ].join("\n");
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

function sessionMinutes(run: RunState | undefined): number {
  if (run === undefined) {
    return 0;
  }
  const start = Date.parse(run.createdAt);
  const end = Date.parse(run.updatedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 0;
  }
  return round((end - start) / 60_000);
}

function completedTaskCount(run: RunState | undefined): number {
  if (run === undefined) {
    return 0;
  }
  return TASKS.filter((task) =>
    task.stages.every((stage) => {
      const status = run.stages[stage]?.status;
      return status === "ok" || status === "skipped";
    }),
  ).length;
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

async function addReportChecks(
  checks: ArtifactCheck[],
  prefix: string,
  reportDirectory: string,
  mediaDirectory: string,
  limits: MediaLimits,
  requiresDirection: boolean,
): Promise<void> {
  const typ = path.join(reportDirectory, REPORT_TYP_FILE_NAME);
  const pdf = path.join(reportDirectory, REPORT_PDF_FILE_NAME);
  const hasTyp = await pathExists(typ);
  const pdfResult = await validatePdf(pdf);
  checks.push({
    name: `${prefix}_report`,
    ok: hasTyp && pdfResult.valid,
    detail: hasTyp
      ? pdfResult.reason
      : "report.typ is absent. The report source is a required artifact.",
  });
  if (requiresDirection) {
    const tail = hasTyp ? await readTail(typ, DIRECTION_TAIL_CHARACTERS) : "";
    const ok = /exploration\s+direction/i.test(tail);
    checks.push({
      name: `${prefix}_direction`,
      ok,
      detail: ok
        ? "The report ends with the selected exploration direction."
        : "The report must end with a heading that contains the words exploration direction.",
    });
  }
  const files = await listFiles(mediaDirectory);
  const images = files.filter((file) => /\.(png|jpe?g)$/i.test(file.relativePath));
  const videos = files.filter((file) => /\.mp4$/i.test(file.relativePath));
  const imageFindings = await Promise.all(
    images.map((file) => validateMediaFile(file.absolutePath, file.relativePath, limits)),
  );
  const videoFindings = await Promise.all(
    videos.map((file) => validateVideoFile(file.absolutePath, file.relativePath)),
  );
  const findings = [...imageFindings, ...videoFindings];
  const invalid = findings.find((finding) => !finding.valid);
  checks.push({
    name: `${prefix}_media`,
    ok: invalid === undefined && images.length >= 1 && videos.length >= 1,
    detail:
      invalid !== undefined
        ? invalid.reason
        : images.length === 0
          ? "The report needs at least one PNG image in the media directory."
          : videos.length === 0
            ? "The report needs one MP4 video of at most 30 seconds at 1920 by 1080."
            : `${images.length} image(s) and ${videos.length} video(s) are valid.`,
  });
  const referenced = hasTyp ? await mediaReferences(typ, [...images, ...videos]) : [];
  const missing = referenced.filter((name) => !name.referenced);
  checks.push({
    name: `${prefix}_media_reference`,
    ok: findings.length > 0 && missing.length === 0,
    detail:
      findings.length === 0
        ? "The report has no media file to reference."
        : missing.length === 0
          ? "The report names every media file."
          : `The report does not name ${missing.map((entry) => entry.file).join(", ")}.`,
  });
  await addMediaTitleCheck(checks, prefix, mediaDirectory, typ, [...images, ...videos]);
}

/**
 * Check the media titles of one report.
 *
 * The index gives every media file one title and one front page. The report must contain the
 * title of every media file.
 *
 * @param checks The artifact checks of this audit.
 * @param prefix The task name that the check name starts with.
 * @param mediaDirectory The directory of the media files.
 * @param typPath The path of the report source.
 * @param mediaFiles The media files of the report.
 */
async function addMediaTitleCheck(
  checks: ArtifactCheck[],
  prefix: string,
  mediaDirectory: string,
  typPath: string,
  mediaFiles: readonly { readonly relativePath: string }[],
): Promise<void> {
  const index = await readJsonFile<Record<string, unknown>>(
    path.join(mediaDirectory, MEDIA_INDEX_FILE_NAME),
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
  const report = await readTextFile(typPath);
  const untitled = mediaFiles
    .map((file) => file.relativePath)
    .filter((file) => !titles.has(file));
  const uncited: string[] = [];
  for (const [file, title] of titles) {
    if (report === undefined || !report.includes(title)) {
      uncited.push(file);
    }
  }
  const ok = index !== undefined && frontpage && untitled.length === 0 && uncited.length === 0;
  checks.push({
    name: `${prefix}_media_titles`,
    ok,
    detail: ok
      ? "Every media file has one title, one front page, and a title in the report."
      : index === undefined
        ? "media/media.json is absent. The index gives every media file one title."
        : !frontpage
          ? "media/media.json needs one item with frontpage true."
          : untitled.length > 0
            ? `media/media.json has no title for ${untitled.join(", ")}.`
            : `The report does not contain the title of ${uncited.join(", ")}.`,
  });
}

async function mediaValidityRate(
  directories: readonly string[],
  limits: MediaLimits,
): Promise<number> {
  let total = 0;
  let valid = 0;
  for (const directory of directories) {
    const files = await listFiles(directory);
    for (const file of files) {
      const isImage = /\.(png|jpe?g)$/i.test(file.relativePath);
      const isVideo = /\.mp4$/i.test(file.relativePath);
      if (!isImage && !isVideo) {
        continue;
      }
      total += 1;
      const finding = isImage
        ? await validateMediaFile(file.absolutePath, file.relativePath, limits)
        : await validateVideoFile(file.absolutePath, file.relativePath);
      if (finding.valid) {
        valid += 1;
      }
    }
  }
  return total === 0 ? 1 : valid / total;
}

async function validateMediaFile(
  absolutePath: string,
  relativePath: string,
  limits: MediaLimits,
): Promise<Finding> {
  const check = await validateMedia(absolutePath, limits);
  return {
    path: relativePath,
    valid: check.valid,
    reason: `${relativePath}: ${check.reason}`,
  };
}

async function validateVideoFile(absolutePath: string, relativePath: string): Promise<Finding> {
  const check = await validateVideo(absolutePath, {
    maxSeconds: MEDIA_VIDEO_MAX_SECONDS,
    width: MEDIA_VIDEO_WIDTH,
    height: MEDIA_VIDEO_HEIGHT,
  });
  return {
    path: relativePath,
    valid: check.valid,
    reason: `${relativePath}: ${check.reason}`,
  };
}

/** Read the final characters of a text file. */
async function readTail(file: string, characters: number): Promise<string> {
  const text = await readTextFile(file);
  return text.length <= characters ? text : text.slice(text.length - characters);
}

/** Tell which media files a report names. */
async function mediaReferences(
  reportFile: string,
  files: readonly { readonly relativePath: string }[],
): Promise<Array<{ file: string; referenced: boolean }>> {
  const text = await readTextFile(reportFile);
  const baseNames = files.map((file) => path.basename(file.relativePath));
  return baseNames.map((name) => ({ file: name, referenced: text.includes(name) }));
}

/** Tell whether the innovation report distinguishes both directions. */
async function innovationDistinguishes(layout: PaperLoopLayout): Promise<boolean> {
  const typ = path.join(layout.innovationReport, REPORT_TYP_FILE_NAME);
  if (!(await pathExists(typ))) {
    return false;
  }
  const text = await readTextFile(typ);
  return /innovation\s+direction/i.test(text) && /original\s+paper/i.test(text);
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
