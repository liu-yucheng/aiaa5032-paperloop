// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Inspection, import, and export of one PaperLoop app-data tree.
 *
 * The inspector reads an archive or a directory as a list of file entries. It states
 * whether the entries form valid PaperLoop app data, and whether this plugin can read the
 * configuration schema of that data. The importer applies an accepted tree to one app-data
 * directory, and it keeps the previous tree only until the new tree is in place. The
 * exporter writes one ZIP file of the current app data into the current workspace.
 */

import { promises as fs } from "node:fs";
import path from "node:path";

import { CONFIG_SCHEMA_VERSION, SHARED_CACHE_DIRECTORY_NAME } from "./constants.js";
import {
  readArchiveSource,
  readDirectoryArchive,
  writeArchiveEntries,
  writeZipArchive,
} from "./archive.js";
import type { ArchiveEntry } from "./archive.js";
import { PaperLoopError, isRecord } from "./errors.js";
import { ensureDir, parseJsonWithComments, pathExists } from "./files.js";
import {
  defaultSeedDirectory,
  ensureAppDataSeed,
  ensureSeededDirectories,
} from "./seed.js";
import { isInside, samePath } from "./paths.js";

/** The directory that holds the read-only configuration of one app-data tree. */
const CONFIG_READ_ONLY_DIRECTORY = "configs_ro";

/** The directory that holds the parameters of one app-data tree. */
const CONFIG_READ_WRITE_DIRECTORY = "configs_rw";

/** The app-data directory of one split. */
const EVALUATION_DIRECTORY = "evals";

/** The app-data directory of one evolution record. */
const EVOLUTION_DIRECTORY = "evolutions";

/** The app-data directory of one session record. */
const SESSION_DIRECTORY = "sessions";

/** The pattern of one read-only policy file. */
const RSI_PATTERN = /^configs_ro\/v(\d+)\/rsi\.json$/u;

/** The pattern of one read-only run-settings file. */
const PAPERLOOP_PATTERN = /^configs_ro\/v(\d+)\/paperloop\.json$/u;

/** The pattern of one parameters checkpoint file. */
const CHECKPOINT_PATTERN = /^configs_rw\/v(\d+)\/CHECKPOINT\.json$/u;

/** The pattern of one session record. */
const SESSION_PATTERN = /^sessions\/([^/]+)\/session\.json$/u;

/** The pattern of one loss record of one split. */
const LOSS_PATTERN = /^evals\/[^/]+\/([^/]+)\/loss\.json$/u;

/** The pattern of one pending gradient. */
const GRADIENT_PATTERN = /^evolutions\/pending\/([^/]+)\/gradient\.json$/u;

/** The name of the archive file of one export, without the timestamp. */
const EXPORT_FILE_SUFFIX = "_paperloop-app-data.zip";

/** The result of the inspection of one app-data tree. */
export interface AppDataArchiveReport {
  /** True when the entries form PaperLoop app data. */
  readonly valid: boolean;
  /** True when this plugin reads the configuration schema of the data. */
  readonly compatible: boolean;
  /** One sentence that states the outcome. */
  readonly summary: string;
  /** Each defect, in the order that the inspector found it. */
  readonly problems: readonly string[];
  readonly entries: number;
  readonly bytes: number;
  /** The highest read-only configuration version. A value of -1 means that none exists. */
  readonly configVersion: number;
  /** The highest parameters version. A value of -1 means that none exists. */
  readonly parameterVersion: number;
  /** The configuration schema version of the data. A value of -1 means that none exists. */
  readonly schemaVersion: number;
  readonly sessions: number;
  readonly evaluations: number;
  readonly pendingEvolutions: number;
}

/** The result of one import. */
export interface AppDataImportResult {
  /** The app-data directory that the import filled. */
  readonly appData: string;
  /** The source that the caller named. */
  readonly source: string;
  /** The inspection report of the imported data. */
  readonly report: AppDataArchiveReport;
  /** The number of files that the import wrote. */
  readonly written: number;
  /** True when the import replaced existing app data. */
  readonly replaced: boolean;
}

/** The result of one export. */
export interface AppDataExportResult {
  /** The app-data directory that the export read. */
  readonly appData: string;
  /** The archive file that the export wrote. */
  readonly file: string;
  /** The number of files in the archive. */
  readonly entries: number;
  /** The total size of the files before compression, in bytes. */
  readonly bytes: number;
  /** The size of the archive file, in bytes. */
  readonly archiveBytes: number;
  /** True when the export left out the shared download cache. */
  readonly skippedCache: boolean;
}

/**
 * Return true when the entries hold a top-level member with this name.
 *
 * A ZIP file that a person builds often holds one wrapper directory, so the inspector tests
 * the name after it removes the wrapper.
 */
function hasTopLevelMember(entries: readonly ArchiveEntry[], name: string): boolean {
  return entries.some((entry) => entry.relativePath.startsWith(`${name}/`));
}

/**
 * Remove one wrapper directory from every entry name.
 *
 * A person who compresses an app-data folder usually compresses the folder itself, so every
 * entry name starts with the folder name. The function removes that one segment when the
 * archive holds no top-level member of the app data, so both archive shapes import.
 *
 * @param entries The entries of one archive.
 * @returns The entries with a wrapper directory removed, or the entries unchanged.
 */
export function stripArchiveWrapper(entries: readonly ArchiveEntry[]): ArchiveEntry[] {
  const members = [
    CONFIG_READ_ONLY_DIRECTORY,
    CONFIG_READ_WRITE_DIRECTORY,
    EVALUATION_DIRECTORY,
    EVOLUTION_DIRECTORY,
    SESSION_DIRECTORY,
  ];
  if (members.some((name) => hasTopLevelMember(entries, name))) {
    return [...entries];
  }
  const prefixes = new Set<string>();
  for (const entry of entries) {
    const name = entry.relativePath.replaceAll("\\", "/");
    const slash = name.indexOf("/");
    prefixes.add(slash < 0 ? "" : name.slice(0, slash));
  }
  if (prefixes.size !== 1) {
    return [...entries];
  }
  const prefix = [...prefixes][0] ?? "";
  if (prefix === "") {
    return [...entries];
  }
  return entries.map((entry) => ({
    relativePath: entry.relativePath.replaceAll("\\", "/").slice(prefix.length + 1),
    data: entry.data,
  }));
}

/** Return the highest version number of the entries that match one pattern. */
function highestVersion(entries: readonly ArchiveEntry[], pattern: RegExp): number {
  let highest = -1;
  for (const entry of entries) {
    const match = pattern.exec(entry.relativePath.replaceAll("\\", "/"));
    const digits = match?.[1];
    if (digits === undefined) {
      continue;
    }
    const version = Number(digits);
    if (Number.isFinite(version) && version > highest) {
      highest = version;
    }
  }
  return highest;
}

/** Return the distinct identifiers of the entries that match one pattern. */
function distinctIdentifiers(entries: readonly ArchiveEntry[], pattern: RegExp): number {
  const found = new Set<string>();
  for (const entry of entries) {
    const match = pattern.exec(entry.relativePath.replaceAll("\\", "/"));
    const identifier = match?.[1];
    if (identifier !== undefined) {
      found.add(identifier);
    }
  }
  return found.size;
}

/** Return one entry by its relative path, or undefined. */
function findEntry(
  entries: readonly ArchiveEntry[],
  relativePath: string,
): ArchiveEntry | undefined {
  return entries.find(
    (entry) => entry.relativePath.replaceAll("\\", "/") === relativePath,
  );
}

/** Read the schema version of one configuration entry. */
function readSchemaVersion(entry: ArchiveEntry, problems: string[]): number {
  const text = entry.data.toString("utf8");
  const value = parseJsonWithComments<unknown>(text);
  if (!isRecord(value)) {
    problems.push(`The file ${entry.relativePath} is not a JSON object.`);
    return -1;
  }
  const version = value["schemaVersion"];
  if (typeof version !== "number" || !Number.isFinite(version)) {
    problems.push(`The file ${entry.relativePath} holds no numeric schemaVersion.`);
    return -1;
  }
  return version;
}

/**
 * Inspect one list of archive entries as PaperLoop app data.
 *
 * The inspector accepts a tree that holds the read-only configuration, the parameters, and
 * the two ledgers. It reads the configuration schema version, because a tree of a newer
 * schema can hold a field that this plugin does not know.
 *
 * @param entries The file entries of one archive or one directory.
 * @returns The report, with each defect that the inspector found.
 */
export function inspectAppDataEntries(
  entries: readonly ArchiveEntry[]): AppDataArchiveReport {
  const problems: string[] = [];
  const normalized = stripArchiveWrapper(entries);
  const bytes = normalized.reduce((total, entry) => total + entry.data.length, 0);
  const configVersion = highestVersion(normalized, RSI_PATTERN);
  const parameterVersion = highestVersion(normalized, CHECKPOINT_PATTERN);
  let schemaVersion = -1;
  if (normalized.length === 0) {
    problems.push("The source holds no file.");
  }
  if (configVersion < 0) {
    problems.push(
      `The source holds no ${CONFIG_READ_ONLY_DIRECTORY}/v<N>/rsi.json policy file.`,
    );
  } else {
    const policy = findEntry(normalized, `${CONFIG_READ_ONLY_DIRECTORY}/v${configVersion}/rsi.json`);
    const settings = findEntry(
      normalized,
      `${CONFIG_READ_ONLY_DIRECTORY}/v${configVersion}/paperloop.json`,
    );
    if (settings === undefined) {
      problems.push(
        `The source holds no ${CONFIG_READ_ONLY_DIRECTORY}/v${configVersion}/paperloop.json ` +
          "run-settings file.",
      );
    } else {
      const policyVersion = policy === undefined ? -1 : readSchemaVersion(policy, problems);
      const settingsVersion = readSchemaVersion(settings, problems);
      schemaVersion = policyVersion < 0 ? settingsVersion : policyVersion;
    }
  }
  if (parameterVersion < 0) {
    problems.push(
      `The source holds no ${CONFIG_READ_WRITE_DIRECTORY}/v<N>/CHECKPOINT.json parameters file.`,
    );
  }
  if (!hasTopLevelMember(normalized, EVALUATION_DIRECTORY)) {
    problems.push(`The source holds no ${EVALUATION_DIRECTORY}/ directory.`);
  }
  if (!hasTopLevelMember(normalized, EVOLUTION_DIRECTORY)) {
    problems.push(`The source holds no ${EVOLUTION_DIRECTORY}/ directory.`);
  }
  const valid = problems.length === 0;
  const newer = schemaVersion > CONFIG_SCHEMA_VERSION;
  if (valid && newer) {
    problems.push(
      `The source uses configuration schema ${schemaVersion}, and this plugin reads schema ` +
        `${CONFIG_SCHEMA_VERSION} or older.`,
    );
  }
  const compatible = valid && !newer;
  const summary = summarizeReport(valid, compatible, problems, configVersion, schemaVersion);
  return {
    valid,
    compatible,
    summary,
    problems,
    entries: normalized.length,
    bytes,
    configVersion,
    parameterVersion,
    schemaVersion,
    sessions: distinctIdentifiers(normalized, SESSION_PATTERN),
    evaluations: distinctIdentifiers(normalized, LOSS_PATTERN),
    pendingEvolutions: distinctIdentifiers(normalized, GRADIENT_PATTERN),
  };
}

/** Write the one sentence that states the outcome of an inspection. */
function summarizeReport(
  valid: boolean,
  compatible: boolean,
  problems: readonly string[],
  configVersion: number,
  schemaVersion: number,
): string {
  if (compatible) {
    return (
      `The source is valid PaperLoop app data with configuration schema ${schemaVersion} ` +
      `at version ${configVersion}.`
    );
  }
  if (valid) {
    return `The source is PaperLoop app data, but this plugin cannot read it. ${problems[0] ?? ""}`
      .trim();
  }
  return (
    "The source is not valid PaperLoop app data. " + (problems[0] ?? "It fails the check.")
  ).trim();
}

/**
 * Read and inspect one app-data source, without a change to any file.
 *
 * @param source The path of one ZIP file or one directory.
 * @returns The entries and the report.
 */
export async function inspectAppDataSource(
  source: string,
): Promise<{ entries: ArchiveEntry[]; report: AppDataArchiveReport }> {
  const entries = await readArchiveSource(source);
  return { entries, report: inspectAppDataEntries(entries) };
}

/** Return a staging or backup path beside one app-data directory. */
function siblingPath(appData: string, kind: string): string {
  const parent = path.dirname(appData);
  const name = path.basename(appData);
  return path.join(parent, `.${name}.${kind}-${process.pid}-${Date.now()}`);
}

/**
 * Import one app-data ZIP file or directory into one app-data directory.
 *
 * The importer reads the source, and it refuses a source that is not valid and compatible
 * PaperLoop app data. It writes the accepted tree to a staging directory, and it checks the
 * staged tree again. It then moves the current tree to a backup name, moves the staged tree
 * into place, and deletes the backup. A failed second move restores the backup.
 *
 * @param appData The app-data directory to fill.
 * @param source The path of one ZIP file or one directory.
 * @returns The import report.
 */
export async function importAppDataArchive(
  appData: string,
  source: string,
): Promise<AppDataImportResult> {
  const seed = defaultSeedDirectory();
  if (samePath(appData, seed) || isInside(seed, appData)) {
    throw new PaperLoopError(
      "INVALID_PATH",
      "The packaged default_app_data directory is the seed. It must not be an import target.",
    );
  }
  const entries = await readArchiveSource(source);
  const report = inspectAppDataEntries(entries);
  if (!report.valid || !report.compatible) {
    throw new PaperLoopError("CONFIG_INVALID", report.summary, {
      problems: report.problems,
      source,
    });
  }
  const staging = siblingPath(appData, "import");
  const backup = siblingPath(appData, "replaced");
  await fs.rm(staging, { recursive: true, force: true });
  let replaced = false;
  try {
    const normalized = stripArchiveWrapper(entries);
    const written = await writeArchiveEntries(staging, normalized);
    const staged = await readDirectoryArchive(staging);
    const stagedReport = inspectAppDataEntries(staged);
    if (!stagedReport.valid || !stagedReport.compatible) {
      throw new PaperLoopError(
        "FILE_IO",
        `The staged import fails its own check: ${stagedReport.summary}`,
        { problems: stagedReport.problems },
      );
    }
    await ensureDir(path.dirname(appData));
    replaced = await pathExists(appData);
    if (replaced) {
      await fs.rm(backup, { recursive: true, force: true });
      await fs.rename(appData, backup);
    }
    try {
      await fs.rename(staging, appData);
    } catch (error) {
      if (replaced) {
        await fs.rename(backup, appData).catch(() => undefined);
      }
      throw error;
    }
    if (replaced) {
      await fs.rm(backup, { recursive: true, force: true });
    }
    await ensureSeededDirectories(appData);
    return {
      appData,
      source,
      report: stagedReport,
      written,
      replaced,
    };
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Format one moment as the timestamp of a file name. */
export function timestampText(moment: Date): string {
  return moment.toISOString().replace(/[-:]/g, "").slice(0, 15);
}

/**
 * Export one app-data directory to one ZIP file in the current workspace.
 *
 * The archive holds every file of the app data except the shared download cache, because a
 * cache file is large and the next pass rebuilds it.
 *
 * @param appData The app-data directory to read.
 * @param workspace The workspace directory that receives the archive file.
 * @param moment The moment that the file name states. The default is the current time.
 * @returns The export report.
 */
export async function exportAppDataArchive(
  appData: string,
  workspace: string,
  moment: Date = new Date(),
): Promise<AppDataExportResult> {
  await ensureAppDataSeed(appData);
  const all = await readDirectoryArchive(appData);
  const kept = all.filter(
    (entry) =>
      entry.relativePath !== SHARED_CACHE_DIRECTORY_NAME &&
      !entry.relativePath.startsWith(`${SHARED_CACHE_DIRECTORY_NAME}/`),
  );
  const file = path.join(workspace, `${timestampText(moment)}${EXPORT_FILE_SUFFIX}`);
  const archiveBytes = await writeZipArchive(file, kept);
  return {
    appData,
    file,
    entries: kept.length,
    bytes: kept.reduce((total, entry) => total + entry.data.length, 0),
    archiveBytes,
    skippedCache: kept.length !== all.length,
  };
}
