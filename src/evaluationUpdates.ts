// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Record proposed changes and actual prompt additions after the native revision validation. */
import path from "node:path";
import { SUBAGENT_NAMES } from "./constants.js";
import { readSubagentConfigAtVersion } from "./config.js";
import { isRecord } from "./errors.js";
import { readJsonFile, writeJsonFile } from "./files.js";
import type { PaperLoopLayout } from "./paths.js";
import type { PromptStatement, SubagentName } from "./types.js";

/** The prompt additions observed for one subagent in one accepted revision. */
export interface EvaluationPromptUpdate {
  readonly subagent: SubagentName;
  readonly beforeGrowth: number;
  readonly afterGrowth: number;
  readonly addedStatements: readonly PromptStatement[];
  readonly prefixPreserved: boolean;
}

/** An application record, separate from the evaluation of the pre-update artifacts. */
export interface EvaluationUpdateRecord {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly parentVersion: number;
  readonly configVersion: number;
  readonly proposedChangeCount: number;
  readonly appliedStatementCount: number;
  readonly subagents: readonly EvaluationPromptUpdate[];
  /** No later experiment or model execution is inferred from a saved prompt addition. */
  readonly subsequentTaskMeasured: false;
  readonly at: string;
}

/**
 * Save the accepted prompt additions without overwriting the pre-update evaluation or loss.
 *
 * @param layout The layout before the native pending records move to applied.
 * @param parentVersion The configuration that produced the evaluated artifacts.
 * @param configVersion The accepted configuration after the update.
 * @returns The record written beside evals.json.
 */
export async function recordEvaluationUpdates(
  layout: PaperLoopLayout,
  parentVersion: number,
  configVersion: number,
): Promise<EvaluationUpdateRecord> {
  const subagents: EvaluationPromptUpdate[] = [];
  for (const name of SUBAGENT_NAMES) {
    const before = await readSubagentConfigAtVersion(layout, name, parentVersion);
    const after = await readSubagentConfigAtVersion(layout, name, configVersion);
    if (before === undefined || after === undefined) {
      throw new Error(`Cannot record the accepted prompt update of ${name}: a configuration is absent.`);
    }
    const prefixPreserved = before.promptStatements.every((statement, index) => {
      const next = after.promptStatements[index];
      return next !== undefined && next.id === statement.id && next.text === statement.text &&
        next.addedAtVersion === statement.addedAtVersion;
    });
    if (!prefixPreserved) {
      throw new Error(`Cannot record the accepted prompt update of ${name}: the prefix changed.`);
    }
    subagents.push({
      subagent: name,
      beforeGrowth: before.promptStatements.filter((statement) => statement.addedAtVersion >= 1).length,
      afterGrowth: after.promptStatements.filter((statement) => statement.addedAtVersion >= 1).length,
      addedStatements: after.promptStatements.slice(before.promptStatements.length),
      prefixPreserved,
    });
  }
  const planFile = await readJsonFile<unknown>(path.join(layout.evolutionDirectory, "plan.json"));
  const plan = isRecord(planFile) && isRecord(planFile["plan"]) ? planFile["plan"] : {};
  const changes = Array.isArray(plan["proposed_changes"]) ? plan["proposed_changes"] : [];
  const record: EvaluationUpdateRecord = {
    schemaVersion: 1,
    sessionId: layout.sessionId,
    parentVersion,
    configVersion,
    proposedChangeCount: changes.length,
    appliedStatementCount: subagents.reduce((sum, entry) => sum + entry.addedStatements.length, 0),
    subagents,
    subsequentTaskMeasured: false,
    at: new Date().toISOString(),
  };
  await writeJsonFile(path.join(layout.evaluationDirectory, "prompt-updates.json"), record);
  return record;
}
