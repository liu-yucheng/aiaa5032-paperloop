import type { ArchiveEntry } from "./archive.js";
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
 * Remove one wrapper directory from every entry name.
 *
 * A person who compresses an app-data folder usually compresses the folder itself, so every
 * entry name starts with the folder name. The function removes that one segment when the
 * archive holds no top-level member of the app data, so both archive shapes import.
 *
 * @param entries The entries of one archive.
 * @returns The entries with a wrapper directory removed, or the entries unchanged.
 */
export declare function stripArchiveWrapper(entries: readonly ArchiveEntry[]): ArchiveEntry[];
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
export declare function inspectAppDataEntries(entries: readonly ArchiveEntry[]): AppDataArchiveReport;
/**
 * Read and inspect one app-data source, without a change to any file.
 *
 * @param source The path of one ZIP file or one directory.
 * @returns The entries and the report.
 */
export declare function inspectAppDataSource(source: string): Promise<{
    entries: ArchiveEntry[];
    report: AppDataArchiveReport;
}>;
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
export declare function importAppDataArchive(appData: string, source: string): Promise<AppDataImportResult>;
/** Format one moment as the timestamp of a file name. */
export declare function timestampText(moment: Date): string;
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
export declare function exportAppDataArchive(appData: string, workspace: string, moment?: Date): Promise<AppDataExportResult>;
