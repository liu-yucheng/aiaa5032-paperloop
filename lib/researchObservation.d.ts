import type { PaperLoopLayout } from "./paths.js";
import type { RunState, SubagentConfig } from "./types.js";
/** State the evidence that is visible to the Researcher before an outcome can be scored. */
export declare const RESEARCH_POLICY_CONTEXT: string;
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
/**
 * Score a decision only when the minimal candidate exposes a supported primary metric.
 *
 * @param control The recorded control measurement, or undefined when no control file exists.
 * @param candidate The recorded candidate measurement, or undefined when no candidate file exists.
 * @param decision The decision that the Researcher submitted.
 * @returns The assessment of the comparison.
 */
export declare function assessResearchComparison(control: unknown, candidate: unknown, decision: unknown): ResearchAssessment;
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
export declare function describeResearchSources(assessment: ResearchAssessment, alternative: unknown): ResearchSources;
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
 * Save a per-round observation outside the paper workspace after a successful Researcher review.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @param config The Researcher configuration of the session.
 * @param round The exploration round.
 * @param prompt The prompt of the review.
 */
export declare function recordResearchObservation(layout: PaperLoopLayout, state: RunState, config: SubagentConfig, round: number, prompt: string): Promise<void>;
/**
 * Summarize the observations of this session for its audit and the two feedback stages.
 *
 * @param directory The evaluation directory of the session.
 * @returns The feedback of the session.
 */
export declare function researchFeedback(directory: string): Promise<ResearchFeedback>;
