// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Check the shared evaluation contract and its native level-3 readings. */
import assert from "node:assert/strict";
import { promises as filesystem } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { TASKS } from "../lib/constants.js";
import { defaultLossDefinitions } from "../lib/constitution.js";
import { buildLayout } from "../lib/paths.js";
import { writeJsonFile } from "../lib/files.js";
import { validateSelfEvaluation, resolveEvidenceFile } from "../lib/evaluation.js";
import { markdownTaskScoreMatches } from "../lib/evaluationMarkdown.js";
import { measureSubagent } from "../lib/lossLevels.js";

/** Prepare a complete schema-3 record with five distinct task scores and one real evidence file. */
async function fixture(context) {
  const directory = await filesystem.mkdtemp(path.join(os.tmpdir(), "pl-current-eval-"));
  context.after(async () => {
    assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith("pl-current-eval-"));
    await filesystem.rm(directory, { recursive: true, force: true });
  });
  const layout = buildLayout(path.join(directory, "app"), path.join(directory, "workspace"), 0, "sample");
  await filesystem.mkdir(layout.workspace, { recursive: true });
  const evidence = path.join(layout.workspace, "evidence.json");
  await writeJsonFile(evidence, { observed: 1, metric_key: "reconstruction_mse", reconstruction_mse: 0.2083 });
  const scores = [4, 3.6, 2, 5, 0.5];
  const tasks = TASKS.map((task, index) => ({ task: task.number, stage: task.stages[0],
    product: `Task ${task.number} product.`, qualityScore: scores[index],
    quality: Object.fromEntries(["completion", "correctness", "depth", "presentation", "reproducibility"]
      .map((aspect) => [aspect, scores[index]])),
    metric_key: "reconstruction_mse",
    criticalEvaluation: "The record supports this bounded result.", humanHours: index + 1,
    humanHoursReason: "The estimate covers the stated work.", evidence: [{ file: evidence }] }));
  const document = { schemaVersion: 3, sessionId: "sample", scope: "A controlled contract test.", tasks,
    totals: { humanHours: 15, humanHoursMethod: "The sum of the five estimates." } };
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), document);
  await writeJsonFile(path.join(layout.evaluationDirectory, "gradient.json"),
    { decision: "keep", proposed_changes: [] });
  return { directory, layout, document, evidence };
}

/** Render the contract fixture; fixed context holds the existing length component constant. */
function markdown(document, scores = document.tasks.map((task) => String(task.qualityScore))) {
  return ["# Evaluation", "", ...document.tasks.flatMap((task, index) => [
    `## Task ${task.task}`, `Quality score: ${scores[index]}/5`, `Human hours: ${task.humanHours}`, "",
  ]), "## Totals", "Total human hours: 15", "", "Recorded context. ".repeat(200)].join("\n");
}

/** Persist the readable record and return the native Evaluator level-3 measurements. */
async function readings(layout, text) {
  await filesystem.writeFile(path.join(layout.evaluationDirectory, "evals.md"), text);
  const values = await measureSubagent(layout, { sessionId: "sample", configVersion: 0 },
    "evaluator", defaultLossDefinitions().levelThree);
  return Object.fromEntries(values.map((value) => [value.aspect, value]));
}

test("numeric score notation agrees in both the gate and the native parity measurement", async (context) => {
  const { layout, document } = await fixture(context);
  for (const scores of [
    ["4", "3.6", "2", "5", "0.5"],
    ["4.0", "3.60", "2.00", "5.0", ".50"],
    ["4 ", "3.6 ", "2 ", "5 ", "0.5 "],
  ]) {
    const measured = await readings(layout, markdown(document, scores));
    assert.deepEqual(await validateSelfEvaluation(layout), []);
    assert.equal(measured.evaluation_parity.quality, 1);
  }
});

test("a correct score elsewhere cannot hide two swapped task scores", async (context) => {
  const { layout, document } = await fixture(context);
  const measured = await readings(layout, markdown(document, ["3.6", "4", "2", "5", "0.5"]));
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("task 1")));
  assert.ok(problems.some((problem) => problem.includes("task 2")));
  // The statement names the task scores only, so two swapped scores read three of five tasks.
  assert.equal(measured.evaluation_parity.quality, 0.6);
});

test("example text, comments, and a wrong denominator do not supply a task score", () => {
  const text = ["## Task 1", "Quality score: 1/5", "```text", "Quality score: 4/5", "```",
    "<!-- Quality score: 4/5 -->", "## Task 2", "Quality score: 4/5"].join("\n");
  assert.equal(markdownTaskScoreMatches(text, 1, 4), false);
  assert.equal(markdownTaskScoreMatches("## Task 1\nQuality score: 4/10", 1, 4), false);
  assert.equal(markdownTaskScoreMatches("## Task 1\nQuality score: 4/5\nScore: 3/5", 1, 4), false);
});

test("a summary table supports the same task-scoped numeric contract", async (context) => {
  const { layout, document } = await fixture(context);
  const text = ["| Task | Quality score | Human hours |", "| --- | --- | --- |",
    ...document.tasks.map((task) => `| ${task.task} | ${task.qualityScore.toFixed(2)}/5 | ${task.humanHours}.0 |`),
    "", "Total human hours: 15.0"].join("\n");
  await readings(layout, text);
  assert.deepEqual(await validateSelfEvaluation(layout), []);
});

test("task hours and the total cannot be borrowed from unrelated numbers", async (context) => {
  const { layout, document } = await fixture(context);
  const text = markdown(document).replace("Human hours: 1", "Human hours: 2")
    .replace("Total human hours: 15", "Total human hours: 99");
  await readings(layout, text);
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("hours of task 1")));
  assert.ok(problems.some((problem) => problem.includes("total human hours")));
});

test("a totals sentence declares its sum without borrowing a later upper-bound estimate", async (context) => {
  const { layout, document } = await fixture(context);
  const text = markdown(document).replace("Total human hours: 15",
    "The five estimates sum to 15.0 human hours. The upper bound is 30.0 human hours.");
  await readings(layout, text);
  assert.deepEqual(await validateSelfEvaluation(layout), []);
});

test("the existing two-decimal display of task hours remains supported", async (context) => {
  const { layout, document } = await fixture(context);
  document.tasks[0].humanHours = 1.234;
  document.totals.humanHours = 15.234;
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), document);
  const text = markdown(document).replace("Human hours: 1.234", "Human hours: 1.23")
    .replace("Total human hours: 15", "Total human hours: 15.234");
  await readings(layout, text);
  assert.deepEqual(await validateSelfEvaluation(layout), []);
});

test("native evidence measurement uses the same allowed file resolver as the gate", async (context) => {
  const { directory, layout, document, evidence } = await fixture(context);
  const relative = "shared/measurement.json";
  await writeJsonFile(path.join(layout.appData, relative), { observed: 2 });
  await writeJsonFile(path.join(directory, "outside.json"), { observed: 3 });
  await filesystem.mkdir(path.join(layout.workspace, "a-directory"));
  const references = [evidence, relative, "a-directory", "../outside.json", "missing.json"];
  document.tasks[0].evidence = references.map((file) => ({ file }));
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), document);
  assert.equal(await resolveEvidenceFile(evidence, layout), evidence);
  assert.equal(await resolveEvidenceFile(relative, layout), path.join(layout.appData, relative));
  assert.equal(await resolveEvidenceFile("a-directory", layout), undefined);
  assert.equal(await resolveEvidenceFile("../outside.json", layout), undefined);
  const measured = await readings(layout, markdown(document));
  assert.ok(Math.abs(measured.evaluation_evidence.quality - 6 / 9) < 0.0001);
});

test("consistency reads the five schema-3 quality fields and rejects fabricated coverage", async (context) => {
  const { layout, document } = await fixture(context);
  const correct = await readings(layout, markdown(document));
  assert.equal(correct.evaluation_consistency.quality, 1);
  for (const task of document.tasks) {
    task.quality = { first: 4, second: 4, third: 4, fourth: 4, fifth: 4 };
  }
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), document);
  const unrelated = await readings(layout, markdown(document));
  assert.equal(unrelated.evaluation_consistency.quality, 0);
  for (const task of document.tasks) {
    task.aspects = task.quality;
    delete task.quality;
  }
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), document);
  const missing = await readings(layout, markdown(document));
  assert.equal(missing.evaluation_consistency.quality, 0);
});

test("a task without a metric key earns no parity credit", async (context) => {
  const { layout, document } = await fixture(context);
  const stripped = {
    ...document,
    tasks: document.tasks.map((task, index) =>
      index === 0 ? { ...task, metric_key: undefined } : task),
  };
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), stripped);
  const measured = await readings(layout, markdown(document));
  // The first task names no metric key, so four of five tasks pair a score with a key.
  assert.equal(measured.evaluation_parity.quality, 0.8);
});

test("a page that quotes no metric key earns no parity credit", async (context) => {
  const { layout, document, evidence } = await fixture(context);
  await writeJsonFile(evidence, { observed: 1, reconstruction_error: 0.2083 });
  const measured = await readings(layout, markdown(document));
  // Every task declares the key, and the cited page quotes another name, so the pair fails.
  assert.equal(measured.evaluation_parity.quality, 0);
});
