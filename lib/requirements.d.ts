/**
 * The validation requirements of each stage.
 *
 * This module is the one source of truth for what the plugin checks. The stage
 * prompt embeds the same statements, and the runner names the identifier of a
 * failed requirement. A subagent therefore knows the rule before it answers, and
 * a repair message cites that same rule.
 */
import type { StageId } from "./types.js";
/** One requirement that the plugin checks after a stage returns. */
export interface StageRequirement {
    /** The stable identifier that the prompt and the runner use. */
    readonly id: string;
    /** The checked fact, in one complete sentence. */
    readonly statement: string;
}
/** The requirements of one stage, in the order that the runner checks them. */
export declare const STAGE_REQUIREMENTS: Readonly<Record<StageId, readonly StageRequirement[]>>;
/** Return the requirements of one stage. */
export declare function stageRequirements(stage: StageId): readonly StageRequirement[];
/** Return the identifier of one requirement of one stage as a prompt label. */
export declare function requirementLabel(requirement: StageRequirement): string;
/**
 * The repair policy that the plugin follows after a failed validation.
 *
 * The plugin continues the same subagent session with the missing items. A fresh
 * attempt happens only after a hard time limit stop or an explicit RETRY.
 */
export declare const VALIDATION_POLICY: string;
