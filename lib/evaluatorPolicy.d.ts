/** Caller-selected rules for one-shot evaluation, without changing the native loss definition. */
import type { StageId } from "./types.js";
/**
 * Return the extra rules for the two evaluation stages of a one-shot pass.
 *
 * @param stage The stage that receives the prompt.
 * @param enabled Whether the caller selected the one-shot policy.
 * @returns The policy lines, or an empty list for the default policy and other stages.
 */
export declare function evaluatorPolicyLines(stage: StageId, enabled: boolean): readonly string[];
