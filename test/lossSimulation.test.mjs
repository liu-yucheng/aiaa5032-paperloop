// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Tests of the loss definition simulation.
 *
 * The simulation is the argument for the short-run loss. These tests keep the argument honest: a
 * shot must pay for its prompt growth, the payment must decay with each shot, and a few-shot
 * trajectory must be steadier than the long-run trajectory alone.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { simulateSplit, shortRunWeightOf } from "../scripts/loss-simulation.mjs";

const SCHEDULE = { initialWeight: 0.95, decay: 0.9, floor: 0.5, ceiling: 0.95 };

test("the short-run weight starts at the initial value and falls to the floor", () => {
  assert.equal(shortRunWeightOf(0, SCHEDULE), 0.95);
  const first = shortRunWeightOf(1, SCHEDULE);
  assert.ok(first < 0.95 && first > 0.5);
  assert.equal(shortRunWeightOf(40, SCHEDULE), 0.5);
  assert.equal(shortRunWeightOf(0, undefined), 0);
});

test("one shot pays for its prompt growth only under the short-run loss", () => {
  const longRun = simulateSplit(1, undefined);
  const blended = simulateSplit(1, SCHEDULE);
  assert.equal(longRun.rewardGap, 0);
  assert.ok(blended.rewardGap > 0.1, `the blended reward gap is ${blended.rewardGap}`);
});

test("a few-shot trajectory is steadier under the short-run loss", () => {
  const longRun = simulateSplit(3, undefined);
  const blended = simulateSplit(3, SCHEDULE);
  assert.ok(blended.noiseRatio > longRun.noiseRatio, "the blended trajectory is steadier");
  assert.ok(blended.meanDelta < 0, "the blended trajectory falls");
});

test("the payment for one growth falls as the split grows longer", () => {
  const first = simulateSplit(1, SCHEDULE).rewardGap;
  const later = simulateSplit(5, SCHEDULE).rewardGap;
  assert.ok(later > 0 && later < first, `${later} stays between 0 and ${first}`);
});
