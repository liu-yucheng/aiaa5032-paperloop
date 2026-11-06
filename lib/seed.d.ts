/**
 * The canonical default app-data seed.
 *
 * The package ships `default_app_data/` with the only authentic version 0
 * configuration set. The core copies that tree into an app-data directory
 * when the directory is absent or empty. The core never edits the seed.
 */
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
