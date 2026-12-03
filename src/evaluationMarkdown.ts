// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Read task-scoped numeric declarations for the evaluation gate and the measured parity. */
import type { EvaluationDocument } from "./evaluation.js";

/** A finite decimal or scientific numeric literal. */
const NUMBER_PATTERN = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?`;

/** The score scale shared by JSON and Markdown evaluation records. */
const MAXIMUM_TASK_SCORE = 5;

/** The explicit score and its denominator from one declaration. */
interface MarkdownScore {
  readonly value: number;
  readonly denominator: number;
}

/** All declarations belonging to one task heading or summary-table row. */
interface MarkdownTask {
  headingCount: number;
  readonly scores: MarkdownScore[];
  readonly hours: number[];
}

/** The parsed report values; code examples and HTML comments are excluded. */
interface MarkdownValues {
  readonly tasks: Map<number, MarkdownTask>;
  readonly totals: number[];
  readonly problems: string[];
}

/** Compare finite numeric representations without scientific rounding of scores or hours. */
function sameNumber(first: number, second: number): boolean {
  return Number.isFinite(first) && Number.isFinite(second) &&
    Math.abs(first - second) <= 1e-10 * Math.max(1, Math.abs(first), Math.abs(second));
}

/** Preserve the existing allowance for human-hour estimates displayed to two decimal places. */
function sameReportedHours(reported: number, expected: number): boolean {
  return sameNumber(reported, expected) || sameNumber(reported, Number(expected.toFixed(2)));
}

/** Remove examples and comments before inspecting the report's stated values. */
function visibleLines(markdown: string): string[] {
  const lines: string[] = [];
  let fence: string | undefined;
  for (const line of markdown.replace(/<!--[\s\S]*?-->/gu, "").split(/\r?\n/u)) {
    const marker = /^\s*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (marker !== undefined) {
      if (fence === undefined) fence = marker[0];
      else if (marker[0] === fence) fence = undefined;
      continue;
    }
    if (fence === undefined) lines.push(line.replace(/[*_`]/gu, ""));
  }
  return lines;
}

/** Return the mutable collection for a task, creating it at first use. */
function taskValues(values: MarkdownValues, task: number): MarkdownTask {
  let entry = values.tasks.get(task);
  if (entry === undefined) {
    entry = { headingCount: 0, scores: [], hours: [] };
    values.tasks.set(task, entry);
  }
  return entry;
}

/** Parse a score table cell while retaining an explicit denominator. */
function scoreCell(text: string): MarkdownScore | undefined {
  const match = new RegExp(`^\\s*(${NUMBER_PATTERN})(?:\\s*/\\s*(${NUMBER_PATTERN}))?\\s*$`, "u").exec(text);
  return match === null ? undefined
    : { value: Number(match[1]), denominator: Number(match[2] ?? MAXIMUM_TASK_SCORE) };
}

/** Parse supported task headings and summary tables without a whole-document value fallback. */
function readMarkdown(markdown: string): MarkdownValues {
  const values: MarkdownValues = { tasks: new Map(), totals: [], problems: [] };
  let current: number | undefined;
  let headingLevel = 0;
  let inTotals = false;
  let columns: string[] | undefined;
  for (const line of visibleLines(markdown)) {
    const heading = /^(#{1,6})\s+(.+)$/u.exec(line);
    if (heading !== null) {
      const task = /^Task\s+(\d+)\b/iu.exec(heading[2]);
      if (task !== null) {
        current = Number(task[1]);
        headingLevel = heading[1].length;
        taskValues(values, current).headingCount += 1;
        inTotals = false;
      } else if (heading[1].length <= headingLevel || current === undefined) {
        current = undefined;
        inTotals = /\bTotals?\b/iu.test(heading[2]);
      }
    }
    if (/^\s*\|/u.test(line)) {
      const cells = line.trim().replace(/^\||\|$/gu, "").split("|").map((cell) => cell.trim());
      if (cells.some((cell) => /^Task$/iu.test(cell))) {
        columns = cells.map((cell) => cell.toLowerCase());
      } else if (columns !== undefined && !cells.every((cell) => /^:?-+:?$/u.test(cell))) {
        const identifier = /^(?:Task\s*)?(\d+)$/iu.exec(cells[columns.indexOf("task")] ?? "");
        if (identifier !== null) {
          const task = taskValues(values, Number(identifier[1]));
          const scoreIndex = columns.findIndex((cell) => /^(quality )?score$/u.test(cell));
          const score = scoreCell(cells[scoreIndex] ?? "");
          const hours = cells[columns.indexOf("human hours")] ?? "";
          if (score !== undefined) task.scores.push(score);
          if (new RegExp(`^${NUMBER_PATTERN}$`, "u").test(hours)) task.hours.push(Number(hours));
          else values.problems.push(`Invalid table hours for task ${identifier[1]}.`);
          if (score === undefined) values.problems.push(`Invalid table score for task ${identifier[1]}.`);
        }
      }
      continue;
    }
    if (line.trim() !== "") columns = undefined;
    const total = new RegExp(`Total\\s+human\\s+hours\\s*[:=]?\\s*(${NUMBER_PATTERN})`, "iu").exec(line);
    if (total !== null) {
      values.totals.push(Number(total[1]));
      continue;
    }
    const summed = inTotals
      ? new RegExp(`\\bsum\\s+to\\s+(${NUMBER_PATTERN})\\s+human[- ]hours?\\b`, "iu").exec(line) : null;
    if (summed !== null) {
      values.totals.push(Number(summed[1]));
      continue;
    }
    const hours = new RegExp(`human[- ]hours?\\s*[:=]?\\s*(${NUMBER_PATTERN})`, "iu").exec(line);
    if (current !== undefined) {
      const task = taskValues(values, current);
      const score = new RegExp(
        `^\\s*(?:-\\s*)?(?:quality\\s+)?score\\s*[:=]?\\s*(${NUMBER_PATTERN})\\s*/\\s*(${NUMBER_PATTERN})`, "iu",
      ).exec(line);
      const headingScore = heading === null ? null
        : new RegExp(`(${NUMBER_PATTERN})\\s*/\\s*(${NUMBER_PATTERN})`, "u").exec(line);
      const declared = score ?? headingScore;
      if (declared !== null) task.scores.push({ value: Number(declared[1]), denominator: Number(declared[2]) });
      if (hours !== null) task.hours.push(Number(hours[1]));
    } else if (inTotals && hours !== null) values.totals.push(Number(hours[1]));
  }
  return values;
}

/** Check all declared scores of one task, including duplicate and contradictory declarations. */
function scoreMatches(task: MarkdownTask | undefined, expected: number): boolean {
  return task !== undefined && task.headingCount <= 1 && task.scores.length > 0 &&
    expected >= 0 && expected <= MAXIMUM_TASK_SCORE && task.scores.every((score) =>
      sameNumber(score.value, expected) && sameNumber(score.denominator, MAXIMUM_TASK_SCORE));
}

/** Read task-scoped numeric score parity for the level-3 measurement.
 * @param markdown The readable evaluation record.
 * @param task The expected task identifier.
 * @param expected The JSON qualityScore value.
 * @returns True when every score declaration for this task agrees with the expected value.
 */
export function markdownTaskScoreMatches(markdown: string, task: number, expected: number): boolean {
  return scoreMatches(readMarkdown(markdown).tasks.get(task), expected);
}

/** Validate readable scores and hours using the same numeric interpretation as the level-3 measurement.
 * @param document The checked JSON evaluation document.
 * @param markdown The readable evaluation record.
 * @returns One problem per absent, ambiguous, or conflicting declaration.
 */
export function validateEvaluationMarkdown(document: EvaluationDocument, markdown: string): string[] {
  if (markdown.trim() === "") return ["evals.md is empty."];
  const values = readMarkdown(markdown);
  const problems = [...values.problems];
  for (const [identifier, task] of values.tasks) {
    if (!document.tasks.some((entry) => entry.task === identifier)) {
      problems.push(`Unknown Markdown task ${identifier}.`);
    }
    if (task.headingCount > 1) problems.push(`Duplicate Markdown heading for task ${identifier}.`);
  }
  for (const task of document.tasks) {
    const declared = values.tasks.get(task.task);
    if (!scoreMatches(declared, task.qualityScore)) {
      problems.push(`evals.md does not show the score ${task.qualityScore}/5 for task ${task.task} consistently.`);
    }
    if (!declared || declared.hours.length === 0 ||
        declared.hours.some((hours) => !sameReportedHours(hours, task.humanHours))) {
      problems.push(`evals.md does not show the human hours of task ${task.task} consistently.`);
    }
  }
  if (values.totals.length === 0 || values.totals.some((hours) => !sameNumber(hours, document.totals.humanHours))) {
    problems.push("evals.md does not show the total human hours consistently.");
  }
  return problems;
}
