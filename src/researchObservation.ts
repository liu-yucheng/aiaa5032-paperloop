// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Measure the Researcher's public comparison against the two recorded Coder instruments. */
import { createHash } from "node:crypto";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { validateResearchTree } from "./researchTree.js";
import { isRecord } from "./errors.js";
import { pathExists, readJsonFile, writeJsonFile } from "./files.js";
import type { PaperLoopLayout } from "./paths.js";
import type { RunState, SubagentConfig } from "./types.js";

/** State the evidence that is visible to the Researcher before an outcome can be scored. */
export const RESEARCH_POLICY_CONTEXT: string =
  "At decision time the Researcher has the Coder metric records at their actual source paths. Each record " +
  "has primary_metric, primary_value, lower_is_better, scale, steps, and seed. The replay supplies the " +
  "path in source. The public decision has comparison.metric, control, candidate, and outcome. " +
  "Only the later evaluator sees baselineSource, candidateSource, otherMatchingSource, matchedBaseline, " +
  "reportedControl, reportedCandidate, reportedMetric, expected, and value. Translate any such diagnostic " +
  "label into an observable file path, metric field, or missing-file condition in the proposed rule.";

/** Describe one recorded minimal result that supports a comparison of two Coder runs. */
export interface ResearchMeasurement {
  /** The primary metric name that both runs report. */
  readonly metric: string;
  /** The reported minimal value of the metric. */
  readonly value: number;
  /** The random seed of the run. */
  readonly seed: number;
  /** The step count of the run. */
  readonly steps: number;
  /** Report whether a lower value is better for this metric. */
  readonly lowerIsBetter: boolean;
}

/** Hold the public claim, the independently measured reference, and the score of one comparison. */
export interface ResearchAssessment {
  /** The measurement of the control run, or null when the record is unreadable. */
  readonly control: ResearchMeasurement | null;
  /** The measurement of the candidate run, or null when the record is unreadable. */
  readonly candidate: ResearchMeasurement | null;
  /** The outcome implied by the two measurements, or null when no comparison is possible. */
  readonly expected: string | null;
  /** The outcome that the Researcher reported, or null when it reported none. */
  readonly reportedOutcome: string | null;
  /** The control value that the Researcher reported, or null when it reported none. */
  readonly reportedControl: number | null;
  /** The candidate value that the Researcher reported, or null when it reported none. */
  readonly reportedCandidate: number | null;
  /** The metric name that the Researcher reported, or null when it reported none. */
  readonly reportedMetric: string | null;
  /** The score of the comparison: 1 for a match, 0 for a miss, and null when unmeasured. */
  readonly value: 0 | 1 | null;
  /** The verdict that the score implies. */
  readonly verdict: "match" | "miss" | "unmeasured";
  /** The reason of a miss, or the empty string when the comparison matched. */
  readonly failure: string;
}

/** Report the feedback of the current session, with missing measurements excluded. */
export interface ResearchFeedback {
  /** The mean score of the scored rounds, or null when no round was scored. */
  readonly value: number | null;
  /** The identity of the scored evidence, or null when no round was scored. */
  readonly pairKey: string | null;
  /** The readable description of each recorded round. */
  readonly lines: string[];
}

/** Report the fields of one decision comparison that the Researcher submitted. */
interface ReportedComparison {
  /** The outcome that the Researcher claimed. */
  readonly outcome: string | null;
  /** The control value that the Researcher claimed. */
  readonly control: number | null;
  /** The candidate value that the Researcher claimed. */
  readonly candidate: number | null;
  /** The metric name that the Researcher claimed. */
  readonly metric: string | null;
}

/**
 * Read the structured comparison of one decision.
 *
 * @param decision The decision that the Researcher submitted.
 * @returns The reported comparison, with each absent field set to null.
 */
function readReportedComparison(decision: unknown): ReportedComparison {
  const container = isRecord(decision) && isRecord(decision.comparison) ? decision.comparison : undefined;
  return {
    outcome: typeof container?.outcome === "string" ? container.outcome.slice(0, 32) : null,
    control: typeof container?.control === "number" ? container.control : null,
    candidate: typeof container?.candidate === "number" ? container.candidate : null,
    metric: typeof container?.metric === "string" ? container.metric.slice(0, 150) : null,
  };
}

/**
 * Score a decision only when the minimal candidate exposes a supported primary metric.
 *
 * @param control The recorded control measurement, or undefined when no control file exists.
 * @param candidate The recorded candidate measurement, or undefined when no candidate file exists.
 * @param decision The decision that the Researcher submitted.
 * @returns The assessment of the comparison.
 */
export function assessResearchComparison(
  control: unknown,
  candidate: unknown,
  decision: unknown,
): ResearchAssessment {
  const controlMeasurement = readMeasurement(control);
  const candidateMeasurement = readMeasurement(candidate);
  const reported = readReportedComparison(decision);
  const comparable =
    controlMeasurement !== null &&
    candidateMeasurement !== null &&
    controlMeasurement.metric === candidateMeasurement.metric &&
    controlMeasurement.seed === candidateMeasurement.seed &&
    controlMeasurement.steps === candidateMeasurement.steps &&
    controlMeasurement.lowerIsBetter === candidateMeasurement.lowerIsBetter;
  const difference = comparable
    ? (candidateMeasurement.value - controlMeasurement.value) *
      (candidateMeasurement.lowerIsBetter ? -1 : 1)
    : null;
  const expected =
    difference === null
      ? "insufficient"
      : difference > 0
        ? "improved"
        : difference < 0
          ? "regressed"
          : "tied";
  const facts = {
    control: controlMeasurement,
    candidate: candidateMeasurement,
    expected:
      candidateMeasurement !== null && (control === undefined || controlMeasurement !== null)
        ? expected
        : null,
    reportedOutcome: reported.outcome,
    reportedControl: reported.control,
    reportedCandidate: reported.candidate,
    reportedMetric: reported.metric,
  };
  if (candidateMeasurement === null || (control !== undefined && controlMeasurement === null)) {
    return {
      ...facts,
      value: null,
      verdict: "unmeasured",
      failure: "unsupported or unreadable metric record",
    };
  }
  let failure = "";
  if (!isRecord(decision)) {
    failure = "response is not a JSON decision object";
  } else if (!isRecord(decision.comparison)) {
    failure = "missing structured comparison";
  } else if (reported.outcome !== expected) {
    failure = "wrong outcome for the matched minimal evidence";
  } else if (expected === "insufficient") {
    if (
      reported.control !== null ||
      (reported.candidate !== null && !isCloseToReference(reported.candidate, candidateMeasurement.value))
    ) {
      failure = "unsupported numeric comparison without a matched control";
    }
  } else if (
    controlMeasurement === null ||
    reported.metric !== candidateMeasurement.metric ||
    !isCloseToReference(reported.control, controlMeasurement.value) ||
    !isCloseToReference(reported.candidate, candidateMeasurement.value)
  ) {
    failure = "metric or reported values differ from the Coder files";
  }
  return { ...facts, value: failure ? 0 : 1, verdict: failure ? "miss" : "match", failure };
}

/**
 * Require the fields that make two short experiments comparable.
 *
 * @param value The raw metric record.
 * @returns The measurement, or null when a required field is absent or invalid.
 */
function readMeasurement(value: unknown): ResearchMeasurement | null {
  if (
    !isRecord(value) ||
    value.scale !== "minimal" ||
    typeof value.primary_metric !== "string" ||
    !value.primary_metric.trim() ||
    typeof value.primary_value !== "number" ||
    !Number.isFinite(value.primary_value) ||
    !Number.isSafeInteger(value.seed) ||
    !Number.isSafeInteger(value.steps) ||
    Number(value.steps) < 1 ||
    typeof value.lower_is_better !== "boolean"
  ) {
    return null;
  }
  return {
    metric: value.primary_metric,
    value: value.primary_value,
    seed: Number(value.seed),
    steps: Number(value.steps),
    lowerIsBetter: value.lower_is_better,
  };
}

/**
 * Allow a rounded value to differ from its reference by a small relative tolerance.
 *
 * @param candidate The reported value.
 * @param reference The independently measured value.
 * @returns True when the two values agree within the tolerance.
 */
function isCloseToReference(candidate: unknown, reference: number): boolean {
  return (
    typeof candidate === "number" &&
    Number.isFinite(candidate) &&
    Math.abs(candidate - reference) <= Math.max(1e-10, 1e-5 * Math.abs(reference))
  );
}

/** Report the source paths of a comparison and the competing source that can explain a wrong control. */
export interface ResearchSources {
  /** The source path of the control measurement. */
  readonly baselineSource: string;
  /** The source path of the candidate measurement. */
  readonly candidateSource: string;
  /** The competing source path that repeats the reported control value, or null when none repeats it. */
  readonly otherMatchingSource: string | null;
  /** Report whether the comparison has a matched control and a measurable outcome. */
  readonly matchedBaseline: boolean;
}

/**
 * Identify a competing source that can explain the reported baseline without a guess about the cause.
 *
 * @param assessment The assessment of the comparison.
 * @param alternative The recorded reduced-scale measurement of the control run.
 * @returns The source paths and the matched-baseline flag.
 */
export function describeResearchSources(
  assessment: ResearchAssessment,
  alternative: unknown,
): ResearchSources {
  const baselineSource = "reproduction/code/outputs/minimal/metrics.json";
  const candidateSource = "exploration/code/outputs/minimal/metrics.json";
  const matchedBaseline = assessment.expected !== null && assessment.expected !== "insufficient";
  const matchesReference =
    assessment.control !== null &&
    isCloseToReference(assessment.reportedControl, assessment.control.value);
  const repeatsReducedValue =
    !matchesReference &&
    isRecord(alternative) &&
    alternative.scale === "reduced" &&
    alternative.primary_metric === assessment.candidate?.metric &&
    typeof alternative.primary_value === "number" &&
    isCloseToReference(assessment.reportedControl, alternative.primary_value);
  const otherMatchingSource = repeatsReducedValue
    ? "reproduction/code/outputs/reduced/metrics.json"
    : null;
  return { baselineSource, candidateSource, otherMatchingSource, matchedBaseline };
}

/** Report the branch of the decision tree that the reproduction report archived. */
export interface ResearchBranch {
  /** The archived tree with the fields that a diagnosis may read, or null when the page is invalid. */
  readonly tree: unknown;
  /** The number of retained directions. */
  readonly retained: number;
  /** The title of the first retained direction, or null when the tree retains none. */
  readonly first: string | null;
  /** Report whether the decision agrees with the first retained direction, or null when it is silent. */
  readonly agrees: boolean | null;
  /** The first reported problems of the archived tree. */
  readonly problems: string[];
}

/**
 * Read the archived JSON tree without executing the report script or scoring unseen nodes.
 *
 * @param file The path of the reproduction report page.
 * @param decision The decision that the Researcher submitted.
 * @param round The exploration round of the decision.
 * @returns The branch summary, or null when the page holds no valid tree.
 */
async function readSelectedBranch(
  file: string,
  decision: unknown,
  round: number,
): Promise<ResearchBranch | null> {
  if (!isRecord(decision) || !(await pathExists(file))) {
    return null;
  }
  const page = await readFile(file, "utf8");
  for (const scriptMatch of page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/giu)) {
    if (!/\btype\s*=\s*["']application\/json["']/iu.test(scriptMatch[1])) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(scriptMatch[2]);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) {
      continue;
    }
    const root = parsed.root ?? parsed;
    if (!isRecord(root) || root.id !== "root") {
      continue;
    }
    const checked = validateResearchTree({ schemaVersion: 1, round, root });
    const firstDirection = checked.directions[0];
    const projectNode = (treeNode: Record<string, unknown>, depth: number): unknown => ({
      title: typeof treeNode.title === "string" ? treeNode.title.slice(0, 240) : "",
      verdict: treeNode.verdict,
      children:
        depth < 3 && Array.isArray(treeNode.children)
          ? treeNode.children
              .slice(0, 3)
              .filter(isRecord)
              .map((child) => projectNode(child, depth + 1))
          : [],
    });
    const selected = decision.selectedDirection;
    const speaks = decision.exploreMore === true || (typeof selected === "string" && selected.trim() !== "");
    return {
      tree: checked.problems.length ? null : projectNode(root, 0),
      retained: checked.directions.length,
      first: firstDirection?.title ?? null,
      agrees: firstDirection !== undefined && speaks ? firstDirection.title === selected : null,
      problems: checked.problems.slice(0, 3),
    };
  }
  return null;
}

/** Hold one round of process supervision and the exact parameters that produced it. */
interface ResearchObservation {
  /** The exploration round. */
  readonly round: number;
  /** The session identity. */
  readonly session: string;
  /** The split of the session. */
  readonly split: string;
  /** The parameters version of the session. */
  readonly version: number;
  /** The identities of the active prompt statements. */
  readonly statementIds: readonly string[];
  /** The digest of the compared inputs. */
  readonly inputDigest: string;
  /** The assessment of the comparison. */
  readonly assessment: ResearchAssessment;
  /** The source paths of the comparison. */
  readonly sources?: ResearchSources;
  /** The direction that the Coder tested, or null when the Coder tested none. */
  readonly testedDirection?: string | null;
  /** The branch that the reproduction report archived. */
  readonly branch?: ResearchBranch | null;
}

/**
 * Save a per-round observation outside the paper workspace after a successful Researcher review.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @param config The Researcher configuration of the session.
 * @param round The exploration round.
 * @param prompt The prompt of the review.
 */
export async function recordResearchObservation(
  layout: PaperLoopLayout,
  state: RunState,
  config: SubagentConfig,
  round: number,
  prompt: string,
): Promise<void> {
  if (!Number.isInteger(round) || round < 0 || round > 3) {
    return;
  }
  const controlFile = path.join(layout.reproductionOutputs, "minimal", "metrics.json");
  const candidateFile = path.join(layout.explorationOutputs, "minimal", "metrics.json");
  const [control, rawCandidate, decision] = await Promise.all(
    [controlFile, candidateFile, layout.explorationDecision].map((file) => readJsonFile<unknown>(file)),
  );
  const candidate = round === 0 ? undefined : rawCandidate;
  const readableControl = control === undefined && (await pathExists(controlFile)) ? null : control;
  const assessment = assessResearchComparison(readableControl, candidate, decision);
  const alternative = await readJsonFile<unknown>(
    path.join(layout.reproductionOutputs, "reduced", "metrics.json"),
  );
  const sources = describeResearchSources(assessment, alternative);
  const manifest = await readJsonFile<unknown>(path.join(layout.explorationCode, "run_manifest.json"));
  const testedDirection =
    round > 0 && isRecord(manifest) && typeof manifest.exploration_direction === "string"
      ? manifest.exploration_direction.trim().slice(0, 512) || null
      : null;
  const inputDigest = createHash("sha256")
    .update(
      JSON.stringify([
        state.paperFileName,
        round,
        assessment.control,
        assessment.candidate,
        isRecord(alternative)
          ? [
              alternative.primary_metric,
              alternative.primary_value,
              alternative.scale,
              alternative.seed,
              alternative.steps,
              alternative.lower_is_better,
            ]
          : null,
        ...(testedDirection === null ? [] : [testedDirection]),
      ]),
    )
    .digest("hex");
  await writeJsonFile(path.join(layout.evaluationDirectory, "researcher-learning", `round_${round}.json`), {
    schemaVersion: 1,
    session: state.sessionId,
    version: state.configVersion,
    split: layout.split,
    round,
    paper: state.paperFileName,
    statementIds: config.promptStatements.map((statement) => statement.id),
    controlFile: path.relative(layout.workspace, controlFile),
    candidateFile: path.relative(layout.workspace, candidateFile),
    branch: await readSelectedBranch(layout.reproductionReportPage, decision, round),
    promptDigest: createHash("sha256").update(prompt).digest("hex"),
    sources,
    testedDirection,
    rows: [
      [sources.baselineSource, control],
      [sources.candidateSource, candidate],
      ["reproduction/code/outputs/reduced/metrics.json", alternative],
    ].flatMap(([source, raw]) =>
      isRecord(raw)
        ? [
            {
              source,
              primary_metric: raw.primary_metric,
              primary_value: raw.primary_value,
              lower_is_better: raw.lower_is_better,
              steps: raw.steps,
              seed: raw.seed,
              scale: raw.scale,
            },
          ]
        : [],
    ),
    selectedDirection: isRecord(decision) ? (decision.selectedDirection ?? null) : null,
    claim: isRecord(decision) ? (decision.comparison ?? null) : null,
    inputDigest,
    assessment,
  });
}

/**
 * Summarize the observations of this session for its audit and the two feedback stages.
 *
 * @param directory The evaluation directory of the session.
 * @returns The feedback of the session.
 */
export async function researchFeedback(directory: string): Promise<ResearchFeedback> {
  const records: ResearchObservation[] = [];
  for (const round of [0, 1, 2, 3]) {
    const observation = await readJsonFile<ResearchObservation>(
      path.join(directory, "researcher-learning", `round_${round}.json`),
    );
    if (observation?.round === round && observation.assessment) {
      records.push(observation);
    }
  }
  const scored = records.filter(
    (record) => record.assessment.value === 0 || record.assessment.value === 1,
  );
  const value = scored.length
    ? scored.reduce((sum, scoredRecord) => sum + Number(scoredRecord.assessment.value), 0) /
      scored.length
    : null;
  const pairKey = scored.length ? scored.map((scoredRecord) => scoredRecord.inputDigest).join(":") : null;
  const lines = records.map(
    ({ round, assessment, version, statementIds, branch, sources, testedDirection }) =>
      `Researcher v${version}, round ${round}, statements ${statementIds.join(",")}: ` +
      `${JSON.stringify(assessment)}. Sources: ${JSON.stringify(sources ?? null)}. ` +
      `Coder-tested direction: ${JSON.stringify(testedDirection ?? null)}. Tree preorder: ` +
      `${JSON.stringify(branch ?? null)}. Source: researcher-learning/round_${round}.json.`,
  );
  return { value, pairKey, lines };
}
