// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Run the training-only, provider-independent proposal and paired replay of the Researcher. */
import path from "node:path";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { isRecord } from "./errors.js";
import { pathExists, readJsonFile, writeJsonFile, writeTextFile } from "./files.js";
import {
  assessResearchComparison,
  RESEARCH_POLICY_CONTEXT,
  type ResearchAssessment,
  type ResearchBranch,
  type ResearchSources,
} from "./researchObservation.js";
import { readSubagentConfigAtVersion } from "./config.js";
import { readConstitution } from "./constitution.js";
import type { PaperLoopLayout } from "./paths.js";
import type { RunState } from "./types.js";

/** Hold one cached public input. The answer and the scoring reference never enter the Researcher prompt. */
interface ResearchExample {
  /** The exploration round. */
  round: number;
  /** The session identity. */
  session: string;
  /** The split of the session. */
  split: string;
  /** The parameters version of the session. */
  version: number;
  /** The digest of the compared inputs. */
  inputDigest: string;
  /** The metric records that the Researcher may read. */
  rows: Record<string, unknown>[];
  /** The direction that the Researcher selected, or null when it selected none. */
  selectedDirection?: unknown;
  /** The assessment of the comparison. */
  assessment: ResearchAssessment;
  /** The source paths of the comparison. */
  sources?: ResearchSources;
  /** The branch that the reproduction report archived. */
  branch?: ResearchBranch | null;
}

/** Hold the decision that the replay worker submitted, which the host instrument scored. */
export interface ResearchReviewScore {
  /** The exploration round. */
  round: number;
  /** The score of the comparison, or null when the comparison is unmeasured. */
  comparison: number | null;
  /** The score of the handoff, or null when the round has no checkable handoff. */
  handoff: number | null;
}

/** Type the replay callback, which is the only model-specific dependency of the trial. */
export type ResearchInference = (role: "researcher" | "evolver", prompt: string) => Promise<unknown>;

/** Hold the training artifact that the next backward pass and the session panel read. */
export interface ResearchTrial {
  /** The session identity. */
  session: string;
  /** The parameters version of the session. */
  version: number;
  /** The identity of the compared evidence. */
  evidenceKey: string;
  /** The status of the trial. */
  status:
    | "running"
    | "unmeasured"
    | "no-miss"
    | "not-reproduced"
    | "accepted"
    | "rejected"
    | "inconclusive";
  /** The accepted prompt rule, when one rule was accepted. */
  rule?: string;
  /** The readable reason of the current status. */
  reason: string;
  /** The summaries of the earlier training sessions. */
  history?: {
    session: string;
    status: string;
    rule?: string;
    reason: string;
    attempts: { rule?: string; reason: string }[];
    nextCheck?: string;
  }[];
  /** The additional weakness that the Evolver reported, which no check verifies yet. */
  hypothesis?: { observation: string; round: number; nextCheck: string };
  /** Every model call of the trial, in order. */
  calls: { role: string; prompt: string; answer: unknown }[];
  /** The baseline replay scores. */
  before?: ResearchReviewScore[];
  /** The bounded proposals of the trial. */
  attempts: { proposal: unknown; after?: ResearchReviewScore[]; reason: string }[];
}

/**
 * Decode plain or fenced model JSON.
 *
 * @param raw The raw model answer.
 * @returns The decoded object, or undefined when the answer holds no JSON object.
 */
function readJsonObject(raw: unknown): Record<string, unknown> | undefined {
  if (isRecord(raw)) {
    return raw;
  }
  if (typeof raw !== "string") {
    return undefined;
  }
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Find the metric record of one role in the cached inputs of one round.
 *
 * @param example The cached input of the round.
 * @param role The Coder role, which is either reproduction or exploration.
 * @returns The metric record, or undefined when the round holds none for the role.
 */
function findMetricRecord(
  example: ResearchExample,
  role: string,
): Record<string, unknown> | undefined {
  const source = role + "/code/outputs/minimal/metrics.json";
  return example.rows.find((row) => row.source === source);
}

/**
 * Evaluate only the independently measurable behaviors that are present in one round set.
 *
 * @param examples The cached inputs.
 * @param raw The raw model answer.
 * @returns The scores of the round set, or undefined when the answer is incomplete.
 */
function readReviewScores(
  examples: readonly ResearchExample[],
  raw: unknown,
): ResearchReviewScore[] | undefined {
  const reviews = readJsonObject(raw)?.reviews;
  if (!Array.isArray(reviews) || reviews.length !== examples.length) {
    return undefined;
  }
  const byRound = new Map(reviews.filter(isRecord).map((item) => [item.round, item]));
  if (!examples.every((example) => byRound.has(example.round))) {
    return undefined;
  }
  return examples.map((example) => {
    const claim = byRound.get(example.round)!;
    const hasHandoff = typeof example.branch?.agrees === "boolean" && Boolean(example.branch.tree);
    return {
      round: example.round,
      comparison:
        example.assessment.value === null
          ? null
          : assessResearchComparison(
              findMetricRecord(example, "reproduction"),
              findMetricRecord(example, "exploration"),
              claim,
            ).value,
      handoff: hasHandoff ? Number(claim.selectedDirection === example.branch?.first) : null,
    };
  });
}

/**
 * Count the successes and the misses of one score set.
 *
 * @param scores The scores of the round set.
 * @returns The success count and the miss count.
 */
function countOutcomes(scores: readonly ResearchReviewScore[]): [number, number] {
  const values = scores.flatMap((scoreEntry) => [scoreEntry.comparison, scoreEntry.handoff]);
  return [values.filter((value) => value === 1).length, values.filter((value) => value === 0).length];
}

/** Coalesce simultaneous training or resume calls for the same immutable session version. */
const runningTrials = new Map<string, Promise<ResearchTrial | undefined>>();

/**
 * Run automatic diagnosis, propose one rule, replay it, and keep only a non-regressing gain.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @param ask The replay callback.
 * @returns The trial record, or undefined when the session is not a training session.
 */
export async function runResearchTrial(
  layout: PaperLoopLayout,
  state: RunState,
  ask: ResearchInference,
): Promise<ResearchTrial | undefined> {
  if (layout.split !== "train") {
    return undefined;
  }
  const key = JSON.stringify([layout.evaluationDirectory, state.configVersion]);
  const active = runningTrials.get(key);
  if (active) {
    return active;
  }
  const work = executeResearchTrial(layout, state, ask);
  runningTrials.set(key, work);
  try {
    return await work;
  } finally {
    runningTrials.delete(key);
  }
}

/**
 * Capture the fixed inputs and write a trace after each provider reply.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @param ask The replay callback.
 * @returns The trial record, or undefined when the Researcher configuration is absent.
 */
async function executeResearchTrial(
  layout: PaperLoopLayout,
  state: RunState,
  ask: ResearchInference,
): Promise<ResearchTrial | undefined> {
  const learningDirectory = path.join(layout.evaluationDirectory, "researcher-learning");
  const collected = await Promise.all(
    [0, 1, 2, 3].map((round) =>
      readJsonFile<ResearchExample>(path.join(learningDirectory, `round_${round}.json`)),
    ),
  );
  const examples = collected.filter(
    (example): example is ResearchExample =>
      Boolean(
        example &&
          example.session === state.sessionId &&
          example.split === "train" &&
          example.version === state.configVersion &&
          Array.isArray(example.rows) &&
          example.assessment,
      ),
  );
  const baseConfig = await readSubagentConfigAtVersion(layout, "researcher", state.configVersion);
  if (!baseConfig) {
    return undefined;
  }
  const statements = baseConfig.promptStatements.map((statement) => statement.text);
  const evidenceKey = createHash("sha256")
    .update(JSON.stringify([examples, statements]))
    .digest("hex");
  const trialFile = path.join(learningDirectory, "trial.json");
  const previous = await readJsonFile<ResearchTrial>(trialFile);
  if (
    previous?.evidenceKey === evidenceKey &&
    previous.version === state.configVersion &&
    previous.status !== "running"
  ) {
    return previous;
  }
  const trial: ResearchTrial = {
    session: state.sessionId,
    version: state.configVersion,
    evidenceKey,
    status: "unmeasured",
    reason: "No independently measurable behavior in these rounds.",
    calls: [],
    attempts: [],
  };
  const saveTrial = async (): Promise<ResearchTrial> => {
    await writeTextFile(path.join(learningDirectory, "report.html"), renderResearchTrial(trial));
    await writeJsonFile(trialFile, trial);
    return trial;
  };
  if (!examples.length) {
    trial.reason = "No compatible Researcher review snapshot in this training session.";
    return saveTrial();
  }
  const actualScores = examples.map((example) => ({
    round: example.round,
    comparison: example.assessment.value,
    handoff:
      typeof example.branch?.agrees === "boolean" && example.branch.tree
        ? Number(example.branch.agrees)
        : null,
  }));
  const [correctCount, missCount] = countOutcomes(actualScores);
  const appliedSessions = await fs.readdir(layout.evalsApplied).catch(() => [] as string[]);
  trial.history = [];
  for (const session of appliedSessions.sort().reverse().slice(0, 8)) {
    if (session === state.sessionId) {
      continue;
    }
    const pastTrial = await readJsonFile<ResearchTrial>(
      path.join(layout.evalsApplied, session, "researcher-learning", "trial.json"),
    );
    if (pastTrial && pastTrial.version <= state.configVersion && trial.history.length < 3) {
      trial.history.push({
        session: pastTrial.session,
        status: pastTrial.status,
        rule: pastTrial.rule,
        reason: pastTrial.reason,
        attempts: (pastTrial.attempts ?? []).slice(0, 2).map((attempt) => {
          const text = readJsonObject(attempt.proposal)?.rule;
          return { rule: typeof text === "string" ? text.slice(0, 1500) : undefined, reason: attempt.reason };
        }),
        nextCheck: pastTrial.hypothesis?.nextCheck,
      });
    }
  }
  const inputs = examples.map((example) => ({
    round: example.round,
    records: example.rows,
    tree: example.branch?.tree ?? null,
  }));
  const invokeModel = async (role: "researcher" | "evolver", prompt: string): Promise<unknown> => {
    const answer = await ask(role, prompt);
    trial.calls.push({ role, prompt, answer });
    await saveTrial();
    return answer;
  };
  if (!missCount) {
    if (correctCount) {
      trial.status = "no-miss";
      trial.reason = "All measurable live behaviors passed.";
    }
    try {
      const finding = readJsonObject(
        await invokeModel(
          "evolver",
          [
            "Inspect these public Researcher artifacts for an additional observable weakness the fixed " +
              "checks do not cover.",
            "Return an empty object if none is supported. Otherwise cite a round, a concrete observation " +
              "and a falsifiable next check.",
            'Return JSON {"round":1,"observation":"...","nextCheck":"..."}; do not edit the configuration.',
            JSON.stringify({
              inputs,
              decisions: examples.map((example) => example.selectedDirection),
              actual: actualScores,
              history: trial.history,
            }),
          ].join("\n"),
        ),
      );
      if (
        finding &&
        typeof finding.observation === "string" &&
        typeof finding.nextCheck === "string" &&
        finding.observation.trim() &&
        finding.nextCheck.trim() &&
        examples.some((example) => example.round === finding.round)
      ) {
        trial.hypothesis = {
          round: Number(finding.round),
          observation: finding.observation.slice(0, 1000),
          nextCheck: finding.nextCheck.slice(0, 1000),
        };
      }
    } catch (error) {
      trial.reason += " Further evidence review unavailable: " + String(error);
    }
    return saveTrial();
  }
  const replayPolicy = async (rules: readonly string[]): Promise<ResearchReviewScore[] | undefined> =>
    readReviewScores(
      examples,
      await invokeModel(
        "researcher",
        [
          "Review the supplied Coder evidence and any existing tree. Return JSON only, use no tools or files.",
          "For each round return selectedDirection and comparison {metric,control,candidate,outcome}.",
          "Outcomes are improved, regressed, tied, insufficient. Omit unsupported numbers. Keep the " +
            "selected direction in preorder.",
          'Return {"reviews":[{"round":1,"selectedDirection":"...","comparison":{...}}]}.',
          "Active Researcher rules:",
          ...rules,
          "Inputs:",
          JSON.stringify(inputs),
        ].join("\n"),
      ),
    );
  try {
    trial.status = "running";
    trial.reason = "Replaying the current policy on the captured rounds.";
    await saveTrial();
    const before = await replayPolicy(statements);
    if (!before) {
      trial.status = "inconclusive";
      trial.reason = "The baseline replay returned no complete decision set.";
      return saveTrial();
    }
    trial.before = before;
    if (!countOutcomes(before)[1]) {
      trial.status = "not-reproduced";
      trial.reason = "The baseline replay already passed all checks.";
      return saveTrial();
    }
    const diagnostics = examples.map((example) => ({
      round: example.round,
      sources: example.sources,
      assessment: example.assessment,
      chosen: example.selectedDirection,
      firstRetained: example.branch?.first,
      treeProblems: example.branch?.problems,
    }));
    for (let attemptIndex = 0; attemptIndex < 2; attemptIndex++) {
      trial.reason = `Diagnosing the training evidence, proposal ${attemptIndex + 1} of 2.`;
      await saveTrial();
      const proposal = readJsonObject(
        await invokeModel(
          "evolver",
          [
            "Diagnose the training failures and propose one new transferable Researcher prompt rule. " +
              "Use only the supplied observations.",
            "Explain the observed failure and name the affected rounds. Avoid case-specific answers and " +
              "changes to scoring.",
            'Return JSON only: {"diagnosis":"...","rounds":[1],"rule":"..."}; use an empty rule when ' +
              "evidence is insufficient.",
            RESEARCH_POLICY_CONTEXT,
            "Current rules:",
            JSON.stringify(statements),
            "Training observations and baseline replay:",
            JSON.stringify({ diagnostics, before }),
            "Prior training sessions:",
            JSON.stringify(trial.history),
            "Prior attempts and public replay answers:",
            JSON.stringify({
              attempts: trial.attempts,
              answers: trial.calls
                .filter((call) => call.role === "researcher")
                .map((call) => call.answer),
            }),
          ].join("\n"),
        ),
      );
      const attempt: ResearchTrial["attempts"][number] = {
        proposal,
        reason: "The proposal supplied no usable evidence-linked rule.",
      };
      trial.attempts.push(attempt);
      const proposedRule = typeof proposal?.rule === "string" ? proposal.rule.trim() : "";
      if (
        !proposedRule ||
        proposedRule.length > 1500 ||
        !proposal ||
        typeof proposal.diagnosis !== "string" ||
        !proposal.diagnosis.trim() ||
        !Array.isArray(proposal.rounds) ||
        !proposal.rounds.some((round) =>
          before.some(
            (scoreEntry) =>
              scoreEntry.round === round && (scoreEntry.comparison === 0 || scoreEntry.handoff === 0),
          ),
        ) ||
        statements.includes(proposedRule) ||
        trial.attempts
          .slice(0, -1)
          .some((earlier) => readJsonObject(earlier.proposal)?.rule === proposedRule)
      ) {
        continue;
      }
      trial.reason = `Replaying proposal ${attemptIndex + 1} on the same evidence.`;
      await saveTrial();
      const after = await replayPolicy([...statements, proposedRule]);
      if (!after) {
        attempt.reason = "Candidate replay did not return a complete decision set.";
        continue;
      }
      attempt.after = after;
      const regressed = before.some((scoreEntry, position) =>
        (["comparison", "handoff"] as const).some(
          (key) => scoreEntry[key] === 1 && after[position][key] !== 1,
        ),
      );
      if (!regressed && countOutcomes(after)[0] > countOutcomes(before)[0]) {
        attempt.reason = "At least one paired failure was repaired and no passing check regressed.";
        trial.status = "accepted";
        trial.rule = proposedRule;
        trial.reason = attempt.reason;
        return saveTrial();
      }
      attempt.reason = regressed ? "A previously passing check regressed." : "No paired improvement.";
    }
    trial.status = "rejected";
    trial.reason = "Neither bounded proposal demonstrated a non-regressing gain.";
  } catch (error) {
    trial.status = "inconclusive";
    trial.reason = error instanceof Error ? error.message : String(error);
  }
  return saveTrial();
}

/**
 * Format public training evidence as a standalone, interactive session artifact.
 *
 * @param trial The trial record.
 * @returns The HTML page of the trial.
 */
function renderResearchTrial(trial: ResearchTrial): string {
  const escapeHtml = (value: unknown): string =>
    String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const attemptPanels = trial.attempts.map((attempt, index) => {
    const proposal = readJsonObject(attempt.proposal);
    return (
      `<details open><summary>Proposal ${index + 1}</summary><p>${escapeHtml(proposal?.diagnosis)}</p>` +
      `<blockquote>${escapeHtml(proposal?.rule)}</blockquote><p>${escapeHtml(attempt.reason)}</p>` +
      `<pre>${escapeHtml(JSON.stringify(attempt.after ?? [], null, 2))}</pre></details>`
    );
  });
  const callPanels = trial.calls.map(
    (call, index) =>
      `<details><summary>${index + 1}. ${escapeHtml(call.role)}</summary>` +
      `<h3>Input</h3><pre>${escapeHtml(call.prompt)}</pre>` +
      `<h3>Public reply</h3><pre>${escapeHtml(JSON.stringify(call.answer, null, 2))}</pre></details>`,
  );
  const pending = trial.hypothesis
    ? `<h2>Unverified observation</h2><p>${escapeHtml(trial.hypothesis.observation)}</p>` +
      `<p>${escapeHtml(trial.hypothesis.nextCheck)}</p>`
    : "";
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Researcher learning trial</title><style>body{font:16px/1.55 system-ui;color:#183344;' +
    "max-width:52rem;margin:2rem auto;padding:0 1rem}" +
    "details{border:1px solid #bccace;padding:.8rem;margin:.7rem 0}" +
    "summary{cursor:pointer;font-weight:600}" +
    "pre{white-space:pre-wrap;overflow-wrap:anywhere}" +
    "blockquote{border-left:3px solid #187b76;margin:1rem 0;padding-left:1rem}</style>" +
    `<h1>Researcher learning trial</h1><p>${escapeHtml(trial.session)} · v${trial.version} · ` +
    `<strong>${escapeHtml(trial.status)}</strong></p>` +
    `<p>${escapeHtml(trial.reason)}</p>${pending}` +
    (trial.before
      ? '<h2>Baseline replay</h2><pre>' + escapeHtml(JSON.stringify(trial.before, null, 2)) + "</pre>"
      : "") +
    attemptPanels.join("") +
    (callPanels.length ? '<h2>Model calls</h2>' + callPanels.join("") : "") +
    "</html>"
  );
}

/**
 * Write the measured Researcher prompt into the new revision when an autonomous trial managed this session.
 *
 * @param layout The layout of the session.
 * @param session The session identity.
 * @param parent The parent parameters version.
 * @param next The new parameters version.
 */
export async function applyResearchTrial(
  layout: PaperLoopLayout,
  session: string,
  parent: number,
  next: number,
): Promise<void> {
  if (layout.split !== "train" || next <= parent) {
    return;
  }
  const learningDirectory = path.join(layout.evaluationDirectory, "researcher-learning");
  const trial = await readJsonFile<ResearchTrial>(path.join(learningDirectory, "trial.json"));
  if (!trial || trial.session !== session) {
    return;
  }
  const discovery = path.join(layout.configsReadWrite, `v${next}`);
  if (!(await pathExists(path.join(discovery, "EVOLUTION.md")))) {
    return;
  }
  const sourceDirectory = path.join(layout.configsReadWrite, `v${parent}`, "researcher");
  const targetDirectory = path.join(discovery, "researcher");
  if (!(await pathExists(targetDirectory))) {
    return;
  }
  const baseConfig = await readSubagentConfigAtVersion(layout, "researcher", parent);
  if (!baseConfig) {
    return;
  }
  const constitution = (
    await readConstitution(layout, layout.configsReadOnlyVersion, "researcher", baseConfig.title)
  ).value;
  const accepted =
    constitution.maxPromptAppendCount > 0 &&
    trial.status === "accepted" &&
    trial.version === parent &&
    Boolean(trial.rule);
  const statements = [...baseConfig.promptStatements];
  if (accepted) {
    statements.push({
      id: `researcher-rsi-${trial.evidenceKey.slice(0, 16)}`,
      text: trial.rule!,
      addedAtVersion: next,
    });
  }
  const markdown = await fs.readFile(path.join(sourceDirectory, "prompt.md"), "utf8");
  await writeTextFile(
    path.join(targetDirectory, "config.json"),
    await fs.readFile(path.join(sourceDirectory, "config.json"), "utf8"),
  );
  await writeTextFile(
    path.join(targetDirectory, "prompt.md"),
    markdown + (accepted ? "\n" + trial.rule + "\n" : ""),
  );
  await writeJsonFile(path.join(targetDirectory, "prompts.json"), { schemaVersion: 1, statements });
  await writeJsonFile(path.join(learningDirectory, "publication.json"), {
    session,
    parent,
    next,
    applied: accepted,
    evidenceKey: trial.evidenceKey,
    reason:
      constitution.maxPromptAppendCount === 0
        ? "The constitution allows no new prompt statement."
        : trial.version !== parent
          ? "Stale training base version."
          : trial.reason,
  });
}
