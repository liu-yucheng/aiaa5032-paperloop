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
import { readFile } from "node:fs/promises";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { validateJsonSchemaValue } from "@deepseek-ai/dsh-tools";

import {
  BACKWARD_PASS_SECONDS,
  CORE_PROMPT,
  CODER_LANGUAGES,
  CODER_SOURCE_EXTENSIONS,
  DEFAULT_PAPERLOOP_CONFIG,
  FORWARD_PASS_SECONDS,
  DEFAULT_RSI_CONFIG,
  PLACEHOLDER_FILE_NAME,
  STAGE_BY_ID,
  STAGE_IDS,
  STAGES,
  TEMPORARY_FILE_RULES,
  WRITE_BOUNDARY_RULES,
  defaultSubagentConfig,
  isCoderSourcePath,
} from "../lib/constants.js";
import {
  extractLanguageSpecification,
  extractTopicsArgument,
  splitArguments,
  splitCommandArguments,
  stripReferenceMarker,
} from "../lib/arguments.js";
import {
  normalizeRsiConfig,
  normalizeSubagentConfig,
  roundSeconds,
  validatePaperLoopConfig,
} from "../lib/config.js";
import {
  HELP_COMMANDS,
  HELP_TOPIC_IDS,
  helpCacheFile,
  helpCacheKey,
  normalizeHelpTopics,
} from "../lib/help.js";
import {
  EVALUATION_SCHEMA_VERSION,
  QUALITY_ASPECT_IDS,
  validateEvaluationDocument,
  validateSelfEvaluation,
} from "../lib/evaluation.js";
import { STAGE_REQUIREMENTS, stageRequirements } from "../lib/requirements.js";
import { renderAuditMarkdown } from "../lib/audit.js";
import { htmlToVisibleText, reportDistinguishesDirections } from "../lib/reportText.js";
import {
  DEFAULT_EVALUATOR_WEIGHTS,
  DEFAULT_MAX_WEIGHT_STEP,
  MAX_WEAKEST_WEIGHT,
  formatWeights,
  normalizeEvaluatorWeights,
  scoreTaskAspects,
  validateEvaluatorWeights,
  weightStepProblems,
} from "../lib/weights.js";
import {
  exceededSoftLimit,
  resolveStageReference,
  readSpeedProfileInput,
} from "../lib/timeLimits.js";
import {
  chargedSeconds,
  resolveSpeedProfile,
  resolveTimeLimitPolicy,
  scaleTimeLimit,
  timeLimitFactor,
} from "../lib/speedProfile.js";
import {
  buildLearningRecord,
  capabilityVector,
  formatLearningLines,
  noiseFloor,
  paperKey,
  referenceReadings,
  shrinkDelta,
  stabilityVerdict,
  standardErrors,
} from "../lib/learning.js";
import {
  activationScriptText,
  prepareSharedRuntime,
  readRuntimeRecord,
  runtimeManifestText,
  runtimeRequiredFiles,
} from "../lib/runtime.js";
import {
  cleanupSessionTemporaryPaths,
  externalEnvironmentProblems,
  isInsideWriteRoots,
  prepareSessionEnvironment,
  removeSessionEnvironment,
  renderSessionEnvironmentCommands,
  sessionEnvironmentVariables,
} from "../lib/environment.js";
import {
  deleteLeftovers,
  hygieneRoots,
  isTemporaryDirectoryName,
  isTemporaryFileName,
  protectedHygienePaths,
  temporaryLeftovers,
  workspaceHygieneProblems,
  workspaceLeftovers,
} from "../lib/hygiene.js";
import { apply, inject, name } from "../lib/index.js";
import {
  countFiles,
  parseJsonWithComments,
  validateAsset,
  validateHtmlPage,
  validatePdf,
  writeJsonFile,
  writeTextFile,
} from "../lib/files.js";
import {
  computeLoss,
  decideTestVerdict,
  decideValidationByStreak,
  ensureSeedCheckpoint,
  listCheckpoints,
  meanLoss,
  readLossRecord,
  readSplitLosses,
  rollbackParameters,
  taskScore,
  worseValidationStreak,
  writeLossRecord,
} from "../lib/optimizer.js";
import {
  buildLayout,
  resolveAppData,
  runtimeActivationScript,
  safePathSegment,
} from "../lib/paths.js";
import { UI_REFRESH_SECONDS, readUiState } from "../lib/uiState.js";
import {
  appendAppliedPlan,
  appendPendingEffects,
  learningEvidence,
  readAppliedPlans,
  readEffects,
  resolvePendingEffects,
} from "../lib/effects.js";

import { renderStagePrompt, renderSubagentConfigMarkdown } from "../lib/prompts.js";
import { PaperLoopService } from "../lib/service.js";
import {
  classifyStop,
  emptyStageRecord,
  isExplorationStage,
  isNetworkFailure,
  manifestProblems,
  readExplorationDecision,
  readRunState,
  reproductionChanges,
  reproductionFingerprint,
  saveRunState,
} from "../lib/runner.js";
import {
  defaultAppDataRoot,
  defaultSeedDirectory,
  ensureAppDataSeed,
  normalizeAppDataRoot,
} from "../lib/seed.js";
import {
  countConfigurationAdjustments,
  measurePromptMaturity,
} from "../lib/lossMaturity.js";
import { settingsRoutes } from "../lib/settingsBridge.js";
import {
  inspectAppDataEntries,
  stripArchiveWrapper,
  timestampText,
} from "../lib/appDataArchive.js";
import { readZipArchive, writeZipArchive } from "../lib/archive.js";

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

/** Write one canonical rubric that matches the shipped schema. */
async function writeRubric(file) {
  const criterion = (identifier, origin, category) => ({
    id: identifier,
    text: `The criterion ${identifier} holds.`,
    origin,
    benchmark_category: category,
    benchmark_finegrained_category: null,
    weight: null,
  });
  const body = {
    schemaVersion: 1,
    paperId: "2021_Example-Etal_Model",
    paper: { title: "One example paper", fileName: "paper.pdf" },
    rubric: {
      kind: "canonical",
      tasks: [
        {
          task: 1,
          stage: "runtime_setup",
          title: "Runtime setup",
          product: "The environment record.",
          evidence: ["original/code/minimal_run.json"],
          criteria: [
            criterion("derived-runtime-1", "derived", null),
            criterion("benchmark-result-1", "benchmark", "Result Analysis"),
          ],
        },
      ],
    },
  };
  await fs.writeFile(file, JSON.stringify(body), "utf8");
}

async function writePdf(file) {
  const body = `%PDF-1.4\n${"0 ".repeat(120)}\n%%EOF\n`;
  await fs.writeFile(file, body, "utf8");
}

/**
 * Build one small GIF animation.
 *
 * @param frameCount the number of frames.
 * @param delayHundredths the delay of one frame in hundredths of a second.
 * @returns the bytes of the animation.
 */
function tinyGif(frameCount, delayHundredths) {
  const bytes = Array.from(Buffer.from("GIF89a", "latin1"));
  bytes.push(0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00);
  bytes.push(0x00, 0x00, 0x00, 0xff, 0xff, 0xff);
  for (let index = 0; index < frameCount; index += 1) {
    bytes.push(0x21, 0xf9, 0x04, 0x00);
    bytes.push(delayHundredths & 0xff, (delayHundredths >> 8) & 0xff);
    bytes.push(0x00, 0x00);
    bytes.push(0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00);
    bytes.push(0x02, 0x02, 0x44, 0x01, 0x00);
  }
  bytes.push(0x3b);
  return Buffer.from(bytes);
}

const EVALUATION_TASKS = [
  { task: 1, stage: "runtime_setup" },
  { task: 2, stage: "reproduction_code" },
  { task: 3, stage: "reproduction_report" },
  { task: 4, stage: "innovation_code" },
  { task: 5, stage: "innovation_report" },
];

async function writeEvaluationFixture(layout) {
  const tasks = [];
  for (const [index, entry] of EVALUATION_TASKS.entries()) {
    const evidence = `evidence/task-${entry.task}.txt`;
    await writeTextFile(path.join(layout.workspace, evidence), `task ${entry.task}\n`);
    const qualityScore = index === 4 ? 3 : 5;
    tasks.push({
      task: entry.task,
      stage: entry.stage,
      product: `The product of task ${entry.task}.`,
      qualityScore,
      quality: {
        completion: qualityScore,
        correctness: qualityScore,
        depth: qualityScore,
        presentation: qualityScore,
        reproducibility: qualityScore,
      },
      criticalEvaluation: `The product of task ${entry.task} meets the requirement.`,
      humanHours: 2 + index,
      humanHoursReason: "The estimate covers the work of one engineer.",
      evidence: [{ file: evidence, line: 1 }],
    });
  }
  const total = tasks.reduce((sum, task) => sum + task.humanHours, 0);
  const evaluation = {
    schemaVersion: 3,
    sessionId: layout.sessionId,
    scope: "The forward pass of this session.",
    tasks,
    totals: {
      humanHours: total,
      humanHoursMethod: "The sum of the five task estimates.",
    },
    metrics: {
      taskCompletionRate: 1,
      humanInterventionBurden: 0,
      delegationCompletionCostMinutes: 12,
    },
  };
  const markdown = [
    "# Evaluation record",
    "",
    ...tasks.flatMap((task) => [
      `## Task ${task.task}`,
      "",
      `Score ${task.qualityScore}/5. Human hours ${task.humanHours}.`,
      `Aspects: completion ${task.quality.completion}, correctness ` +
        `${task.quality.correctness}, depth ${task.quality.depth}, presentation ` +
        `${task.quality.presentation}, reproducibility ${task.quality.reproducibility}.`,
      "",
      task.criticalEvaluation,
      "",
    ]),
    `Total human hours ${total}.`,
    "",
  ].join("\n");
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  await writeTextFile(path.join(layout.evaluationDirectory, "evals.md"), markdown);
  return { evaluation, tasks };
}

function fakeContext(base, services = {}) {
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
    get(name) {
      return services[name];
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

test("the split tools return session records that satisfy the host output schema", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  for (const toolName of ["paperloop_forward", "paperloop_validate", "paperloop_test"]) {
    const tool = tools.find((definition) => definition.name === toolName);
    const value = await tool.execute(
      { papers: [paper] },
      { agent, signal: new AbortController().signal, callId: toolName },
    );
    assert.equal(value.sessions.length, 1);
    assert.ok(value.sessions[0].stages.length > 0);
    assert.deepEqual(validateJsonSchemaValue(tool.output.schema, value), []);
    assert.deepEqual(
      validateJsonSchemaValue(tool.output.schema, {
        ...value,
        loss: 0.25,
        sessions: [{ ...value.sessions[0], loss: 0.25 }],
      }),
      [],
    );
  }
});

test("the split session schema rejects undeclared fields and a nonnumeric loss", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const tool = tools.find((definition) => definition.name === "paperloop_forward");
  const unknownSession = validateJsonSchemaValue(tool.output.schema, {
    sessions: [{ unexpected: true }],
  });
  assert.ok(unknownSession.some((problem) => problem.includes("value.sessions[0].unexpected")));
  const unknownStage = validateJsonSchemaValue(tool.output.schema, {
    sessions: [{ stages: [{ unexpected: true }] }],
  });
  assert.ok(
    unknownStage.some((problem) => problem.includes("value.sessions[0].stages[0].unexpected")),
  );
  const invalidLoss = validateJsonSchemaValue(tool.output.schema, {
    sessions: [{ loss: "0.25" }],
  });
  assert.ok(invalidLoss.some((problem) => problem.includes("value.sessions[0].loss")));
});

test("the forward tool copies the rubric that the caller referenced", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  const rubric = path.join(base, "2021_Example-Etal_Model.json");
  await writePdf(paper);
  await writeRubric(rubric);
  const tool = tools.find((definition) => definition.name === "paperloop_forward");
  const value = await tool.execute(
    { papers: [paper], rubrics: [rubric] },
    { agent, signal: new AbortController().signal, callId: "paperloop_forward" },
  );
  assert.deepEqual(validateJsonSchemaValue(tool.output.schema, value), []);
  const session = value.sessions[0];
  assert.equal(session.rubrics, "original/rubrics/2021_Example-Etal_Model.json");
  const workspace = path.resolve(base, session.workspace);
  const copy = path.join(workspace, "original", "rubrics", "2021_Example-Etal_Model.json");
  assert.equal(await exists(copy), true);
  assert.equal(
    await exists(path.join(workspace, session.rubrics)),
    true,
    "the recorded rubric path does not resolve from the paper workspace",
  );
  const input = path.join(
    base, ".paperloop", "sessions", session.session_id, "input.json");
  const stored = JSON.parse(await readFile(input, "utf8"));
  assert.equal(stored.rubrics, "original/rubrics/2021_Example-Etal_Model.json");
});

test("the forward tool keeps a paper without a rubric", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const tool = tools.find((definition) => definition.name === "paperloop_forward");
  const value = await tool.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "paperloop_forward" },
  );
  assert.equal(value.sessions[0].rubrics, "");
  const workspace = path.resolve(base, value.sessions[0].workspace);
  assert.equal(await exists(path.join(workspace, "original", "rubrics")), false);
});


test("a resumed training pass reads the rubric that the first attempt recorded", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  const rubric = path.join(base, "2022_Example-Etal_Rubric.json");
  await writePdf(paper);
  await writeRubric(rubric);
  const forward = tools.find((definition) => definition.name === "paperloop_forward");
  const first = await forward.execute(
    { papers: [paper], rubrics: [rubric] },
    { agent, signal: new AbortController().signal, callId: "rubric-resume-1" },
  );
  const appData = first.app_data;
  const session = first.sessions[0];
  const layout = buildLayout(appData, session.workspace, 0, session.session_id, "train");
  await writeEvaluationFixture(layout);

  const resume = tools.find((definition) => definition.name === "paperloop_resume");
  const value = await resume.execute(
    { session_id: session.session_id },
    { agent, signal: new AbortController().signal, callId: "rubric-resume-2" },
  );
  assert.equal(value.sessions[0].rubrics, "original/rubrics/2022_Example-Etal_Rubric.json");
  const workspace = path.resolve(base, value.sessions[0].workspace);
  assert.equal(
    await exists(path.join(workspace, value.sessions[0].rubrics)),
    true,
    "the resumed pass lost the rubric copy of the first attempt",
  );
});

test("a run record with a non-zero exit code fails the code-stage gate", () => {
  const expectation = { runs: 2, direction: false, minimalSeconds: 60 };
  const problem = (exitCode) =>
    manifestProblems(
      {
        runs: [
          { scale: "minimal", seconds: 5, exitCode },
          { scale: "minimal", seconds: 6, exitCode: 0 },
        ],
        deviceSupport: ["cpu", "cpu+gpu"],
        uv: { used: true },
      },
      expectation,
    );
  assert.deepEqual(problem(0), []);
  assert.deepEqual(problem(1), ["run 1 of run_manifest.json with exitCode 0"]);
  assert.deepEqual(
    problem(undefined),
    ["run 1 of run_manifest.json with exitCode 0"],
    "a missing exit code must not pass the gate",
  );
});

test("the prompt and configuration measures read the JSONC that the plugin writes", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(path.join(base, "app"), path.join(base, "ws"), 0, "session-1");
  const commented = [
    "{",
    "  // the seed statement list",
    "  \"schemaVersion\": 1,",
    "  \"statements\": [",
    "    { \"text\": \"the seed rule\", \"addedAtVersion\": 0 },",
    "    { \"text\": \"a grown rule\", \"addedAtVersion\": 1 }",
    "  ]",
    "}",
  ].join("\n");
  const change = [
    "{",
    "  /* the accepted update of one shot */",
    "  \"temperature\": 0.25",
    "}",
  ].join("\n");
  for (const version of [0, 1]) {
    for (const name of ["runtime", "coder", "researcher", "evaluator", "evolver"]) {
      const directory = path.join(layout.configsReadWrite, `v${version}`, name);
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(path.join(directory, "prompts.json"), commented, "utf8");
      await fs.writeFile(path.join(directory, "config.json"), change, "utf8");
    }
  }
  const grown = [
    "{",
    "  // the accepted update of one shot",
    "  \"temperature\": 0.25",
    "}",
  ].join("\n");
  await fs.writeFile(
    path.join(layout.configsReadWrite, "v1", "coder", "config.json"),
    grown.replace("0.25", "0.5"),
    "utf8",
  );

  const prompt = await measurePromptMaturity(layout, 1, "coder");
  assert.equal(prompt.measured, true);
  assert.equal(prompt.quality > 0, true, "a commented prompts.json read as no growth");
  const adjustments = await countConfigurationAdjustments(layout, 1);
  assert.equal(adjustments > 0, true, "a commented config.json read as no adjustment");
});

test("the plugin exports a name, inject list, and thirteen tools", async () => {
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
      "paperloop_resume",
      "paperloop_feedback",
      "paperloop_status",
      "paperloop_audit",
      "paperloop_config",
      "paperloop_help",
      "paperloop_clear_appdata",
      "paperloop_import_appdata",
      "paperloop_export_appdata",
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
  const resume = tools[4];
  assert.equal(resume.parameters.properties.stage.type, "string");
  const feedback = tools[5];
  assert.equal(feedback.parameters.properties.items.type, "array");
  assert.equal(feedback.parameters.properties.items.items.properties.feedback.type, "string");
  const config = tools[8];
  assert.deepEqual(config.parameters.properties.action.enum, [
    "show",
    "validate",
    "list",
    "write",
  ]);
  assert.equal(config.parameters.properties.subagent.enum[0], "core");
});

test("the plugin registers the main command, six shortcuts, and five utilities", async () => {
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
      "paperloop_train",
      "paperloop_feedback",
      "paperloop_backward",
      "paperloop_resume",
      "paperloop_help",
      "paperloop_clear_appdata",
      "paperloop_import_appdata",
      "paperloop_export_appdata",
    ],
  );
  for (const definition of commands) {
    if (definition.input === undefined) {
      continue;
    }
    assert.equal(typeof definition.input.hint, "string", definition.name);
    assert.ok(definition.input.hint.trim().length > 0, definition.name);
  }
  const exportCommand = commands.find(
    (definition) => definition.name === "paperloop_export_appdata",
  );
  assert.equal(exportCommand.input, undefined);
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

test("the help topics accept one comma list and one cache key", () => {
  assert.ok(HELP_TOPIC_IDS.includes("layout"));
  assert.ok(HELP_COMMANDS.length >= 7);
  assert.deepEqual(normalizeHelpTopics("forward, scale layout"), {
    topics: ["forward", "scale", "layout"],
    unknown: [],
  });
  assert.deepEqual(normalizeHelpTopics("forward,zzzz"), {
    topics: ["forward"],
    unknown: ["zzzz"],
  });
  assert.equal(helpCacheKey(["scale", "forward"]), helpCacheKey(["forward", "scale"]));
  const file = helpCacheFile("C:/app", ["scale", "forward"]);
  assert.equal(path.basename(file), "forward-scale.md");
  assert.equal(path.basename(path.dirname(file)), "help");

  const tokens = splitCommandArguments("--topics forward,scale --topics=layout");
  assert.deepEqual(extractTopicsArgument(tokens), { topics: "layout", words: [] });
  assert.deepEqual(extractTopicsArgument(splitCommandArguments("--topics scale")), {
    topics: "scale",
    words: [],
  });
  assert.deepEqual(extractTopicsArgument(splitCommandArguments("scale")), { words: ["scale"] });
});

test("the help command prints the command list and the live state", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  const appData = path.join(base, ".paperloop");
  apply(ctx, { appDataRoot: appData });
  const help = commands.find((definition) => definition.name === "paperloop_help");
  const signal = new AbortController().signal;

  const index = await help.handler({ agent, rawInput: "", signal });
  assert.equal(index.kind, "success");
  assert.match(index.text, /^PaperLoop help/);
  assert.match(index.text, /Commands/);
  for (const name of [
    "/paperloop_forward",
    "/paperloop_backward",
    "/paperloop_validate",
    "/paperloop_test",
    "/paperloop_feedback",
    "/paperloop_resume",
    "/paperloop_help",
    "/paperloop_clear_appdata",
    "/paperloop_import_appdata",
    "/paperloop_export_appdata",
  ]) {
    assert.ok(index.text.includes(name), `the page omits ${name}`);
  }
  assert.match(index.text, /--topics/);
  assert.match(index.text, /Topics: forward, backward/);
  assert.match(index.text, /Forward reference wall clock: 1560 seconds/u);
  assert.match(index.text, /Next:/);

  // The detailed page needs a subagent, so the test context prints the static summary.
  const detailed = await help.handler({
    agent,
    rawInput: "--topics backward,scale",
    signal,
  });
  assert.equal(detailed.kind, "success");
  assert.match(detailed.text, /static summary/);
  assert.match(detailed.text, /## backward/);
  assert.match(detailed.text, /## scale/);
  assert.match(detailed.text, /unavailable/);

  const unknown = await help.handler({ agent, rawInput: "--topics zzzz", signal });
  assert.equal(unknown.kind, "error");
  assert.match(unknown.text, /No accepted topic/);

  // A bare word points at the flag that prints detail.
  const bare = await help.handler({ agent, rawInput: "backward", signal });
  assert.equal(bare.kind, "success");
  assert.match(bare.text, /needs `--topics`/);

  const main = commands.find((definition) => definition.name === "paperloop");
  const fromMain = await main.handler({ agent, rawInput: "help --topics scale", signal });
  assert.equal(fromMain.kind, "success");
  assert.match(fromMain.text, /## scale/);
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

test("the archive codec round-trips one file tree with both storage methods", async () => {
  const base = await temporaryDirectory();
  const file = path.join(base, "one.zip");
  const entries = [
    { relativePath: "configs_ro/v0/rsi.json", data: Buffer.from("{}\n", "utf8") },
    {
      relativePath: "sessions/session-one/note.md",
      data: Buffer.from("x".repeat(5000), "utf8"),
    },
  ];
  const written = await writeZipArchive(file, entries);
  assert.ok(written > 0);
  const read = await readZipArchive(file);
  assert.deepEqual(
    read.map((entry) => entry.relativePath),
    ["configs_ro/v0/rsi.json", "sessions/session-one/note.md"],
  );
  assert.equal(read[1].data.toString("utf8"), "x".repeat(5000));
});

/** Read one directory into archive entries, with one optional wrapper segment. */
async function readTreeEntries(root, wrapper) {
  const entries = [];
  const walk = async (directory, prefix) => {
    for (const item of await fs.readdir(directory, { withFileTypes: true })) {
      const relativePath = prefix === "" ? item.name : `${prefix}/${item.name}`;
      if (item.isDirectory()) {
        await walk(path.join(directory, item.name), relativePath);
        continue;
      }
      entries.push({
        relativePath,
        data: await fs.readFile(path.join(directory, item.name)),
      });
    }
  };
  await walk(root, wrapper);
  return entries;
}

test("the inspector removes one wrapper directory and reads the schema version", async () => {
  const base = await temporaryDirectory();
  const appData = path.join(base, ".paperloop");
  const { ctx } = fakeContext(base);
  const service = new PaperLoopService(ctx, () => appData);
  await service.seedConfiguredAppData();

  const entries = await readTreeEntries(appData, "my-app-data");
  assert.ok(entries.every((entry) => entry.relativePath.startsWith("my-app-data/")));
  const stripped = stripArchiveWrapper(entries);
  assert.ok(stripped.some((entry) => entry.relativePath === "configs_ro/v0/rsi.json"));
  const report = inspectAppDataEntries(entries);
  assert.equal(report.valid, true);
  assert.equal(report.compatible, true);
  assert.equal(report.schemaVersion, 3);
  assert.equal(report.configVersion, 0);
  assert.equal(report.parameterVersion, 0);
  assert.equal(timestampText(new Date("2026-12-13T09:08:07.000Z")), "20261213T090807");
});

test("the export command writes one archive and the import command applies it", async () => {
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
    JSON.stringify({
      sessionId: "session-one",
      status: "ok",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    "utf8",
  );
  const cache = path.join(appData, "cache", "download.bin");
  await fs.mkdir(path.dirname(cache), { recursive: true });
  await fs.writeFile(cache, Buffer.alloc(2048, 7));
  const signal = new AbortController().signal;

  const exportCommand = commands.find(
    (definition) => definition.name === "paperloop_export_appdata",
  );
  const exported = await exportCommand.handler({ agent, rawInput: "", signal });
  assert.equal(exported.kind, "success", exported.text);
  assert.match(exported.text, /The exported app data is here:/u);
  assert.match(exported.text, /leaves out the shared download cache/u);
  const archiveName = (await fs.readdir(base)).find((name) =>
    name.endsWith("_paperloop-app-data.zip"),
  );
  assert.ok(archiveName, "the export wrote no archive");
  assert.match(archiveName, /^[0-9]{8}T[0-9]{6}_paperloop-app-data\.zip$/u);
  const archive = path.join(base, archiveName);
  const entries = await readZipArchive(archive);
  assert.ok(entries.some((entry) => entry.relativePath === "sessions/session-one/session.json"));
  assert.ok(entries.some((entry) => entry.relativePath === "configs_ro/v0/rsi.json"));
  assert.ok(!entries.some((entry) => entry.relativePath.startsWith("cache/")));

  await fs.rm(appData, { recursive: true, force: true });
  assert.equal(await exists(path.join(sessionDirectory, "session.json")), false);

  const importCommand = commands.find(
    (definition) => definition.name === "paperloop_import_appdata",
  );
  const imported = await importCommand.handler({ agent, rawInput: `@${archive}`, signal });
  assert.equal(imported.kind, "success", imported.text);
  assert.match(imported.text, /PaperLoop app data is imported/u);
  assert.equal(await exists(path.join(sessionDirectory, "session.json")), true);
  assert.equal(await exists(path.join(appData, "evals", "pending")), true);
  assert.equal(await exists(path.join(appData, "evolutions", "pending")), true);
});

test("the import command applies one app-data directory and refuses a foreign tree", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  const appData = path.join(base, ".paperloop");
  apply(ctx, { appDataRoot: appData });
  const service = new PaperLoopService(ctx, () => appData);
  await service.seedConfiguredAppData();
  const signal = new AbortController().signal;
  const importCommand = commands.find(
    (definition) => definition.name === "paperloop_import_appdata",
  );

  const folder = path.join(base, "donor");
  await fs.cp(appData, folder, { recursive: true });
  await fs.writeFile(path.join(folder, "history", "note.txt"), "donor note\n", "utf8");
  const fromFolder = await importCommand.handler({ agent, rawInput: folder, signal });
  assert.equal(fromFolder.kind, "success", fromFolder.text);
  assert.equal(await exists(path.join(appData, "history", "note.txt")), true);

  const marker = path.join(appData, "marker.txt");
  await fs.writeFile(marker, "keep me\n", "utf8");
  const foreign = path.join(base, "foreign");
  await fs.mkdir(foreign, { recursive: true });
  await fs.writeFile(path.join(foreign, "notes.txt"), "not app data\n", "utf8");
  const refused = await importCommand.handler({ agent, rawInput: foreign, signal });
  assert.equal(refused.kind, "error");
  assert.match(refused.text, /not valid PaperLoop app data/u);
  assert.equal(await exists(marker), true, "a refused import changed the app data");

  const wrongArgument = await importCommand.handler({ agent, rawInput: "", signal });
  assert.equal(wrongArgument.kind, "error");
  assert.match(wrongArgument.text, /paperloop_import_appdata/u);
  const wrongOption = await importCommand.handler({ agent, rawInput: "--force", signal });
  assert.equal(wrongOption.kind, "error");
  assert.match(wrongOption.text, /Unknown option/u);
  const exportCommand = commands.find(
    (definition) => definition.name === "paperloop_export_appdata",
  );
  const wrongExport = await exportCommand.handler({ agent, rawInput: "--yes", signal });
  assert.equal(wrongExport.kind, "error");
  assert.match(wrongExport.text, /paperloop_export_appdata/u);
});

test("the import command refuses app data of a newer configuration schema", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  const appData = path.join(base, ".paperloop");
  apply(ctx, { appDataRoot: appData });
  const service = new PaperLoopService(ctx, () => appData);
  await service.seedConfiguredAppData();
  const folder = path.join(base, "newer");
  await fs.cp(appData, folder, { recursive: true });
  const policy = path.join(folder, "configs_ro", "v0", "rsi.json");
  const text = await fs.readFile(policy, "utf8");
  await fs.writeFile(policy, text.replace('"schemaVersion": 3', '"schemaVersion": 99'), "utf8");

  const importCommand = commands.find(
    (definition) => definition.name === "paperloop_import_appdata",
  );
  const refused = await importCommand.handler({
    agent,
    rawInput: folder,
    signal: new AbortController().signal,
  });
  assert.equal(refused.kind, "error");
  assert.match(refused.text, /schema 99/u);
  assert.equal(await exists(path.join(appData, "configs_ro", "v0", "rsi.json")), true);
});

/** Round a number to four decimal places for a loss assertion. */
function round4(value) {
  return Math.round(value * 10_000) / 10_000;
}

test("the loss scores five quality aspects and one weak aspect lowers it", () => {
  const flat = (score) => ({
    completion: score,
    correctness: score,
    depth: score,
    presentation: score,
    reproducibility: score,
  });
  const uneven = { ...flat(5), reproducibility: 3 };
  assert.equal(round4(taskScore(flat(4))), 4);
  assert.equal(round4(taskScore(uneven)), 3.96);
  const document = {
    tasks: EVALUATION_TASKS.map((entry, index) => ({
      task: entry.task,
      quality: index === 4 ? uneven : flat(5),
    })),
  };
  const computation = computeLoss(document);
  assert.equal(computation.scoredTasks, 5);
  assert.deepEqual(computation.unsupportedTasks, []);
  assert.equal(computation.loss, 0.0416);
  const evenMean = computeLoss({
    tasks: EVALUATION_TASKS.map((entry) => ({ task: entry.task, quality: flat(4) })),
  });
  assert.equal(evenMean.loss, 0.2);
  const absent = computeLoss({ tasks: [] });
  assert.equal(absent.loss, 1);
  assert.equal(absent.scoredTasks, 0);
  const oldShape = computeLoss({
    tasks: EVALUATION_TASKS.map((entry) => ({ task: entry.task, qualityScore: 5 })),
  });
  assert.equal(oldShape.loss, 1);
  assert.equal(meanLoss([0.2, null]), 0.2);
  assert.equal(meanLoss([null]), null);
});

test("the evaluator scores one task with the weights of its own configuration", () => {
  const flat = [4, 4, 4, 4, 4];
  assert.equal(scoreTaskAspects(flat, DEFAULT_EVALUATOR_WEIGHTS), 4);
  const uneven = [5, 5, 5, 5, 3];
  assert.equal(round4(scoreTaskAspects(uneven, DEFAULT_EVALUATOR_WEIGHTS)), 3.96);
  const depthHeavy = normalizeEvaluatorWeights({
    completion: 0.1,
    correctness: 0.1,
    depth: 0.6,
    presentation: 0.1,
    reproducibility: 0.1,
    weakest: 0.2,
  });
  assert.equal(depthHeavy.depth, 0.6);
  assert.ok(
    scoreTaskAspects([5, 5, 0, 5, 5], depthHeavy) <
      scoreTaskAspects([5, 5, 0, 5, 5], DEFAULT_EVALUATOR_WEIGHTS),
    "a depth-heavy configuration lowers the score of a shallow product",
  );
  assert.match(formatWeights(DEFAULT_EVALUATOR_WEIGHTS), /completion 0\.2/u);
  assert.match(formatWeights(DEFAULT_EVALUATOR_WEIGHTS), /weakest 0\.4/u);
});

test("the evaluator weights must sum to one and keep the weakest weight bounded", () => {
  assert.deepEqual(validateEvaluatorWeights(DEFAULT_EVALUATOR_WEIGHTS), []);
  const wrongSum = {
    completion: 0.4,
    correctness: 0.4,
    depth: 0.4,
    presentation: 0.4,
    reproducibility: 0.4,
    weakest: 0.4,
  };
  assert.ok(
    validateEvaluatorWeights(wrongSum).some((problem) => problem.includes("must sum to 1")),
  );
  const weakTooLarge = { ...DEFAULT_EVALUATOR_WEIGHTS, weakest: 0.8 };
  assert.ok(
    validateEvaluatorWeights(weakTooLarge).some((problem) =>
      problem.includes(`0 to ${MAX_WEAKEST_WEIGHT}`),
    ),
  );
  const normalized = normalizeEvaluatorWeights(wrongSum);
  const sum =
    normalized.completion +
    normalized.correctness +
    normalized.depth +
    normalized.presentation +
    normalized.reproducibility;
  assert.ok(Math.abs(sum - 1) < 0.002, `the normalized weights sum to ${sum}`);
});

test("an evolution may move one score weight by at most the fixed step", () => {
  const previous = DEFAULT_EVALUATOR_WEIGHTS;
  const small = normalizeEvaluatorWeights({
    ...previous,
    depth: previous.depth + DEFAULT_MAX_WEIGHT_STEP,
    completion: previous.completion - DEFAULT_MAX_WEIGHT_STEP,
    weakest: previous.weakest,
  });
  assert.deepEqual(weightStepProblems(previous, small, DEFAULT_MAX_WEIGHT_STEP), []);
  const large = normalizeEvaluatorWeights({
    ...previous,
    depth: previous.depth + 0.3,
    completion: previous.completion - 0.3,
    weakest: previous.weakest,
  });
  const problems = weightStepProblems(previous, large, DEFAULT_MAX_WEIGHT_STEP);
  assert.ok(problems.some((problem) => problem.includes("weights.depth")));
  assert.equal(DEFAULT_RSI_CONFIG.evaluation.maxWeightStep, DEFAULT_MAX_WEIGHT_STEP);
});

test("the evaluator configuration carries the weights of the active version", () => {
  const evaluator = defaultSubagentConfig("evaluator");
  assert.deepEqual(evaluator.weights, DEFAULT_EVALUATOR_WEIGHTS);
  assert.equal(defaultSubagentConfig("researcher").weights, undefined);
  const markdown = renderSubagentConfigMarkdown(evaluator);
  assert.ok(markdown.includes("## Score weights"));
  assert.ok(markdown.includes("weakest"));
  const adjusted = normalizeSubagentConfig("evaluator", {
    ...evaluator,
    weights: {
      completion: 0.4,
      correctness: 0.15,
      depth: 0.15,
      presentation: 0.15,
      reproducibility: 0.15,
      weakest: 0.3,
    },
  });
  assert.equal(adjusted.value.weights.completion, 0.4);
  assert.equal(adjusted.warnings.length, 0);
});

test("the loss reads the weights of the evaluator configuration", () => {
  const document = {
    tasks: [1, 2, 3, 4, 5].map((task) => ({
      task,
      quality: {
        completion: 5,
        correctness: 5,
        depth: 0,
        presentation: 5,
        reproducibility: 5,
      },
    })),
  };
  const withDefaults = computeLoss(document, DEFAULT_EVALUATOR_WEIGHTS);
  const depthHeavy = normalizeEvaluatorWeights({
    completion: 0.05,
    correctness: 0.05,
    depth: 0.8,
    presentation: 0.05,
    reproducibility: 0.05,
    weakest: 0.1,
  });
  const withDepth = computeLoss(document, depthHeavy);
  assert.ok(
    withDepth.loss > withDefaults.loss,
    `a depth-heavy configuration raises the loss of a shallow product: ` +
      `${withDepth.loss} against ${withDefaults.loss}`,
  );
});

test("a reference time limit of a float value stays in seconds", () => {
  const reference = resolveStageReference("reproduction_report", {
    ...DEFAULT_RSI_CONFIG,
    stageTimeLimitSeconds: {
      ...DEFAULT_RSI_CONFIG.stageTimeLimitSeconds,
      reproduction_report: 90.5,
    },
  });
  assert.equal(reference, 90.5);
  assert.equal(roundSeconds(90.25), 90.25);
});

test("a stage has one reference time limit and no hard limit", () => {
  assert.equal(resolveStageReference("reproduction_report", DEFAULT_RSI_CONFIG, {}), 180);
  const raised = resolveStageReference("runtime_setup", DEFAULT_RSI_CONFIG, {
    runtime_setup: 300,
  });
  assert.equal(raised, 300);
  assert.equal(resolveStageReference("runtime_setup", DEFAULT_RSI_CONFIG, {}, 1.5), 360);
  assert.equal(exceededSoftLimit(180, 180), false);
  assert.equal(exceededSoftLimit(180, 185), true);
});

test("every stage has named validation requirements", () => {
  for (const id of STAGE_IDS) {
    const rules = stageRequirements(id);
    assert.ok(rules.length > 1, `${id} states at least one rule`);
    assert.ok(
      rules.some((rule) => rule.id === "workspace_hygiene"),
      `${id} states the workspace hygiene rule`,
    );
    assert.ok(
      rules.some((rule) => rule.id === "write_boundary"),
      `${id} states the write boundary rule`,
    );
    assert.equal(
      new Set(rules.map((rule) => rule.id)).size,
      rules.length,
      `${id} names each rule once`,
    );
  }
});

test("a stage prompt states the validation rules and one reference time limit", () => {
  const base = path.join(os.tmpdir(), "paperloop-prompt-rules");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "session-prompt");
  const stage = STAGE_BY_ID["self_eval"];
  const text = renderStagePrompt({
    stage,
    config: defaultSubagentConfig("evaluator"),
    rsi: DEFAULT_RSI_CONFIG,
    paperloop: DEFAULT_PAPERLOOP_CONFIG,
    layout,
    sessionId: "session-prompt",
    configVersion: 1,
    nextConfigVersion: 0,
    attempt: 1,
    maxAttempts: 3,
    referenceLimitSeconds: 90,
    paper: "paper.pdf",
    split: "train",
    feedback: [],
    repository: "",
    previousStages: [],
    interventions: [],
    extraNotes: [],
    language: "English stone",
  });
  assert.match(text, /## Validation rules the plugin runs/u);
  assert.match(text, /self_evaluation_record/u);
  assert.match(text, /reference time limit: 90 seconds/u);
  assert.match(text, /never stops the stage at it/u);
  assert.match(text, /A repair continuation is not a retry/u);
});

test("every stage prompt states the host command policy", () => {
  const base = path.join(os.tmpdir(), "paperloop-prompt-host");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "session-host");
  for (const id of STAGE_IDS) {
    const stage = STAGE_BY_ID[id];
    const text = renderStagePrompt({
      stage,
      config: defaultSubagentConfig(stage.subagent),
      rsi: DEFAULT_RSI_CONFIG,
      paperloop: DEFAULT_PAPERLOOP_CONFIG,
      layout,
      sessionId: "session-host",
      configVersion: 1,
      nextConfigVersion: 0,
      attempt: 1,
      maxAttempts: 3,
      referenceLimitSeconds: 90,
      paper: "paper.pdf",
      split: "train",
      feedback: [],
      repository: "",
      previousStages: [],
      interventions: [],
      extraNotes: [],
      language: "English stone",
    });
    assert.match(text, /## Host command policy/u, `${id} states the host command policy`);
    assert.match(text, /`find -delete`/u, `${id} names a blocked command`);
    assert.match(text, /do not retry the command/u, `${id} states the blocked-command rule`);
    assert.doesNotMatch(text, /rm -rf/u, `${id} never asks for a forced recursive delete`);
  }
});

test("a subagent configuration prompt states the host command policy", () => {
  for (const name of ["runtime", "coder", "researcher", "evaluator", "evolver"]) {
    const text = renderSubagentConfigMarkdown(defaultSubagentConfig(name));
    assert.match(text, /## Host command policy/u, `${name} states the host command policy`);
    assert.match(text, /`git reset --hard`/u, `${name} names a blocked git command`);
  }
});

test("the temporary file rules name one explicit path per cleanup command", () => {
  assert.match(TEMPORARY_FILE_RULES, /Delete one explicit path per command/u);
  assert.match(TEMPORARY_FILE_RULES, /rm -r PATH/u);
  assert.doesNotMatch(TEMPORARY_FILE_RULES, /rm -rf/u);
});

test("the evolution stage states the fixed maximum weight step", () => {
  const requirements = stageRequirements("self_evolve");
  assert.ok(requirements.some((requirement) => requirement.id === "self_evolution_weights"));
  const text = requirements
    .filter((requirement) => requirement.id === "self_evolution_weights")
    .map((requirement) => requirement.statement)
    .join("\n");
  assert.match(text, /maxWeightStep/u);
  assert.match(text, /weakest/u);
});

test("a report stage prompt asks for one standalone page with assets", () => {
  const base = path.join(os.tmpdir(), "paperloop-prompt-assets");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "session-assets");
  for (const id of ["reproduction_report", "innovation_report"]) {
    const stage = STAGE_BY_ID[id];
    const text = renderStagePrompt({
      stage,
      config: defaultSubagentConfig("researcher"),
      rsi: DEFAULT_RSI_CONFIG,
      paperloop: DEFAULT_PAPERLOOP_CONFIG,
      layout,
      sessionId: "session-assets",
      configVersion: 1,
      nextConfigVersion: 0,
      attempt: 1,
      maxAttempts: 3,
      referenceLimitSeconds: 90,
      paper: "paper.pdf",
      split: "train",
      feedback: [],
      repository: "",
      previousStages: [],
      interventions: [],
      extraNotes: [],
      language: "English stone",
    });
    assert.match(text, /report\.html/u);
    assert.match(text, /assets\//u);
    assert.match(text, /3840 by 2160/u);
    assert.match(text, /1920 by 1080/u);
    assert.match(text, /15 frames per second/u);
    assert.match(text, /10 seconds/u);
    assert.match(text, /data:image\/png;base64/u);
    assert.match(text, /KaTeX/u);
    assert.match(text, /Cambria/u);
    assert.match(text, /Cascadia Mono/u);
    assert.match(text, /XITS/u);
    assert.doesNotMatch(text, /report\.typ|report\.pdf|media\//u);
  }
});

test("the finishing stages instruct the cleanup of the shared environment", () => {
  const base = path.join(os.tmpdir(), "paperloop-prompt-cleanup");
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-cleanup",
  );
  for (const id of ["innovation_report", "self_eval"]) {
    const stage = STAGE_BY_ID[id];
    const text = renderStagePrompt({
      stage,
      config: defaultSubagentConfig(stage.subagent),
      rsi: DEFAULT_RSI_CONFIG,
      paperloop: DEFAULT_PAPERLOOP_CONFIG,
      layout,
      sessionId: "session-cleanup",
      configVersion: 1,
      nextConfigVersion: 0,
      attempt: 1,
      maxAttempts: 3,
      referenceLimitSeconds: 90,
      paper: "paper.pdf",
      split: "train",
      feedback: [],
      repository: "",
      previousStages: [],
      interventions: [],
      extraNotes: [],
      language: "English stone",
    });
    assert.match(text, /runtime\/\.venv/u, `${id} names the shared environment`);
    assert.match(text, /runtime\/uv\.lock/u, `${id} keeps the lock file`);
    assert.match(text, /runtime\/runtime\.json/u, `${id} keeps the runtime record`);
    assert.match(text, /uv sync/u, `${id} states the recreation command`);
  }
});

test("both report prompts require one bounded research tree visualization", () => {
  const base = path.join(os.tmpdir(), "paperloop-prompt-tree");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "session-tree");
  for (const id of ["reproduction_report", "innovation_report"]) {
    const stage = STAGE_BY_ID[id];
    const text = renderStagePrompt({
      stage,
      config: defaultSubagentConfig("researcher"),
      rsi: DEFAULT_RSI_CONFIG,
      paperloop: DEFAULT_PAPERLOOP_CONFIG,
      layout,
      sessionId: "session-tree",
      configVersion: 1,
      nextConfigVersion: 0,
      attempt: 1,
      maxAttempts: 3,
      referenceLimitSeconds: 90,
      paper: "paper.pdf",
      split: "train",
      feedback: [],
      repository: "",
      previousStages: [],
      interventions: [],
      extraNotes: [],
      language: "English stone",
    });
    assert.match(text, /## Research tree/u);
    assert.match(text, /at most 40 nodes/u);
    assert.match(text, /at most 3 children/u);
    assert.match(text, /depth 3/u);
    assert.match(text, /preorder/u);
    assert.match(text, /selected direction/u);
    assert.match(text, /application\/json/u);
    assert.match(text, /`details` element/u);
    assert.match(text, /hypothesis/u);
    assert.match(text, /successCriterion/u);
    assert.match(text, /pruned/u);
  }
});

test("the researcher configuration states the bounded research tree", () => {
  const markdown = renderSubagentConfigMarkdown(defaultSubagentConfig("researcher"));
  assert.ok(markdown.includes("## Report content"));
  assert.ok(markdown.includes("## Research tree"));
  assert.ok(markdown.includes("The first retained non-root node is the selected direction."));
  assert.ok(markdown.includes("Do not write a second page for it."));
  const coder = renderSubagentConfigMarkdown(defaultSubagentConfig("coder"));
  assert.ok(!coder.includes("## Research tree"));
});

test("a repair pass names the missing rule and keeps the earlier work", () => {
  const base = path.join(os.tmpdir(), "paperloop-prompt-repair");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "session-repair");
  const stage = STAGE_BY_ID["reproduction_report"];
  const text = renderStagePrompt({
    stage,
    config: defaultSubagentConfig("researcher"),
    rsi: DEFAULT_RSI_CONFIG,
    paperloop: DEFAULT_PAPERLOOP_CONFIG,
    layout,
    sessionId: "session-repair",
    configVersion: 1,
    nextConfigVersion: 0,
    attempt: 1,
    maxAttempts: 3,
    referenceLimitSeconds: 90,
    paper: "paper.pdf",
    split: "train",
    feedback: [],
    repository: "",
    previousStages: [],
    interventions: [],
    extraNotes: [],
    language: "English stone",
    repair: { pass: 1, missing: ["one or more figure or animation files in the reproduction assets directory"] },
  });
  assert.match(text, /## Repair pass/u);
  assert.match(text, /one or more figure or animation files in the reproduction assets directory/u);
  assert.match(text, /Do not repeat a finished step/u);
});

test("a validation decision keeps a better version and rolls back a worse one", async () => {
  const points = (...losses) => losses.map((loss) => ({ loss, decision: null }));
  assert.equal(decideValidationByStreak([]).decision, "baseline");
  assert.equal(decideValidationByStreak(points(0.3)).decision, "baseline");
  assert.equal(decideValidationByStreak(points(0.3, 0.34)).decision, "keep");
  assert.equal(decideValidationByStreak(points(0.35, 0.3)).decision, "keep");
  assert.equal(decideValidationByStreak(points(0.35, 0.36)).decision, "keep");
  const two = decideValidationByStreak(points(0.3, 0.34, 0.38));
  assert.equal(two.worseStreak, 2);
  assert.equal(two.decision, "keep");
  const three = decideValidationByStreak(points(0.3, 0.34, 0.38, 0.42));
  assert.equal(three.worseStreak, 3);
  assert.equal(three.streakLimit, 3);
  assert.equal(three.decision, "rollback");
  assert.equal(decideValidationByStreak(points(0.3, 0.34, 0.38, 0.42), 4).decision, "keep");
  assert.equal(decideValidationByStreak(points(0.3, 0.34, 0.38, 0.42), 1).decision, "rollback");
  const reset = points(0.3, 0.34, 0.38, 0.3, 0.34, 0.38);
  assert.equal(worseValidationStreak(reset), 2);
  assert.equal(decideValidationByStreak(reset).decision, "keep");
  assert.equal(
    worseValidationStreak([
      { loss: 0.3, decision: null },
      { loss: 0.34, decision: null },
      { loss: 0.38, decision: null },
      { loss: 0.42, decision: "rollback" },
    ]),
    0,
  );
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

test("the stage catalog uses the eight new names and one reference limit per stage", () => {
  assert.deepEqual(STAGE_IDS, [
    "runtime_setup",
    "reproduction_code",
    "reproduction_report",
    "exploration_code",
    "innovation_code",
    "innovation_report",
    "self_eval",
    "self_evolve",
  ]);
  assert.deepEqual(
    STAGES.map((stage) => stage.id),
    STAGE_IDS,
  );
  const forward = STAGES.filter((stage) => stage.id !== "self_evolve");
  const total = forward.reduce((sum, stage) => sum + stage.timeLimitSeconds, 0);
  const referenceSeconds = total + DEFAULT_RSI_CONFIG.explorationBudgetSeconds;
  assert.ok(referenceSeconds <= 36 * 60, `the reference budget is ${referenceSeconds} seconds`);
  assert.equal(STAGES[0].timeLimitSeconds, 240);
  assert.deepEqual(
    STAGES.map((stage) => stage.timeLimitSeconds),
    [240, 360, 180, 150, 300, 150, 180, 120],
  );
  assert.equal(FORWARD_PASS_SECONDS, 1080);
  assert.equal(BACKWARD_PASS_SECONDS, 180);
  assert.equal("maxRunMinutes" in DEFAULT_PAPERLOOP_CONFIG, false);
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
  assert.ok(markdown.includes("exploration/code/docs/"));
  assert.ok(markdown.includes("innovation/code/docs/"));
  assert.ok(markdown.includes("docs/index.html"));
  assert.ok(markdown.includes("## Supported languages"));
  assert.ok(markdown.includes("## Reusable library"));
  assert.ok(markdown.includes("## Documentation website"));
});

test("the coder documentation rule links a page by its file name", () => {
  const markdown = renderSubagentConfigMarkdown(defaultSubagentConfig("coder"));
  assert.ok(markdown.includes("`model.html` or `model/index.html`"));
  assert.ok(markdown.includes("`use_directory_urls: false` in `mkdocs.yml`"));
  assert.ok(markdown.includes("grep -rnE 'href=\"(\\.|[^\"#:]*/)\"'"));
  assert.ok(markdown.includes("Link the home page as `index.html`"));
  assert.ok(!markdown.includes("href=\"model/\""));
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
  assert.ok(prompt.includes("run_manifest.json"));
});

test("a resume prompt continues the work that the workspace already holds", () => {
  const base = path.join(os.tmpdir(), "paperloop-resume-prompt");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "_x");
  const prompt = renderStagePrompt({
    stage: STAGE_BY_ID.reproduction_code,
    config: defaultSubagentConfig("coder"),
    rsi: DEFAULT_RSI_CONFIG,
    paperloop: DEFAULT_PAPERLOOP_CONFIG,
    layout,
    sessionId: "_x",
    configVersion: 0,
    nextConfigVersion: 1,
    attempt: 1,
    maxAttempts: 3,
    timeLimitSeconds: 180,
    paper: "paper.pdf",
    split: "train",
    feedback: [],
    repository: "",
    previousStages: [],
    interventions: [],
    extraNotes: [],
    resume: {
      stage: "reproduction_code",
      childId: "child-1",
      provider: "task",
      interruption: "manual",
      reason: "The human stopped the pass.",
    },
  });
  assert.match(prompt, /Resume after a stop/u);
  assert.match(prompt, /A human interrupted the earlier attempt/u);
  assert.match(prompt, /child-1/u);
  assert.match(prompt, /Do not repeat a step/u);
  assert.ok(prompt.includes("The human stopped the pass."));
});

test("the default RSI configuration uses the three scale budgets", () => {
  assert.equal(DEFAULT_RSI_CONFIG.minimalScaleSeconds, 30);
  assert.equal(DEFAULT_RSI_CONFIG.reducedScaleSeconds, 120);
  assert.equal(DEFAULT_RSI_CONFIG.fullScaleSeconds, 0);
  assert.equal(DEFAULT_RSI_CONFIG.self_evaluation_enabled, true);
  assert.equal(DEFAULT_RSI_CONFIG.self_evolution_enabled, true);
  assert.equal(DEFAULT_RSI_CONFIG.stageTimeLimitSeconds.runtime_setup, 240);
  assert.equal(DEFAULT_RSI_CONFIG.maxExplorationRounds, 3);
  assert.equal(DEFAULT_RSI_CONFIG.explorationBudgetSeconds, 240);
});

test("the RSI normalization clamps the scale budgets", () => {
  const result = normalizeRsiConfig({
    minimalScaleSeconds: 90,
    reducedScaleSeconds: 900,
    fullScaleSeconds: -1,
  });
  assert.equal(result.value.minimalScaleSeconds, 30);
  assert.equal(result.value.reducedScaleSeconds, 120);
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
  const workspace = path.join(base, "workspace");
  assert.equal(layout.reproductionInputs, path.join(workspace, "reproduction", "code", "inputs"));
  assert.equal(layout.reproductionOutputs, path.join(workspace, "reproduction", "code", "outputs"));
  assert.equal(layout.explorationCode, path.join(workspace, "exploration", "code"));
  assert.equal(layout.explorationDecision, path.join(workspace, "exploration", "directions", "decision.json"));
  assert.equal(layout.explorationDirectionsFile, path.join(workspace, "exploration", "directions", "directions.md"));
  assert.equal(layout.innovationOutputs, path.join(workspace, "innovation", "code", "outputs"));
});

test("app data stays inside the session directory", () => {
  const base = path.join(os.tmpdir(), "paperloop-base");
  assert.throws(() => resolveAppData(path.join("..", "escape"), base), /subdirectory|inside/);
  assert.throws(() => resolveAppData(base, base), /subdirectory|inside/);
  assert.equal(resolveAppData(path.join(base, "app"), base), path.join(base, "app"));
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
    "rollback",
    "state",
  ]);
});

test("configuration comment stripping keeps URLs intact", () => {
  const parsed = parseJsonWithComments(
    '{ "url": "https://example.com/a//b", // comment\n "n": 2 }',
  );
  assert.deepEqual(parsed, { url: "https://example.com/a//b", n: 2 });
});

test("PDF, asset, and report page validation rejects empty or wrong files", async () => {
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
  const limits = {
    maxImageWidth: 3840,
    maxImageHeight: 2160,
    maxAnimationWidth: 1920,
    maxAnimationHeight: 1080,
    maxAnimationSeconds: 10,
    maxAnimationFramesPerSecond: 15,
  };
  const image = await validateAsset(png, limits);
  assert.equal(image.valid, true);
  assert.equal(image.width, 1);
  assert.equal(image.animation, false);
  const gif = path.join(base, "loop.gif");
  await fs.writeFile(gif, tinyGif(2, 7));
  const animation = await validateAsset(gif, limits);
  assert.equal(animation.valid, true);
  assert.equal(animation.animation, true);
  assert.equal(animation.frames, 2);
  assert.ok(Math.abs(animation.framesPerSecond - 14.286) < 0.01);
  const slow = await validateAsset(gif, { ...limits, maxAnimationFramesPerSecond: 10 });
  assert.equal(slow.valid, false);
  const page = path.join(base, "report.html");
  await fs.writeFile(
    page,
    "<html><head><style>font-family: Cambria</style></head><body>" +
      '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">' +
      "x".repeat(4096) +
      "</body></html>",
    "utf8",
  );
  const pageCheck = await validateHtmlPage(page, 2048);
  assert.equal(pageCheck.valid, true);
  assert.equal(pageCheck.embeddedAssets, 1);
  const external = path.join(base, "external.html");
  await fs.writeFile(
    external,
    '<html><body><img src="assets/a.png">' +
      '<img src="data:image/png;base64,iVBORw0KGgo=">' +
      "x".repeat(4096) +
      "</body></html>",
    "utf8",
  );
  assert.equal((await validateHtmlPage(external, 2048)).valid, false);
});

test("the plugin state carries the live pass and the measured effects", async () => {
  const base = await temporaryDirectory();
  const appData = path.join(base, "app");
  await ensureAppDataSeed(appData);
  const state = await readUiState(appData, { runtime_setup: 420 }, 3);
  assert.equal(state.refreshSeconds, UI_REFRESH_SECONDS);
  assert.ok(UI_REFRESH_SECONDS > 0);
  assert.ok(UI_REFRESH_SECONDS * 1000 <= 30000);
  assert.equal(state.stallLimit, 3);
  assert.equal(state.stageOrder.length, 8);
  assert.equal(state.stageOrder[0].limitSeconds, 420);
  assert.deepEqual(state.live, []);
  assert.deepEqual(state.effects, []);
  assert.deepEqual(state.backwardPasses, []);
});

test("the exploration decision drives the round that the plugin runs", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-explore",
  );
  await fs.mkdir(layout.explorationDirections, { recursive: true });
  assert.equal(await readExplorationDecision(layout), undefined);
  await writeJsonFile(layout.explorationDecision, {
    schemaVersion: 1,
    round: 0,
    exploreMore: true,
    selectedDirection: "Test the smallest ablation that the paper omits.",
    reason: "The direction needs one minimal run only.",
  });
  const first = await readExplorationDecision(layout);
  assert.equal(first.round, 0);
  assert.equal(first.exploreMore, true);
  assert.match(first.selectedDirection, /ablation/);
  await writeJsonFile(layout.explorationDecision, { round: 1, exploreMore: false });
  const second = await readExplorationDecision(layout);
  assert.equal(second.round, 1);
  assert.equal(second.exploreMore, false);
  await writeJsonFile(layout.explorationDecision, { round: "first" });
  assert.equal(await readExplorationDecision(layout), undefined);
  assert.equal(isExplorationStage("exploration_code"), true);
  assert.equal(isExplorationStage("reproduction_report"), false);
  assert.equal(isExplorationStage("innovation_code"), false);
});

test("a later Coder stage must keep the reproduction code unchanged", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-fingerprint",
  );
  await fs.mkdir(path.join(layout.reproductionSource, "package"), { recursive: true });
  const module = path.join(layout.reproductionSource, "package", "model.py");
  await writeTextFile(module, "def train() -> None:\n    pass\n");
  assert.deepEqual(await reproductionChanges(layout), []);
  const fingerprint = await reproductionFingerprint(layout.reproductionCode);
  await writeJsonFile(path.join(layout.reproductionCode, "reproduction_fingerprint.json"), {
    schemaVersion: 1,
    fingerprint,
  });
  assert.deepEqual(await reproductionChanges(layout), []);
  await writeTextFile(module, "def train(steps: int) -> None:\n    pass\n");
  assert.deepEqual(await reproductionChanges(layout), ["an unchanged reproduction code tree"]);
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

test("a forward pass creates the paper workspace and records a failure", async () => {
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

test("one paper pass leaves one paper workspace in the workspace root", async () => {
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

test("a resumed validation pass records one loss and one decision", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const paper = path.join(base, "paper.pdf");
  await writePdf(paper);
  const validate = tools.find((definition) => definition.name === "paperloop_validate");
  const first = await validate.execute(
    { papers: [paper] },
    { agent, signal: new AbortController().signal, callId: "call-resume-loss-1" },
  );
  const appData = first.app_data;
  const sessionId = first.sessions[0].session_id;
  const layout = buildLayout(appData, first.sessions[0].workspace, 0, sessionId, "validation");
  // The pass stopped before the evaluator wrote its record, so the human supplies one.
  await writeEvaluationFixture(layout);

  const resume = tools.find((definition) => definition.name === "paperloop_resume");
  await resume.execute(
    { session_id: sessionId },
    { agent, signal: new AbortController().signal, callId: "call-resume-loss-2" },
  );

  const loss = JSON.parse(
    await fs.readFile(path.join(appData, "evals", "validated", sessionId, "loss.json"), "utf8"),
  );
  assert.equal(typeof loss.loss, "number");
  assert.equal(loss.scoredTasks, 5);
  assert.equal(loss.tasks.length, 5);
  assert.equal(typeof loss.tasks[4].loss, "number");
  assert.equal(loss.tasks[4].loss > loss.tasks[0].loss, true);
  assert.equal(typeof loss.spread, "number");
  assert.equal(typeof loss.aspectMeans.depth, "number");
  assert.deepEqual(loss.aspectWeights, DEFAULT_RSI_CONFIG.evaluation.aspectWeights);

  const decisions = JSON.parse(
    await fs.readFile(path.join(appData, "evals", "validated", "decisions.json"), "utf8"),
  );
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].runLoss, loss.loss);
  assert.deepEqual(decisions[0].sessionIds, [sessionId]);
  const checkpoints = await listCheckpoints(appData);
  assert.equal(
    checkpoints.some((checkpoint) => checkpoint.validationLoss === loss.loss),
    true,
    "the validation loss reached no checkpoint",
  );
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
    scoredTasks: 5,
    unsupportedTasks: [],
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

test("a resume without a session asks the human to run a forward pass", async () => {
  const base = await temporaryDirectory();
  const { ctx, tools } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const resume = tools.find((definition) => definition.name === "paperloop_resume");
  await assert.rejects(
    () =>
      resume.execute({}, { agent, signal: new AbortController().signal, callId: "call-resume" }),
    /No PaperLoop session/u,
  );
});

test("a stage record keeps the subagent session, the cause, and the resume count", async () => {
  const fresh = emptyStageRecord("reproduction_code");
  assert.equal(fresh.status, "pending");
  assert.equal(fresh.childId, "");
  assert.equal(fresh.provider, "");
  assert.equal(fresh.interruption, "");
  assert.equal(fresh.resumes, 0);

  const base = await temporaryDirectory();
  const layout = buildLayout(path.join(base, "app"), path.join(base, "ws"), 0, "session-1");
  await saveRunState(layout, {
    schemaVersion: 3,
    sessionId: "session-1",
    status: "failed",
    appData: layout.appData,
    workspace: layout.workspace,
    paper: "paper.pdf",
    paperFileName: "paper.pdf",
    repo: "",
    topic: "topic",
    language: "ASD-STE100",
    configVersion: 0,
    evaluationDirectory: layout.evaluationDirectory,
    evolutionDirectory: layout.evolutionDirectory,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    currentStage: "runtime_setup",
    stages: {
      runtime_setup: {
        id: "runtime_setup",
        status: "failed",
        attempts: 1,
        startedAt: "2026-01-01T00:00:00.000Z",
        finishedAt: "2026-01-01T00:01:00.000Z",
        summary: "",
        error: "read ECONNRESET",
        artifacts: [],
        childId: "child-1",
        provider: "task",
        interruption: "network",
        resumes: 2,
      },
    },
    interventions: [],
    notes: [],
  });
  const loaded = await readRunState(layout);
  assert.equal(loaded.stages.runtime_setup.childId, "child-1");
  assert.equal(loaded.stages.runtime_setup.interruption, "network");
  assert.equal(loaded.stages.runtime_setup.resumes, 2);
  assert.equal(loaded.stages.self_eval.resumes, 0);
  assert.equal(loaded.stages.self_eval.status, "pending");
});

test("a network failure and a manual interrupt record no human intervention", () => {
  assert.equal(
    classifyStop(new Error("The subagent stopped: read ECONNRESET"), false),
    "network",
  );
  assert.equal(classifyStop(new Error("fetch failed"), false), "network");
  assert.equal(classifyStop(new Error("socket hang up"), false), "network");
  assert.equal(classifyStop(new Error("The stage wrote no report."), false), "automatic");
  assert.equal(classifyStop(new Error("read ECONNRESET"), true), "manual");
  assert.equal(isNetworkFailure("ETIMEDOUT"), true);
  assert.equal(isNetworkFailure("a missing artifact"), false);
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
  assert.equal(seeded.timeLimits.length, 8);
  assert.equal(seeded.timeLimits[0].stage, "runtime_setup");
  assert.equal(seeded.timeLimits[0].defaultSeconds, 240);
  assert.equal(seeded.timeLimits[0].effectiveSeconds, 240);
  assert.equal(seeded.budget.forwardSeconds, 1080);
  assert.equal(seeded.budget.stageTotalSeconds, 1560);
  assert.equal(seeded.budget.explorationSeconds, 240);
  assert.equal(seeded.budget.validationSeconds, 864);
  assert.equal(seeded.budget.testSeconds, 864);
  assert.equal("withinForwardBudget" in seeded.budget, false);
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

test("the self-evaluation check rejects a score outside the range", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  evaluation.tasks[0].qualityScore = 7;
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("qualityScore")));
});

test("the evaluation record rejects an incomplete set of aspect scores", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-aspects",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  delete evaluation.tasks[0].quality.depth;
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("quality.depth")));
});

test("the evaluation record rejects an overall score that disagrees with the aspects", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-aspects",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  evaluation.tasks[0].qualityScore = 1;
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("disagrees with the aspect mean")));
});

test("the evaluation record names all five quality aspects", () => {
  assert.equal(EVALUATION_SCHEMA_VERSION, 3);
  assert.deepEqual(QUALITY_ASPECT_IDS, [
    "completion",
    "correctness",
    "depth",
    "presentation",
    "reproducibility",
  ]);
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
  await fs.rm(path.join(layout.workspace, "evidence", "task-1.txt"));
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("missing file")));
});

test("the self-evaluation check rejects an incomplete task list", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  evaluation.tasks.pop();
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("does not score task")));
});

test("the self-evaluation check rejects a total that disagrees with the tasks", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  evaluation.totals.humanHours = 4;
  await writeJsonFile(path.join(layout.evaluationDirectory, "evals.json"), evaluation);
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("does not equal the sum")));
});

test("the evaluator record accepts each stage that task three owns", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  for (const stage of ["reproduction_report", "exploration_code"]) {
    evaluation.tasks[2].stage = stage;
    const check = await validateEvaluationDocument(evaluation, {
      sessionId: layout.sessionId,
      evidenceExists: () => true,
    });
    assert.deepEqual(check.problems, []);
    assert.equal(check.document.tasks[2].stage, stage);
  }
});

test("the evaluator record names the stage that owns each task", async () => {
  const base = await temporaryDirectory();
  const layout = buildLayout(
    path.join(base, "app"),
    path.join(base, "workspace"),
    0,
    "session-eval",
  );
  const { evaluation } = await writeEvaluationFixture(layout);
  for (const stage of ["self_eval", "exploration_code"]) {
    evaluation.tasks[0].stage = stage;
    const check = await validateEvaluationDocument(evaluation, {
      sessionId: layout.sessionId,
      evidenceExists: () => true,
    });
    assert.ok(check.problems.some((problem) => problem.includes("must name the stage")));
  }
});

test("the self-evaluation check accepts numeric notation and rejects mismatched scores", async () => {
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
  assert.deepEqual(await validateSelfEvaluation(layout), []);
  await writeTextFile(file, markdown.replace("Score 5/5", "Score 1/5"));
  const problems = await validateSelfEvaluation(layout);
  assert.ok(problems.some((problem) => problem.includes("does not show the score")));
});

test("the command argument splitter removes one reference marker", () => {
  assert.deepEqual(splitCommandArguments("@D:/papers/alpha.pdf"), ["D:/papers/alpha.pdf"]);
  assert.deepEqual(splitCommandArguments('"@C:/papers/beta file.pdf" gamma.pdf'), [
    "C:/papers/beta file.pdf",
    "gamma.pdf",
  ]);
  assert.deepEqual(splitArguments("@D:/papers/alpha.pdf"), ["@D:/papers/alpha.pdf"]);
  assert.equal(stripReferenceMarker("@"), "@");
  assert.equal(stripReferenceMarker("@@alpha.pdf"), "@alpha.pdf");
  assert.equal(stripReferenceMarker("alpha.pdf"), "alpha.pdf");
});

test("a split command removes the reference marker from each paper path", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const shortcut = commands.find((definition) => definition.name === "paperloop_forward");
  const result = await shortcut.handler({
    agent,
    rawInput: "@missing-paper.pdf",
    signal: new AbortController().signal,
  });
  assert.match(result.text, /missing-paper\.pdf/);
  assert.doesNotMatch(result.text, /@missing-paper\.pdf/);
});

test("a split command reports an attachment that has no host path", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const shortcut = commands.find((definition) => definition.name === "paperloop_test");
  const result = await shortcut.handler({
    agent,
    rawInput: "",
    attachments: [
      {
        type: "file",
        attachment: { attachmentId: "digest", name: "paper.pdf", bytes: 12 },
      },
    ],
    signal: new AbortController().signal,
  });
  assert.equal(result.kind, "error");
  assert.match(result.text, /paper\.pdf/);
  assert.match(result.text, /host file path/);
});

test("a command whose grammar takes no attachment refuses one", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const help = commands.find((definition) => definition.name === "paperloop_help");
  const result = await help.handler({
    agent,
    rawInput: "",
    attachments: [
      {
        type: "file",
        attachment: { attachmentId: "digest", name: "paper.pdf", bytes: 12 },
      },
    ],
    signal: new AbortController().signal,
  });
  assert.equal(result.kind, "error");
  assert.match(result.text, /does not accept attachments/);
});

test("a paperloop command names a session that has no title", async () => {
  const base = await temporaryDirectory();
  let current;
  const renamed = [];
  const services = {
    sessionTitle: {
      get() {
        return current;
      },
      rename(_session, title) {
        current = { title };
        renamed.push(title);
        return current;
      },
    },
  };
  const { ctx, commands } = fakeContext(base, services);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const help = commands.find((definition) => definition.name === "paperloop_help");
  const agent = { id: "session-1", session: { events: [] } };
  const signal = new AbortController().signal;

  await help.handler({ agent, rawInput: "", signal });
  await help.handler({ agent, rawInput: "", signal });
  assert.deepEqual(renamed, ["PaperLoop: paperloop_help"]);
});

test("a paperloop command writes one short surface notice", async () => {
  const base = await temporaryDirectory();
  const appends = [];
  const { ctx, commands } = fakeContext(base, {
    sessionTitle: {
      get() {
        return { title: "typed" };
      },
      rename() {
        throw new Error("the title must not change twice");
      },
    },
  });
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const help = commands.find((definition) => definition.name === "paperloop_help");
  const agent = {
    id: "session-1",
    session: {
      events: [],
      snapshotEvents() {
        return [{ type: "system/message" }];
      },
      append(type, data, options) {
        appends.push({ type, data, options });
      },
    },
  };
  const signal = new AbortController().signal;

  const result = await help.handler({ agent, rawInput: "", signal });

  assert.equal(appends.length, 1);
  assert.equal(appends[0].type, "user/message");
  assert.deepEqual(appends[0].options, { surfaceOp: "append" });
  assert.equal(appends[0].data.source.kind, "paperloop-command");
  assert.equal(appends[0].data.source.form, "notice");
  assert.equal(appends[0].data.content[0].text.startsWith("PaperLoop /paperloop_help: "), true);
  assert.equal(appends[0].data.content[0].text.length <= 120, true);
  assert.equal(appends[0].data.content[0].text.includes(String.fromCharCode(10)), false);
  assert.equal(result.kind, "success");
});

test("a command that has no title service writes the title event itself", async () => {
  const base = await temporaryDirectory();
  const appends = [];
  const { ctx, commands } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const help = commands.find((definition) => definition.name === "paperloop_help");
  const agent = {
    id: "session-1",
    session: {
      events: [],
      snapshotEvents() {
        return [{ type: "system/message" }];
      },
      append(type, data, options) {
        appends.push({ type, data, options });
      },
    },
  };
  const signal = new AbortController().signal;

  const result = await help.handler({ agent, rawInput: "", signal });

  const title = appends.find((entry) => entry.type === "session/title");
  assert.ok(title !== undefined, "the command wrote no title event");
  assert.equal(title.data.title, "PaperLoop: paperloop_help");
  assert.deepEqual(title.data.messageSeqs, []);
  assert.equal(title.data.source.kind, "user");
  assert.equal(title.options, undefined);
  assert.equal(result.kind, "success");
});

test("a notice waits for the protected system head of a blank session", async () => {
  const base = await temporaryDirectory();
  const appends = [];
  const { ctx, commands } = fakeContext(base);
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const help = commands.find((definition) => definition.name === "paperloop_help");
  const agent = {
    id: "session-1",
    session: {
      events: [],
      snapshotEvents() {
        return [];
      },
      append(type, data, options) {
        appends.push({ type, data, options });
      },
    },
  };
  const signal = new AbortController().signal;

  const result = await help.handler({ agent, rawInput: "", signal });

  assert.equal(
    appends.some((entry) => entry.type === "user/message"),
    false,
    "a blank session received a surface event before its system head",
  );
  assert.ok(appends.some((entry) => entry.type === "session/title"));
  assert.equal(result.kind, "success");
});

test("a refused surface notice reports one diagnostic line", async () => {
  const base = await temporaryDirectory();
  const { ctx, commands } = fakeContext(base, {
    sessionTitle: {
      get() {
        return { title: "typed" };
      },
      rename() {
        return { title: "typed" };
      },
    },
  });
  apply(ctx, { appDataRoot: path.join(base, ".paperloop") });
  const help = commands.find((definition) => definition.name === "paperloop_help");
  const agent = {
    id: "session-1",
    session: {
      events: [],
      snapshotEvents() {
        return [{ type: "system/message" }];
      },
      append() {
        throw new Error("the log rejects this event");
      },
    },
  };
  const signal = new AbortController().signal;

  const result = await help.handler({ agent, rawInput: "", signal });

  assert.equal(result.kind, "success");
  assert.match(result.text, /Surface notice: not written \(the log rejects this event\)/u);
});

/**
 * Load the client module one time and return its plugin API.
 *
 * The browser script runs once for each module instance, so the test keeps the loaded API and
 * gives each call a fresh set of stub registrations.
 */
let cachedClientApi;

async function loadClientApi(stubReact) {
  let definition;
  const previousLoad = globalThis.window.__ModuleLoader__.load;
  globalThis.window.__ModuleLoader__.load = (value) => {
    definition = value;
  };
  await import("../client/index.js");
  globalThis.window.__ModuleLoader__.load = previousLoad;
  cachedClientApi = definition.factory((name) => (name === "react" ? stubReact : {}));
  return cachedClientApi;
}

/**
 * Render one client card with stub React elements.
 *
 * The client module is a browser script, so the test gives it a stub module loader, a stub
 * document, and stub React elements. The accessor returns the plain description of one rendered
 * card, which the test can compare without a browser.
 */
async function renderClientCard(node, options = {}) {
  const registrations = [];
  const injected = [];
  const handlers = new Map();
  const sources = [];
  const prompts = [];
  const renamed = [];
  const executions = [];
  const stubReact = {
    createElement: (type, props, ...children) => {
      if (typeof type === "function") {
        return type({ ...(props ?? {}), children });
      }
      return { type, props: props ?? {}, children };
    },
    useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
    useEffect: () => {},
    useCallback: (handler) => handler,
    useMemo: (compute) => compute(),
    Fragment: "Fragment",
  };
  let definition;
  globalThis.document = {
    querySelector() {
      return null;
    },
    createElement() {
      return { dataset: {}, appendChild() {}, remove() {} };
    },
    head: { appendChild() {} },
  };
  globalThis.window = {
    __ModuleLoader__: {
      load(value) {
        definition = value;
      },
    },
  };
  const api =
    cachedClientApi === undefined
      ? await loadClientApi(stubReact)
      : cachedClientApi;
  const previousFetch = globalThis.fetch;
  if (options.state !== undefined) {
    globalThis.fetch = async () => ({
      json: async () => ({ ok: true, value: options.state }),
    });
  }
  api.apply({
    slots: {
      inject: (_name, factory) => {
        factory();
      },
      register: (options, component) => {
        registrations.push({ options, component });
        return () => {};
      },
    },
    on: (name, handler) => {
      handlers.set(name, handler);
      return () => {};
    },
    inject: (names, callback) => {
      injected.push(names);
      callback({
        effect: (callback) => {
          callback();
          return () => {};
        },
        get: (name) => {
          if (name === "inputTriggers") {
            return {
              registerSource: (source) => {
                sources.push(source);
                return () => {};
              },
            };
          }
          if (name === "remote") {
            return {
              commands: {
                execute: async (_sessionId, line) => {
                  executions.push(line);
                  return {
                    ok: true,
                    value: {
                      result: {
                        kind: "success",
                        text: "PaperLoop help\nSeven stages.",
                      },
                    },
                  };
                },
              },
            };
          }
          if (name === "sessions") {
            return {
              binding: () => ({
                session: {
                  getSnapshot: () => ({ blank: options.blank === true }),
                  prompt: async (content, mode) => {
                    prompts.push({ content, mode });
                    return { ok: true, value: { accepted: true } };
                  },
                  rename: async (title) => {
                    renamed.push(title);
                    return { ok: true, value: { title, seq: 1 } };
                  },
                },
              }),
              list: () => ({ byId: {} }),
            };
          }
          return undefined;
        },
      });
    },
  });
  if (options.state !== undefined) {
    await new Promise((resolve) => setImmediate(resolve));
    globalThis.fetch = previousFetch;
  }
  delete globalThis.document;
  delete globalThis.window;
  const source = sources[0];
  const card = registrations.find((entry) => entry.options.name === "conversation.chat.commandview");
  assert.ok(card !== undefined, "the client registers no command card");
  const keys = registrations
    .filter((entry) => entry.options.name === "conversation.chat.commandview")
    .map((entry) => entry.options.key);
  const slots = registrations.map((entry) => ({
    name: entry.options.name,
    id: entry.options.id,
  }));
  const view = registrations.find(
    (entry) => entry.options.name === "conversation.view",
  );
  return {
    keys,
    slots,
    injected,
    source,
    prompts,
    renamed,
    executions,
    injected,
    handlers,
    view: view === undefined ? undefined : view.component,
    rendered: JSON.stringify(card.component({ node })),
  };
}

test("the first command of a session without a turn starts the first turn", async () => {
  const { source, injected, prompts, renamed, executions } = await renderClientCard(
    {},
    { blank: true },
  );
  assert.ok(
    injected.some((names) => names.includes("sessions")),
    "the slash source does not inject the sessions service",
  );
  const claim = await source.matchEnter({ sessionId: "session-1" }, "/paperloop_help", undefined, {
    attachments: 0,
  });
  const outcome = await claim.claim.submit("", undefined, []);

  assert.equal(outcome.kind, "success");
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].mode, "queue");
  assert.deepEqual(prompts[0].content, [{ type: "text", text: "/paperloop_help" }]);
  assert.deepEqual(renamed, ["PaperLoop: paperloop_help"]);
  assert.deepEqual(executions, [], "a blank session must not run the command before its first turn");
});

test("a command in a session with a transcript runs on the host command runtime", async () => {
  const { source, prompts, executions } = await renderClientCard({}, { blank: false });
  const claim = await source.matchEnter({ sessionId: "session-1" }, "/paperloop_help", undefined, {
    attachments: 0,
  });
  const outcome = await claim.claim.submit("", undefined, []);

  assert.equal(outcome.kind, "success");
  assert.equal(outcome.text, undefined);
  assert.deepEqual(prompts, []);
  assert.deepEqual(executions, ["/paperloop_help "]);
});

test("the client registers a card for each paperloop command", async () => {
  const { keys } = await renderClientCard({ name: "paperloop_help", outcome: null });
  assert.deepEqual(keys, [
    "paperloop",
    "paperloop_forward",
    "paperloop_validate",
    "paperloop_test",
    "paperloop_feedback",
    "paperloop_backward",
    "paperloop_help",
    "paperloop_clear_appdata",
    "paperloop_import_appdata",
    "paperloop_export_appdata",
  ]);
});

test("the client card shows the state and the workspace of one run", async () => {
  const { rendered } = await renderClientCard({
    kind: "command",
    name: "paperloop_validate",
    args: " paper.pdf",
    outcome: {
      kind: "success",
      text: [
        "The validation pass scored 1 paper(s) with mean loss 0.8125.",
        "Loss: 0.8125",
        "Elapsed: 12.4s",
        "session-1f2e: kept. Workspace: /w/paper",
        "App data: /home/user/.dsh-aiaa5032-paperloop",
      ].join("\n"),
    },
  });
  assert.match(rendered, /PaperLoop/u);
  assert.match(rendered, /"done"/u);
  assert.match(rendered, /elapsed 12\.4s/u);
  assert.match(rendered, /loss 0\.8125/u);
  assert.match(rendered, /session-1f2e/u);
  assert.match(rendered, /"\/w\/paper"/u);
  assert.match(rendered, /\.dsh-aiaa5032-paperloop/u);
});

/**
 * Build one temporary app-data tree for the browser state test.
 *
 * The tree holds two parameters versions, two loss records, one scorecard, one pending
 * evolution plan, and one running session. Every file matches the shape that the service writes.
 */
async function buildUiAppData() {
  const appData = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-ui-"));
  const write = async (file, value) => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(value, null, 2), "utf8");
  };
  await write(path.join(appData, "configs_rw", "v0", "CHECKPOINT.json"), {
    schemaVersion: 1,
    version: 0,
    parent: null,
    kind: "seed",
    sessionId: "",
    trainingLoss: null,
    validationLoss: null,
    note: "seed",
    at: "2026-01-01T00:00:00.000Z",
  });
  await write(path.join(appData, "configs_rw", "v1", "CHECKPOINT.json"), {
    schemaVersion: 1,
    version: 1,
    parent: 0,
    kind: "gradient",
    sessionId: "session-a",
    trainingLoss: 0.42,
    validationLoss: 0.31,
    note: "first gradient",
    at: "2026-01-02T00:00:00.000Z",
  });
  await write(path.join(appData, "evals", "pending", "session-a", "loss.json"), {
    schemaVersion: 1,
    sessionId: "session-a",
    split: "train",
    configVersion: 1,
    loss: 0.42,
    scoredTasks: 5,
    unsupportedTasks: [],
    at: "2026-01-02T01:00:00.000Z",
  });
  await write(path.join(appData, "evals", "validated", "session-b", "loss.json"), {
    schemaVersion: 1,
    sessionId: "session-b",
    split: "validation",
    configVersion: 1,
    loss: 0.31,
    scoredTasks: 5,
    unsupportedTasks: [],
    at: "2026-01-03T01:00:00.000Z",
  });
  await write(path.join(appData, "evals", "validated", "session-b", "scores.json"), {
    schemaVersion: 1,
    kind: "deterministic-audit",
    sessionId: "session-b",
    generatedAt: "2026-01-03T02:00:00.000Z",
    ok: false,
    metrics: [
      { name: "task_completion_rate", value: 1, target: 1, unit: "ratio", ok: true, detail: "ok" },
      { name: "asset_validity_rate", value: 0.6, target: 0.95, unit: "ratio", ok: false, detail: "low" },
    ],
    artifacts: [],
  });
  await write(path.join(appData, "evolutions", "pending", "session-a", "plan.json"), {
    schemaVersion: 1,
    sessionId: "session-a",
    topic: "attention",
    baseVersion: 1,
    loss: 0.42,
    createdAt: "2026-01-02T02:00:00.000Z",
  });
  await write(path.join(appData, "evolutions", "pending", "session-a", "session.json"), {
    schemaVersion: 1,
    sessionId: "session-a",
    topic: "attention",
    baseVersion: 1,
    loss: 0.42,
    proposedChanges: ["runtime: shorten the stage prompt"],
  });
  await write(path.join(appData, "sessions", "session-a", "session.json"), {
    schemaVersion: 1,
    sessionId: "session-a",
    topic: "attention",
    paper: "/papers/attention.pdf",
    paperFileName: "attention.pdf",
    workspace: "/workspace/attention",
    repo: "",
    status: "running",
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-02T03:00:00.000Z",
    evaluationDirectory: path.join(appData, "evals", "pending", "session-a"),
    evolutionDirectory: path.join(appData, "evolutions", "pending", "session-a"),
    stages: [{ stage: "runtime_setup", status: "ok", summary: "the runtime is ready" }],
    summary: "a run",
  });
  await write(path.join(appData, "sessions", "session-a", "state.json"), {
    schemaVersion: 1,
    sessionId: "session-a",
    status: "running",
    currentStage: "reproduction_code",
    updatedAt: "2026-01-02T03:00:00.000Z",
    stages: {
      runtime_setup: {
        id: "runtime_setup",
        status: "ok",
        attempts: 1,
        startedAt: "2026-01-02T01:00:00.000Z",
        finishedAt: "2026-01-02T01:00:10.000Z",
        summary: "ready",
        error: "",
        artifacts: [],
      },
      reproduction_code: {
        id: "reproduction_code",
        status: "running",
        attempts: 1,
        startedAt: "2026-01-02T01:00:10.000Z",
        finishedAt: "",
        summary: "",
        error: "",
        artifacts: [],
      },
    },
  });
  return appData;
}

test("the host state projection carries the versions, the losses, and the scorecards", async () => {
  const { readUiState } = await import("../lib/uiState.js");
  const appData = await buildUiAppData();
  try {
    const state = await readUiState(appData, { runtime_setup: 600 });
    assert.equal(state.parametersVersion, 1);
    assert.equal(state.bestVersion, 1);
    assert.equal(state.bestValidationLoss, 0.31);
    assert.equal(state.lastLoss.train, 0.42);
    assert.equal(state.lastLoss.validation, 0.31);
    assert.equal(state.lastLoss.test, null);
    assert.deepEqual(state.splits, { pending: 1, applied: 0, validated: 1, tested: 0 });
    assert.equal(state.checkpoints.length, 2);
    assert.equal(state.pending.length, 1);
    assert.equal(state.pending[0].proposedChanges[0], "runtime: shorten the stage prompt");
    assert.equal(state.running?.sessionId, "session-a");
    const first = state.running.stages.find((stage) => stage.id === "runtime_setup");
    assert.equal(first?.limitSeconds, 600);
    assert.equal(first?.seconds, 10);
    const current = state.running.stages.find((stage) => stage.id === "reproduction_code");
    assert.equal(current?.status, "running");
    assert.equal(state.scorecards.length, 1);
    assert.equal(state.scorecards[0].metrics.length, 2);
  } finally {
    await fs.rm(appData, { recursive: true, force: true });
  }
});

test("the client card draws the loss line, the heatmap, and the new slots", async () => {
  const state = {
    appData: "/tmp/app",
    generatedAt: "2026-01-03T02:00:00.000Z",
    parametersVersion: 1,
    bestVersion: 1,
    bestValidationLoss: 0.31,
    lastLoss: { train: 0.42, validation: 0.31, test: null },
    losses: [
      { sessionId: "s0", split: "validation", configVersion: 0, loss: 0.55, at: "2026-01-01T00:00:00Z" },
      { sessionId: "s1", split: "validation", configVersion: 1, loss: 0.31, at: "2026-01-02T00:00:00Z" },
    ],
    checkpoints: [{ version: 1, kind: "gradient", trainingLoss: 0.42, validationLoss: 0.31, at: "" }],
    splits: { pending: 1, applied: 0, validated: 1, tested: 0 },
    pending: [],
    sessions: [],
    running: null,
    scorecards: [
      {
        sessionId: "session-b",
        split: "validated",
        ok: false,
        generatedAt: "2026-01-03T02:00:00.000Z",
        metrics: [
          { name: "task_completion_rate", value: 1, target: 1, unit: "ratio", ok: true, detail: "ok" },
          { name: "asset_validity_rate", value: 0.6, target: 0.95, unit: "ratio", ok: false, detail: "low" },
        ],
      },
    ],
  };
  const { slots, rendered } = await renderClientCard(
    {
      name: "paperloop_validate",
      args: " paper.pdf",
      outcome: { kind: "success", text: "The validation pass scored 1 paper(s)." },
    },
    { state },
  );
  assert.ok(
    slots.some((slot) => slot.name === "conversation.view" && slot.id === "paperloop"),
    "the client registers no PaperLoop view tab",
  );
  assert.equal(
    slots.some((slot) => slot.name === "conversation.composer.dock"),
    false,
    "the client still registers a panel below the composer",
  );
  assert.match(rendered, /dshpl-spark/u);
  assert.match(rendered, /dshpl-heat/u);
  assert.match(rendered, /best 0\.3100/u);
});

test("the slash source injects the commands Remote it reads", async () => {
  const { injected } = await renderClientCard({ name: "paperloop_help", outcome: null });
  const names = injected.flat();
  assert.ok(names.includes("inputTriggers"), "the source does not inject the trigger registry");
  assert.ok(names.includes("remote.commands"), "the source does not inject the commands Remote");
});

test("the PaperLoop view fills the toolbar width and scrolls vertically", async () => {
  const source = await readFile(new URL("../client/index.js", import.meta.url), "utf8");
  const page = source.slice(source.indexOf(".dshpl-dash.dshpl-dash-page {"));
  const rules = page.slice(0, page.indexOf("}"));

  assert.match(rules, /width: 100%;/u);
  assert.match(rules, /box-sizing: border-box;/u);
  assert.match(rules, /padding: 12px 28px 16px 20px;/u);
  assert.match(rules, /overflow-y: auto;/u);
  assert.match(rules, /overflow-x: hidden;/u);
  assert.match(rules, /min-height: 0;/u);
});

test("the PaperLoop view root claims its own scroll so the wheel reaches the page", async () => {
  const source = await readFile(new URL("../client/index.js", import.meta.url), "utf8");
  const frame = source.slice(source.indexOf(".dshpl-view {"));
  const rules = frame.slice(0, frame.indexOf("}"));

  // The host gives the view column a definite height only for a view that declares the
  // overlay attribute. Without the frame, the page height resolves against an automatic
  // parent, the page never overflows, and the mouse wheel scrolls nothing.
  assert.match(rules, /flex-direction: column;/u);
  assert.match(rules, /height: 100%;/u);
  assert.match(rules, /min-height: 0;/u);
  assert.match(rules, /overflow: hidden;/u);
  assert.match(rules, /padding-bottom: calc\(var\(--dsh-composer-height/u);
  assert.match(source, /"data-conversation-composer-overlay": ""/u);
  assert.match(
    source,
    /className: "dshpl-view", "data-conversation-composer-overlay": ""/u,
  );
});

test("the PaperLoop view draws the state and no composer panel exists", async () => {
  const { view } = await renderClientCard({ name: "paperloop_help", outcome: null });
  assert.ok(typeof view === "function", "the client registers no PaperLoop view");
  const rendered = JSON.stringify(view());
  assert.match(rendered, /PaperLoop/u);
  assert.match(rendered, /dshpl-dash-page/u);
  assert.match(rendered, /dshpl-view/u);
  assert.match(rendered, /data-conversation-composer-overlay/u);
});

test("the PaperLoop view draws the live pass, the task loss, and the measured effect", async () => {
  const state = {
    appData: "C:\\app-data",
    generatedAt: "2026-11-22T10:00:00.000Z",
    refreshSeconds: 5,
    stallLimit: 2,
    parametersVersion: 3,
    bestVersion: 2,
    bestValidationLoss: 0.1644,
    lastLoss: { train: 0.1792, validation: 0.1644, test: 0.1397 },
    losses: [],
    breakdowns: [
      {
        sessionId: "20261122T101500_attention_0",
        split: "train",
        configVersion: 2,
        loss: 0.1792,
        spread: 0.32,
        scoredTasks: 5,
        tasks: [
          { task: 1, loss: 0.0, unsupported: false },
          { task: 2, loss: 0.32, unsupported: false },
        ],
        aspectMeans: { completion: 4.4, depth: 3.8 },
        at: "2026-11-22T10:20:00.000Z",
      },
    ],
    backwardPasses: [
      {
        sessionId: "20261122T101500_attention_0",
        fromVersion: 2,
        toVersion: 3,
        trainingLoss: 0.1792,
        at: "2026-11-22T10:30:00.000Z",
        changes: ["Name one testable claim in the reproduction report."],
      },
    ],
    effects: [
      {
        sessionId: "20261122T101500_attention_0",
        split: "train",
        configVersion: 3,
        subagent: "researcher",
        targetMetric: "task_completion_rate",
        expectedDirection: "up",
        expectedChange: 0.1,
        before: 0.4,
        after: 0.6,
        delta: 0.2,
        matched: true,
        at: "2026-11-22T11:00:00.000Z",
      },
    ],
    live: [
      {
        sessionId: "20261122T113000_attention_1",
        split: "validation",
        status: "running",
        currentStage: "reproduction_report",
        currentStageLabel: "Reproduction report",
        stageSeconds: 30,
        stageLimitSeconds: 240,
        stageProgress: 0.125,
        elapsedSeconds: 300,
        deadlineSeconds: 864,
        passProgress: 0.347,
      },
    ],
    running: "20261122T113000_attention_1",
    stageOrder: ["runtime_setup"],
    splits: { pending: 1, applied: 1, validated: 2, tested: 1 },
    pending: [],
    checkpoints: [],
    scorecards: [],
    sessions: [],
  };
  const { view } = await renderClientCard({ name: "paperloop_help", outcome: null }, { state });
  const rendered = JSON.stringify(view());
  assert.match(rendered, /Live passes/u);
  assert.match(rendered, /Reproduction report/u);
  assert.match(rendered, /dshpl-bar-fill/u);
  assert.match(rendered, /task 2/u);
  assert.match(rendered, /spread/u);
  assert.match(rendered, /Backward passes/u);
  assert.match(rendered, /Name one testable claim in the reproduction report\./u);
  assert.match(rendered, /Measured effects/u);
  assert.match(rendered, /task_completion_rate|TCR/u);
  assert.match(rendered, /dshpl-effect-ok/u);
  assert.match(rendered, /refresh 5s/u);
});

test("one applied change has a measured effect and reaches the learning evidence", async () => {
  const appData = await temporaryDirectory();
  const sessionId = "20261122T120000_attention_0";
  const writeScorecard = async (split, configVersion, generatedAt, value, burden = 0.5) => {
    const directory = path.join(appData, "evals", split, sessionId);
    await fs.mkdir(directory, { recursive: true });
    await writeJsonFile(path.join(directory, "scores.json"), {
      sessionId,
      generatedAt,
      configVersion,
      ok: true,
      metrics: [
        {
          name: "prompt_maturity",
          value,
          target: 0.9,
          unit: "ratio",
          ok: value >= 0.9,
          detail: "The mean share of the append-only prompt growth.",
        },
        {
          name: "configs_maturity",
          value: burden,
          target: 0.9,
          unit: "ratio",
          ok: burden >= 0.9,
          detail: "The share of the read-write configuration growth.",
        },
      ],
      artifacts: [],
    });
  };

  // The scorecard of the pass before the change states the value before the change.
  await writeScorecard("pending", 0, "2026-11-22T10:00:00.000Z", 0.4);
  const change = {
    subagent: "researcher",
    change: "Name one testable claim in the reproduction report.",
    targetMetric: "prompt_maturity",
    expectedDirection: "up",
    expectedChange: 0.1,
    before: 0.4,
  };
  const plan = {
    schemaVersion: 1,
    sessionId,
    topic: "attention",
    baseVersion: 0,
    configVersion: 1,
    appliedAt: "2026-11-22T10:30:00.000Z",
    changes: [change],
  };
  await appendAppliedPlan(appData, plan);
  const pending = await appendPendingEffects(appData, plan, "train");
  assert.equal(pending.length, 1);
  assert.equal(pending[0].after, null);
  assert.equal(pending[0].matched, false);
  assert.equal(pending[0].before, 0.4);

  // The effect stays unmeasured until a pass of the same split runs on the new version.
  assert.deepEqual(await resolvePendingEffects(appData, "train", 0), []);
  assert.equal((await readEffects(appData))[0].after, null);

  await writeScorecard("pending", 1, "2026-11-22T11:00:00.000Z", 0.6);
  const resolved = await resolvePendingEffects(appData, "train", 1);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].after, 0.6);
  assert.equal(resolved[0].delta, 0.2);
  assert.equal(resolved[0].matched, true);
  assert.equal((await readEffects(appData)).length, 1);
  assert.equal((await readAppliedPlans(appData)).length, 1);

  // One change that moves the wrong way is a miss and the evidence says so.
  const missed = {
    ...change,
    targetMetric: "configs_maturity",
    expectedDirection: "down",
    expectedChange: 0.5,
    before: 1.0,
  };
  await appendPendingEffects(appData, { ...plan, configVersion: 2, changes: [missed] }, "train");
  await writeScorecard("pending", 2, "2026-11-22T12:00:00.000Z", 0.9, 1.4);
  const second = await resolvePendingEffects(appData, "train", 2);
  assert.equal(second.length, 1);
  assert.equal(second[0].matched, false);

  const evidence = await learningEvidence(appData, sessionId, 2);
  const text = evidence.join("\n");
  assert.match(text, /Measured effects of earlier changes/u);
  assert.match(text, /prompt_maturity/u);
  assert.match(text, /missed the intended direction/u);
});

test("the language argument replaces the default specification of one pass", () => {
  const named = extractLanguageSpecification([
    "papers/alpha.pdf",
    "--language",
    "Simplified Technical Chinese",
    "papers/beta.pdf",
  ]);
  assert.equal(named.language, "Simplified Technical Chinese");
  assert.deepEqual(named.words, ["papers/alpha.pdf", "papers/beta.pdf"]);
  const joined = extractLanguageSpecification(["papers/alpha.pdf", "--language=ACM academic US English"]);
  assert.equal(joined.language, "ACM academic US English");
  assert.deepEqual(joined.words, ["papers/alpha.pdf"]);
  const absent = extractLanguageSpecification(["papers/alpha.pdf"]);
  assert.equal(absent.language, undefined);
  assert.deepEqual(absent.words, ["papers/alpha.pdf"]);
  assert.match(DEFAULT_PAPERLOOP_CONFIG.language, /ASD-STE100/);
  assert.deepEqual(validatePaperLoopConfig({ ...DEFAULT_PAPERLOOP_CONFIG, language: " " }).length, 1);
});

test("the hygiene scan reports a temporary directory and keeps a required artifact", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-hygiene-"));
  try {
    for (const name of [".tmp", "__pycache__", "node_modules", ".venv", ".git"]) {
      await fs.mkdir(path.join(root, name), { recursive: true });
    }
    await fs.mkdir(path.join(root, "source", ".pytest_cache"), { recursive: true });
    await fs.writeFile(path.join(root, "source", "main.py"), "print(1)", "utf8");
    await fs.writeFile(path.join(root, "source", "main.pyc"), "x", "utf8");
    await fs.writeFile(path.join(root, "source", ".gitignore"), "inputs/", "utf8");
    await fs.writeFile(path.join(root, "source", "run.tmp"), "x", "utf8");

    assert.equal(isTemporaryDirectoryName(".tmp"), true);
    assert.equal(isTemporaryDirectoryName(".venv"), true);
    assert.equal(isTemporaryDirectoryName("__pycache__"), true);
    assert.equal(isTemporaryDirectoryName("node_modules"), true);
    assert.equal(isTemporaryDirectoryName(".git"), false);
    assert.equal(isTemporaryDirectoryName("source"), false);
    assert.equal(isTemporaryFileName("run.tmp"), true);
    assert.equal(isTemporaryFileName("main.pyc"), true);
    assert.equal(isTemporaryFileName(".DS_Store"), true);
    assert.equal(isTemporaryFileName(".gitignore"), false);
    assert.equal(isTemporaryFileName("main.py"), false);

    const leftovers = await temporaryLeftovers([root]);
    const found = leftovers.map((leftover) => leftover.relativePath);
    assert.deepEqual(found, [
      ".tmp/",
      ".venv/",
      "__pycache__/",
      "node_modules/",
      "source/.pytest_cache/",
      "source/main.pyc",
      "source/run.tmp",
    ]);
    for (const leftover of leftovers) {
      assert.ok(leftover.reason.includes("temporary") || leftover.reason.includes("scratch"));
      assert.ok(leftover.kind === "directory" || leftover.kind === "file");
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("a clean workspace produces no hygiene problem and the root is the paper workspace", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-hygiene-clean-"));
  try {
    const workspace = path.join(root, "workspace");
    const appData = path.join(root, "app-data");
    await fs.mkdir(appData, { recursive: true });
    const layout = buildLayout(appData, workspace);
    for (const directory of hygieneRoots(layout)) {
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(path.join(directory, "keep.py"), "print(1)", "utf8");
    }
    assert.deepEqual(hygieneRoots(layout), [layout.workspace]);
    assert.deepEqual(await workspaceHygieneProblems(layout), []);

    await fs.mkdir(path.join(layout.reproductionSource, ".tmp"), { recursive: true });
    const problems = await workspaceHygieneProblems(layout);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /a workspace without a leftover temporary path/u);
    assert.match(problems[0], /reproduction\/code\/source\/\.tmp\//u);
    assert.deepEqual(await deleteLeftovers(layout), ["reproduction/code/source/.tmp/"]);
    assert.equal(await exists(path.join(layout.reproductionSource, ".tmp")), false);
    assert.deepEqual(await workspaceHygieneProblems(layout), []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("the session environment shares one runtime and stays inside the write roots", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-environment-"));
  try {
    const workspace = path.join(root, "deep", "paper workspace", "session_1");
    const layout = buildLayout(path.join(root, "app-data"), workspace, 0, "20261121T054601_1 a/b");
    assert.equal(path.dirname(layout.temporaryRoot), path.resolve(os.tmpdir()));
    assert.match(path.basename(layout.temporaryRoot), /^paperloop-/u);
    assert.ok(layout.temporaryRoot.length < 80);
    assert.equal(safePathSegment("0 a/b:"), "0_a_b_");
    assert.equal(safePathSegment("..."), "_session");

    const variables = sessionEnvironmentVariables(layout);
    const names = variables.map((variable) => variable.name);
    for (const required of ["UV_PROJECT_ENVIRONMENT", "UV_CACHE_DIR", "PIP_CACHE_DIR"]) {
      assert.ok(names.includes(required), required);
    }
    const temporary = layout.temporaryRoot.replaceAll("\\", "/");
    const environment = layout.runtimeEnvironment.replaceAll("\\", "/");
    const cache = layout.sharedCache.replaceAll("\\", "/");
    assert.equal(environment, layout.workspace.replaceAll("\\", "/") + "/runtime/.venv");
    for (const variable of variables) {
      assert.ok(isInsideWriteRoots(layout, variable.value), variable.name);
      const expected = variable.name === "UV_PROJECT_ENVIRONMENT" ? environment : cache;
      assert.ok(variable.value.startsWith(expected), variable.name);
    }
    assert.equal(isInsideWriteRoots(layout, "C:/Users/other/AppData/Local/uv"), false);
    assert.equal(isInsideWriteRoots(layout, "%LOCALAPPDATA%/uv/envs/timevae"), false);
    assert.equal(isInsideWriteRoots(layout, "../elsewhere/.venv"), false);

    const commands = renderSessionEnvironmentCommands(layout);
    assert.match(commands, /export UV_PROJECT_ENVIRONMENT="/u);
    assert.match(commands, /# PowerShell:/u);

    await prepareSessionEnvironment(layout);
    assert.equal(await exists(layout.sharedCache), true);
    assert.equal(await exists(layout.runtimeDirectory), true);

    await fs.mkdir(layout.workspace, { recursive: true });
    await fs.writeFile(
      path.join(layout.workspace, "run.sh"),
      'export UV_PROJECT_ENVIRONMENT="C:/Users/other/AppData/Local/uv/envs/timevae"',
      "utf8",
    );
    await fs.writeFile(
      path.join(layout.workspace, "run.ps1"),
      '$env:UV_CACHE_DIR = "%LOCALAPPDATA%/uv/cache"',
      "utf8",
    );
    await fs.writeFile(
      path.join(layout.workspace, "clean.sh"),
      `export UV_PROJECT_ENVIRONMENT="${temporary}/environment"`,
      "utf8",
    );
    await fs.writeFile(
      path.join(layout.workspace, "run.cmd"),
      "set VIRTUAL_ENV=C:\\Program Files\\Other\\venv",
      "utf8",
    );
    await fs.writeFile(
      path.join(layout.workspace, "keep.cmd"),
      `set VIRTUAL_ENV=${temporary}\\environment`,
      "utf8",
    );
    await fs.mkdir(path.join(layout.workspace, ".venv"), { recursive: true });
    await fs.writeFile(
      path.join(layout.workspace, ".venv", "activate.sh"),
      "export VIRTUAL_ENV=/home/other/.venv",
      "utf8",
    );

    const problems = await externalEnvironmentProblems(layout);
    assert.equal(problems.length, 3, problems.join(" | "));
    assert.ok(problems.some((problem) => problem.includes("`run.sh` line 1")), problems.join(" | "));
    assert.ok(problems.some((problem) => problem.includes("`run.ps1` line 1")), problems.join(" | "));
    const spaced = problems.find((problem) => problem.includes("`run.cmd` line 1"));
    assert.ok(spaced !== undefined, problems.join(" | "));
    assert.equal(
      spaced.includes("C:/Program Files/Other/venv"),
      true,
      `the scan truncated a legal path: ${spaced}`,
    );
    assert.equal(problems.some((problem) => problem.includes("`keep.cmd`")), false);

    const cleaned = await cleanupSessionTemporaryPaths(layout);
    assert.equal(cleaned.removedEnvironmentRoot, true);
    assert.deepEqual(cleaned.removedWorkspacePaths, [".venv/"]);
    assert.equal(await exists(layout.temporaryRoot), false);
    assert.equal(await exists(path.join(layout.workspace, ".venv")), false);
    assert.equal(await removeSessionEnvironment(layout), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("the cleanup keeps the app data directory that sits inside the workspace", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-protect-"));
  try {
    const appData = path.join(base, ".paperloop");
    const plan = path.join(appData, "evolutions", "pending", "session-1", "plan.json");
    await fs.mkdir(path.dirname(plan), { recursive: true });
    await fs.writeFile(plan, "{}", "utf8");

    const session = buildLayout(appData, path.join(base, "session-1"), 0, "session-1");
    await fs.mkdir(path.join(session.workspace, ".venv"), { recursive: true });
    const sessionLeftovers = await workspaceLeftovers(session);
    assert.deepEqual(
      sessionLeftovers.map((leftover) => leftover.relativePath),
      [".venv/"],
    );
    assert.deepEqual(await deleteLeftovers(session), [".venv/"]);
    assert.deepEqual(await workspaceLeftovers(session), []);
    assert.equal(await exists(plan), true);

    const fallback = buildLayout(appData, base, 0, "session-2");
    await fs.mkdir(path.join(base, ".venv"), { recursive: true });
    assert.deepEqual(await deleteLeftovers(fallback), []);
    assert.equal(await exists(path.join(base, ".venv")), true);
    assert.equal(await exists(plan), true);
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("the stage prompt states the write boundary and the exports", async () => {
  const base = path.join(os.tmpdir(), "paperloop-boundary-prompt");
  const layout = buildLayout(path.join(base, "app"), path.join(base, "workspace"), 0, "session-a");
  const text = renderStagePrompt({
    stage: STAGE_BY_ID["runtime_setup"],
    config: defaultSubagentConfig("runtime"),
    rsi: DEFAULT_RSI_CONFIG,
    paperloop: DEFAULT_PAPERLOOP_CONFIG,
    layout,
    sessionId: "session-a",
    configVersion: 1,
    nextConfigVersion: 0,
    attempt: 1,
    maxAttempts: 3,
    timeLimitSeconds: 120,
    paper: "papers/alpha.pdf",
    split: "train",
    feedback: [],
    repository: "",
    previousStages: [],
    interventions: [],
    extraNotes: [],
    language: DEFAULT_PAPERLOOP_CONFIG.language,
  });
  assert.match(text, /## Write boundary/u);
  assert.match(text, /export UV_PROJECT_ENVIRONMENT=/u);
  assert.match(text, /Session temporary root/u);
  assert.match(text, /- Current workspace: /u);
  assert.match(text, /- Paper workspace: /u);
  assert.match(text, /write_boundary/u);
});

test("the write boundary stays a best-effort instruction and an advisory audit row", () => {
  const rule = stageRequirements("runtime_setup").find((entry) => entry.id === "write_boundary");
  assert.ok(rule !== undefined);
  assert.match(rule.statement, /best-effort/u);
  const prompt = `${WRITE_BOUNDARY_RULES}
${CORE_PROMPT}`;
  assert.match(prompt, /~\/\.dsh-aiaa5032-paperloop/u);
  assert.match(prompt, /current workspace is the workspace of the session/u);
  assert.match(prompt, /paper workspace is the subdirectory of the current workspace/u);
  assert.match(prompt, /<timestamp>_<paper_stem>_<rerun_count>/u);
  const text = renderAuditMarkdown({
    sessionId: "session-a",
    generatedAt: "2026-12-09T00:00:00.000Z",
    ok: true,
    metrics: [],
    artifacts: [
      { name: "input", ok: true, detail: "The session input names a paper." },
      {
        name: "write_boundary",
        ok: false,
        advisory: true,
        detail: "A workspace file points an environment variable outside the write roots.",
      },
    ],
  });
  assert.match(text, /\| write_boundary \| note \(advisory\) \|/u);
  assert.match(text, /\| input \| pass \|/u);
  assert.equal(/\| write_boundary \| fail \|/u.test(text), false);
});

/** Build one evaluation document with the five named task scores. */
function evaluationDocument(sessionId, scores) {
  const tasks = scores.map((score, index) => ({
    task: index + 1,
    stage: "self_eval",
    product: `task ${index + 1}`,
    qualityScore: score,
    quality: {
      completion: score,
      correctness: score,
      depth: score,
      presentation: score,
      reproducibility: score,
    },
    criticalEvaluation: "The recorded evidence supports the score.",
    humanHours: 1,
    humanHoursReason: "One hour.",
    evidence: [],
  }));
  return {
    schemaVersion: EVALUATION_SCHEMA_VERSION,
    sessionId,
    scope: "one paper",
    tasks,
    totals: { humanHours: 5, humanHoursMethod: "estimated" },
    metrics: {
      taskCompletionRate: 1,
      humanInterventionBurden: 0,
      delegationCompletionCostMinutes: 10,
    },
  };
}

/** Build one loss record for the learning tests. */
function lossRecord(sessionId, configVersion, loss, scores) {
  const document = evaluationDocument(sessionId, scores);
  const computation = computeLoss(document, DEFAULT_EVALUATOR_WEIGHTS);
  return {
    schemaVersion: 4,
    sessionId,
    split: "train",
    configVersion,
    paperKey: paperKey("paper.pdf"),
    loss,
    scoredTasks: computation.scoredTasks,
    unsupportedTasks: computation.unsupportedTasks,
    tasks: computation.tasks,
    aspectMeans: computation.aspectMeans,
    aspectWeights: DEFAULT_EVALUATOR_WEIGHTS,
    spread: computation.spread,
    at: new Date().toISOString(),
  };
}

test("the learning record calls a reading provisional until the split holds pairs", () => {
  const policy = DEFAULT_RSI_CONFIG.evaluation;
  const document = evaluationDocument("session_1", [4, 4, 4, 4, 4]);
  const reading = buildLearningRecord({
    document,
    weights: DEFAULT_EVALUATOR_WEIGHTS,
    paperKey: paperKey("paper.pdf"),
    configVersion: 1,
    loss: 0.2,
    history: [],
    reference: [],
    referenceVersion: -1,
    policy,
    rubricHash: "rubric",
  });
  assert.equal(reading.paired.pairs, 0);
  assert.equal(reading.paired.rawDelta, 0);
  assert.equal(reading.verdict, "provisional");
  assert.equal(reading.capability.length, 5);
  assert.ok(reading.capability.every((entry) => entry.score === 0.8));
  assert.ok(reading.capabilityDistance > 0.19 && reading.capabilityDistance < 0.21);
  assert.equal(reading.noise.source, "policy");
  assert.equal(reading.noise.floor, policy.learningNoiseFloor);
  assert.ok(formatLearningLines(reading).some((line) => line.includes("Capability vector")));
});

test("a paired reading shrinks one paper and needs the policy minimum to reach a verdict", () => {
  const policy = { ...DEFAULT_RSI_CONFIG.evaluation, learningMinimumPairs: 2 };
  const reference = [lossRecord("session_0", 0, 0.4, [3, 3, 3, 3, 3])];
  const document = evaluationDocument("session_1", [4, 4, 4, 4, 4]);
  const current = lossRecord("session_1", 1, 0.2, [4, 4, 4, 4, 4]);
  const reading = buildLearningRecord({
    document,
    weights: DEFAULT_EVALUATOR_WEIGHTS,
    paperKey: paperKey("paper.pdf"),
    configVersion: 1,
    loss: 0.2,
    history: [reference[0], current],
    reference,
    referenceVersion: 0,
    policy,
    rubricHash: "rubric",
  });
  assert.equal(reading.paired.pairs, 1);
  assert.equal(reading.paired.rawDelta, -0.2);
  assert.equal(reading.paired.shrunkDelta, shrinkDelta(-0.2, 1, policy.learningPriorItems));
  assert.ok(reading.paired.shrunkDelta > -0.2);
  assert.equal(reading.verdict, "provisional");
  assert.equal(reading.recalibrated, true);
  assert.equal(referenceReadings([reference[0], current], 1).version, 0);
  assert.equal(referenceReadings([current], 1).version, -1);
});

test("the stability test separates a stable change from a change inside the noise floor", () => {
  const policy = DEFAULT_RSI_CONFIG.evaluation;
  const wide = standardErrors(policy.learningNoiseFloor, 3, 3);
  assert.equal(
    stabilityVerdict(-0.3, wide.standardErrorOfDelta, 3, policy).verdict,
    "stable-improvement",
  );
  assert.equal(
    stabilityVerdict(0.3, wide.standardErrorOfDelta, 3, policy).verdict,
    "stable-regression",
  );
  assert.equal(stabilityVerdict(-0.001, wide.standardErrorOfDelta, 3, policy).verdict, "no-change");
  assert.equal(stabilityVerdict(-0.3, wide.standardErrorOfDelta, 1, policy).verdict, "provisional");
  assert.equal(shrinkDelta(-0.3, 3, 2).toFixed(3), "-0.180");
});

test("the noise floor comes from two readings of one paper at one version", () => {
  const policy = DEFAULT_RSI_CONFIG.evaluation;
  const first = lossRecord("session_1", 1, 0.2, [4, 4, 4, 4, 4]);
  const second = { ...first, sessionId: "session_2", loss: 0.24 };
  const measured = noiseFloor([first, second], policy);
  assert.equal(measured.source, "measured");
  assert.equal(measured.repeats, 2);
  assert.ok(measured.floor > 0.01 && measured.floor < 0.04);
  assert.equal(noiseFloor([first], policy).source, "policy");
});

test("the time limit factor is one at the anchor and stays inside the policy range", () => {
  const policy = resolveTimeLimitPolicy(DEFAULT_RSI_CONFIG);
  assert.equal(timeLimitFactor(15, 200, policy), 1);
  assert.equal(timeLimitFactor(30, 200, policy), 1.5);
  assert.equal(timeLimitFactor(15, 100, policy), 1.5);
  assert.equal(timeLimitFactor(60, 50, policy), 4);
  assert.equal(timeLimitFactor(10_000, 1, policy), policy.maximumFactor);
  assert.equal(timeLimitFactor(1, 100_000, policy), policy.minimumFactor);
  const atAnchor = resolveSpeedProfile({ latencyMilliseconds: 15, tokensPerSecond: 200 }, policy);
  assert.equal(atAnchor.factor, 1);
  assert.equal(atAnchor.latencySource, "setting");
  const automatic = resolveSpeedProfile({ latencyMilliseconds: 0, tokensPerSecond: 0 }, policy);
  assert.equal(automatic.factor, 1);
  assert.equal(automatic.latencySource, "anchor");
  assert.equal(scaleTimeLimit(180, 1), 180);
  assert.equal(scaleTimeLimit(180, 1.5), 270);
  assert.deepEqual(readSpeedProfileInput({ latencyMilliseconds: 30, tokensPerSecond: 0 }), {
    latencyMilliseconds: 30,
    tokensPerSecond: 0,
  });
});

test("the setup credit leaves the charged time and the stage budget inside the limit", () => {
  const policy = resolveTimeLimitPolicy(DEFAULT_RSI_CONFIG);
  assert.equal(chargedSeconds(100, 0, policy), 100);
  assert.equal(chargedSeconds(100, 40, policy), 60);
  assert.equal(chargedSeconds(100, 4000, policy), 0);
  assert.equal(chargedSeconds(30, 4000, policy), 0);
  assert.equal(chargedSeconds(100, undefined, policy), 100);
  assert.equal(resolveStageReference("reproduction_code", DEFAULT_RSI_CONFIG, {}, 1.5), 540);
  assert.equal(resolveStageReference("reproduction_code", DEFAULT_RSI_CONFIG), 360);
});

test("the shared runtime writes one manifest and three scripts for each code directory", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-runtime-"));
  try {
    const workspace = path.join(root, "session_1");
    const layout = buildLayout(path.join(root, "app-data"), workspace, 0, "session_1");
    const result = await prepareSharedRuntime(layout);
    assert.equal(result.createdManifest, true);
    assert.equal(await exists(layout.runtimeManifest), true);
    assert.equal(runtimeManifestText().includes("dependencies = []"), true);
    for (const system of ["powershell", "shell", "command"]) {
      const file = runtimeActivationScript(layout.originalCode, system);
      assert.equal(await exists(file), true);
      const text = await readFile(file, "utf8");
      assert.ok(text.includes(layout.runtimeEnvironment.replaceAll("\\", "/")), system);
    }
    assert.equal(runtimeRequiredFiles(layout).length, 13);
    const shellScript = activationScriptText(layout, "shell");
    assert.equal(shellScript.includes("export VIRTUAL_ENV="), true);
    assert.equal(
      shellScript.includes("$VIRTUAL_ENV/Scripts"),
      true,
      "the Git Bash script never reaches the Windows Scripts directory",
    );
    const record = await readRuntimeRecord(layout);
    assert.equal(record?.environment, layout.runtimeEnvironment.replaceAll("\\", "/"));
    await fs.writeFile(layout.runtimeManifest, `${runtimeManifestText()}# extra\n`, "utf8");
    const second = await prepareSharedRuntime(layout);
    assert.equal(second.createdManifest, false);
    const kept = await readFile(layout.runtimeManifest, "utf8");
    assert.ok(kept.includes("# extra"));

    await fs.mkdir(layout.runtimeEnvironment, { recursive: true });
    const leftovers = await workspaceLeftovers(layout);
    assert.deepEqual(leftovers, []);
    assert.equal(protectedHygienePaths(layout).includes(layout.runtimeDirectory), true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});


/**
 * The tests of the three-level loss and the constitutional configuration.
 *
 * These tests read the same built files as the rest of the suite. They check the JSONC reader,
 * the sampling limits, the append-only statement rule, the two loss levels, and the prompt text.
 */

import {
  CONSTITUTION_STATEMENTS,
  appendOnlyProblems,
  appendedStatementCount,
  defaultConstitution,
  defaultLevelOneWeights,
  defaultLossDefinitions,
  defaultLevelTwoWeights,
  levelWeightProblems,
  normalizePromptStatements,
  normalizeSamplingParameters,
  samplingProblems,
  statementIdentityProblems,
} from "../lib/constitution.js";
import { parseJsonc, renderJsonc, stripJsonComments } from "../lib/jsonc.js";
import { ensureLedgerDirectories, ensureSeededDirectories } from "../lib/seed.js";
import {
  buildLevelsRecord,
  levelOneLoss,
  levelTwoLoss,
  measureSubagent,
  readLevelWeights,
} from "../lib/lossLevels.js";

const constitution = defaultConstitution("coder", "Coder");

test("the JSONC reader keeps a comment out of a string and drops a trailing comma", () => {
  const text = [
    "// the header",
    "{",
    '  "url": "http://example.test/a//b", // a trailing comment',
    "  /* a block comment */",
    '  "list": [1, 2, 3,],',
    '  "nested": { "a": 1, },',
    "}",
  ].join("\n");
  const parsed = parseJsonc(text, "the fixture");
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.value.url, "http://example.test/a//b");
  assert.deepEqual(parsed.value.list, [1, 2, 3]);
  assert.equal(stripJsonComments('{"a": "/* not a comment */"}').includes("/* not a comment */"), true);
  assert.equal(parseJsonc("{", "broken").problems.length, 1);
});

test("a generated JSONC file states what a human may change", () => {
  const text = renderJsonc({ a: 1 }, ["the first line", "", "the third line"]);
  assert.ok(text.startsWith("// the first line\n//\n// the third line\n{"));
  assert.equal(parseJsonc(text, "generated").value.a, 1);
});

test("the constitution holds a step size for every sampling parameter", () => {
  const limits = constitution.samplingLimits;
  for (const id of ["temperature", "topP", "presencePenalty", "frequencyPenalty", "maxTokens", "n", "seed", "logprobs", "topLogprobs"]) {
    assert.equal(typeof limits[id].maxStep, "number", id);
    assert.equal(typeof limits[id].minimum, "number", id);
    assert.equal(typeof limits[id].maximum, "number", id);
  }
  assert.equal(constitution.maxPromptAppendCount > 0, true);
  assert.equal(constitution.statements.length, CONSTITUTION_STATEMENTS.length);
});

test("a sampling value that leaves its range or its step fails validation", () => {
  const previous = normalizeSamplingParameters({});
  const inside = normalizeSamplingParameters({ temperature: 0.25 });
  assert.deepEqual(samplingProblems(previous, inside, constitution.samplingLimits), []);
  const withinOneStep = normalizeSamplingParameters({ temperature: 0.29 });
  assert.deepEqual(samplingProblems(inside, withinOneStep, constitution.samplingLimits), []);
  const tooFar = normalizeSamplingParameters({ temperature: 1.9 });
  const problems = samplingProblems(previous, tooFar, constitution.samplingLimits);
  assert.equal(problems.length, 1);
  assert.ok(problems[0].includes("temperature"));
  const clamped = normalizeSamplingParameters({ temperature: 9 }, constitution.samplingLimits);
  assert.equal(clamped.temperature, 2);
  const integer = normalizeSamplingParameters({ maxTokens: 1500.4 }, constitution.samplingLimits);
  assert.equal(Number.isInteger(integer.maxTokens), true);
});

test("the prompt statement list is append-only and counts its growth", () => {
  const seed = normalizePromptStatements([
    { id: "a", text: "the first rule", addedAtVersion: 0 },
    { id: "b", text: "the second rule", addedAtVersion: 0 },
  ]);
  const appended = [
    ...seed,
    { id: "c", text: "the third rule", addedAtVersion: 1 },
  ];
  assert.deepEqual(appendOnlyProblems(seed, appended), []);
  assert.equal(appendedStatementCount(seed, appended), 1);
  assert.equal(appendOnlyProblems(seed, seed.slice(0, 1)).length, 1);
  const rewritten = [{ ...seed[0], text: "a different rule" }, seed[1]];
  assert.equal(appendOnlyProblems(seed, rewritten).length, 1);
  const removed = [seed[1], seed[0]];
  assert.equal(appendOnlyProblems(seed, removed).length, 1);
  assert.equal(statementIdentityProblems([seed[0], seed[0]]).length, 1);
});

test("a loss weight moves by at most its step and the weights of one level sum to one", () => {
  const previous = { a: 0.5, b: 0.5 };
  const fine = { a: 0.45, b: 0.55 };
  assert.deepEqual(levelWeightProblems(previous, fine, 0.1, "the level-1 weights"), []);
  const tooFar = { a: 0.2, b: 0.8 };
  assert.equal(levelWeightProblems(previous, tooFar, 0.1, "the level-1 weights").length >= 1, true);
  const notSummed = { a: 0.4, b: 0.4 };
  assert.equal(levelWeightProblems(previous, notSummed, 0.1, "the level-1 weights").some((p) => p.includes("sum")), true);
});

test("the level losses weight the aspects of one subagent and of the whole system", () => {
  const readings = [
    { aspect: "x", quality: 1, loss: 0, measured: true, detail: "" },
    { aspect: "y", quality: 0, loss: 1, measured: true, detail: "" },
  ];
  assert.equal(levelTwoLoss(readings, { x: 0.5, y: 0.5 }), 0.5);
  assert.equal(levelTwoLoss(readings, { x: 0.75, y: 0.25 }), 0.25);
  const two = [
    { subagent: "runtime", loss: 0.2, weights: {}, aspects: [] },
    { subagent: "coder", loss: 0.6, weights: {}, aspects: [] },
  ];
  assert.equal(levelOneLoss(two, { runtime: 0.5, coder: 0.5 }), 0.4);
  assert.equal(levelOneLoss(two, { runtime: 1, coder: 0 }), 0.2);
});

test("a better artifact lowers the level-3 loss of the subagent that wrote it", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-levels-"));
  try {
    const workspace = path.join(root, "workspace");
    const layout = buildLayout(path.join(root, "app-data"), workspace, 0, "session_1");
    const definitions = defaultLossDefinitions().levelThree;
    const state = { sessionId: "session_1", configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf" };
    const before = await measureSubagent(layout, state, "coder", definitions);
    const beforeLoss = levelTwoLoss(before, defaultLevelTwoWeights(before.map((entry) => entry.aspect)));

    for (const [code, task] of [
      [layout.reproductionCode, 2],
      [layout.explorationCode, 1],
      [layout.innovationCode, 2],
    ]) {
      await fs.mkdir(path.join(code, "source"), { recursive: true });
      await fs.mkdir(path.join(code, "docs"), { recursive: true });
      await fs.writeFile(path.join(code, "main.py"), "print(1)\n", "utf8");
      for (let index = 0; index < 4; index += 1) {
        await fs.writeFile(path.join(code, "source", `module_${index}.py`), "x = 1\n", "utf8");
      }
      await fs.writeFile(path.join(code, "docs", "index.html"), "x".repeat(600), "utf8");
      await fs.writeFile(
        path.join(code, "run_manifest.json"),
        JSON.stringify({ runs: Array.from({ length: task }, () => ({ scale: "minimal" })) }),
        "utf8",
      );
    }
    await fs.mkdir(layout.reproductionAssets, { recursive: true });
    await fs.writeFile(path.join(layout.reproductionAssets, "figure-1.png"), "png", "utf8");
    await fs.writeFile(layout.reproductionAssetIndex, '{"assets": [{"frontpage": true}]}', "utf8");

    const after = await measureSubagent(layout, state, "coder", definitions);
    const afterLoss = levelTwoLoss(after, defaultLevelTwoWeights(after.map((entry) => entry.aspect)));
    assert.ok(afterLoss < beforeLoss, `expected ${afterLoss} below ${beforeLoss}`);
    const docsQuality = after.find((entry) => entry.aspect === "code_docs")?.quality ?? 0;
    assert.ok(docsQuality > 0 && docsQuality < 1, `expected a partial quality, got ${docsQuality}`);
    for (const docs of [layout.reproductionDocs, layout.explorationDocs, layout.innovationDocs]) {
      await fs.writeFile(path.join(docs, "index.html"), "x".repeat(1_200), "utf8");
    }
    const longer = await measureSubagent(layout, state, "coder", definitions);
    const longerQuality = longer.find((entry) => entry.aspect === "code_docs")?.quality ?? 0;
    assert.ok(longerQuality > docsQuality, "a longer document raises the measured quality");
    for (const docs of [layout.reproductionDocs, layout.explorationDocs, layout.innovationDocs]) {
      await fs.writeFile(path.join(docs, "index.html"), "x".repeat(2_000), "utf8");
    }
    const whole = await measureSubagent(layout, state, "coder", definitions);
    const wholeQuality = whole.find((entry) => entry.aspect === "code_docs")?.quality ?? 0;
    assert.equal(wholeQuality, 1, "a full entry page earns the whole aspect");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("one more installed distribution moves the runtime environment loss by one small step", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-levels-continuous-"));
  try {
    const workspace = path.join(root, "workspace");
    const layout = buildLayout(path.join(root, "app-data"), workspace, 0, "session_3");
    const definitions = defaultLossDefinitions().levelThree;
    const state = { sessionId: "session_3", configVersion: 0, paper: "p.pdf", paperFileName: "p.pdf" };
    const environment = path.join(layout.runtimeEnvironment, "lib", "python3.12", "site-packages");
    await fs.mkdir(environment, { recursive: true });
    const readings = [];
    for (let count = 0; count < 3; count += 1) {
      const measured = await measureSubagent(layout, state, "runtime", definitions);
      readings.push(measured.find((entry) => entry.aspect === "runtime_environment")?.quality ?? 0);
      await fs.mkdir(path.join(environment, `package_${count}-0.1.0.dist-info`), { recursive: true });
    }
    assert.equal(readings[0], 0);
    assert.ok(readings[1] > 0 && readings[1] < 1, `expected a partial quality, got ${readings[1]}`);
    assert.ok(
      Math.abs(readings[2] - readings[1] * 2) < 0.001,
      "each further distribution adds the same small step",
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("the level record compares one paper with its own reference version", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-levels-record-"));
  try {
    const workspace = path.join(root, "workspace");
    const appData = path.join(root, "app-data");
    const layout = buildLayout(appData, workspace, 0, "session_2");
    const definitions = defaultLossDefinitions().levelThree;
    const levelOneWeights = defaultLevelOneWeights();
    const levelTwoWeights = Object.fromEntries(
      ["runtime", "coder", "researcher", "evaluator", "evolver"].map((name) => [
        name,
        defaultLevelTwoWeights(definitions[name].map((aspect) => aspect.id)),
      ]),
    );
    const policy = { ...DEFAULT_RSI_CONFIG.evaluation };
    const state = { sessionId: "session_2", configVersion: 1, paper: "p.pdf", paperFileName: "p.pdf" };
    const history = [
      {
        schemaVersion: 4,
        sessionId: "session_1",
        split: "validation",
        configVersion: 0,
        paperKey: "p.pdf",
        loss: 0.5,
        scoredTasks: 5,
        unsupportedTasks: [],
        tasks: [],
        aspectMeans: {},
        aspectWeights: DEFAULT_RSI_CONFIG.evaluation.aspectWeights,
        spread: 0,
        levels: {
          schemaVersion: 1,
          levelOne: { loss: 0.9, weights: { ...levelOneWeights }, referenceVersion: -1 },
          levelTwo: [],
          promptGrowth: {},
          at: "2026-01-01T00:00:00.000Z",
        },
        at: "2026-01-01T00:00:00.000Z",
      },
    ];
    const shortRunSchedules = Object.fromEntries(
      ["runtime", "coder", "researcher", "evaluator", "evolver"].map((name) => [
        name,
        defaultConstitution(name, name).shortRunLoss,
      ]),
    );
    const record = await buildLevelsRecord({
      layout,
      state,
      definitions,
      levelOneWeights,
      levelTwoWeights,
      shortRunSchedules,
      shots: 1,
      promptGrowth: { runtime: 0, coder: 1, researcher: 0, evaluator: 0, evolver: 0 },
      policy,
      history,
      paperKey: "p.pdf",
      configVersion: 1,
      papers: 1,
      at: "2026-01-02T00:00:00.000Z",
    });
    assert.equal(record.levelOne.referenceVersion, 0);
    assert.equal(record.levelTwo.length, 5);
    assert.equal(typeof record.levelOne.delta, "number");
    assert.ok(
      record.levelOne.delta > 0,
      "an empty workspace scores worse than the reference version that held artifacts",
    );
    assert.equal(record.promptGrowth.coder, 1);
    const weights = await readLevelWeights(layout, 1, definitions, levelOneWeights);
    assert.equal(Object.keys(weights.levelOne).length, 5);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("the stage prompt carries the constitution and the evolved statements", () => {
  const config = {
    ...defaultSubagentConfig("coder"),
    promptStatements: [
      { id: "coder-seed-1", text: "Put the library under source/.", addedAtVersion: 0 },
      { id: "coder-append-1", text: "Name every figure in the report.", addedAtVersion: 3 },
    ],
  };
  const layout = buildLayout(path.join(os.tmpdir(), "app-data"), path.join(os.tmpdir(), "ws"), 0, "s");
  const prompt = renderStagePrompt({
    stage: STAGE_BY_ID["reproduction_code"],
    config,
    constitution,
    rsi: DEFAULT_RSI_CONFIG,
    paperloop: DEFAULT_PAPERLOOP_CONFIG,
    layout,
    sessionId: "session_1",
    configVersion: 3,
    nextConfigVersion: 4,
    attempt: 1,
    maxAttempts: 2,
    timeLimitSeconds: 180,
    paper: "p.pdf",
    split: "train",
    feedback: [],
    repository: "",
    previousStages: [],
    interventions: [],
    extraNotes: [],
    language: "ASD-STE100",
  });
  assert.ok(prompt.includes("Constitutional rules (read-only)"));
  assert.ok(prompt.includes("Never cheat and never hack the loss"));
  assert.ok(prompt.includes("the later statement wins"));
  assert.ok(prompt.includes("[coder-append-1, v3] Name every figure in the report."));
});

test("the default app data carries the four split directories below both ledger roots", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperloop-ledger-"));
  try {
    const appData = path.join(root, "app-data");
    const created = await ensureAppDataSeed(appData, path.join(process.cwd(), "default_app_data"));
    assert.equal(created, true);
    for (const ledger of ["evals", "evolutions"]) {
      for (const name of ["pending", "applied", "validated", "tested"]) {
        const directory = path.join(appData, ledger, name);
        assert.equal(await exists(directory), true, directory);
        const entries = await fs.readdir(directory);
        assert.deepEqual(entries, [PLACEHOLDER_FILE_NAME], directory);
      }
    }
    for (const name of ["help", "history", "sessions"]) {
      const directory = path.join(appData, name);
      assert.equal(await exists(directory), true, directory);
      assert.deepEqual(await fs.readdir(directory), [PLACEHOLDER_FILE_NAME], directory);
    }
    assert.equal(await ensureSeededDirectories(appData), 0, "a seeded tree gains nothing");
    const text = await readFile(path.join(appData, "evals", "pending", PLACEHOLDER_FILE_NAME), "utf8");
    assert.ok(text.includes("keeps an empty ledger directory"));
    await fs.mkdir(path.join(appData, "evals", "pending", "session_1"), { recursive: true });
    const written = await ensureLedgerDirectories(appData);
    assert.equal(written, 0, "a directory that holds an entry gains nothing");
    const kept = await fs.readdir(path.join(appData, "evals", "pending"));
    assert.deepEqual(kept.sort(), ["__placeholder__", "session_1"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("the training command applies only its own session, before starting the next paper", async (t) => {
  const {PaperLoopService} = await import("../lib/service.js");
  const base = await temporaryDirectory();
  const {ctx, commands} = fakeContext(base);
  const calls = [];
  t.mock.method(PaperLoopService.prototype, "forward", async (_agent, options) => {
    assert.equal(options.papers.length, 1);
    const paper = options.papers[0];
    calls.push("forward " + paper);
    return {message:"forward",appData:base,sessions:[{status:"ok",sessionId:paper+"-session"}]};
  });
  t.mock.method(PaperLoopService.prototype, "backward", async (_agent, options) => {
    assert.equal(options.all, undefined);
    assert.equal(options.appData, base);
    calls.push("backward " + options.sessionIds.join(","));
    return {message:"backward",sessions:[{status:"ok"}]};
  });
  apply(ctx, {appDataRoot:path.join(base,"app")});
  const command = commands.find(c => c.name === "paperloop_train");
  const result = await command.handler({agent,rawInput:"one.pdf two.pdf",signal:new AbortController().signal});
  assert.equal(result.kind,"success");
  assert.deepEqual(calls,["forward one.pdf","backward one.pdf-session","forward two.pdf","backward two.pdf-session"]);
});

test("the innovation report check reads the visible text of the page", () => {
  const page = (body) =>
    `<!doctype html><html><head><title>Innovation report</title></head><body>${body}</body></html>`;
  const accepted = [
    "<p>Section 2 names the original paper direction and the innovation direction.</p>",
    "<p>We separate the paper directions from the innovation direction.</p>",
    "<p>Original&nbsp;paper direction; innovation direction.</p>",
    "<p><strong>Original</strong> <em>paper</em> direction; innovation direction.</p>",
    "<p>The source paper used a dense posterior. Our direction of the innovation is a subset.</p>",
    "<p>The original work used a dense posterior. We name the innovative direction.</p>",
  ];
  for (const body of accepted) {
    assert.equal(reportDistinguishesDirections(page(body)), true, body);
  }
  const rejected = [
    "<p>Our innovation direction is density matching.</p>",
    "<p>The original paper used a dense posterior.</p>",
    "<script>const words = 'original paper innovation direction';</script><p>No section.</p>",
  ];
  for (const body of rejected) {
    assert.equal(reportDistinguishesDirections(page(body)), false, body);
  }
  assert.equal(
    htmlToVisibleText("<p>Original&nbsp;paper</p>"),
    "original paper",
    "an entity becomes the character that it stands for",
  );
});

test("the innovation report rule names the two words that the check reads", () => {
  const statement = STAGE_REQUIREMENTS.innovation_report
    .map((requirement) => `${requirement.id}: ${requirement.statement}`)
    .join("\n");
  assert.match(statement, /innovation direction/);
  assert.match(statement, /original paper/);
});
