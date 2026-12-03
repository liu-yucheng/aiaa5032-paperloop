// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Tests for the referenced rubric reader and the split command argument parser.
 *
 * The tests write one small rubric that matches the shipped canonical schema. No test needs the
 * dataset directory, so a clone without the dataset still runs the whole suite.
 */

import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { parseSplitArguments } from "../lib/arguments.js";
import {
  DEFAULT_PAPERLOOP_CONFIG,
  DEFAULT_RSI_CONFIG,
  STAGE_BY_ID,
  defaultSubagentConfig,
} from "../lib/constants.js";
import { buildLayout } from "../lib/paths.js";
import { renderStagePrompt } from "../lib/prompts.js";
import {
  MODEL_ONLY_BENCHMARK_CATEGORY,
  RUBRIC_POLICY_RULES,
  readReferencedRubric,
  rubricStageLines,
} from "../lib/rubrics.js";

/** Create one temporary directory for a test. */
async function temporaryDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), "paperloop-rubric-"));
}

/** Build one criterion of a rubric. */
function criterion(identifier, origin, category) {
  return {
    id: identifier,
    text: `The criterion ${identifier} holds.`,
    origin,
    benchmark_category: category,
    benchmark_finegrained_category: null,
    weight: null,
  };
}

/** Build one task of a rubric. */
function task(number, stage) {
  return {
    task: number,
    stage,
    title: `The task ${number} title`,
    product: `The task ${number} product`,
    evidence: [`reproduction/code/run_manifest.json`],
    criteria: [
      criterion(`derived-${stage}-1`, "derived", null),
      criterion(`benchmark-${stage}-1`, "benchmark", "Code Development"),
      criterion(`benchmark-${stage}-2`, "benchmark", MODEL_ONLY_BENCHMARK_CATEGORY),
    ],
    criterion_count: 3,
    benchmark_criterion_count: 2,
    benchmark_categories: ["Code Development", MODEL_ONLY_BENCHMARK_CATEGORY],
    benchmark_weight: null,
  };
}

/** Write one rubric file and return its path. */
async function writeRubric(directory, schemaVersion = 1) {
  const file = path.join(directory, "2021_Example-Etal_Model.json");
  await fs.writeFile(
    file,
    JSON.stringify({
      schemaVersion,
      paperId: "2021_Example-Etal_Model",
      paper: { title: "One example paper", fileName: "example.pdf" },
      rubric: {
        kind: "canonical",
        tasks: [
          task(1, "runtime_setup"),
          task(2, "reproduction_code"),
          task(3, "reproduction_report"),
        ],
      },
    }),
    "utf8",
  );
  return file;
}

test("the rubric reader keeps the checkable criteria and excludes the result criteria", async () => {
  const directory = await temporaryDirectory();
  const file = await writeRubric(directory);
  const rubric = await readReferencedRubric(file, "rubrics/one.json");
  assert.equal(rubric.relativePath, "rubrics/one.json");
  assert.equal(rubric.paperId, "2021_Example-Etal_Model");
  assert.equal(rubric.paperTitle, "One example paper");
  assert.equal(rubric.tasks.length, 3);
  assert.deepEqual(
    rubric.tasks[0].criteria.map((entry) => entry.identifier),
    ["derived-runtime_setup-1", "benchmark-runtime_setup-1"],
  );
  assert.equal(rubric.excludedCriterionCount, 3);
  assert.deepEqual(rubric.excludedCategories, [MODEL_ONLY_BENCHMARK_CATEGORY]);
  assert.deepEqual(rubric.tasks[0].evidence, ["reproduction/code/run_manifest.json"]);
});

test("the rubric reader rejects another schema version and a broken file", async () => {
  const directory = await temporaryDirectory();
  const newer = await writeRubric(directory, 2);
  await assert.rejects(readReferencedRubric(newer), /declares schema version 2/u);
  const broken = path.join(directory, "broken.json");
  await fs.writeFile(broken, "{ not json", "utf8");
  await assert.rejects(readReferencedRubric(broken), /is not valid JSON/u);
});

test("a stage prompt shows its own task and the evaluation prompt shows every task", async () => {
  const directory = await temporaryDirectory();
  const file = await writeRubric(directory);
  const rubric = await readReferencedRubric(file, "rubrics/one.json");
  const coder = rubricStageLines(rubric, "reproduction_code").join("\n");
  assert.match(coder, /Task 2 · The task 2 title \(stage reproduction_code\)/u);
  assert.doesNotMatch(coder, /Task 3 ·/u);
  assert.match(coder, /- derived-reproduction_code-1: /u);
  assert.match(coder, /excluded 3 benchmark criteria from every subagent/u);
  assert.match(coder, /The evidence that the task expects: reproduction\/code\/run_manifest\.json/u);
  const evaluator = rubricStageLines(rubric, "self_eval").join("\n");
  assert.match(evaluator, /Task 1 ·/u);
  assert.match(evaluator, /Task 3 ·/u);
  assert.match(evaluator, /The stage that owns this task: reproduction_report/u);
  assert.equal(rubricStageLines(rubric, "self_evolve").length > 0, true);
});

test("the rubric policy never asks a subagent to judge the foundation model", () => {
  assert.match(RUBRIC_POLICY_RULES, /reference, not an authority/u);
  assert.match(RUBRIC_POLICY_RULES, /cannot verify the result of the foundation model/u);
  assert.match(RUBRIC_POLICY_RULES, /Never report a score for result correctness/u);
});

test("a rendered stage prompt holds the reference section and the policy", async () => {
  const directory = await temporaryDirectory();
  const file = await writeRubric(directory);
  const rubric = await readReferencedRubric(file, "rubrics/one.json");
  const layout = buildLayout(
    path.join(directory, "app-data"),
    path.join(directory, "workspace"),
  );
  const prompt = renderStagePrompt({
    stage: STAGE_BY_ID["reproduction_code"],
    config: defaultSubagentConfig("coder"),
    rsi: DEFAULT_RSI_CONFIG,
    paperloop: DEFAULT_PAPERLOOP_CONFIG,
    layout,
    sessionId: "20260101_example_0",
    configVersion: 0,
    nextConfigVersion: 1,
    attempt: 1,
    maxAttempts: 1,
    timeLimitSeconds: 380,
    paper: path.join(layout.originalPaper, "example.pdf"),
    split: "train",
    feedback: [],
    repository: "",
    previousStages: [],
    interventions: [],
    extraNotes: [],
    language: "ASD-STE100",
    rubricLines: rubricStageLines(rubric, "reproduction_code"),
  });
  assert.match(prompt, /## Referenced rubric \(not authoritative\)/u);
  assert.match(prompt, /is a reference, not an authority/u);
  assert.match(prompt, /Task 2 · The task 2 title \(stage reproduction_code\)/u);
  assert.doesNotMatch(prompt, /Task 3 ·/u);
});

test("the split parser pairs each paper with the rubric that follows it", () => {
  const parsed = parseSplitArguments([
    "--paper=first.pdf",
    "--rubrics=first.json",
    "second.pdf",
    "--paper",
    "third.pdf",
    "--rubrics",
    "third.json",
    "--language=zh",
  ]);
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.language, "zh");
  assert.deepEqual(parsed.items, [
    { paper: "first.pdf", rubrics: "first.json" },
    { paper: "second.pdf" },
    { paper: "third.pdf", rubrics: "third.json" },
  ]);
});

test("the split parser reports a rubric without a paper and an unknown flag", () => {
  const orphan = parseSplitArguments(["--rubrics=only.json"]);
  assert.match(orphan.problems[0], /must follow the --paper/u);
  const twice = parseSplitArguments(["--paper=a.pdf", "--rubrics=a.json", "--rubrics=b.json"]);
  assert.match(twice.problems[0], /already has a rubric/u);
  const unknown = parseSplitArguments(["--papers=a.pdf"]);
  assert.match(unknown.problems[0], /Unknown flag/u);
  const empty = parseSplitArguments(["--paper="]);
  assert.match(empty.problems[0], /needs the path of one paper file/u);
});
