import type { PaperLoopLayout } from "./paths.js";
import type { RunState } from "./types.js";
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
    status: "running" | "unmeasured" | "no-miss" | "not-reproduced" | "accepted" | "rejected" | "inconclusive";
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
        attempts: {
            rule?: string;
            reason: string;
        }[];
        nextCheck?: string;
    }[];
    /** The additional weakness that the Evolver reported, which no check verifies yet. */
    hypothesis?: {
        observation: string;
        round: number;
        nextCheck: string;
    };
    /** Every model call of the trial, in order. */
    calls: {
        role: string;
        prompt: string;
        answer: unknown;
    }[];
    /** The baseline replay scores. */
    before?: ResearchReviewScore[];
    /** The bounded proposals of the trial. */
    attempts: {
        proposal: unknown;
        after?: ResearchReviewScore[];
        reason: string;
    }[];
}
/**
 * Run automatic diagnosis, propose one rule, replay it, and keep only a non-regressing gain.
 *
 * @param layout The layout of the session.
 * @param state The state of the session.
 * @param ask The replay callback.
 * @returns The trial record, or undefined when the session is not a training session.
 */
export declare function runResearchTrial(layout: PaperLoopLayout, state: RunState, ask: ResearchInference): Promise<ResearchTrial | undefined>;
/**
 * Write the measured Researcher prompt into the new revision when an autonomous trial managed this session.
 *
 * @param layout The layout of the session.
 * @param session The session identity.
 * @param parent The parent parameters version.
 * @param next The new parameters version.
 */
export declare function applyResearchTrial(layout: PaperLoopLayout, session: string, parent: number, next: number): Promise<void>;
