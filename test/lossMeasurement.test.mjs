// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Tests for the measurement of the level-3 aspects and for the recalculation of a stored record.
 *
 * The tests use the built files in `lib/`. Each test builds a temporary app-data directory and a
 * temporary session workspace, so the measurement reads only files that the test writes.
 */

import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { DEFAULT_RSI_CONFIG, SUBAGENT_CONFIG_FILE_NAME, SUBAGENT_NAMES } from "../lib/constants.js";
import {
  defaultConstitution,
  defaultLevelOneWeights,
  defaultLevelTwoWeights,
} from "../lib/constitution.js";
import { PLUGIN_VERSION } from "../lib/constants.js";
import { defaultLossDefinitions } from "../lib/constitution.js";
import {
  buildLevelsRecord,
  levelsPath,
  measureSubagent,
} from "../lib/lossLevels.js";
import { buildLayout } from "../lib/paths.js";
import { reach } from "../lib/measurement.js";
import { recomputeLosses } from "../lib/recompute.js";
import { ensureAppDataSeed } from "../lib/seed.js";

/** The session identifier that each test uses. */
const SESSION_ID = "session_measure";

/** The papers that each test names, which sets the paired standard error. */
const PAPERS = 1;

/**
 * Build a temporary app data directory, a session workspace, and the layout of the session.
 *
 * @returns {Promise<{root: string, appData: string, layout: object}>} The fixture.
 */
async function buildFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-measure-"));
  const appData = path.join(root, "app-data");
  await ensureAppDataSeed(appData);
  const workspace = path.join(root, "workspace");
  const layout = buildLayout(appData, workspace, 0, SESSION_ID);
  return { root, appData, layout };
}

/**
 * Write one complete flat minimal-run record.
 *
 * @param file The target file.
 * @param seconds The duration of the recorded run.
 * @returns {Promise<void>} A promise that resolves when the file is written.
 */
async function writeMinimalRun(file, seconds) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(
    file,
    JSON.stringify(
      {
        command: "uv run main.py",
        device: "cpu",
        deviceSupport: { centralProcessingUnit: true, graphicsProcessingUnit: false },
        exitCode: 0,
        modifications: [],
        scale: "minimal",
        seconds,
        status: "ok",
        uv: "0.5.0",
      },
      null,
      2,
    ),
    "utf8",
  );
}

/**
 * Read the quality of one aspect from a list of readings.
 *
 * @param readings The readings.
 * @param aspect The aspect identifier.
 * @returns The quality, or 0 when the aspect is absent.
 */
function qualityOf(readings, aspect) {
  return readings.find((entry) => entry.aspect === aspect)?.quality ?? 0;
}

/**
 * Build a stored record for the fixture.
 *
 * @param layout The layout of the session.
 * @param configVersion The parameters version of the reading.
 * @param at The time of the reading.
 * @returns {Promise<object>} The record.
 */
async function buildStoredRecord(layout, configVersion, at) {
  const definitions = defaultLossDefinitions().levelThree;
  const state = {
    configVersion,
    paper: "p.pdf",
    paperFileName: "p.pdf",
    sessionId: SESSION_ID,
  };
  const levelTwoWeights = {};
  const shortRunSchedules = {};
  const promptGrowth = {};
  for (const name of SUBAGENT_NAMES) {
    const aspectReadings = await measureSubagent(layout, state, name, definitions);
    levelTwoWeights[name] = defaultLevelTwoWeights(aspectReadings.map((entry) => entry.aspect));
    shortRunSchedules[name] = defaultConstitution(name, name).shortRunLoss;
    promptGrowth[name] = 0;
  }
  return buildLevelsRecord({
    at,
    configVersion,
    definitions,
    history: [],
    layout,
    levelOneWeights: defaultLevelOneWeights(),
    levelTwoWeights,
    papers: PAPERS,
    paperKey: "p",
    policy: DEFAULT_RSI_CONFIG.evaluation,
    promptGrowth,
    shots: 0,
    shortRunSchedules,
    state,
  });
}

/**
 * Write a stored record and its state file into the app data directory.
 *
 * @param appData The app data directory.
 * @param layout The layout of the session.
 * @param record The record.
 * @param at The time of the record.
 * @returns {Promise<string>} The evaluation directory of the record.
 */
async function writeStoredRecord(appData, layout, record, at) {
  const sessionDirectory = path.join(appData, "sessions", SESSION_ID);
  await fs.mkdir(sessionDirectory, { recursive: true });
  await fs.writeFile(
    path.join(sessionDirectory, "state.json"),
    JSON.stringify({ configVersion: 0, workspace: layout.workspace }),
    "utf8",
  );
  const directory = path.join(appData, "evals", "pending", SESSION_ID);
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(levelsPath(directory), JSON.stringify(record, null, 2), "utf8");
  await fs.writeFile(
    path.join(directory, "loss.json"),
    JSON.stringify(
      {
        at,
        configVersion: 0,
        levelOne: record.levelOne.loss,
        loss: record.levelOne.loss,
        paperKey: "p",
        schemaVersion: 5,
        scoredTasks: 0,
        sessionId: SESSION_ID,
        split: "train",
        tasks: [],
        unsupportedTasks: 0,
      },
      null,
      2,
    ),
    "utf8",
  );
  return directory;
}

test("a flat minimal-run record counts as one recorded run", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    const before = await measureSubagent(fixture.layout, state, "runtime", definitions);
    assert.equal(qualityOf(before, "runtime_minimal_run"), 0);

    await writeMinimalRun(fixture.layout.originalMinimalRun, 12.73);
    const after = await measureSubagent(fixture.layout, state, "runtime", definitions);
    assert.equal(qualityOf(after, "runtime_minimal_run"), 1, "a complete flat record is one run");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a code library below a package directory is measured", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    const before = await measureSubagent(fixture.layout, state, "coder", definitions);
    assert.equal(qualityOf(before, "code_library"), 0);

    for (const codeDirectory of [
      fixture.layout.reproductionCode,
      fixture.layout.explorationCode,
      fixture.layout.innovationCode,
    ]) {
      const packageDirectory = path.join(codeDirectory, "source", "timevae");
      await fs.mkdir(packageDirectory, { recursive: true });
      for (let index = 0; index < 6; index += 1) {
        await fs.writeFile(
          path.join(packageDirectory, `module_${index}.py`),
          "value = 1\n".repeat(160),
          "utf8",
        );
      }
    }
    const after = await measureSubagent(fixture.layout, state, "coder", definitions);
    assert.equal(qualityOf(after, "code_library"), 1, "a package below source is a library");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a probe file below the output directory is read", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    const before = await measureSubagent(fixture.layout, state, "researcher", definitions);
    assert.equal(qualityOf(before, "research_probes"), 0);

    const scaleDirectory = path.join(fixture.layout.explorationOutputs, "minimal");
    await fs.mkdir(scaleDirectory, { recursive: true });
    await fs.writeFile(path.join(scaleDirectory, "run_record.json"), "{}\n", "utf8");
    await fs.writeFile(
      path.join(scaleDirectory, "metrics.json"),
      JSON.stringify(
        { accuracy: 0.91, samples: Array.from({ length: 300 }, (_, index) => index) },
        null,
        2,
      ),
      "utf8",
    );
    await fs.writeFile(path.join(scaleDirectory, "spectrum.json"), "[1, 2, 3]\n", "utf8");
    const after = await measureSubagent(fixture.layout, state, "researcher", definitions);
    assert.equal(qualityOf(after, "research_probes"), 1, "a nested probe set is measured");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("the evolution revision follows the versions above the seed", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    const seed = await measureSubagent(fixture.layout, state, "evolver", definitions);
    assert.equal(qualityOf(seed, "evolution_revision"), 0.5, "the seed holds no revision");

    const next = path.join(fixture.appData, "configs_rw", "v1");
    for (const name of SUBAGENT_NAMES) {
      const from = path.join(fixture.appData, "configs_rw", "v0", name);
      const to = path.join(next, name);
      await fs.cp(from, to, { recursive: true });
      assert.ok(
        await fs.stat(path.join(to, SUBAGENT_CONFIG_FILE_NAME)).then(() => true, () => false),
        `v1 holds the configuration of ${name}`,
      );
    }
    await fs.writeFile(
      path.join(next, "CHECKPOINT.json"),
      JSON.stringify({ at: "2026-01-02T00:00:00.000Z", kind: "gradient", version: 1 }, null, 2),
      "utf8",
    );
    const advanced = await measureSubagent(fixture.layout, state, "evolver", definitions);
    assert.equal(qualityOf(advanced, "evolution_revision"), 0.75, "one version above the seed");

    const capped = await measureSubagent(
      fixture.layout,
      { ...state, configVersionCap: 0 },
      "evolver",
      definitions,
    );
    assert.equal(qualityOf(capped, "evolution_revision"), 0.5, "the cap hides the later version");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a recalculation rebuilds a stored record from the artifacts of the session", async () => {
  const fixture = await buildFixture();
  try {
    await writeMinimalRun(fixture.layout.originalMinimalRun, 12.73);
    const packageDirectory = path.join(fixture.layout.reproductionCode, "source", "timevae");
    await fs.mkdir(packageDirectory, { recursive: true });
    for (let index = 0; index < 8; index += 1) {
      await fs.writeFile(
        path.join(packageDirectory, `module_${index}.py`),
        "value = 1\n".repeat(40),
        "utf8",
      );
    }
    const at = "2026-01-03T00:00:00.000Z";
    const stored = await buildStoredRecord(fixture.layout, 0, at);
    for (const entry of stored.levelTwo) {
      for (const aspect of entry.aspects) {
        if (aspect.aspect === "runtime_minimal_run" || aspect.aspect === "code_library") {
          aspect.quality = 0;
          aspect.loss = 1;
        }
      }
    }
    stored.levelOne.loss = 1;
    for (const entry of stored.levelTwo) {
      entry.loss = 1;
    }
    const directory = await writeStoredRecord(fixture.appData, fixture.layout, stored, at);

    const dry = await recomputeLosses({ appData: fixture.appData, dryRun: true });
    assert.equal(dry.length, 1);
    const dryStored = JSON.parse(await fs.readFile(path.join(directory, "loss.json"), "utf8"));
    assert.equal(dryStored.measurementRevision, undefined, "a dry run writes nothing");

    const outcomes = await recomputeLosses({ appData: fixture.appData, at: "2026-01-04T00:00:00.000Z" });
    assert.equal(outcomes.length, 1);
    const outcome = outcomes[0];
    assert.ok(outcome.after < outcome.before, "a correct artifact lowers the loss");
    const names = outcome.changed.map((change) => `${change.subagent}.${change.aspect}`);
    assert.ok(names.includes("runtime.runtime_minimal_run"));
    assert.ok(names.includes("coder.code_library"));

    const written = JSON.parse(await fs.readFile(levelsPath(directory), "utf8"));
    const record = JSON.parse(await fs.readFile(path.join(directory, "loss.json"), "utf8"));
    assert.equal(record.measurementRevision, PLUGIN_VERSION);
    assert.equal(record.loss, written.levelOne.loss);
    const runtimeStored = stored.levelTwo.find((entry) => entry.subagent === "runtime");
    const runtimeWritten = written.levelTwo.find((entry) => entry.subagent === "runtime");
    assert.equal(
      runtimeWritten.shortRunLoss,
      runtimeStored.shortRunLoss,
      "a recalculation keeps the short-run reading",
    );
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a recalculation resolves a workspace that moved with the delivery", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    for (const codeDirectory of [
      fixture.layout.reproductionCode,
      fixture.layout.explorationCode,
      fixture.layout.innovationCode,
    ]) {
      const packageDirectory = path.join(codeDirectory, "source", "timevae");
      await fs.mkdir(packageDirectory, { recursive: true });
      for (let index = 0; index < 8; index += 1) {
        await fs.writeFile(
          path.join(packageDirectory, `module_${index}.py`),
          "value = 1\n".repeat(40),
          "utf8",
        );
      }
    }
    const at = "2026-01-03T00:00:00.000Z";
    const stored = await buildStoredRecord(fixture.layout, 0, at);
    for (const entry of stored.levelTwo) {
      for (const aspect of entry.aspects) {
        if (aspect.aspect === "code_library") {
          aspect.quality = 0;
          aspect.loss = 1;
        }
      }
    }
    const directory = await writeStoredRecord(fixture.appData, fixture.layout, stored, at);

    const movedRoot = path.join(fixture.root, "delivery");
    const moved = path.join(movedRoot, SESSION_ID);
    await fs.mkdir(movedRoot, { recursive: true });
    await fs.rename(fixture.layout.workspace, moved);
    await fs.writeFile(
      path.join(fixture.appData, "sessions", SESSION_ID, "state.json"),
      JSON.stringify({ configVersion: 0, workspace: "<workspace>/" + SESSION_ID }),
      "utf8",
    );

    const outcomes = await recomputeLosses({
      appData: fixture.appData,
      at: "2026-01-04T00:00:00.000Z",
      workspaceRoot: movedRoot,
    });
    assert.equal(outcomes[0].status, "recomputed", "the moved workspace resolves");
    assert.equal(outcomes[0].workspace, moved);
    const written = JSON.parse(await fs.readFile(levelsPath(directory), "utf8"));
    const coder = written.levelTwo.find((entry) => entry.subagent === "coder");
    const library = coder.aspects.find((entry) => entry.aspect === "code_library");
    assert.ok(library.quality > 0, "the library of the moved workspace is measured");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a workspace without an environment reads the lock file and the runtime record", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    const packages = [];
    for (let index = 0; index < 14; index += 1) {
      packages.push(`[[package]]\nname = "package_${index}"\nversion = "1.0.0"`);
    }
    await fs.mkdir(path.dirname(fixture.layout.runtimeLockFile), { recursive: true });
    await fs.writeFile(fixture.layout.runtimeLockFile, packages.join("\n"), "utf8");
    await fs.writeFile(
      fixture.layout.runtimeRecord,
      JSON.stringify(
        {
          schemaVersion: 1,
          initialManifest: "[project]\nname = paperloop-runtime\n",
          requiresPython: ">=3.11",
          environment: "runtime/.venv",
          manifest: "runtime/pyproject.toml",
          activationScripts: [
            "reproduction/code/activate_runtime_venv.sh",
            "reproduction/code/activate_runtime_venv.ps1",
            "reproduction/code/activate_runtime_venv.cmd",
          ],
          createdAt: "2026-01-03T00:00:00.000Z",
          updatedAt: "2026-01-03T00:00:00.000Z",
        },
        null,
        2,
      ),
      "utf8",
    );
    const readings = await measureSubagent(fixture.layout, state, "runtime", definitions);
    const environment = readings.find((entry) => entry.aspect === "runtime_environment");
    assert.equal(environment.quality, 1, "the lock file and the record measure a clean workspace");
    assert.match(environment.detail, /the lock file resolves 14 packages/u);
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a recalculation keeps an aspect that a delivery cannot measure", async () => {
  const fixture = await buildFixture();
  try {
    const environment = fixture.layout.runtimeEnvironment;
    await fs.mkdir(path.join(environment, "Lib", "site-packages"), { recursive: true });
    for (let index = 0; index < 14; index += 1) {
      await fs.mkdir(path.join(environment, "Lib", "site-packages", `package_${index}.dist-info`));
    }
    await fs.writeFile(
      path.join(environment, "pyvenv.cfg"),
      "home = /usr/bin\n".repeat(20),
      "utf8",
    );
    const at = "2026-01-03T00:00:00.000Z";
    const stored = await buildStoredRecord(fixture.layout, 0, at);
    const directory = await writeStoredRecord(fixture.appData, fixture.layout, stored, at);
    const measured = stored.levelTwo
      .find((entry) => entry.subagent === "runtime")
      .aspects.find((entry) => entry.aspect === "runtime_environment");
    assert.equal(measured.quality, 1, "the fixture holds a complete environment");

    await fs.rm(environment, { force: true, recursive: true });
    await recomputeLosses({ appData: fixture.appData, at: "2026-01-04T00:00:00.000Z" });
    const written = JSON.parse(await fs.readFile(levelsPath(directory), "utf8"));
    const kept = written.levelTwo
      .find((entry) => entry.subagent === "runtime")
      .aspects.find((entry) => entry.aspect === "runtime_environment");
    assert.equal(kept.quality, 1, "a pruned environment keeps the stored reading");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a recalculation reports a session without a workspace and writes nothing", async () => {
  const fixture = await buildFixture();
  try {
    const at = "2026-01-03T00:00:00.000Z";
    const stored = await buildStoredRecord(fixture.layout, 0, at);
    const directory = await writeStoredRecord(fixture.appData, fixture.layout, stored, at);
    await fs.rm(fixture.layout.workspace, { force: true, recursive: true });

    const outcomes = await recomputeLosses({ appData: fixture.appData, at });
    assert.equal(outcomes[0].status, "no-workspace");
    assert.equal(outcomes[0].before, outcomes[0].after, "the loss does not move");
    const record = JSON.parse(await fs.readFile(path.join(directory, "loss.json"), "utf8"));
    assert.equal(record.measurementRevision, undefined, "a skipped session writes no record");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a recalculation reads only the versions that the record could see", async () => {
  const fixture = await buildFixture();
  try {
    await fs.mkdir(fixture.layout.workspace, { recursive: true });
    const next = path.join(fixture.appData, "configs_rw", "v1");
    for (const name of SUBAGENT_NAMES) {
      await fs.cp(
        path.join(fixture.appData, "configs_rw", "v0", name),
        path.join(next, name),
        { recursive: true },
      );
    }
    await fs.writeFile(
      path.join(next, "CHECKPOINT.json"),
      JSON.stringify({ at: "2026-02-01T00:00:00.000Z", kind: "gradient", version: 1 }, null, 2),
      "utf8",
    );
    const at = "2026-01-03T00:00:00.000Z";
    const stored = await buildStoredRecord(fixture.layout, 0, at);
    await writeStoredRecord(fixture.appData, fixture.layout, stored, at);
    const outcomes = await recomputeLosses({ appData: fixture.appData, at });
    const revision = outcomes[0].aspects.find(
      (change) => change.aspect === "evolution_revision",
    );
    assert.equal(revision.after, 0.5, "a version that the record precedes stays invisible");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

/**
 * Write one report asset and its index.
 *
 * @param assets The asset directory.
 * @param index The index file.
 * @param names The asset file names that the index states.
 * @returns {Promise<void>} A promise that resolves when the files are written.
 */
async function writeAssets(assets, index, names) {
  await fs.mkdir(assets, { recursive: true });
  for (const name of names) {
    await fs.writeFile(path.join(assets, name), "x".repeat(256), "utf8");
  }
  const items = names.map((name) => ({ file: name, title: `figure ${name}` }));
  await fs.writeFile(index, JSON.stringify({ schemaVersion: 1, items }, null, 2), "utf8");
}

test("an asset that the report index names earns the figure aspect", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    const names = ["figure-1.png", "figure-2.png"];
    await writeAssets(fixture.layout.reproductionAssets, fixture.layout.reproductionAssetIndex, names);
    await writeAssets(fixture.layout.innovationAssets, fixture.layout.innovationAssetIndex, names);

    const whole = await measureSubagent(fixture.layout, state, "coder", definitions);
    assert.equal(qualityOf(whole, "code_figures"), 1, "two drawn assets that the index names");

    for (const index of [
      fixture.layout.reproductionAssetIndex,
      fixture.layout.innovationAssetIndex,
    ]) {
      await fs.writeFile(
        index,
        JSON.stringify({ schemaVersion: 1, items: [{ file: names[0] }] }, null, 2),
        "utf8",
      );
    }
    const partial = await measureSubagent(fixture.layout, state, "coder", definitions);
    assert.equal(qualityOf(partial, "code_figures"), 0.75, "one of two assets is not named");
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("an empty set cannot lack an item", () => {
  assert.equal(reach(0, 0), 1, "a target of zero holds nothing to lack");
  assert.equal(reach(0, 4), 0, "a positive target with no count reads zero");
  assert.equal(reach(4, 4), 1, "a full set reads one");
});

test("the evolution aspects read the plan of this session", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    const empty = await measureSubagent(fixture.layout, state, "evolver", definitions);
    assert.equal(qualityOf(empty, "evolution_depth"), 0, "a session without a plan states no point");

    const directory = fixture.layout.evolutionDirectory;
    await fs.mkdir(directory, { recursive: true });
    const plan = {
      schemaVersion: 3,
      sessionId: SESSION_ID,
      plan: {
        session_id: SESSION_ID,
        topic: "p1",
        evidence_summary: "The exploration output is empty, so the probe aspect reads zero.",
        weakness: "The direction names no candidate metric record, so the round score is unmeasured.",
        proposed_changes: [
          {
            subagent: "coder",
            change: "Append to prompt.md: name the candidate arm and the metric key of every figure.",
            reason: "The report states no gap size, because no figure carries the benchmark value.",
            expected_effect: "The report states one gap size per figure, so the figure aspect rises.",
            target_metric: "output_parity_percent",
            expected_direction: "up",
            expected_change: 5,
          },
        ],
        risks: [],
        decision: "apply",
      },
    };
    await fs.writeFile(
      path.join(directory, "plan.json"),
      JSON.stringify(plan, null, 2),
      "utf8",
    );
    const published = await measureSubagent(fixture.layout, state, "evolver", definitions);
    assert.ok(
      qualityOf(published, "evolution_prompt_appends") > 0.25,
      "the plan names one appended statement",
    );
    assert.ok(qualityOf(published, "evolution_depth") > 0.5, "the plan states four of five points");

    const next = path.join(fixture.appData, "configs_rw", "v1");
    await fs.mkdir(next, { recursive: true });
    await fs.writeFile(
      path.join(next, "EVOLUTION.md"),
      "# Evolution v1\n\nSession identifier: `another_session`.\n\nRollback: keep v0.\n",
      "utf8",
    );
    const foreign = await measureSubagent(
      fixture.layout,
      { ...state, configVersion: 1 },
      "evolver",
      definitions,
    );
    assert.ok(
      qualityOf(foreign, "evolution_depth") < 1,
      "a version report of another session cannot state the rollback of this one",
    );
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("an exploration figure now earns the figure aspect", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    const names = ["figure-1.png", "figure-2.png"];
    await writeAssets(fixture.layout.reproductionAssets, fixture.layout.reproductionAssetIndex, names);
    await writeAssets(fixture.layout.innovationAssets, fixture.layout.innovationAssetIndex, names);
    const withoutExploration = await measureSubagent(fixture.layout, state, "coder", definitions);

    await writeAssets(fixture.layout.explorationAssets, fixture.layout.explorationAssetIndex, names);
    const withExploration = await measureSubagent(fixture.layout, state, "coder", definitions);

    assert.equal(qualityOf(withoutExploration, "code_figures"), 1, "two tasks carry named assets");
    assert.equal(
      qualityOf(withExploration, "code_figures"),
      1,
      "the exploration task adds a third pair with the same quality",
    );
    const detail = withExploration.find((entry) => entry.aspect === "code_figures").detail;
    assert.match(detail, /3 of 3 tasks/u);
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});

test("a declared task set decides which tasks the run aspect scores", async () => {
  const fixture = await buildFixture();
  try {
    const definitions = defaultLossDefinitions().levelThree;
    const state = { configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf", sessionId: SESSION_ID };
    await fs.mkdir(fixture.layout.workspace, { recursive: true });
    await fs.writeFile(
      fixture.layout.taskSet,
      JSON.stringify({ schemaVersion: 1, tasks: ["reproduction"], expected: { reproduction: 2 } }, null, 2),
      "utf8",
    );
    const measured = await measureSubagent(fixture.layout, state, "coder", definitions);
    const runs = measured.find((entry) => entry.aspect === "code_runs");
    assert.match(runs.detail, /the task set is declared/u);
    assert.match(runs.detail, /exploration, innovation are not scored/u);
  } finally {
    await fs.rm(fixture.root, { force: true, recursive: true });
  }
});
