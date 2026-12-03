// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Check prompt-policy selection and truthful records of accepted prompt additions. */
import assert from "node:assert/strict";
import { promises as filesystem } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  DEFAULT_PAPERLOOP_CONFIG, DEFAULT_RSI_CONFIG, STAGE_BY_ID, SUBAGENT_NAMES, defaultSubagentConfig,
} from "../lib/constants.js";
import { defaultConstitution } from "../lib/constitution.js";
import { recordEvaluationUpdates } from "../lib/evaluationUpdates.js";
import { evaluatorPolicyLines } from "../lib/evaluatorPolicy.js";
import { writeJsonFile } from "../lib/files.js";
import { buildLayout } from "../lib/paths.js";
import { renderStagePrompt } from "../lib/prompts.js";

/** Assemble a real stage prompt with a controlled caller policy. */
function stagePrompt(identifier, enabled) {
  const stage = STAGE_BY_ID[identifier];
  const config = defaultSubagentConfig(stage.subagent);
  return renderStagePrompt({
    stage, config, constitution: defaultConstitution(config.name, config.title),
    rsi: DEFAULT_RSI_CONFIG, paperloop: DEFAULT_PAPERLOOP_CONFIG,
    layout: buildLayout(path.join(os.tmpdir(), "app"), path.join(os.tmpdir(), "workspace"), 0, "sample"),
    sessionId: "sample", configVersion: 0, nextConfigVersion: 1,
    evaluatorOneShotEnabled: enabled, attempt: 1, maxAttempts: 1, timeLimitSeconds: 90,
    paper: "paper.pdf", split: "train", feedback: [], repository: "repository",
    previousStages: [], interventions: [], extraNotes: [], language: "English",
  });
}

test("the one-shot policy reaches only self_eval and self_evolve when explicitly enabled", () => {
  for (const identifier of ["self_eval", "self_evolve"]) {
    assert.equal(stagePrompt(identifier, false).includes("## Evaluator one-shot policy"), false);
    assert.equal(stagePrompt(identifier, undefined).includes("## Evaluator one-shot policy"), false);
    assert.equal(stagePrompt(identifier, true).includes("## Evaluator one-shot policy"), true);
  }
  assert.equal(stagePrompt("reproduction_code", true).includes("## Evaluator one-shot policy"), false);
  assert.match(stagePrompt("self_eval", true), /1: runtime_setup/);
  assert.match(stagePrompt("self_eval", true), /3: reproduction_report/);
  assert.match(stagePrompt("self_eval", true), /not a quoted string/);
});

test("one-shot proposals retain structural constraints and the native maturity schedule", () => {
  const evaluation = evaluatorPolicyLines("self_eval", true).join("\n");
  const evolution = evaluatorPolicyLines("self_evolve", true).join("\n");
  assert.match(evaluation, /Write no metrics object/);
  assert.match(evaluation, /recorded mapping or explanation/);
  assert.match(evolution, /Default-accept each well-formed in-scope proposal/);
  assert.match(evolution, /not the read-only/);
  assert.match(evolution, /native maturity schedule/);
  assert.doesNotMatch(evolution, /prompt_growth_statements|evaluator-v2-1/);
});

/** Create two real JSONC-compatible configuration revisions and an immutable loss record. */
async function updateFixture(context, selected) {
  const directory = await filesystem.mkdtemp(path.join(os.tmpdir(), "pl-eval-updates-"));
  context.after(async () => {
    assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith("pl-eval-updates-"));
    await filesystem.rm(directory, { recursive: true, force: true });
  });
  const layout = buildLayout(path.join(directory, "app"), path.join(directory, "workspace"), 0, "sample");
  for (const name of SUBAGENT_NAMES) {
    const config = defaultSubagentConfig(name);
    for (const version of [0, 1]) {
      const additions = version === 1 && selected.includes(name)
        ? [{ id: `${name}-observed-1`, text: "Read the recorded round mapping.", addedAtVersion: 1 }] : [];
      const target = path.join(layout.configsReadWrite, `v${version}`, name);
      await writeJsonFile(path.join(target, "config.json"), config);
      await writeJsonFile(path.join(target, "prompts.json"), {
        schemaVersion: 1, statements: [...config.promptStatements, ...additions],
      });
    }
  }
  await writeJsonFile(path.join(layout.evolutionDirectory, "plan.json"), {
    plan: {
      proposed_changes: selected.map((subagent) => ({ subagent, change: "Read the recorded mapping." })),
    },
  });
  await writeJsonFile(path.join(layout.evaluationDirectory, "loss.json"), { loss: 0.4 });
  return layout;
}

test("application records count actual additions and preserve the old loss", async (context) => {
  const layout = await updateFixture(context, ["runtime", "coder", "researcher"]);
  const lossFile = path.join(layout.evaluationDirectory, "loss.json");
  const before = await filesystem.readFile(lossFile, "utf8");
  const record = await recordEvaluationUpdates(layout, 0, 1);
  assert.equal(record.proposedChangeCount, 3);
  assert.equal(record.appliedStatementCount, 3);
  assert.equal(record.subagents.find((entry) => entry.subagent === "evaluator").afterGrowth, 0);
  assert.equal(record.subsequentTaskMeasured, false);
  assert.equal(record.subagents.every((entry) => entry.prefixPreserved), true);
  assert.equal(await filesystem.readFile(lossFile, "utf8"), before);
  const saved = JSON.parse(await filesystem.readFile(path.join(layout.evaluationDirectory, "prompt-updates.json")));
  assert.equal(saved.configVersion, 1);
  assert.equal(saved.parentVersion, 0);
});

test("a keep revision records zero additions rather than inferring growth from a version number", async (context) => {
  const layout = await updateFixture(context, []);
  const record = await recordEvaluationUpdates(layout, 0, 1);
  assert.equal(record.appliedStatementCount, 0);
  assert.equal(record.subagents.every((entry) => entry.beforeGrowth === entry.afterGrowth), true);
});

test("an altered old statement cannot produce a successful append-only observation", async (context) => {
  const layout = await updateFixture(context, ["evaluator"]);
  const file = path.join(layout.configsReadWrite, "v1", "evaluator", "prompts.json");
  const value = JSON.parse(await filesystem.readFile(file, "utf8"));
  value.statements[0].text = "Changed an old rule.";
  await writeJsonFile(file, value);
  await assert.rejects(recordEvaluationUpdates(layout, 0, 1), /prefix changed/);
  await assert.rejects(filesystem.access(path.join(layout.evaluationDirectory, "prompt-updates.json")));
});
