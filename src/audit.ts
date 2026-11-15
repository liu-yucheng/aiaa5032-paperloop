// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Deterministic artifact inspection and metric computation. */

import { promises as fs } from "node:fs";
import path from "node:path";

import { FORWARD_STAGE_IDS, INTERVENTION_WEIGHTS, STATE_SCHEMA_VERSION } from "./constants.js";
import { isRecord } from "./errors.js";
import { SCORED_STAGES, isEvaluationVerdict } from "./evaluation.js";
import {
  countFiles,
  ensureDir,
  listFiles,
  pathExists,
  readJsonFile,
  readTextFile,
  validateMedia,
  validatePdf,
  writeJsonFile,
  writeTextFile,
} from "./files.js";
import type { PaperLoopLayout } from "./paths.js";
import { toPromptPath } from "./paths.js";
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

/** Inspect every expected artifact under one session workspace. */
export async function inspectArtifacts(
  layout: PaperLoopLayout,
  maxMediaPixels: number,
): Promise<ArtifactCheck[]> {
  const checks: ArtifactCheck[] = [];
  const add = (name: string, ok: boolean, detail: string): void => {
    checks.push({ name, ok, detail });
  };

  add(
    "app_data",
    await pathExists(layout.appData),
    "The app data directory exists.",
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
  await addDirectoryCheck(checks, "original_code", layout.originalSource, 1);
  await addDirectoryCheck(checks, "reproduction_code", layout.reproductionSource, 1);
  await addDirectoryCheck(checks, "reproduction_output", layout.reproductionOutput, 1);
  await addDocsCheck(checks, "reproduction_docs", layout.reproductionDocs);
  await addReportChecks(
    checks,
    "reproduction",
    layout.reproductionReport,
    layout.reproductionMedia,
    maxMediaPixels,
  );
  await addDirectoryCheck(checks, "innovation_code", layout.innovationSource, 1);
  await addDirectoryCheck(checks, "innovation_output", layout.innovationOutput, 1);
  await addDocsCheck(checks, "innovation_docs", layout.innovationDocs);
  await addReportChecks(
    checks,
    "innovation",
    layout.innovationReport,
    layout.innovationMedia,
    maxMediaPixels,
  );

  const reproductionManifest = await readManifest(layout.reproductionCode);
  add(
    "reproduction_manifest",
    reproductionManifest !== undefined,
    reproductionManifest === undefined
      ? "run_manifest.json is absent from the reproduction code directory."
      : "run_manifest.json records the minimal smoke run.",
  );
  const innovationManifest = await readManifest(layout.innovationCode);
  add(
    "innovation_manifest",
    innovationManifest !== undefined,
    innovationManifest === undefined
      ? "run_manifest.json is absent from the innovation code directory."
      : "run_manifest.json records the innovation direction and the minimal smoke run.",
  );
  add(
    "innovation_direction",
    typeof innovationManifest?.["innovation_direction"] === "string" &&
      String(innovationManifest["innovation_direction"]).trim() !== "",
    "The innovation manifest names the innovation direction.",
  );
  add(
    "minimal_scale",
    reproductionManifest?.["scale"] === "minimal" &&
      innovationManifest?.["scale"] === "minimal",
    "Both manifests record the scale \"minimal\".",
  );

  const mediaChecks = checks.filter(
    (check) => check.name === "reproduction_media" || check.name === "innovation_media",
  );
  const compiled = checks.filter(
    (check) => check.name === "reproduction_report" || check.name === "innovation_report",
  );
  const compileRate =
    compiled.length === 0 ? 0 : compiled.filter((check) => check.ok).length / compiled.length;
  const mediaRate = mediaChecks.every((check) => check.ok) ? 1 : 0;

  add(
    "report_compile_rate",
    compileRate >= 0.95,
    `Compiled reports: ${(compileRate * 100).toFixed(0)} percent.`,
  );
  add(
    "media_validity_rate",
    mediaRate >= 0.95,
    mediaRate === 1
      ? "Every image file is readable and within the pixel limit."
      : "At least one image file is invalid or too large.",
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
  const run = options.run ?? (await readRunState(layout));
  const checks = await inspectArtifacts(layout, paperloop.audit.maxMediaPixels);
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
  const mediaFiles = [
    ...(await mediaChecks(layout.reproductionMedia, paperloop.audit.maxMediaPixels)),
    ...(await mediaChecks(layout.innovationMedia, paperloop.audit.maxMediaPixels)),
  ];
  const mediaValidity =
    mediaFiles.length === 0
      ? 1
      : mediaFiles.filter((check) => check.valid).length / mediaFiles.length;
  const rubricAgreement = await rubricCoverage(layout);
  const taskCompletion = forwardStagesComplete(run) ? 1 : 0;

  const metrics: MetricValue[] = [
    metric(
      "task_completion_rate",
      taskCompletion,
      rsi.evaluation.taskCompletionRateTarget,
      "ratio",
      "Stages 1 to 6 finish with an ok status.",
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
      "The minimal run claims no computational result, so parity defaults to 100.",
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
      "The share of image files that is readable and within the pixel limit.",
    ),
    metric(
      "rubric_agreement",
      rubricAgreement,
      rsi.evaluation.rubricAgreementTarget,
      "ratio",
      "The share of the five forward agent-task pairs that has a rubric record.",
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

function forwardStagesComplete(run: RunState | undefined): boolean {
  if (run === undefined) {
    return false;
  }
  return FORWARD_STAGE_IDS.every((id) => run.stages[id]?.status === "ok");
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
  maxMediaPixels: number,
): Promise<void> {
  const typ = path.join(reportDirectory, "report.typ");
  const pdf = path.join(reportDirectory, "report.pdf");
  const hasTyp = await pathExists(typ);
  const pdfResult = await validatePdf(pdf);
  checks.push({
    name: `${prefix}_report`,
    ok: hasTyp && pdfResult.valid,
    detail: hasTyp
      ? pdfResult.reason
      : "report.typ is absent. The report source is a required artifact.",
  });
  const media = await mediaChecks(mediaDirectory, maxMediaPixels);
  checks.push({
    name: `${prefix}_media`,
    ok: media.every((check) => check.valid),
    detail:
      media.length === 0
        ? "No media file was generated."
        : media.every((check) => check.valid)
          ? `${media.length} image(s) are valid.`
          : media.find((check) => !check.valid)?.reason ?? "An image is invalid.",
  });
}

async function mediaChecks(
  directory: string,
  maxMediaPixels: number,
): Promise<Array<{ readonly path: string; readonly valid: boolean; readonly reason: string }>> {
  const files = await listFiles(directory);
  const images = files.filter((file) => /\.(png|jpe?g)$/i.test(file.absolutePath));
  const results = [] as Array<{ path: string; valid: boolean; reason: string }>;
  for (const image of images) {
    const check = await validateMedia(image.absolutePath, maxMediaPixels);
    results.push({ path: image.relativePath, valid: check.valid, reason: check.reason });
  }
  return results;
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

async function rubricCoverage(layout: PaperLoopLayout): Promise<number> {
  const file = path.join(layout.evaluationDirectory, "evals.json");
  if (!(await pathExists(file))) {
    return 0;
  }
  const text = await readTextFile(file);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return 0;
  }
  const pairs = findPairs(parsed);
  if (pairs.length === 0) {
    return 0;
  }
  const assessed = pairs.filter(
    (pair) =>
      isRecord(pair) &&
      ((typeof pair["rubricId"] === "string" &&
        pair["rubricId"].trim() !== "" &&
        isEvaluationVerdict(pair["verdict"])) ||
        (typeof pair["score"] === "number" && Number.isFinite(pair["score"]))),
  ).length;
  return Math.min(1, assessed / SCORED_STAGES.length);
}

function findPairs(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }
  if (!isRecord(value)) {
    return [];
  }
  for (const key of ["agent_task_pairs", "pairs", "evaluations"]) {
    const candidate = value[key];
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }
  return [];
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
