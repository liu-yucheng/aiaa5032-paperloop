// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Simulate one-shot and few-shot training under two loss definitions.
 *
 * The simulation answers one question. Does the short-run loss give a small split a training
 * signal that the long-run loss alone does not?
 *
 * The model of one trial is small and explicit:
 *
 * - the long-run loss starts at a fixed value and falls by a small amount when a shot improves an
 *   artifact, with noise that models a paper that differs from the last one;
 * - the short-run loss is `1 - maturity`, and maturity grows with each appended prompt statement
 *   and each parameters version;
 * - a growth decision costs nothing and gains one statement, so the only reason to grow is the
 *   loss that the growth lowers.
 *
 * The script reports three numbers for each split length:
 *
 * - `rewardGap` is the mean loss of a shot without growth minus the mean loss of the same shot
 *   with growth. A positive gap rewards growth. The long-run definition shows a gap near zero,
 *   because growth reaches the long-run loss one shot too late to justify itself;
 * - `meanDelta` is the mean change from one shot to the next;
 * - `noiseRatio` is `|meanDelta| / sd(delta)`, so a larger value means a steadier trajectory.
 *
 * Run it with `node scripts/loss-simulation.mjs`. The report also goes to the standard output.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

/** The parameters of one simulated trial. */
const SIMULATION = {
  trials: 400,
  seed: 20261203,
  /** The long-run loss of the first shot of a split. */
  startLoss: 0.62,
  /** The fall of the long-run loss that one grown artifact earns. */
  growthGain: 0.015,
  /** The standard deviation of the paper-to-paper change. */
  noise: 0.02,
  /** The share of statements that the target prompt holds. */
  statementTarget: 12,
  /** The number of statements that one shot may append. */
  statementsPerShot: 2,
  /** The weight of the short-run loss of the first shot. */
  initialWeight: 0.95,
  /** The factor that one shot applies to the short-run weight. */
  decay: 0.9,
  /** The floor of the short-run weight. */
  floor: 0.5,
  /** The ceiling of the short-run weight. */
  ceiling: 0.95,
};

/**
 * Return a deterministic pseudo-random generator.
 *
 * @param seed The seed.
 * @returns A function that returns one number in the range from zero to one.
 */
function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Return one sample from a normal distribution of mean zero.
 *
 * @param random The generator.
 * @param deviation The standard deviation.
 * @returns The sample.
 */
function normal(random, deviation) {
  const first = Math.max(Number.EPSILON, random());
  const second = random();
  return Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * second) * deviation;
}

/**
 * Return the weight of the short-run loss of one shot.
 *
 * @param shot The zero-based shot number.
 * @param schedule The weight schedule, or undefined for the long-run definition alone.
 * @returns The weight, from zero to one.
 */
export function shortRunWeightOf(shot, schedule) {
  if (schedule === undefined) {
    return 0;
  }
  const decayed = schedule.initialWeight * Math.pow(schedule.decay, shot);
  return Math.min(schedule.ceiling, Math.max(schedule.floor, decayed));
}

/**
 * Run one simulated split.
 *
 * @param shots The number of shots in the split.
 * @param schedule The short-run weight schedule, or undefined for the long-run definition alone.
 * @param options The simulation parameters.
 * @returns The loss of each shot, averaged over the trials, and the two stability numbers.
 */
export function simulateSplit(shots, schedule, options = SIMULATION) {
  const random = makeRandom(options.seed + shots);
  const withGrowth = [];
  const withoutGrowth = [];
  for (let trial = 0; trial < options.trials; trial += 1) {
    let longRun = options.startLoss;
    let statements = 0;
    let values = [];
    let counterfactual = [];
    for (let shot = 0; shot < shots; shot += 1) {
      const weight = shortRunWeightOf(shot, schedule);
      // The shot appends at most the declared number of statements, and the append is bounded by
      // the target of a mature prompt.
      const appended = Math.min(
        options.statementsPerShot,
        Math.max(0, options.statementTarget - statements),
      );
      const grownStatements = statements + appended;
      const shortRunGrown = 1 - grownStatements / options.statementTarget;
      const shortRunFrozen = 1 - statements / options.statementTarget;
      values.push(weight * shortRunGrown + (1 - weight) * longRun);
      counterfactual.push(weight * shortRunFrozen + (1 - weight) * longRun);
      statements = grownStatements;
      longRun = Math.max(0, longRun - options.growthGain * appended + normal(random, options.noise));
    }
    withGrowth.push(values);
    withoutGrowth.push(counterfactual);
  }
  const meanGrowth = meanColumns(withGrowth, shots);
  const meanFrozen = meanColumns(withoutGrowth, shots);
  const rewardGap =
    meanFrozen.reduce((total, value, index) => total + value - meanGrowth[index], 0) / shots;
  const deltas = [];
  for (const values of withGrowth) {
    for (let index = 1; index < values.length; index += 1) {
      deltas.push(values[index] - values[index - 1]);
    }
  }
  const meanDelta = deltas.length === 0 ? 0 : mean(deltas);
  const deviation = deltas.length < 2 ? 0 : deviationOf(deltas);
  return {
    shots,
    rewardGap: round(rewardGap),
    meanDelta: round(meanDelta),
    noiseRatio: deviation === 0 ? 0 : round(Math.abs(meanDelta) / deviation),
    trajectory: meanGrowth.map((value) => round(value)),
  };
}

/** Return the mean of one column of a matrix. */
function meanColumns(matrix, columns) {
  const means = [];
  for (let column = 0; column < columns; column += 1) {
    means.push(mean(matrix.map((row) => row[column])));
  }
  return means;
}

/** Return the mean of one list. */
function mean(values) {
  return values.reduce((total, value) => total + value, 0) / Math.max(1, values.length);
}

/** Return the sample standard deviation of one list. */
function deviationOf(values) {
  const average = mean(values);
  const squares = values.reduce((total, value) => total + (value - average) ** 2, 0);
  return Math.sqrt(squares / Math.max(1, values.length - 1));
}

/** Round one number to four decimal places. */
function round(value) {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Render the report of one comparison.
 *
 * @param rows The rows that the script measured.
 * @returns The Markdown report.
 */
export function renderReport(rows) {
  const lines = [
    "# Loss definition simulation",
    "",
    "A larger reward gap means that a shot pays for growing its prompt. A larger noise ratio means",
    "a steadier trajectory.",
    "",
    "| shots | definition | reward gap | mean delta | noise ratio | trajectory |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const row of rows) {
    lines.push(
      `| ${row.shots} | ${row.definition} | ${row.rewardGap} | ${row.meanDelta} | ` +
        `${row.noiseRatio} | ${row.trajectory.join(" → ")} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Run the comparison and write the report. */
async function main() {
  const schedule = {
    initialWeight: SIMULATION.initialWeight,
    decay: SIMULATION.decay,
    floor: SIMULATION.floor,
    ceiling: SIMULATION.ceiling,
  };
  const rows = [];
  for (const shots of [1, 2, 3, 5]) {
    for (const definition of ["long run only", "short run blended"]) {
      const result = simulateSplit(shots, definition === "long run only" ? undefined : schedule);
      rows.push({ ...result, definition });
    }
  }
  const report = renderReport(rows);
  const directory = path.resolve(import.meta.dirname, "..", "outputs", "loss-simulation");
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, "report.md"), report, "utf8");
  await fs.writeFile(path.join(directory, "report.json"), `${JSON.stringify(rows, null, 2)}\n`,
    "utf8");
  process.stdout.write(report);
}

if (process.argv[1] !== undefined && import.meta.filename === path.resolve(process.argv[1])) {
  await main();
}
