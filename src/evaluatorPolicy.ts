// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Caller-selected rules for one-shot evaluation, without changing the native loss definition. */
import type { StageId } from "./types.js";

/**
 * Return the extra rules for the two evaluation stages of a one-shot pass.
 *
 * @param stage The stage that receives the prompt.
 * @param enabled Whether the caller selected the one-shot policy.
 * @returns The policy lines, or an empty list for the default policy and other stages.
 */
export function evaluatorPolicyLines(stage: StageId, enabled: boolean): readonly string[] {
  if (!enabled) {
    return [];
  }
  if (stage === "self_eval") {
    return [
      "This is a one-shot evaluation of the recorded deliverables. Keep the five task records,",
      "their evidence, and the existing JSON and Markdown contract. Write no metrics object.",
      "Use the evidence that already exists. Do not request another paper run or a CPU/GPU",
      "comparison to complete this evaluation. Scientific limitations remain diagnostic notes;",
      "proof of scientific improvement is not an extra gate for a process refinement.",
      "An actionable refinement of an existing broad duty is a valid suggestion. State the",
      "observed gap, the target subagent, the concrete step, and the expected effect.",
      "Before calling an inconsistency an error, read any recorded mapping or explanation.",
      "Use native target metrics such as prompt_maturity and configs_maturity for prompt",
      "refinements. The plugin measures maturity and records accepted prompt additions.",
      "Earlier novelty-only instructions do not veto a concrete refinement in this mode.",
      "All read-only, caller-scope, evidence, append-only, and step constraints still apply.",
    ];
  }
  if (stage === "self_evolve") {
    return [
      "Default-accept each well-formed in-scope proposal in the pending one-shot plan.",
      "A concrete refinement of a broad existing duty is valid. Do not reject it solely",
      "because a broad rule exists, an effect history is absent, or scientific gain is unproved.",
      "These rules replace an earlier novelty-only acceptance instruction, not the read-only",
      "constitution or any caller-scope, append-only, identifier, or parameter-step constraint.",
      "Apply the proposed changes. Do not invent unrelated sampling or loss-weight changes",
      "when the plan proposes prompt refinements only. Record each unapplied item and its reason.",
      "Keep is valid when there is no actionable proposal or a structural constraint prevents it.",
      "Never edit evals.json, gradient.json, loss.json, or a file under configs_ro.",
      "Use the native maturity schedule. An accepted statement is not proof of a later task gain.",
    ];
  }
  return [];
}
