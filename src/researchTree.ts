// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Validate an optional Researcher evidence tree and derive its preorder queue. */

import { isRecord } from "./errors.js";

/** One retained direction in its original sibling order. */
export interface ResearchDirection {
  readonly id: string;
  readonly title: string;
  readonly priority: number;
}

/** The validation result contains no directions when the tree is invalid. */
export interface ResearchTreeValidation {
  readonly problems: readonly string[];
  readonly directions: readonly ResearchDirection[];
}

/**
 * Check a bounded tree without trusting a model-written priority or executing its proposals.
 *
 * @param value The parsed research_tree.json value.
 * @returns Validation problems and the retained preorder directions.
 */
export function validateResearchTree(value: unknown): ResearchTreeValidation {
  const problems: string[] = [];
  const directions: ResearchDirection[] = [];
  const identifiers = new Set<string>();
  let count = 0;

  /** Require a nonempty text field and retain its location in the error message. */
  function requireText(record: Record<string, unknown>, field: string, location: string): string {
    const text = record[field];
    if (typeof text !== "string" || text.trim() === "") {
      problems.push(`${location}.${field} must contain text.`);
      return "";
    }
    return text;
  }

  /** Visit one node in preorder and enforce the research depth and branch limits. */
  function visit(node: unknown, depth: number): void {
    count += 1;
    if (count > 40 || depth > 3) {
      problems.push("The research tree exceeds 40 nodes or depth 3.");
      return;
    }
    if (!isRecord(node)) {
      problems.push("Each research node must be an object.");
      return;
    }
    const identifier = requireText(node, "id", "node");
    const title = requireText(node, "title", identifier);
    requireText(node, "rationale", identifier);
    if (identifiers.has(identifier)) problems.push(`Duplicate research node: ${identifier}.`);
    identifiers.add(identifier);
    if (node["verdict"] !== "keep" && node["verdict"] !== "prune") {
      problems.push(`${identifier} must have a keep or prune verdict.`);
    }
    if (depth === 0 && (identifier !== "root" || node["verdict"] !== "keep")) {
      problems.push("The root must have id root and verdict keep.");
    }
    const evidence = node["evidence"];
    if (!Array.isArray(evidence) || evidence.length === 0) {
      problems.push(`${identifier} must cite at least one evidence item.`);
    } else {
      for (const item of evidence) {
        if (!isRecord(item)) {
          problems.push(`${identifier} has an invalid evidence item.`);
          continue;
        }
        requireText(item, "source", identifier);
        requireText(item, "finding", identifier);
      }
    }
    if (depth > 0 && node["verdict"] === "keep") {
      requireText(node, "hypothesis", identifier);
      const experiment = node["experiment"];
      if (!isRecord(experiment)) {
        problems.push(`${identifier} must specify a controlled experiment.`);
      } else {
        for (const field of ["change", "control", "measure", "successCriterion"]) {
          requireText(experiment, field, identifier);
        }
      }
      directions.push({ id: identifier, title, priority: directions.length + 1 });
    }
    const children = node["children"];
    if (!Array.isArray(children) || children.length > 3) {
      problems.push(`${identifier} must have an array of at most 3 children.`);
      return;
    }
    if (node["verdict"] === "prune" && children.length > 0) {
      problems.push(`${identifier} is pruned and cannot have children.`);
      return;
    }
    for (const child of children) visit(child, depth + 1);
  }

  if (!isRecord(value) || value["schemaVersion"] !== 1) {
    return { problems: ["The research tree must use schemaVersion 1."], directions: [] };
  }
  const round = value["round"];
  if (typeof round !== "number" || !Number.isInteger(round) || round < 0 || round > 3) {
    problems.push("The research tree round must be an integer from 0 to 3.");
  }
  visit(value["root"], 0);
  return { problems, directions: problems.length === 0 ? directions : [] };
}
