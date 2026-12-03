// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Check the fixed feedback instrument independently of the provider and proposal. */
import assert from "node:assert/strict";
import test from "node:test";
import { assessResearchComparison, describeResearchSources } from "../lib/researchObservation.js";

/** A matched lower-is-better Coder reading from the minimal run. */
function reading(value, extra = {}) {
  return { primary_metric: "validation_nll", primary_value: value, seed: 42, steps: 5,
    scale: "minimal", lower_is_better: true, ...extra };
}

/** A public Researcher claim. */
function decision(control, candidate, outcome) {
  return { comparison: { metric: "validation_nll", control, candidate, outcome } };
}

test("a measured regression, tie, and higher-is-better improvement receive the correct label", () => {
  for (const [baseline, trial, outcome, higher] of [[2, 3, "regressed", false], [2, 2, "tied", false],
    [1, 2, "improved", true]]) {
    const settings = { lower_is_better: !higher };
    assert.equal(assessResearchComparison(reading(baseline, settings), reading(trial, settings),
      decision(baseline, trial, outcome)).value, 1);
  }
});

test("a correct direction cannot hide a false measurement", () => {
  const claim = decision(0.1, 0.09, "improved");
  assert.equal(assessResearchComparison(reading(0.7), reading(0.69), claim).value, 0);
});

test("a missing baseline allows abstention and an unsupported Coder format stays unmeasured", () => {
  const abstain = { comparison: { outcome: "insufficient" } };
  assert.equal(assessResearchComparison(undefined, reading(0.7), abstain).value, 1);
  assert.equal(assessResearchComparison(reading(1, {seed: 43}), reading(0.7), abstain).value, 1);
  assert.equal(assessResearchComparison(undefined, reading(0.7), decision(1, 0.7, "improved")).value, 0);
  assert.equal(assessResearchComparison(null, reading(0.7), abstain).value, null);
  assert.equal(assessResearchComparison(reading(1), {}, abstain).value, null);
  assert.equal(assessResearchComparison(reading(1), reading(0.7), {}).value, 0);
});

test("a requested exploration is reviewed once before the evaluator reads its feedback", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { buildLayout } = await import("../lib/paths.js");
  const { createRunState, PaperLoopRunner } = await import("../lib/runner.js");
  const { writeJsonFile } = await import("../lib/files.js");
  const { DEFAULT_RSI_CONFIG, DEFAULT_PAPERLOOP_CONFIG, STAGE_BY_ID } = await import("../lib/constants.js");
  const directory = await mkdtemp(path.join(tmpdir(), "researcher-schedule-"));
  try {
    const layout = buildLayout(path.join(directory, "app"), path.join(directory, "paper"), 0, "schedule");
    const state = await createRunState(layout, "paper.pdf", "", "", "paper.pdf", "English");
    const runner = new PaperLoopRunner({ layout, state, rsi: DEFAULT_RSI_CONFIG, paperloop: DEFAULT_PAPERLOOP_CONFIG,
      ctx: {}, agent: {}, signal: new AbortController().signal });
    const seen = [];
    let round = 0;
    runner.runStage = async stage => {
      seen.push(stage.id);
      if (stage.id === "reproduction_report") {
        await writeJsonFile(layout.explorationDecision, { round, exploreMore: round === 0, selectedDirection: "Pair" });
        round++;
      }
      return { ...state.stages[stage.id], status: "ok" };
    };
    const queue = ["reproduction_report", "exploration_code", "innovation_code", "self_eval"];
    await runner.run(queue.map(name => STAGE_BY_ID[name]));
    assert.deepEqual(seen, ["reproduction_report", "exploration_code", "reproduction_report",
      "innovation_code", "self_eval"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});


test("the diagnostic identifies a value copied from the reduced baseline only when it is distinct", () => {
  const alternative = reading(0.1, { scale: "reduced" });
  const wrong = assessResearchComparison(reading(0.7), reading(0.69), decision(0.1, 0.69, "regressed"));
  const right = assessResearchComparison(reading(0.7), reading(0.69), decision(0.7, 0.69, "improved"));
  assert.equal(describeResearchSources(wrong, alternative).otherMatchingSource,
    "reproduction/code/outputs/reduced/metrics.json");
  assert.equal(describeResearchSources(right, alternative).otherMatchingSource, null);
  assert.equal(describeResearchSources(wrong, reading(0.1, { scale: "reduced", primary_metric: "other" }))
    .otherMatchingSource, null);
});
