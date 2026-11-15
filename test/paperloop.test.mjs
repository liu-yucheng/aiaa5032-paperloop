// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Integration tests for the PaperLoop plugin.
 *
 * The tests use the built files in `lib/`. They replace only the host
 * working-directory and command services with a temporary directory. All other
 * host services stay absent, so the tests also show which services are
 * optional.
 */

import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  CODER_LANGUAGES,
  CODER_SOURCE_EXTENSIONS,
  DEFAULT_PAPERLOOP_CONFIG,
  DEFAULT_RSI_CONFIG,
  STAGE_BY_ID,
  STAGE_IDS,
  STAGES,
  defaultSubagentConfig,
  isCoderSourcePath,
} from "../lib/constants.js";
import { normalizeRsiConfig } from "../lib/config.js";
import {
  computeTokenCostEfficiency,
  mergeRubric,
  validateSelfEvaluation,
} from "../lib/evaluation.js";
import { apply, inject, name } from "../lib/index.js";
import {
  countFiles,
  parseJsonWithComments,
  validateMedia,
  validatePdf,
  writeJsonFile,
  writeTextFile,
} from "../lib/files.js";
import {
  computeLoss,
  decideTestVerdict,
  decideValidation,
  ensureSeedCheckpoint,
  listCheckpoints,
  meanLoss,
  readLossRecord,
  readSplitLosses,
  rollbackParameters,
  writeLossRecord,
} from "../lib/optimizer.js";
import { buildLayout, resolveAppData } from "../lib/paths.js";
import { renderStagePrompt, renderSubagentConfigMarkdown } from "../lib/prompts.js";
import { PaperLoopService } from "../lib/service.js";
import {
  defaultAppDataRoot,
  defaultSeedDirectory,
  ensureAppDataSeed,
  normalizeAppDataRoot,
} from "../lib/seed.js";
import { settingsRoutes } from "../lib/settingsBridge.js";

const agent = { id: "test-agent" };

async function temporaryDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), "paperloop-test-"));
}

async function exists(file) {
  try {
    await fs.stat(file);
    return true;
  } catch {
    return false;
  }
}

async function writePdf(file) {
  const body = `%PDF-1.4\n${"0 ".repeat(120)}\n%%EOF\n`;
  await fs.writeFile(file, body, "utf8");
}

const EVALUATION_STAGES = [
  { stage: "runtime_setup", agent: "runtime" },
  { stage: "reproduction_code", agent: "coder" },
  { stage: "reproduction_report", agent: "researcher" },
  { stage: "innovation_code", agent: "coder" },
  { stage: "innovation_report", agent: "researcher" },
];

function rubricEntry(stage) {
  return {
    id: `rubric-${stage}`,
    stage,
    criterion: `The ${stage} stage has a recorded artifact.`,
    scores: { supported: 5, contradicted: 1, insufficient: null },
  };
}

async function writeEvaluationFixture(layout) {
  const pairs = [];
  const attempts = [];
  for (const [index, { stage, agent }] of EVALUATION_STAGES.entries()) {
    const tokenTotal = (index + 1) * 1000;
    const stageDefinition = STAGES.find((item) => item.id === stage);
    await writeJsonFile(
      path.join(layout.history, layout.sessionId, `${stageDefinition.historyName}.json`),
      [
        {
          schemaVersion: 2,
          sessionId: layout.sessionId,
          stage,
          subagent: agent,
          attempt: 1,
          tokenUsage: { totalTokens: tokenTotal },
        },
      ],
    );
    const evidence = `evidence/${stage}.txt`;
    await writeTextFile(path.join(layout.workspace, evidence), `${stage} evidence\n`);
    pairs.push({
      agent,
      stage,
      rubricId: `rubric-${stage}`,
      criterion: `The ${stage} stage has a recorded artifact.`,
      verdict: "supported",
      score: 5,
      reason: `The ${stage} artifact is present.`,
      uncertainty: false,
      evidence: [{ file: evidence, line: 1 }],
    });
    attempts.push({ stage, attempt: 1, totalTokens: tokenTotal });
  }
  const evaluation = {
    schemaVersion: 1,
    sessionId: layout.sessionId,
    scope: "The forward pass of this session.",
    pairs,
    weakStages: [],
    unassessedStages: [],
    tokenCostEfficiency: computeTokenCostEfficiency(pairs, attempts),
  };
  const rubric = {
    schemaVersion: 1,
    entries: EVALUATION_STAGES.map(({ stage }) => rubricEntry(stage)),
  };
  const markdown = [
    "# Evaluation record",
    "",
    ...pairs.flatMap((pair) => [
      `## ${pair.stage}`,
      "",
      `Rubric ${pair.rubricId}. Score ${pair.score}/5.`,
      "",
      pair.reason,
      "",
    ]),
  ].join("\n");
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  await writeJsonFile(path.join(layout.evaluationDirectory, "rubrics.json"), rubric);
  await writeTextFile(path.join(layout.evaluationDirectory, "evals.md"), markdown);
  return { evaluation, rubric, pairs, attempts };
}

function fakeContext(base) {
  const tools = [];
  const commands = [];
  const ctx = {
    tools: {
      register(definition) {
        tools.push(definition);
        return () => {};
      },
      get() {
        return undefined;
      },
      schemas() {
        return [];
      },
    },
    commands: {
      register(definition) {
        commands.push(definition);
        return () => {};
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
  return { ctx, tools, commands };
}

test("the plugin exports a name, inject list, and eight tools", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  assert.equal(name, "dsh-aiaa5032-paperloop");
  assert.ok(inject.includes("tools"));
  assert.ok(inject.includes("commands"));
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  assert.deepEqual(
    tools.map((definition) => definition.name),
    [
      "paperloop_forward",
      "paperloop_validate",
      "paperloop_test",
      "paperloop_backward",
      "paperloop_feedback",
      "paperloop_status",
      "paperloop_audit",
      "paperloop_config",
    ],
  );
  for (const definition of tools) {
    assert.equal(definition.parameters.type, "object");
    assert.ok(definition.parameters.properties !== undefined);
    assert.ok(
      definition.parameters.required === undefined ||
        Array.isArray(definition.parameters.required),
    );
    const rendered = definition.output.render({}, {});
    assert.equal(rendered[0].type, "text");
  }
  const forward = tools[0];
  assert.equal(forward.parameters.properties.papers.type, "array");
  const feedback = tools[4];
  assert.equal(feedback.parameters.properties.items.type, "array");
  assert.equal(feedback.parameters.properties.items.items.properties.feedback.type, "string");
  const config = tools[7];
  assert.deepEqual(config.parameters.properties.action.enum, [
    "show",
    "validate",
    "list",
    "write",
  ]);
  assert.equal(config.parameters.properties.subagent.enum[0], "core");
});

test("the plugin registers the main command, five shortcuts, and two utilities", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  assert.deepEqual(
    commands.map((definition) => definition.name),
    [
      "paperloop",
      "paperloop_forward",
      "paperloop_validate",
      "paperloop_test",
      "paperloop_feedback",
      "paperloop_backward",
      "paperloop_help",
      "paperloop_clear_appdata",
    ],
  );
  for (const name of ["paperloop_forward", "paperloop_validate", "paperloop_test"]) {
    const shortcut = commands.find((definition) => definition.name === name);
    const result = await shortcut.handler({
      agent,
      rawInput: "",
      signal: new AbortController().signal,
    });
    assert.equal(result.kind, "success");
    assert.match(result.text, /PDF/);
  }
  const main = commands.find((definition) => definition.name === "paperloop");
  for (const action of ["forward", "validate", "test"]) {
    const result = await main.handler({
      agent,
      rawInput: action,
      signal: new AbortController().signal,
    });
    assert.equal(result.kind, "success");
    assert.match(result.text, /PDF/);
  }
});

test("the help command answers a question and reports the live state", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  const appData = path.join(base, ".paperloop");
  apply(ctx, { appDataRoot: appData });
  const help = commands.find((definition) => definition.name === "paperloop_help");
  const signal = new AbortController().signal;

  const index = await help.handler({ agent, rawInput: "", signal });
  assert.equal(index.kind, "success");
  assert.match(index.text, /PaperLoop help/);
  assert.match(index.text, /Topics/);
  assert.match(index.text, /\/paperloop_forward/);
  assert.match(index.text, /Next:/);

  const topic = await help.handler({ agent, rawInput: "backward", signal });
  assert.equal(topic.kind, "success");
  assert.match(topic.text, /PaperLoop help: /);
  assert.match(topic.text, /\/paperloop_backward/);
  assert.match(topic.text, /Related topics:/);

  const question = await help.handler({
    agent,
    rawInput: "how do I start again with an empty app data",
    signal,
  });
  assert.equal(question.kind, "success");
  assert.match(question.text, /PaperLoop help: Factory reset/);
  assert.match(question.text, /--yes/);

  const unknown = await help.handler({ agent, rawInput: "zzzz", signal });
  assert.equal(unknown.kind, "success");
  assert.match(unknown.text, /No topic matches/);

  const main = commands.find((definition) => definition.name === "paperloop");
  const fromMain = await main.handler({ agent, rawInput: "help scale", signal });
  assert.equal(fromMain.kind, "success");
  assert.match(fromMain.text, /time limits/i);
});

test("the clear command previews the app data and then resets it", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  const appData = path.join(base, ".paperloop");
  apply(ctx, { appDataRoot: appData });
  const service = new PaperLoopService(ctx, () => appData);
  await service.seedConfiguredAppData();
  const sessionDirectory = path.join(appData, "sessions", "session-one");
  await fs.mkdir(sessionDirectory, { recursive: true });
  await fs.writeFile(
    path.join(sessionDirectory, "session.json"),
    JSON.stringify({ sessionId: "session-one", status: "ok", updatedAt: "2026-01-01T00:00:00.000Z" }),
    "utf8",
  );

  const clear = commands.find(
    (definition) => definition.name === "paperloop_clear_appdata",
  );
  const signal = new AbortController().signal;

  const preview = await clear.handler({ agent, rawInput: "", signal });
  assert.equal(preview.kind, "success");
  assert.match(preview.text, /factory reset preview/);
  assert.match(preview.text, /1 sessions/);
  assert.match(preview.text, /No file changed yet/);
  assert.equal(await exists(sessionDirectory), true);

  const rejected = await clear.handler({ agent, rawInput: "--force", signal });
  assert.equal(rejected.kind, "error");
  assert.match(rejected.text, /--yes/);

  const done = await clear.handler({ agent, rawInput: "--yes", signal });
  assert.equal(done.kind, "success");
  assert.match(done.text, /factory reset is complete/);
  assert.equal(await exists(sessionDirectory), false);
  assert.equal(await exists(path.join(appData, "configs_ro", "v0", "rsi.json")), true);
});

test("the loss reduces five stage scores to one scalar", () => {
  const document = {
    pairs: EVALUATION_STAGES.map((entry, index) => ({
      stage: entry.stage,
      score: index === 4 ? 3 : 5,
    })),
  };
  const computation = computeLoss(document);
  assert.equal(computation.scoredStages, 5);
  assert.deepEqual(computation.unsupportedStages, []);
  assert.equal(computation.loss, 0.08);
  const absent = computeLoss({ pairs: [] });
  assert.equal(absent.loss, 1);
  assert.equal(absent.scoredStages, 0);
  assert.equal(meanLoss([0.2, null]), 0.2);
  assert.equal(meanLoss([null]), null);
});

test("a validation decision keeps a better version and rolls back a worse one", async () => {
  assert.equal(decideValidation(0.3, null), "baseline");
  assert.equal(decideValidation(0.3, 0.35), "keep");
  assert.equal(decideValidation(0.5, 0.35), "rollback");
  assert.equal(decideValidation(0.36, 0.35), "keep");
  assert.equal(decideTestVerdict(0.2, 0.3), "improved");
  assert.equal(decideTestVerdict(0.4, 0.3), "regressed");
  assert.equal(decideTestVerdict(0.3001, 0.3), "unchanged");
  assert.equal(decideTestVerdict(0.3, null), "baseline");

  const appData = await temporaryDirectory();
  const seedRevision = path.join(appData, "configs_rw", "v0", "runtime");
  await fs.mkdir(seedRevision, { recursive: true });
  await fs.writeFile(path.join(seedRevision, "config.json"), "{}\n", "utf8");
  await ensureSeedCheckpoint(appData);
  const checkpoints = await listCheckpoints(appData);
  assert.equal(checkpoints.length, 1);
  assert.equal(checkpoints[0].kind, "seed");
  const version = await rollbackParameters(appData, 0, "session-1");
  assert.equal(version, 1);
  assert.equal(
    (await fs.stat(path.join(appData, "configs_rw", "v1", "runtime", "config.json"))).isFile(),
    true,
  );
  const after = await listCheckpoints(appData);
  assert.equal(after.length, 2);
  assert.equal(after[1].kind, "rollback");
  assert.equal(after[1].parent, 0);
});

test("the stage catalog uses the seven new names and a 28 minute budget", () => {
  assert.deepEqual(STAGE_IDS, [
    "runtime_setup",
    "reproduction_code",
    "reproduction_report",
    "innovation_code",
    "innovation_report",
    "self_eval",
    "self_evolve",
  ]);
  assert.deepEqual(
    STAGES.map((stage) => stage.id),
    STAGE_IDS,
  );
  const total = STAGES.reduce((sum, stage) => sum + stage.timeLimitSeconds, 0);
  assert.ok(total <= 30 * 60, `the stage budget is ${total} seconds`);
  assert.equal(STAGES[0].timeLimitSeconds, 300);
});

test("the coder subagent supports the nine languages of the code guide", () => {
  const coder = defaultSubagentConfig("coder");
  const text = [coder.prompt.role, coder.prompt.task, coder.prompt.extra].join("\n");
  assert.equal(CODER_LANGUAGES.length, 9);
  for (const language of CODER_LANGUAGES) {
    assert.ok(text.includes(language), `the coder prompt omits ${language}`);
  }
  assert.ok(coder.skills.includes("documentation-generation"));
});

test("the coder configuration states the library layout and both documentation websites", () => {
  const markdown = renderSubagentConfigMarkdown(defaultSubagentConfig("coder"));
  assert.ok(markdown.includes("source/<package_name>/"));
  assert.ok(markdown.includes("reproduction/code/docs/"));
  assert.ok(markdown.includes("innovation/code/docs/"));
  assert.ok(markdown.includes("docs/index.html"));
  assert.ok(markdown.includes("## Supported languages"));
  assert.ok(markdown.includes("## Reusable library"));
  assert.ok(markdown.includes("## Documentation website"));
});

test("the researcher configuration states no language scope", () => {
  const markdown = renderSubagentConfigMarkdown(defaultSubagentConfig("researcher"));
  assert.ok(!markdown.includes("## Supported languages"));
  assert.ok(!markdown.includes("## Documentation website"));
});

test("the coder source gate accepts each supported extension", () => {
  for (const extension of CODER_SOURCE_EXTENSIONS) {
    assert.equal(isCoderSourcePath(`source/main${extension}`), true, extension);
  }
  assert.equal(isCoderSourcePath("source/main.PY"), true);
  assert.equal(isCoderSourcePath("README.md"), false);
  assert.equal(isCoderSourcePath("notes.txt"), false);
});

test("a reproduction code stage prompt names the library and the documentation website", () => {
  const base = path.join(os.tmpdir(), "paperloop-coder-prompt");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "_x");
  const prompt = renderStagePrompt({
    stage: STAGE_BY_ID.reproduction_code,
    config: defaultSubagentConfig("coder"),
    rsi: DEFAULT_RSI_CONFIG,
    paperloop: DEFAULT_PAPERLOOP_CONFIG,
    layout: { ...layout, reproductionDocs: path.join(base, "docs") },
    sessionId: "_x",
    configVersion: 0,
    nextConfigVersion: 1,
    attempt: 1,
    maxAttempts: 3,
    timeLimitSeconds: 300,
    paper: "paper.pdf",
    split: "train",
    feedback: [],
    repository: "",
    previousStages: [],
    interventions: [],
    extraNotes: [],
  });
  assert.ok(prompt.includes("## Supported languages"));
  assert.ok(prompt.includes("## Reusable library"));
  assert.ok(prompt.includes("## Documentation website"));
  assert.ok(prompt.includes("docs/index.html"));
  assert.ok(prompt.includes("`language`"));
});

test("the default RSI configuration uses the three scale budgets", () => {
  assert.equal(DEFAULT_RSI_CONFIG.minimalScaleSeconds, 30);
  assert.equal(DEFAULT_RSI_CONFIG.reducedScaleSeconds, 300);
  assert.equal(DEFAULT_RSI_CONFIG.fullScaleSeconds, 0);
  assert.equal(DEFAULT_RSI_CONFIG.self_evaluation_enabled, true);
  assert.equal(DEFAULT_RSI_CONFIG.self_evolution_enabled, true);
  assert.equal(DEFAULT_RSI_CONFIG.stageTimeLimitSeconds.runtime_setup, 300);
});

test("the RSI normalization clamps the scale budgets", () => {
  const result = normalizeRsiConfig({
    minimalScaleSeconds: 90,
    reducedScaleSeconds: 900,
    fullScaleSeconds: -1,
  });
  assert.equal(result.value.minimalScaleSeconds, 30);
  assert.equal(result.value.reducedScaleSeconds, 300);
  assert.equal(result.value.fullScaleSeconds, 0);
});

test("the RSI normalization disables evolution without evaluation", () => {
  const result = normalizeRsiConfig({
    self_evaluation_enabled: false,
    self_evolution_enabled: true,
  });
  assert.equal(result.value.self_evaluation_enabled, false);
  assert.equal(result.value.self_evolution_enabled, false);
  assert.ok(result.warnings.some((warning) => warning.includes("self_evolution_enabled")));
});

test("a session layout keeps every batch directory", () => {
  const base = path.join(os.tmpdir(), "paperloop-layout");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "_x");
  assert.equal(layout.evaluationDirectory, path.join(base, "app", "evals", "pending", "_x"));
  assert.equal(layout.evolutionDirectory, path.join(base, "app", "evolutions", "pending", "_x"));
  assert.equal(layout.currentRunFile, path.join(base, "app", "sessions", "_x", "state.json"));
  assert.equal(layout.evalsApplied, path.join(base, "app", "evals", "applied"));
  assert.equal(layout.evolutionsApplied, path.join(base, "app", "evolutions", "applied"));
});

test("app data stays inside the session directory", () => {
  const base = path.join(os.tmpdir(), "paperloop-base");
  assert.throws(() => resolveAppData(path.join("..", "escape"), base), /subdirectory|inside/);
  assert.throws(() => resolveAppData(base, base), /subdirectory|inside/);
  assert.equal(resolveAppData(path.join(base, "app"), base), path.join(base, "app"));
});

test("the settings bridge declares the app data and time limit routes", () => {
  const names = settingsRoutes().map((route) => route.path.split("/").pop());
  assert.deepEqual(names, ["describe", "save", "clear", "reset", "limits", "limits-reset"]);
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

test("a forward pass without paper files asks and changes nothing", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const value = await forward.execute(
    { papers: [] },
    { agent, signal: new AbortController().signal, callId: "call-1" },
  );
  assert.equal(value.asked, true);
  assert.match(value.message, /PDF/);
  assert.deepEqual(value.sessions, []);
  await assert.rejects(fs.stat(path.join(base, ".paperloop")));
});

test("a forward pass creates the paper sub-workspace and records a failure", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const value = await forward.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-2" },
  );
  assert.equal(value.asked, false);
  assert.equal(value.sessions.length, 1);
  const session = value.sessions[0];
  assert.equal(session.status, "failed");
  assert.match(session.session_id, /^\d{8}T\d{6}_paper_0$/);
  assert.equal(
    session.workspace,
    path.join(base, session.session_id).replaceAll("\\", "/"),
  );
  const appData = value.app_data;
  for (const relative of [
    "configs_ro/v0/rsi.json",
    "configs_rw/v0/runtime/config.json",
    "evals/pending",
    "evolutions/pending",
  ]) {
    const stat = await fs.stat(path.join(appData, relative));
    assert.ok(stat.isFile() || stat.isDirectory(), `${relative} exists`);
  }
  assert.equal(
    (await fs.stat(path.join(appData, "sessions", session.session_id, "input.json"))).isFile(),
    true,
  );
  assert.equal(
    (await fs.stat(
      path.join(base, session.session_id, "original", "paper", "paper.pdf"),
    )).isFile(),
    true,
  );
  assert.equal(
    (await fs.stat(path.join(appData, "evals", "pending", session.session_id))).isDirectory(),
    true,
  );
});

test("one forward pass writes one session for each paper", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const first = path.join(base, "alpha.pdf");
  const second = path.join(base, "beta.pdf");
  await writePdf(first);
  await writePdf(second);
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const value = await forward.execute(
    { papers: [first, second] },
    { agent, signal: new AbortController().signal, callId: "call-pair" },
  );
  assert.equal(value.asked, false);
  assert.equal(value.sessions.length, 2);
  const identifiers = value.sessions.map((session) => session.session_id);
  assert.notEqual(identifiers[0], identifiers[1]);
  assert.match(identifiers[0], /^\d{8}T\d{6}_alpha_0$/);
  assert.match(identifiers[1], /^\d{8}T\d{6}_beta_0$/);
  const appData = value.app_data;
  for (const identifier of identifiers) {
    assert.equal(await exists(path.join(appData, "evals", "pending", identifier)), true);
    assert.equal(await exists(path.join(appData, "evolutions", "pending", identifier)), true);
  }
  assert.equal(
    await exists(path.join(base, identifiers[0], "original", "paper", "alpha.pdf")),
    true,
  );
  assert.equal(
    await exists(path.join(base, identifiers[1], "original", "paper", "beta.pdf")),
    true,
  );

  const backward = tools.find((definition) => definition.name === "paperloop_backward");
  for (const identifier of identifiers) {
    await writeJsonFile(path.join(appData, "evolutions", "pending", identifier, "plan.json"), {
      schemaVersion: 2,
      sessionId: identifier,
      baseVersion: 0,
      loss: null,
      proposedChanges: [],
    });
  }
  const applied = await backward.execute(
    { session_ids: identifiers },
    { agent, signal: new AbortController().signal, callId: "call-pair-backward" },
  );
  assert.equal(applied.asked, false);
  assert.equal(applied.sessions.length, 2);
  assert.deepEqual(
    applied.sessions.map((session) => session.session_id).sort(),
    [...identifiers].sort(),
  );
});

test("a repeated pass on one paper counts the rerun count up", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const first = await forward.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-rerun-1" },
  );
  const second = await forward.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-rerun-2" },
  );
  const firstId = first.sessions[0].session_id;
  const secondId = second.sessions[0].session_id;
  assert.match(firstId, /^\d{8}T\d{6}_paper_0$/);
  assert.match(secondId, /^\d{8}T\d{6}_paper_1$/);
  assert.equal(
    await exists(path.join(base, firstId, "original", "paper", "paper.pdf")),
    true,
  );
  assert.equal(
    await exists(path.join(base, secondId, "original", "paper", "paper.pdf")),
    true,
  );
  assert.equal(await exists(path.join(first.app_data, "sessions", secondId)), true);
});

test("one paper pass leaves one sub-workspace in the workspace root", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  const appData = path.join(base, ".paperloop");
  apply(ctx, { appDataRoot: appData });
  // A workspace of an earlier version holds empty placeholder directories.
  for (const legacy of ["original/paper", "reproduction/code", "innovation/report"]) {
    await fs.mkdir(path.join(base, legacy), { recursive: true });
  }
  await fs.mkdir(path.join(appData, "evals", "pending", "_session"), { recursive: true });
  const paper = path.join(base, "attention.pdf");
  await writePdf(paper);
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const value = await forward.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-single" },
  );
  const identifier = value.sessions[0].session_id;
  const workspaceDirectories = (await fs.readdir(base, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => !name.startsWith("."))
    .sort();
  assert.deepEqual(workspaceDirectories, [identifier]);
  assert.equal(await exists(path.join(appData, "evals", "pending", "_session")), false);
  assert.equal(await exists(path.join(appData, "sessions", "_session")), false);
  assert.equal(
    await exists(path.join(base, identifier, "original", "paper", "attention.pdf")),
    true,
  );
});

test("the backward pass selects a pending plan by its session index", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const first = path.join(base, "alpha.pdf");
  const second = path.join(base, "beta.pdf");
  await writePdf(first);
  await writePdf(second);
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const value = await forward.execute(
    { papers: [first, second] },
    { agent, signal: new AbortController().signal, callId: "call-index-forward" },
  );
  const appData = value.app_data;
  const identifiers = value.sessions.map((session) => session.session_id);
  for (const identifier of identifiers) {
    await writeJsonFile(path.join(appData, "evolutions", "pending", identifier, "plan.json"), {
      schemaVersion: 2,
      sessionId: identifier,
      baseVersion: 0,
      loss: null,
      proposedChanges: [],
    });
  }

  const backward = tools.find((definition) => definition.name === "paperloop_backward");
  const missing = await backward.execute(
    { session_ids: ["9"] },
    { agent, signal: new AbortController().signal, callId: "call-index-missing" },
  );
  assert.equal(missing.asked, true);
  assert.match(missing.message, /index 9/);
  assert.deepEqual(
    missing.pending.map((item) => item.index).sort(),
    [1, 2],
  );

  const applied = await backward.execute(
    { session_ids: ["2"] },
    { agent, signal: new AbortController().signal, callId: "call-index-2" },
  );
  assert.equal(applied.asked, false);
  assert.deepEqual(
    applied.sessions.map((session) => session.session_id),
    [identifiers[1]],
  );
  assert.equal(
    await exists(path.join(appData, "evolutions", "pending", identifiers[0], "plan.json")),
    true,
  );
});

test("the feedback pass selects a pending session by its session index", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const first = await forward.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-index-feedback-1" },
  );
  const appData = first.app_data;
  const sessionId = first.sessions[0].session_id;
  const layout = buildLayout(appData, first.sessions[0].workspace, 0, sessionId, "train");
  await writeEvaluationFixture(layout);

  const tool = tools.find((definition) => definition.name === "paperloop_feedback");
  const value = await tool.execute(
    { items: [{ session_id: "1", feedback: "The report omits the loss curve." }] },
    { agent, signal: new AbortController().signal, callId: "call-index-feedback-2" },
  );
  assert.equal(value.asked, false);
  assert.equal(value.sessions[0].session_id, sessionId);
  const records = JSON.parse(
    await fs.readFile(
      path.join(appData, "evals", "pending", sessionId, "feedback.json"),
      "utf8",
    ),
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].text, "The report omits the loss curve.");
});

test("a forward pass rejects a file that is not a PDF", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await fs.writeFile(paper, "not a pdf", "utf8");
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const value = await forward.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-3" },
  );
  assert.equal(value.sessions[0].status, "failed");
  assert.match(value.sessions[0].error, /PDF/);
});

test("a validation pass writes one decision and no gradient", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const validate = tools.find((definition) => definition.name === "paperloop_validate");
  const value = await validate.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-3" },
  );
  const appData = value.app_data;
  const sessionId = value.sessions[0].session_id;
  assert.equal(await exists(path.join(appData, "evals", "validated", sessionId)), true);
  assert.equal(await exists(path.join(appData, "evals", "pending", sessionId)), false);
  assert.equal(await exists(path.join(appData, "evolutions", "pending", sessionId)), false);
  const decisions = JSON.parse(
    await fs.readFile(path.join(appData, "evals", "validated", "decisions.json"), "utf8"),
  );
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].decision, "baseline");
  assert.equal(decisions[0].runLoss, null);
  assert.deepEqual(decisions[0].sessionIds, [sessionId]);
});

test("a test pass writes one report and changes no parameter", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const check = tools.find((definition) => definition.name === "paperloop_test");
  const value = await check.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-4" },
  );
  const appData = value.app_data;
  assert.equal(
    await exists(path.join(appData, "evals", "tested", value.sessions[0].session_id)),
    true,
  );
  assert.equal(await exists(path.join(appData, "configs_rw", "v1")), false);
  const reports = JSON.parse(
    await fs.readFile(path.join(appData, "evals", "tested", "reports.json"), "utf8"),
  );
  assert.equal(reports.length, 1);
  assert.equal(reports[0].verdict, "baseline");
});

test("a feedback pass records the text and changes no parameter", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools, commands } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const first = await forward.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-feedback-1" },
  );
  const appData = first.app_data;
  const sessionId = first.sessions[0].session_id;
  const evaluationDirectory = path.join(appData, "evals", "pending", sessionId);
  assert.equal(await exists(path.join(evaluationDirectory, "evals.json")), false);

  // The failed pass never reached the evaluator, so the test writes the record.
  const layout = buildLayout(appData, first.sessions[0].workspace, 0, sessionId, "train");
  await writeEvaluationFixture(layout);

  const tool = tools.find((definition) => definition.name === "paperloop_feedback");
  const value = await tool.execute(
    {
      items: [
        { session_id: sessionId, feedback: "The runtime stage ignored the paper code link." },
      ],
    },
    { agent, signal: new AbortController().signal, callId: "call-feedback-2" },
  );
  assert.equal(value.asked, false);
  const records = JSON.parse(
    await fs.readFile(path.join(evaluationDirectory, "feedback.json"), "utf8"),
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].id, "fb001");
  assert.equal(records[0].sessionId, sessionId);
  assert.equal(records[0].text, "The runtime stage ignored the paper code link.");
  assert.equal(await exists(path.join(appData, "configs_rw", "v1")), false);

  const shortcut = commands.find((definition) => definition.name === "paperloop_feedback");
  const malformed = await shortcut.handler({
    agent,
    rawInput: "--feedback=No session.",
    signal: new AbortController().signal,
  });
  assert.equal(malformed.kind, "error");
  assert.match(malformed.text, /--session/);
});

test("the loss history keeps each split apart", async () => {
  const appData = await temporaryDirectory();
  const layout = buildLayout(appData, await temporaryDirectory());
  await fs.mkdir(layout.evaluationDirectory, { recursive: true });
  const validated = buildLayout(appData, layout.workspace, 0, "other", "validation");
  await fs.mkdir(validated.evaluationDirectory, { recursive: true });
  const record = {
    schemaVersion: 2,
    sessionId: layout.sessionId,
    split: "train",
    configVersion: 0,
    loss: 0.4,
    scoredStages: 5,
    unsupportedStages: [],
    at: "2026-01-02T00:00:00.000Z",
  };
  await writeLossRecord(layout.evaluationDirectory, record);
  await writeLossRecord(validated.evaluationDirectory, { ...record, split: "validation" });
  const train = await readSplitLosses(appData, "train");
  const validation = await readSplitLosses(appData, "validation");
  const tested = await readSplitLosses(appData, "test");
  assert.equal(train.length, 1);
  assert.equal(validation.length, 1);
  assert.equal(tested.length, 0);
  assert.equal(train[0].loss, 0.4);
  assert.equal((await readLossRecord(layout.evaluationDirectory)).split, "train");
});

test("a backward pass without pending plans asks and changes nothing", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const backward = tools.find((definition) => definition.name === "paperloop_backward");
  const value = await backward.execute(
    { session_ids: [] },
    { agent, signal: new AbortController().signal, callId: "call-4" },
  );
  assert.equal(value.asked, false);
  assert.deepEqual(value.pending, []);
  assert.deepEqual(value.sessions, []);
  assert.match(value.message, /No pending/);
});

test("the status reports an absent app data", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const status = tools.find((definition) => definition.name === "paperloop_status");
  const value = await status.execute(
    { app_data: "" },
    { agent, signal: new AbortController().signal, callId: "call-5" },
  );
  assert.deepEqual(value.pending, []);
  assert.match(value.message, /No PaperLoop session/);
});

test("the service seeds, describes, clears, and resets the app data", async () => {
  const base = await temporaryDirectory();
  const configured = path.join(base, "configured-app-data");
  const { ctx } = fakeContext(base);
  const service = new PaperLoopService(ctx, () => configured);
  const before = await service.settingsInfo();
  assert.equal(before.configuredRoot, configured);
  assert.equal(before.exists, false);
  await service.seedConfiguredAppData();
  const seeded = await service.settingsInfo();
  assert.equal(seeded.exists, true);
  assert.equal(seeded.initialized, false);
  assert.equal(seeded.timeLimits.length, 7);
  assert.equal(seeded.timeLimits[0].stage, "runtime_setup");
  assert.equal(seeded.timeLimits[0].defaultSeconds, 300);
  assert.equal(seeded.timeLimits[0].effectiveSeconds, 300);
  await service.clearConfiguredAppData();
  assert.equal((await service.settingsInfo()).exists, false);
  await service.resetConfiguredAppData();
  assert.equal(
    (await fs.stat(path.join(configured, "configs_ro", "v0", "paperloop.json"))).isFile(),
    true,
  );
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
});

test("the app data setting expands the home directory and rejects the seed", () => {
  assert.equal(normalizeAppDataRoot(""), defaultAppDataRoot());
  assert.throws(() => normalizeAppDataRoot("~"), /user home/);
  assert.equal(
    normalizeAppDataRoot("~/paperloop-test-root"),
    path.join(os.homedir(), "paperloop-test-root"),
  );
  assert.throws(() => normalizeAppDataRoot(defaultSeedDirectory()), /default_app_data/);
});

test("the client bundle registers the PaperLoop settings page", async () => {
  const source = await fs.readFile(new URL("../client/index.js", import.meta.url), "utf8");
  assert.match(source, /dsh-aiaa5032-paperloop#aiaa5032-paperloop/);
  assert.match(source, /\/api\/dsh-aiaa5032-paperloop-settings/);
  assert.match(source, /plugins\.row\.config/);
  assert.match(source, /timeLimits/);
});

test("the token cost efficiency follows the recorded attempts", () => {
  const pairs = [
    { score: 5 },
    { score: 3 },
    { score: 1 },
    { score: null },
    { score: 5 },
  ];
  const partial = computeTokenCostEfficiency(pairs, [
    { stage: "runtime_setup", attempt: 1, totalTokens: 1000 },
    { stage: "reproduction_code", attempt: 1 },
    { stage: "reproduction_report", attempt: 1, totalTokens: 3000 },
    { stage: "innovation_code", attempt: 1 },
    { stage: "innovation_report", attempt: 1 },
  ]);
  assert.equal(partial.status, "partial");
  assert.equal(partial.value, null);
  assert.equal(partial.tokenTotal, null);
  assert.equal(partial.observedTokenTotal, 4000);
  assert.equal(partial.attemptsWithTokenUsage, 2);
  assert.equal(partial.totalAttempts, 5);
  assert.equal(partial.completedPairCount, 3);

  const available = computeTokenCostEfficiency(pairs, [
    { stage: "runtime_setup", attempt: 1, totalTokens: 1000 },
    { stage: "reproduction_code", attempt: 1, totalTokens: 1000 },
    { stage: "reproduction_report", attempt: 1, totalTokens: 1000 },
    { stage: "innovation_code", attempt: 1, totalTokens: 1000 },
    { stage: "innovation_report", attempt: 1, totalTokens: 1000 },
  ]);
  assert.equal(available.status, "available");
  assert.equal(available.value, 600);
  assert.equal(available.tokenTotal, 5000);

  const unavailable = computeTokenCostEfficiency(pairs, []);
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.value, null);
  assert.equal(unavailable.observedTokenTotal, null);

  const zero = computeTokenCostEfficiency(pairs, [
    { stage: "runtime_setup", attempt: 1, totalTokens: 0 },
  ]);
  assert.equal(zero.status, "zero_denominator");
  assert.equal(zero.value, null);
  assert.equal(zero.tokenTotal, 0);
});

test("a new rubric cannot change or remove an earlier entry", () => {
  const earlier = rubricEntry("runtime_setup");
  const previous = { schemaVersion: 1, entries: [earlier] };
  const changed = {
    schemaVersion: 1,
    entries: [{ ...earlier, criterion: "A different criterion." }],
  };
  assert.equal(mergeRubric(previous, changed).problems.length, 1);
  const appended = {
    schemaVersion: 1,
    entries: [earlier, rubricEntry("reproduction_code")],
  };
  assert.deepEqual(mergeRubric(previous, appended).problems, []);
});

test("a complete self-evaluation record passes the evidence check", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  await writeEvaluationFixture(layout);
  assert.deepEqual(await validateSelfEvaluation(layout), []);
});

test("the self-evaluation check rejects a score without rubric support", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  evaluation.pairs[0].score = 3;
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("must have 5")));
});

test("the self-evaluation check rejects a missing evidence file", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  await writeEvaluationFixture(layout);
  await fs.rm(path.join(layout.workspace, "evidence", "runtime_setup.txt"));
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("missing file")));
});

test("the self-evaluation check rejects a changed token count", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  evaluation.tokenCostEfficiency.value = 1;
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("token cost value")));
});

test("the self-evaluation check keeps every applied rubric entry", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  const { rubric } = await writeEvaluationFixture(layout);
  const extra = {
    id: "rubric-runtime-extra",
    stage: "runtime_setup",
    criterion: "A second runtime criterion.",
    scores: { supported: 5, contradicted: 1, insufficient: null },
  };
  await writeJsonFile(
    path.join(layout.evalsApplied, "session-old", "rubrics.json"),
    { schemaVersion: 1, entries: [...rubric.entries, extra] },
  );
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("does not keep")));
});

test("the self-evaluation check requires JSON and Markdown parity", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  await writeEvaluationFixture(layout);
  const file = path.join(layout.evaluationDirectory, "evals.md");
  const markdown = await fs.readFile(file, "utf8");
  await writeTextFile(file, markdown.replaceAll("5/5", "5 / 5"));
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("does not show the score")));
});
