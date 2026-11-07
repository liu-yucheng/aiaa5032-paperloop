// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Integration tests for the PaperLoop plugin.
 *
 * The tests use the built files in `lib/`. They replace only the host
 * working-directory service with a temporary directory. All other host
 * services stay absent, so the tests also show which services are optional.
 */

import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { apply, inject, name } from "../lib/index.js";
import { normalizeRsiConfig, latestVersion } from "../lib/config.js";
import { parseJsonWithComments, validateMedia, validatePdf } from "../lib/files.js";
import { resolveAppData, resolveWorkspace } from "../lib/paths.js";
import { PaperLoopService } from "../lib/service.js";
import {
  defaultAppDataRoot,
  ensureAppDataSeed,
  normalizeAppDataRoot,
  defaultSeedDirectory,
} from "../lib/seed.js";
import { countFiles } from "../lib/files.js";
import { DEFAULT_RSI_CONFIG } from "../lib/constants.js";
import { settingsRoutes } from "../lib/settingsBridge.js";
import { runStageSubagent } from "../lib/subagents.js";

const agent = { id: "test-agent" };

async function temporaryDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), "paperloop-test-"));
}

async function writePdf(file) {
  const body = `%PDF-1.4\n${"0 ".repeat(120)}\n%%EOF\n`;
  await fs.writeFile(file, body, "utf8");
}

function fakeContext(base) {
  const registered = [];
  const ctx = {
    tools: {
      register(definition) {
        registered.push(definition);
        return () => {};
      },
      get() {
        return undefined;
      },
      schemas() {
        return [];
      },
    },
    inject() {},
    get() {
      return undefined;
    },
    effect(callback) {
      const dispose = callback();
      return typeof dispose === "function" ? dispose : () => {};
    },
    workingDirectory: {
      async ensure() {
        return base;
      },
    },
    logger: {
      info() {},
      warn() {},
      error() {},
    },
  };
  return { ctx, registered };
}

test("the plugin exports a name, inject list, and five tools", async () => {
  const base = await temporaryDirectory();
  const { ctx, registered } = fakeContext(base);
  assert.equal(name, "dsh-aiaa5032-paperloop");
  assert.ok(inject.includes("tools"));
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const names = registered.map((definition) => definition.name);
  assert.deepEqual(names, [
    "paperloop_setup",
    "paperloop_run",
    "paperloop_status",
    "paperloop_audit",
    "paperloop_config",
  ]);
  for (const definition of registered) {
    assert.equal(definition.parameters.type, "object");
    assert.equal(definition.parameters.additionalProperties, undefined);
    assert.ok(definition.parameters.properties !== undefined);
    assert.ok(
      definition.parameters.required === undefined ||
        Array.isArray(definition.parameters.required),
    );
    const rendered = definition.output.render({}, {});
    assert.equal(rendered[0].type, "text");
  }
  const setup = registered[0];
  assert.ok(setup.parameters.required.includes("paper"));
  assert.ok(setup.parameters.required.includes("repo"));
  const config = registered[4];
  assert.deepEqual(config.parameters.properties.action.enum, [
    "show",
    "validate",
    "list",
    "write",
  ]);
});

test("paperloop_status reports an uninitialized app data", async () => {
  const base = await temporaryDirectory();
  const { ctx, registered } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const status = registered.find((definition) => definition.name === "paperloop_status");
  const value = await status.execute(
    { app_data: "" },
    { agent, signal: new AbortController().signal, callId: "call-1" },
  );
  assert.equal(value.initialized, false);
  assert.equal(value.status, "not_started");
});

test("app data and workspace stay inside the session directory", async () => {
  const base = await temporaryDirectory();
  assert.throws(() => resolveAppData(path.join("..", "escape"), base), /subdirectory|inside/);
  assert.throws(() => resolveAppData(base, base), /subdirectory|inside/);
  const appData = resolveAppData(path.join(base, "app"), base);
  assert.equal(appData, path.join(base, "app"));
  assert.throws(() => resolveWorkspace(appData, appData), /app data path/);
  assert.equal(resolveWorkspace(appData, ""), path.join(appData, "workspace"));
  assert.equal(resolveWorkspace(appData, ".workspace", base), path.join(base, ".workspace"));
  assert.throws(
    () => resolveWorkspace(appData, path.join(base, "..", "escape"), base),
    /subdirectory|inside/,
  );
});

test("the RSI normalization disables evolution without evaluation", () => {
  const result = normalizeRsiConfig({
    self_evaluation_enabled: false,
    self_evolution_enabled: true,
    evaluation: { sessionCount: 200 },
  });
  assert.equal(result.value.self_evaluation_enabled, false);
  assert.equal(result.value.self_evolution_enabled, false);
  assert.equal(result.value.evaluation.sessionCount, 3);
  assert.ok(result.warnings.some((warning) => warning.includes("self_evolution_enabled")));
});

test("a version 0 RSI file keeps its stage time limits", () => {
  const result = normalizeRsiConfig({
    stageTimeoutSeconds: {
      runtime: 900,
      reprod_code: 900,
      reprod_report: 600,
      innov_code: 900,
      innov_report: 600,
      self_eval: 450,
      self_evolve: 450,
    },
  });
  assert.ok(!result.warnings.some((warning) => warning.includes("stageTimeLimit")));
  assert.equal(result.value.stageTimeLimitSeconds.runtime, 900);
  assert.equal(result.value.stageTimeLimitSeconds.self_evolve, 450);
});

test("stage time limits accept float seconds and stay in range", () => {
  const result = normalizeRsiConfig({
    stageTimeLimitSeconds: {
      runtime: 610.5,
      reprod_code: 0,
      self_eval: 999999,
    },
  });
  assert.equal(result.value.stageTimeLimitSeconds.runtime, 610.5);
  assert.equal(result.value.stageTimeLimitSeconds.reprod_code, 600);
  assert.equal(result.value.stageTimeLimitSeconds.self_eval, 21600);
  assert.equal(result.value.stageTimeLimitSeconds.innov_code, 600);
});

test("the settings bridge declares the app data and time limit routes", () => {
  const names = settingsRoutes().map((route) => route.path.split("/").pop());
  assert.deepEqual(names, [
    "describe",
    "save",
    "clear",
    "reset",
    "limits",
    "limits-reset",
  ]);
});

test("configuration comment stripping keeps URLs intact", () => {
  const parsed = parseJsonWithComments(
    '{ "url": "https://example.com/a//b", // comment\n "n": 2 }',
  );
  assert.deepEqual(parsed, { url: "https://example.com/a//b", n: 2 });
});

test("PDF and PNG validation rejects empty or wrong files", async () => {
  const base = await temporaryDirectory();
  const pdf = path.join(base, "paper.pdf");
  await writePdf(pdf);
  assert.equal((await validatePdf(pdf)).valid, true);
  const empty = path.join(base, "empty.pdf");
  await fs.writeFile(empty, "not a pdf", "utf8");
  assert.equal((await validatePdf(empty)).valid, false);
  const png = path.join(base, "tiny.png");
  await fs.writeFile(
    png,
    Buffer.from(
      "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
        "1f15c4890000000d4944415478da63f8ffff3f0005fe02fea735c8b4" +
        "0000000049454e44ae426082",
      "hex",
    ),
  );
  const media = await validateMedia(png, 3840);
  assert.equal(media.valid, true);
  assert.equal(media.width, 1);
});

test("setup writes the configuration and status reads the tree", async () => {
  const base = await temporaryDirectory();
  const { ctx, registered } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const setup = registered.find((definition) => definition.name === "paperloop_setup");
  const created = await setup.execute(
    { paper, repo: "https://example.com/repo.git", language: "en" },
    { agent, signal: new AbortController().signal, callId: "call-2" },
  );
  assert.equal(created.ok, true);
  for (const relative of [
    "input.json",
    "configs_ro/v0/rsi.json",
    "configs_ro/v0/paperloop.json",
    "configs_rw/v0/runtime/config.json",
    "configs_rw/v0/coder/config.json",
    "configs_rw/v0/researcher/config.json",
    "configs_rw/v0/evaluator/config.json",
    "configs_rw/v0/evolver/config.json",
    "README.md",
  ]) {
    const stat = await fs.stat(path.join(created.app_data, relative));
    assert.ok(stat.isFile(), `${relative} exists`);
  }
  for (const relative of [
    "workspace",
    "workspace/original/paper",
    "workspace/original/code/source",
    "workspace/reproduction/code/source",
    "workspace/reproduction/code/output",
    "workspace/reproduction/report/media",
    "workspace/innovation/code/source",
    "workspace/innovation/code/output",
    "workspace/innovation/report/media",
  ]) {
    const stat = await fs.stat(path.join(created.app_data, relative));
    assert.ok(stat.isDirectory(), `${relative} exists`);
  }
  const status = registered.find((definition) => definition.name === "paperloop_status");
  const value = await status.execute(
    { app_data: created.app_data },
    { agent, signal: new AbortController().signal, callId: "call-3" },
  );
  assert.equal(value.initialized, true);
  assert.equal(value.config_version, 0);
  assert.ok(Array.isArray(value.artifacts));
});

test("dry run lists the seven stages without a subagent", async () => {
  const base = await temporaryDirectory();
  const { ctx, registered } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const setup = registered.find((definition) => definition.name === "paperloop_setup");
  const created = await setup.execute(
    { paper, repo: "https://example.com/repo.git" },
    { agent, signal: new AbortController().signal, callId: "call-4" },
  );
  const run = registered.find((definition) => definition.name === "paperloop_run");
  const value = await run.execute(
    { app_data: created.app_data, dry_run: true },
    { agent, signal: new AbortController().signal, callId: "call-5" },
  );
  assert.equal(value.ok, true);
  assert.equal(value.stages.length, 7);
  assert.equal(value.stages[0].stage, "runtime");
  assert.equal(value.stages[6].stage, "self_evolve");
});

test("setup keeps the latest read-only configuration version", async () => {
  const base = await temporaryDirectory();
  const appData = path.join(base, ".paperloop");
  const readOnly = path.join(appData, "configs_ro", "v2");
  await fs.mkdir(readOnly, { recursive: true });
  const marker = '{"schema_version":1,"marker":"latest"}\n';
  await fs.writeFile(path.join(readOnly, "rsi.json"), marker, "utf8");

  const { ctx, registered } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const setup = registered.find((definition) => definition.name === "paperloop_setup");
  const created = await setup.execute(
    { paper, repo: "https://example.com/repo.git", app_data: appData },
    { agent, signal: new AbortController().signal, callId: "call-20" },
  );

  assert.equal(created.ok, true);
  assert.equal(await fs.readFile(path.join(readOnly, "rsi.json"), "utf8"), marker);
  const stat = await fs.stat(path.join(readOnly, "paperloop.json"));
  assert.ok(stat.isFile());
  assert.ok(created.notes.some((note) => note.includes("configs_ro/v2")));
});

test("audit writes a scorecard and returns the metrics", async () => {
  const base = await temporaryDirectory();
  const { ctx, registered } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const setup = registered.find((definition) => definition.name === "paperloop_setup");
  const created = await setup.execute(
    { paper, repo: "https://example.com/repo.git" },
    { agent, signal: new AbortController().signal, callId: "call-6" },
  );
  const audit = registered.find((definition) => definition.name === "paperloop_audit");
  const value = await audit.execute(
    { app_data: created.app_data },
    { agent, signal: new AbortController().signal, callId: "call-7" },
  );
  assert.equal(value.ok, false);
  assert.ok(value.metrics.reportCompileRate === 0);
  const scorecard = await fs.stat(path.join(created.app_data, "evals", "v1", "scores.json"));
  assert.ok(scorecard.isFile());
  assert.ok((await latestVersion(path.join(created.app_data, "evals"))) >= 1);
});

test("the default RSI configuration targets six papers and three sessions", async () => {
  assert.equal(DEFAULT_RSI_CONFIG.evaluation.paperCount, 6);
  assert.equal(DEFAULT_RSI_CONFIG.evaluation.sessionCount, 3);
  assert.equal(DEFAULT_RSI_CONFIG.self_evaluation_enabled, true);
  assert.equal(DEFAULT_RSI_CONFIG.self_evolution_enabled, true);
  assert.deepEqual(DEFAULT_RSI_CONFIG.stageTimeLimitSeconds, {
    runtime: 600,
    reprod_code: 600,
    reprod_report: 600,
    innov_code: 600,
    innov_report: 600,
    self_eval: 300,
    self_evolve: 300,
  });
});

test("a stage subagent that never returns is stopped by the stage deadline", async () => {
  const base = await temporaryDirectory();
  const provider = {
    name: "never-finishes",
    inheritsParentContext: false,
    capabilities: {
      agentOptions: true,
      agentPreset: false,
      outputSchema: false,
      depthLimit: true,
    },
  };
  const ctx = {
    subagents: {
      list: () => [provider.name],
      getProvider: () => provider,
      startActivation: async () => ({
        childId: "blocked-child",
        result: new Promise(() => {}),
        dispose: async () => {},
      }),
    },
  };
  const started = Date.now();
  await assert.rejects(
    () =>
      runStageSubagent({
        ctx,
        parent: agent,
        stage: { id: "innov_report", number: 5, title: "Innovation report" },
        config: {
          llm: { provider: "", model: "", reasoningEffort: "", maxTokens: 0 },
        },
        paperloop: { agentProvider: "" },
        layout: { workspace: base },
        prompt: "Test prompt.",
        timeLimitSeconds: 1,
        signal: new AbortController().signal,
      }),
    (error) => {
      assert.equal(error.code, "STAGE_TIMEOUT");
      return true;
    },
  );
  assert.ok(Date.now() - started < 5_000);
});

test("a cancelled run releases a stage subagent without waiting for its result", async () => {
  const base = await temporaryDirectory();
  const provider = {
    name: "never-finishes",
    inheritsParentContext: false,
    capabilities: {
      agentOptions: true,
      agentPreset: false,
      outputSchema: false,
      depthLimit: true,
    },
  };
  const ctx = {
    subagents: {
      list: () => [provider.name],
      getProvider: () => provider,
      startActivation: async () => ({
        childId: "blocked-child",
        result: new Promise(() => {}),
        dispose: async () => {},
      }),
    },
  };
  const controller = new AbortController();
  const started = Date.now();
  setTimeout(() => controller.abort(new Error("The user cancelled the run.")), 100);
  await assert.rejects(
    () =>
      runStageSubagent({
        ctx,
        parent: agent,
        stage: { id: "self_eval", number: 6, title: "Self-evaluation" },
        config: {
          llm: { provider: "", model: "", reasoningEffort: "", maxTokens: 0 },
        },
        paperloop: { agentProvider: "" },
        layout: { workspace: base },
        prompt: "Test prompt.",
        timeLimitSeconds: 30,
        signal: controller.signal,
      }),
    /cancelled/,
  );
  assert.ok(Date.now() - started < 3_000);
});

test("a stage subagent sums the token usage that the child session reports", async () => {
  const base = await temporaryDirectory();
  const provider = {
    name: "token-user",
    inheritsParentContext: false,
    capabilities: {
      agentOptions: true,
      agentPreset: false,
      outputSchema: false,
      depthLimit: true,
    },
  };
  const events = [
    {
      type: "assistant/message",
      data: {
        turn: 1,
        step: 1,
        message: { role: "assistant", content: [] },
        usage: {
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 5,
          cacheWriteTokens: 1,
          reasoningTokens: 10,
        },
      },
    },
    { type: "tool/result", data: { callId: "call-1" } },
    {
      type: "assistant/message",
      data: {
        turn: 1,
        step: 2,
        message: { role: "assistant", content: [] },
        usage: { inputTokens: 10, outputTokens: 2 },
      },
    },
  ];
  const ctx = {
    subagents: {
      list: () => [provider.name],
      getProvider: () => provider,
      startActivation: async () => ({
        childId: "token-child",
        result: Promise.resolve({
          output: [{ type: "text", text: "OK" }],
          stopReason: "completed",
        }),
        dispose: async () => {},
      }),
    },
    agents: {
      get: (id) => (id === "token-child" ? { session: { events } } : undefined),
    },
  };
  const outcome = await runStageSubagent({
    ctx,
    parent: agent,
    stage: { id: "innov_code", number: 4, title: "Innovation code" },
    config: {
      llm: { provider: "", model: "", reasoningEffort: "", maxTokens: 0 },
    },
    paperloop: { agentProvider: "" },
    layout: { workspace: base },
    prompt: "Test prompt.",
    timeLimitSeconds: 30,
    signal: new AbortController().signal,
  });
  assert.deepEqual(outcome.tokenUsage, {
    inputTokens: 110,
    outputTokens: 22,
    cacheReadTokens: 5,
    cacheWriteTokens: 1,
    reasoningTokens: 10,
    totalTokens: 138,
    calls: 2,
  });
});

test("a stage subagent records no token usage when the host reports none", async () => {
  const base = await temporaryDirectory();
  const provider = {
    name: "token-free",
    inheritsParentContext: false,
    capabilities: {
      agentOptions: true,
      agentPreset: false,
      outputSchema: false,
      depthLimit: true,
    },
  };
  const ctx = {
    subagents: {
      list: () => [provider.name],
      getProvider: () => provider,
      startActivation: async () => ({
        childId: "plain-child",
        result: Promise.resolve({
          output: [{ type: "text", text: "OK" }],
          stopReason: "completed",
        }),
        dispose: async () => {},
      }),
    },
    agents: { get: () => undefined },
  };
  const outcome = await runStageSubagent({
    ctx,
    parent: agent,
    stage: { id: "reprod_code", number: 2, title: "Reproduction code" },
    config: {
      llm: { provider: "", model: "", reasoningEffort: "", maxTokens: 0 },
    },
    paperloop: { agentProvider: "" },
    layout: { workspace: base },
    prompt: "Test prompt.",
    timeLimitSeconds: 30,
    signal: new AbortController().signal,
  });
  assert.equal(outcome.tokenUsage, undefined);
});

test("the packaged seed is copied into an empty app data directory", async () => {
  const base = await temporaryDirectory();
  const appData = path.join(base, "seed-target");
  const seed = defaultSeedDirectory();
  const seedFiles = await countFiles(seed);
  assert.ok(seedFiles >= 13);
  assert.equal(await ensureAppDataSeed(appData, seed), true);
  assert.equal(await countFiles(appData), seedFiles);
  assert.equal(await ensureAppDataSeed(appData, seed), false);
  assert.equal(
    (await fs.stat(path.join(appData, "configs_ro", "v0", "rsi.json"))).isFile(),
    true,
  );
  assert.equal(
    (await fs.stat(path.join(appData, "configs_rw", "v0", "runtime", "prompt.md"))).isFile(),
    true,
  );
});

test("the app data setting expands the home directory and rejects the seed", () => {
  assert.equal(normalizeAppDataRoot(""), defaultAppDataRoot());
  assert.throws(() => normalizeAppDataRoot("~"), /user home/);
  assert.equal(
    normalizeAppDataRoot("~/paperloop-test-root"),
    path.join(os.homedir(), "paperloop-test-root"),
  );
  assert.throws(() => normalizeAppDataRoot(defaultSeedDirectory()), /default_app_data/);
  assert.throws(
    () => normalizeAppDataRoot(path.join(defaultSeedDirectory(), "nested")),
    /default_app_data/,
  );
});

test("the service reports, seeds, clears, and resets the configured app data", async () => {
  const base = await temporaryDirectory();
  const configured = path.join(base, "configured-app-data");
  const { ctx } = fakeContext(base);
  const service = new PaperLoopService(ctx, () => configured);
  const before = await service.settingsInfo();
  assert.equal(before.configuredRoot, configured);
  assert.equal(before.effectiveRoot, configured.replaceAll("\\", "/"));
  assert.equal(before.exists, false);
  await service.seedConfiguredAppData();
  const seeded = await service.settingsInfo();
  assert.equal(seeded.exists, true);
  assert.equal(seeded.initialized, false);
  assert.equal(seeded.timeLimits.length, 7);
  assert.equal(seeded.timeLimits[0].stage, "runtime");
  assert.equal(seeded.timeLimits[0].defaultSeconds, 600);
  assert.equal(seeded.timeLimits[0].effectiveSeconds, 600);
  assert.equal(seeded.timeLimits[5].defaultSeconds, 300);
  await service.clearConfiguredAppData();
  assert.equal((await service.settingsInfo()).exists, false);
  await service.resetConfiguredAppData();
  assert.equal(
    (await fs.stat(path.join(configured, "configs_ro", "v0", "paperloop.json"))).isFile(),
    true,
  );
});

test("the client bundle registers the PaperLoop settings page", async () => {
  const source = await fs.readFile(
    new URL("../client/index.js", import.meta.url),
    "utf8",
  );
  assert.match(source, /dsh-aiaa5032-paperloop#aiaa5032-paperloop/);
  assert.match(source, /\/api\/dsh-aiaa5032-paperloop-settings/);
  assert.match(source, /plugins\.row\.config/);
});

test("explicit app data cannot target the packaged seed", async () => {
  const base = await temporaryDirectory();
  const { ctx, registered } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const setup = registered.find((definition) => definition.name === "paperloop_setup");
  const seed = defaultSeedDirectory();
  for (const target of [seed, path.join(seed, "nested-app-data")]) {
    await assert.rejects(
      setup.execute(
        { app_data: target, paper, repo: "https://example.com/repo.git" },
        { agent, signal: new AbortController().signal, callId: "call-seed" },
      ),
      /must not be the packaged default_app_data/,
    );
    await assert.rejects(fs.stat(path.join(target, "input.json")));
  }
});
