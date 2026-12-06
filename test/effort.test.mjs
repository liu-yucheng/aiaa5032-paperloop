// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Tests for the active running time of each subagent and for the comparison with human hours.
 *
 * The tests use the built files in `lib/`. Each test builds a temporary app-data directory and a
 * temporary session workspace, so the measurement reads only files that the test writes.
 */

import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  accumulateEffort,
  compareEffort,
  effortPath,
  formatMinutes,
  humanHoursFromDocument,
  readEffort,
  recordEffort,
  renderEffortMarkdown,
} from "../lib/effort.js";
import { buildLayout } from "../lib/paths.js";
import { ensureAppDataSeed } from "../lib/seed.js";

/** The session identifier that each test uses. */
const SESSION_ID = "session_effort";

/** The start time of the first sample. */
const FIRST_START = "2026-03-01T10:00:00.000Z";

/**
 * Build a temporary app data directory, a session workspace, and the layout of the session.
 *
 * @returns {Promise<{root: string, appData: string, layout: object}>} The fixture.
 */
async function buildFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-effort-"));
  const appData = path.join(root, "app-data");
  await ensureAppDataSeed(appData);
  const workspace = path.join(root, "workspace");
  const layout = buildLayout(appData, workspace, 0, SESSION_ID);
  await fs.mkdir(layout.sessionDirectory, { recursive: true });
  return { root, appData, layout };
}

/**
 * Write one stage attempt of the coder into the effort record of the session.
 *
 * @param layout The layout of the session.
 * @param startedAt The start time of the attempt.
 * @param seconds The active seconds of the attempt.
 * @param attempt The attempt number.
 * @param status The status of the attempt.
 * @returns {Promise<void>} A promise that resolves when the record is written.
 */
async function recordCoderAttempt(layout, startedAt, seconds, attempt, status) {
  await recordEffort(layout, SESSION_ID, {
    stage: "reproduction_code",
    subagent: "coder",
    attempt,
    status,
    activeSeconds: seconds,
    setupSeconds: 0,
    startedAt,
    endedAt: startedAt,
  });
}

test("a retry and the final attempt of one number keep their own line", async () => {
  const fixture = await buildFixture();
  await recordCoderAttempt(fixture.layout, FIRST_START, 100, 1, "retry");
  await recordCoderAttempt(fixture.layout, "2026-03-01T10:05:00.000Z", 50, 1, "ok");
  const record = await readEffort(fixture.layout, SESSION_ID);
  assert.ok(record !== undefined);
  const coder = record.subagents.find((entry) => entry.subagent === "coder");
  assert.ok(coder !== undefined);
  assert.equal(coder.attempts, 2);
  assert.equal(coder.activeSeconds, 150);
  assert.equal(record.activeSeconds, 150);
});

test("the same sample counted twice does not double the time", async () => {
  const sample = {
    stage: "self_eval",
    subagent: "evaluator",
    attempt: 1,
    status: "ok",
    activeSeconds: 80,
    setupSeconds: 0,
    startedAt: FIRST_START,
    endedAt: FIRST_START,
  };
  const once = accumulateEffort(undefined, SESSION_ID, sample, FIRST_START);
  const twice = accumulateEffort(once, SESSION_ID, sample, "2026-03-01T11:00:00.000Z");
  assert.equal(once.activeSeconds, 80);
  assert.equal(twice.activeSeconds, 80);
  assert.equal(twice.attempts, 1);
});

test("the comparison maps the hours of a stage to the subagent of that stage", async () => {
  const fixture = await buildFixture();
  await recordCoderAttempt(fixture.layout, FIRST_START, 600, 1, "ok");
  await recordEffort(fixture.layout, SESSION_ID, {
    stage: "self_eval",
    subagent: "evaluator",
    attempt: 1,
    status: "ok",
    activeSeconds: 120,
    setupSeconds: 0,
    startedAt: "2026-03-01T10:20:00.000Z",
    endedAt: "2026-03-01T10:22:00.000Z",
  });
  const record = await readEffort(fixture.layout, SESSION_ID);
  assert.ok(record !== undefined);
  const estimate = humanHoursFromDocument({
    tasks: [
      { stage: "reproduction_code", humanHours: 2 },
      { stage: "self_eval", humanHours: 0 },
    ],
  });
  assert.equal(estimate.total, 2);
  assert.equal(estimate.bySubagent.coder, 2);
  const comparisons = compareEffort(record, estimate);
  const coder = comparisons.find((entry) => entry.subagent === "coder");
  assert.ok(coder !== undefined);
  assert.equal(coder.humanHours, 2);
  assert.equal(coder.ratio, 12);
  const evaluator = comparisons.find((entry) => entry.subagent === "evaluator");
  assert.ok(evaluator !== undefined);
  assert.equal(evaluator.ratio, null);
});

test("a session without an estimate reports no ratio", async () => {
  const fixture = await buildFixture();
  await recordCoderAttempt(fixture.layout, FIRST_START, 600, 1, "ok");
  const record = await readEffort(fixture.layout, SESSION_ID);
  assert.ok(record !== undefined);
  const comparisons = compareEffort(record, humanHoursFromDocument(undefined));
  for (const entry of comparisons) {
    assert.equal(entry.ratio, null);
  }
});

test("an invalid evaluation document yields the zero estimate", () => {
  const estimate = humanHoursFromDocument({ tasks: "not an array" });
  assert.equal(estimate.total, 0);
  assert.equal(estimate.bySubagent.coder, 0);
});

test("the effort record stays below the session directory", async () => {
  const fixture = await buildFixture();
  await recordCoderAttempt(fixture.layout, FIRST_START, 600, 1, "ok");
  const file = effortPath(fixture.layout, SESSION_ID);
  assert.equal(path.basename(file), "effort.json");
  assert.equal(path.dirname(file), fixture.layout.sessionDirectory);
  const text = await fs.readFile(file, "utf8");
  assert.equal(JSON.parse(text).schemaVersion, 1);
});

test("the report renders a table of the active time", async () => {
  const fixture = await buildFixture();
  await recordCoderAttempt(fixture.layout, FIRST_START, 600, 1, "ok");
  const record = await readEffort(fixture.layout, SESSION_ID);
  assert.ok(record !== undefined);
  const estimate = humanHoursFromDocument({ tasks: [{ stage: "reproduction_code", humanHours: 10 }] });
  const markdown = renderEffortMarkdown(record, compareEffort(record, estimate));
  assert.match(markdown, /Active running time/u);
  assert.match(markdown, /coder/u);
  assert.match(markdown, /10\.0/u);
  assert.equal(formatMinutes(85), "1.4");
});
