/** Return the default app-data root below the user home directory. */
export declare function defaultAppDataRoot(): string;
/** Return the packaged directory that holds the authentic version 0 configs. */
export declare function defaultSeedDirectory(): string;
/**
 * Normalize a plugin setting into an absolute app-data path.
 *
 * An empty value selects the default root. A leading `~` expands to the user
 * home directory. A relative value resolves against the user home directory,
 * because the setting is global to the profile and not tied to one session.
 */
export declare function normalizeAppDataRoot(value: string): string;
/**
 * Create the eight ledger directories and one placeholder file in each empty directory.
 *
 * The tree is `evals/{pending,applied,validated,tested}/` and the same four names below
 * `evolutions/`. A directory that already holds a session keeps every entry and gains nothing.
 *
 * @param appData the app-data directory.
 * @returns the number of placeholder files that the call wrote.
 */
export declare function ensureLedgerDirectories(appData: string): Promise<number>;
/**
 * Create the three app-data directories that stay empty until the first pass needs them.
 *
 * The directories are `help/`, `history/`, and `sessions/`. Each one keeps a placeholder file
 * while it holds no entry, so the seed shows the whole tree.
 *
 * @param appData the app-data directory.
 * @returns the number of placeholder files that the call wrote.
 */
export declare function ensureHomeDirectories(appData: string): Promise<number>;
/**
 * Create every seeded directory and one placeholder file in each empty directory.
 *
 * The call covers the eight ledger directories and the three home directories.
 *
 * @param appData the app-data directory.
 * @returns the number of placeholder files that the call wrote.
 */
export declare function ensureSeededDirectories(appData: string): Promise<number>;
/**
 * Copy the seed into `appData` when that directory is absent or empty.
 *
 * Existing app data is never overwritten. A non-empty directory is left as it
 * is, so a user can keep runs and reports.
 */
export declare function ensureAppDataSeed(appData: string, seedDirectory?: string): Promise<boolean>;
/** Delete an app-data directory and copy the seed into its place. */
export declare function resetAppData(appData: string, seedDirectory?: string): Promise<void>;
/** Delete an app-data directory. The next access copies the seed again. */
export declare function clearAppData(appData: string): Promise<void>;
/** Count the files below the seed directory, for diagnostics. */
export declare function seedFileCount(seedDirectory?: string): Promise<number>;
