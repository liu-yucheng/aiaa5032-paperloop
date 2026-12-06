// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Read a canonical rubric and decide which of its criteria the agentic system may judge. */
import { promises as fs } from "node:fs";
import path from "node:path";

import { isRecord, PaperLoopError } from "./errors.js";
import type { PaperLoopLayout } from "./paths.js";
import type { StageId } from "./types.js";

/** The only rubric schema version that the plugin reads. */
export const RUBRIC_SCHEMA_VERSION = 1;

/** The sub-directory of the paper workspace that holds the referenced rubric. */
export const RUBRIC_DIRECTORY_NAME = "rubrics";

/**
 * The benchmark category whose criteria need a judgement about the paper result.
 *
 * A criterion of this category asks whether the reproduced result is correct. The agentic system
 * cannot verify that answer, because only the foundation model can read the paper and compare the
 * numbers. The plugin records the exclusion and never hands the criterion to a subagent.
 */
export const MODEL_ONLY_BENCHMARK_CATEGORY = "Result Analysis";

/** The origin of a criterion that the agentic system writes itself from the paper. */
const DERIVED_ORIGIN = "derived";

/** The origin of a criterion that a benchmark supplies. */
const BENCHMARK_ORIGIN = "benchmark";

/** One criterion of one task, with the decision about who may judge it. */
export interface RubricCriterion {
  readonly identifier: string;
  readonly text: string;
  readonly origin: string;
  /** True when the agentic system can decide the criterion from its own files. */
  readonly checkable: boolean;
}

/** One task of the rubric, with the criteria that the agentic system may judge. */
export interface RubricTask {
  readonly task: number;
  readonly stage: string;
  readonly title: string;
  readonly product: string;
  /** The artifacts that the task expects the paper workspace to hold. */
  readonly evidence: readonly string[];
  readonly criteria: readonly RubricCriterion[];
}

/** A canonical rubric that the caller referenced for one paper. */
export interface ReferencedRubric {
  readonly paperId: string;
  readonly paperTitle: string;
  readonly paperFileName: string;
  /** The path of the rubric copy, relative to the paper workspace. */
  readonly relativePath: string;
  readonly tasks: readonly RubricTask[];
  /** The number of criteria that the plugin excluded from every subagent. */
  readonly excludedCriterionCount: number;
  /** The benchmark categories that the exclusion covers. */
  readonly excludedCategories: readonly string[];
}

/** Read one text field of an object, or raise the rubric error. */
function requireText(record: Record<string, unknown>, key: string, file: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new PaperLoopError(
      "FILE_IO",
      `The rubric ${file} declares no text in the field ${key}.`,
      { file },
    );
  }
  return value;
}

/** Read one integer field of an object, or raise the rubric error. */
function requireInteger(record: Record<string, unknown>, key: string, file: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new PaperLoopError(
      "FILE_IO",
      `The rubric ${file} declares no integer in the field ${key}.`,
      { file },
    );
  }
  return value;
}

/** Read the artifact list of one task. A malformed entry adds no path. */
function readEvidence(raw: unknown): readonly string[] {
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
}

/** Decide whether the agentic system can judge one criterion from its own files. */
function checkableCriterion(raw: Record<string, unknown>): boolean {
  const origin = typeof raw["origin"] === "string" ? raw["origin"] : "";
  if (origin === DERIVED_ORIGIN) {
    return true;
  }
  if (origin !== BENCHMARK_ORIGIN) {
    return true;
  }
  return raw["benchmark_category"] !== MODEL_ONLY_BENCHMARK_CATEGORY;
}

/** The criteria that one rubric excludes, and the categories that the exclusion covers. */
interface ExclusionCount {
  count: number;
  readonly categories: Set<string>;
}

/** Read the criteria of one task and count the excluded ones. */
function readCriteria(
  raw: unknown,
  file: string,
  excluded: ExclusionCount,
): readonly RubricCriterion[] {
  if (!Array.isArray(raw)) {
    throw new PaperLoopError("FILE_IO", `The rubric ${file} declares no criteria list.`, { file });
  }
  const criteria: RubricCriterion[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      throw new PaperLoopError("FILE_IO", `A criterion of the rubric ${file} is not an object.`, {
        file,
      });
    }
    const checkable = checkableCriterion(entry);
    if (!checkable) {
      const category = entry["benchmark_category"];
      excluded.count += 1;
      excluded.categories.add(
        typeof category === "string" ? category : MODEL_ONLY_BENCHMARK_CATEGORY,
      );
      continue;
    }
    criteria.push({
      identifier: requireText(entry, "id", file),
      text: requireText(entry, "text", file),
      origin: typeof entry["origin"] === "string" ? entry["origin"] : "",
      checkable,
    });
  }
  return criteria;
}

/**
 * Read a canonical rubric from a file.
 *
 * The function accepts schema version 1 only. A criterion that needs a judgement about the paper
 * result is counted, reported, and dropped, so no subagent ever reads it.
 *
 * @param file The absolute path of the rubric file.
 * @param relativePath The path that the prompt shows. The default is the file name.
 * @returns The referenced rubric, with the checkable criteria of each task.
 */
export async function readReferencedRubric(
  file: string,
  relativePath: string = path.basename(file),
): Promise<ReferencedRubric> {
  const text = await fs.readFile(file, "utf8");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new PaperLoopError("FILE_IO", `The rubric ${file} is not valid JSON.`, { file }, {
      cause: error,
    });
  }
  if (!isRecord(value)) {
    throw new PaperLoopError("FILE_IO", `The rubric ${file} is not a JSON object.`, { file });
  }
  if (value["schemaVersion"] !== RUBRIC_SCHEMA_VERSION) {
    throw new PaperLoopError(
      "FILE_IO",
      `The rubric ${file} declares schema version ${String(value["schemaVersion"])}. ` +
        `The plugin reads version ${RUBRIC_SCHEMA_VERSION}.`,
      { file },
    );
  }
  const paper = isRecord(value["paper"]) ? value["paper"] : {};
  const rubric = isRecord(value["rubric"]) ? value["rubric"] : {};
  const rawTasks = rubric["tasks"];
  if (!Array.isArray(rawTasks) || rawTasks.length === 0) {
    throw new PaperLoopError("FILE_IO", `The rubric ${file} declares no task.`, { file });
  }
  const excluded: ExclusionCount = { count: 0, categories: new Set<string>() };
  const tasks: RubricTask[] = [];
  for (const entry of rawTasks) {
    if (!isRecord(entry)) {
      throw new PaperLoopError("FILE_IO", `A task of the rubric ${file} is not an object.`, {
        file,
      });
    }
    tasks.push({
      task: requireInteger(entry, "task", file),
      stage: requireText(entry, "stage", file),
      title: requireText(entry, "title", file),
      product: typeof entry["product"] === "string" ? entry["product"] : "",
      evidence: readEvidence(entry["evidence"]),
      criteria: readCriteria(entry["criteria"], file, excluded),
    });
  }
  return {
    paperId: typeof value["paperId"] === "string" ? value["paperId"] : "",
    paperTitle: typeof paper["title"] === "string" ? paper["title"] : "",
    paperFileName: typeof paper["fileName"] === "string" ? paper["fileName"] : "",
    relativePath,
    tasks,
    excludedCriterionCount: excluded.count,
    excludedCategories: [...excluded.categories].sort(),
  };
}

/**
 * Copy a rubric into the paper workspace and read the copy.
 *
 * The copy is the reference that a subagent may read, so a later change to the caller file cannot
 * change the record of a finished pass.
 *
 * @param layout The layout of the session.
 * @param source The absolute path of the rubric file that the caller named.
 * @returns The referenced rubric, read from the copy.
 */
export async function placeReferencedRubric(
  layout: PaperLoopLayout,
  source: string,
): Promise<ReferencedRubric> {
  const directory = layout.originalRubrics;
  await fs.mkdir(directory, { recursive: true });
  const target = path.join(directory, path.basename(source));
  if (path.resolve(source) !== path.resolve(target)) {
    await fs.copyFile(source, target);
  }
  const relativePath = path
    .relative(layout.workspace, target)
    .replaceAll("\\", "/");
  return readReferencedRubric(target, relativePath);
}

/** The rule that keeps the rubric a reference and never an authority. */
export const RUBRIC_POLICY_RULES: string =
  "The referenced rubric is a reference, not an authority. The plugin does not grade you against " +
  "it, and a criterion that it lists does not replace the stage contract. Use a criterion to aim " +
  "your work, then prove the work with your own files. " +
  "A criterion about the correctness of the paper result is absent from this list, because the " +
  "agentic system cannot verify the result of the foundation model. Never report a score for " +
  "result correctness, never claim that a reproduced number is correct, and never treat the " +
  "foundation model as the object of the evaluation.";

/**
 * Build the rubric section of one stage prompt.
 *
 * A stage receives the criteria of its own task. The two evaluation stages receive every remaining
 * criterion, because they report the maturity of the whole pass.
 *
 * @param rubric The referenced rubric.
 * @param stage The stage that the prompt addresses.
 * @returns The prompt lines, or an empty list when the stage has no criterion.
 */
export function rubricStageLines(rubric: ReferencedRubric, stage: StageId): string[] {
  const evaluates = stage === "self_eval" || stage === "self_evolve";
  const selected = rubric.tasks.filter((task) => evaluates || task.stage === stage);
  const lines: string[] = [];
  if (selected.length === 0) {
    return lines;
  }
  lines.push(`Referenced rubric: ${rubric.relativePath}`);
  if (rubric.paperId !== "") {
    lines.push(`Rubric identity: ${rubric.paperId}.`);
  }
  lines.push("");
  for (const task of selected) {
    lines.push(`Task ${task.task} · ${task.title} (stage ${task.stage})`);
    if (evaluates) {
      lines.push(`The stage that owns this task: ${task.stage}.`);
    }
    if (task.evidence.length > 0) {
      lines.push(`The evidence that the task expects: ${task.evidence.join(", ")}.`);
    }
    for (const criterion of task.criteria) {
      lines.push(`- ${criterion.identifier}: ${criterion.text}`);
    }
    lines.push("");
  }
  if (rubric.excludedCriterionCount > 0) {
    const count = rubric.excludedCriterionCount;
    lines.push(
      `The plugin excluded ${count} benchmark ${count === 1 ? "criterion" : "criteria"} from ` +
        `every subagent, in the ${rubric.excludedCategories.join(", ")} ` +
        `${rubric.excludedCategories.length === 1 ? "category" : "categories"}. ` +
        "A criterion of an excluded category asks about the correctness of the paper result, " +
        "which the agentic system cannot verify.",
    );
  }
  return lines;
}
