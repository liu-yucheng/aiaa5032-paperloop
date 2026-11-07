// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Deterministic artifact inspection and metric computation. */
import { promises as fs } from "node:fs";
import path from "node:path";
import { INTERVENTION_WEIGHTS, STATE_SCHEMA_VERSION } from "./constants.js";
import { isRecord } from "./errors.js";
import { countFiles, ensureDir, listFiles, pathExists, readJsonFile, readTextFile, validateMedia, validatePdf, writeJsonFile, writeTextFile, } from "./files.js";
import { toPromptPath } from "./paths.js";
import { nextVersion } from "./config.js";
/** Inspect every expected artifact under one workspace. */
export async function inspectArtifacts(layout, maxMediaPixels) {
    const checks = [];
    const add = (name, kind, passed, detail, target) => {
        checks.push({ name, kind, passed, detail, path: toPromptPath(target) });
    };
    add("app_data", "artifact", await pathExists(layout.appData), "The app data directory exists.", layout.appData);
    const input = await readJsonFile(layout.inputFile);
    const paper = typeof input?.["paper"] === "string" ? input["paper"].trim() : "";
    const repo = typeof input?.["repo"] === "string" ? input["repo"].trim() : "";
    add("input", "artifact", paper !== "" && repo !== "", paper !== "" && repo !== ""
        ? "The input names a paper and a repository."
        : "The input must name a paper and a repository.", layout.inputFile);
    await addOriginalPaperCheck(checks, layout.originalPaper);
    await addDirectoryCheck(checks, "original_code", layout.originalSource, 1);
    await addDirectoryCheck(checks, "reproduction_code", layout.reproductionSource, 1);
    await addDirectoryCheck(checks, "reproduction_output", layout.reproductionOutput, 1);
    await addReportChecks(checks, "reproduction", layout.reproductionReport, layout.reproductionMedia, maxMediaPixels);
    await addDirectoryCheck(checks, "innovation_code", layout.innovationSource, 1);
    await addDirectoryCheck(checks, "innovation_output", layout.innovationOutput, 1);
    await addReportChecks(checks, "innovation", layout.innovationReport, layout.innovationMedia, maxMediaPixels);
    const reproductionManifest = await readManifest(layout.reproductionCode);
    add("reproduction_manifest", "quality", reproductionManifest !== undefined, reproductionManifest === undefined
        ? "run_manifest.json is absent from the reproduction code directory."
        : "run_manifest.json records the command and the result.", path.join(layout.reproductionCode, "run_manifest.json"));
    const mediaChecks = checks.filter((check) => check.name === "reproduction_media" || check.name === "innovation_media");
    const compiled = checks.filter((check) => check.name === "reproduction_report" || check.name === "innovation_report");
    const compileRate = compiled.length === 0 ? 0 : compiled.filter((check) => check.passed).length / compiled.length;
    const mediaRate = mediaChecks.every((check) => check.passed) ? 1 : 0;
    add("report_compile_rate", "quality", compileRate >= 0.95, `Compiled reports: ${(compileRate * 100).toFixed(0)} percent.`, layout.workspace);
    add("media_validity_rate", "quality", mediaRate >= 0.95, mediaRate === 1
        ? "Every image file is readable and within the pixel limit."
        : "At least one image file is invalid or too large.", layout.workspace);
    return checks;
}
/** Run the deterministic audit and write `scores.json` and `scores.md`. */
export async function runAudit(layout, rsi, paperloop, options = {}) {
    const run = options.run ?? (await readJsonFile(layout.currentRunFile));
    const evalVersion = run?.evalVersion ?? (await nextVersion(layout.evals));
    const checks = await inspectArtifacts(layout, paperloop.audit.maxMediaPixels);
    const reproductionManifest = await readManifest(layout.reproductionCode);
    const parity = readParity(reproductionManifest);
    const interventions = run?.interventions ?? [];
    const hib = interventions.reduce((total, event) => total + INTERVENTION_WEIGHTS[event.kind], 0);
    const eventMinutes = interventions.map((event) => event.minutes).filter((value) => value > 0);
    const maxEventMinutes = eventMinutes.length === 0 ? 0 : Math.max(...eventMinutes);
    const meanEventMinutes = eventMinutes.length === 0
        ? 0
        : eventMinutes.reduce((total, value) => total + value, 0) / eventMinutes.length;
    const compileRate = ratio(checks.filter((check) => (check.name === "reproduction_report" || check.name === "innovation_report") &&
        check.passed).length, 2);
    const mediaFiles = [
        ...(await mediaChecks(layout.reproductionMedia, paperloop.audit.maxMediaPixels)),
        ...(await mediaChecks(layout.innovationMedia, paperloop.audit.maxMediaPixels)),
    ];
    const mediaValidity = mediaFiles.length === 0
        ? 1
        : mediaFiles.filter((check) => check.valid).length / mediaFiles.length;
    const rubricAgreement = await rubricCoverage(layout, evalVersion);
    const reproduced = checks.some((check) => check.name === "reproduction_output" && check.passed) &&
        checks.some((check) => check.name === "reproduction_report" && check.passed);
    const metrics = {
        taskCompletionRate: reproduced ? 1 : 0,
        humanInterventionBurden: round(hib),
        delegationCompletionCostMinutes: round(meanEventMinutes),
        maxDelegationEventMinutes: round(maxEventMinutes),
        outputParityPercent: parity ?? 100,
        reportCompileRate: round(compileRate),
        mediaValidityRate: round(mediaValidity),
        rubricAgreement: round(rubricAgreement),
    };
    const required = checks.filter((check) => check.kind === "artifact");
    const quality = checks.filter((check) => check.kind === "quality");
    const ok = required.every((check) => check.passed) &&
        compileRate >= 0.95 &&
        mediaValidity >= 0.95 &&
        maxEventMinutes <= 30;
    const scorecardPath = path.join(layout.evals, `v${evalVersion}`, "scores.json");
    if (options.writeScorecard !== false) {
        await ensureDir(path.dirname(scorecardPath));
        await writeJsonFile(scorecardPath, {
            schemaVersion: STATE_SCHEMA_VERSION,
            kind: "deterministic-audit",
            generatedAt: new Date().toISOString(),
            runId: run?.runId ?? "",
            evalVersion,
            metrics,
            targets: {
                taskCompletionRate: rsi.evaluation.taskCompletionRateTarget,
                reportCompileRate: rsi.evaluation.reportCompileRateTarget,
                mediaValidityRate: rsi.evaluation.mediaValidityRateTarget,
                outputParityPercent: rsi.evaluation.outputParityTargetPercent,
                rubricAgreement: rsi.evaluation.rubricAgreementTarget,
                maxDelegationEventMinutes: 30,
            },
            checks,
        });
        await writeTextFile(path.join(layout.evals, `v${evalVersion}`, "scores.md"), renderAuditMarkdown(metrics, checks, evalVersion));
    }
    return {
        ok,
        appData: layout.appData,
        evalVersion,
        checks,
        metrics,
        scorecardPath,
        message: ok
            ? "The required artifacts are present and valid."
            : `The audit found ${required.filter((check) => !check.passed).length} missing artifact(s) ` +
                `and ${quality.filter((check) => !check.passed).length} quality issue(s).`,
    };
}
/** Render a compact Markdown scorecard. */
export function renderAuditMarkdown(metrics, checks, evalVersion) {
    const rows = checks
        .map((check) => `| ${check.name} | ${check.kind} | ${check.passed ? "pass" : "fail"} | ` +
        `${escapeCell(check.detail)} |`)
        .join("\n");
    return [
        `# Deterministic audit v${evalVersion}`,
        "",
        "This file is generated from the files on disk. It does not replace the evaluator report.",
        "",
        "## Metrics",
        "",
        "| Metric | Value |",
        "| --- | --- |",
        `| Task completion rate | ${metrics.taskCompletionRate.toFixed(3)} |`,
        `| Human intervention burden | ${metrics.humanInterventionBurden.toFixed(2)} |`,
        `| Delegation completion cost (mean minutes) | ${metrics.delegationCompletionCostMinutes.toFixed(2)} |`,
        `| Maximum delegation event (minutes) | ${metrics.maxDelegationEventMinutes.toFixed(2)} |`,
        `| Output parity (percent) | ${metrics.outputParityPercent.toFixed(2)} |`,
        `| Report compile rate | ${metrics.reportCompileRate.toFixed(3)} |`,
        `| Media validity rate | ${metrics.mediaValidityRate.toFixed(3)} |`,
        `| Rubric coverage | ${metrics.rubricAgreement.toFixed(3)} |`,
        "",
        "## Checks",
        "",
        "| Check | Kind | Result | Detail |",
        "| --- | --- | --- | --- |",
        rows,
        "",
    ].join("\n");
}
async function addDirectoryCheck(checks, name, directory, minimumFiles) {
    const count = await countFiles(directory);
    checks.push({
        name,
        kind: "artifact",
        passed: count >= minimumFiles,
        detail: count >= minimumFiles
            ? `${count} file(s) are present.`
            : `At least ${minimumFiles} file is required; found ${count}.`,
        path: toPromptPath(directory),
    });
}
async function addOriginalPaperCheck(checks, directory) {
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
    checks.push({
        name: "original_paper",
        kind: "artifact",
        passed,
        detail,
        path: toPromptPath(directory),
    });
}
async function addReportChecks(checks, prefix, reportDirectory, mediaDirectory, maxMediaPixels) {
    const typ = path.join(reportDirectory, "report.typ");
    const pdf = path.join(reportDirectory, "report.pdf");
    const hasTyp = await pathExists(typ);
    const pdfResult = await validatePdf(pdf);
    checks.push({
        name: `${prefix}_report`,
        kind: "artifact",
        passed: hasTyp && pdfResult.valid,
        detail: hasTyp
            ? pdfResult.reason
            : "report.typ is absent. The report source is a required artifact.",
        path: toPromptPath(reportDirectory),
    });
    const media = await mediaChecks(mediaDirectory, maxMediaPixels);
    checks.push({
        name: `${prefix}_media`,
        kind: "artifact",
        passed: media.every((check) => check.valid),
        detail: media.length === 0
            ? "No media file was generated."
            : media.every((check) => check.valid)
                ? `${media.length} image(s) are valid.`
                : media.find((check) => !check.valid)?.reason ?? "An image is invalid.",
        path: toPromptPath(mediaDirectory),
    });
}
async function mediaChecks(directory, maxMediaPixels) {
    const files = await listFiles(directory);
    const images = files.filter((file) => /\.(png|jpe?g)$/i.test(file.absolutePath));
    const results = [];
    for (const image of images) {
        const check = await validateMedia(image.absolutePath, maxMediaPixels);
        results.push({ path: image.relativePath, valid: check.valid, reason: check.reason });
    }
    return results;
}
async function readManifest(codeDirectory) {
    const manifest = await readJsonFile(path.join(codeDirectory, "run_manifest.json"));
    return isRecord(manifest) ? manifest : undefined;
}
function readParity(manifest) {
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
async function rubricCoverage(layout, evalVersion) {
    const file = path.join(layout.evals, `v${evalVersion}`, "evals.json");
    if (!(await pathExists(file))) {
        return 0;
    }
    const text = await readTextFile(file);
    let parsed;
    try {
        parsed = JSON.parse(text);
    }
    catch {
        return 0;
    }
    const pairs = findPairs(parsed);
    if (pairs.length === 0) {
        return 0;
    }
    const scored = pairs.filter((pair) => isRecord(pair) && typeof pair["score"] === "number" && Number.isFinite(pair["score"])).length;
    return Math.min(1, scored / 6);
}
function findPairs(value) {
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
function ratio(numerator, denominator) {
    return denominator === 0 ? 0 : numerator / denominator;
}
function round(value) {
    return Math.round(value * 1000) / 1000;
}
function escapeCell(text) {
    return text.replaceAll("|", "\\|").replaceAll("\n", " ");
}
/** Confirm that a directory exists and is readable. */
export async function directoryReadable(directory) {
    try {
        await fs.access(directory);
        return true;
    }
    catch {
        return false;
    }
}
