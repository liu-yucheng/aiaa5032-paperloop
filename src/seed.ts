// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * The canonical default app-data seed.
 *
 * The package ships `default_app_data/` with the only authentic version 0
 * configuration set. The core copies that tree into an app-data directory
 * when the directory is absent or empty. The core never edits the seed.
 */

import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_APP_DATA_DIRECTORY } from "./constants.js";
import { PaperLoopError } from "./errors.js";
import { countFiles, ensureDir, pathExists } from "./files.js";
import { isInside, samePath } from "./paths.js";

/** Return the default app-data root below the user home directory. */
export function defaultAppDataRoot(): string {
  return path.join(os.homedir(), DEFAULT_APP_DATA_DIRECTORY);
}

/** Return the packaged directory that holds the authentic version 0 configs. */
export function defaultSeedDirectory(): string {
  const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDirectory, "..", "default_app_data");
}

/**
 * Normalize a plugin setting into an absolute app-data path.
 *
 * An empty value selects the default root. A leading `~` expands to the user
 * home directory. A relative value resolves against the user home directory,
 * because the setting is global to the profile and not tied to one session.
 */
export function normalizeAppDataRoot(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "") {
    return defaultAppDataRoot();
  }
  const home = os.homedir();
  const expanded =
    trimmed === "~"
      ? home
      : trimmed.startsWith("~/") || trimmed.startsWith("~\\")
        ? path.join(home, trimmed.slice(2))
        : trimmed;
  const resolved = path.isAbsolute(expanded)
    ? path.resolve(expanded)
    : path.resolve(home, expanded);
  if (path.parse(resolved).root === resolved) {
    throw new PaperLoopError("INVALID_PATH", "The app data path must not be a filesystem root.");
  }
  if (samePath(resolved, home)) {
    throw new PaperLoopError(
      "INVALID_PATH",
      "The app data path must be a dedicated directory, not the user home directory.",
    );
  }
  const seed = defaultSeedDirectory();
  if (samePath(resolved, seed) || isInside(seed, resolved)) {
    throw new PaperLoopError(
      "INVALID_PATH",
      "The app data path must not be the packaged default_app_data directory or a child of it.",
    );
  }
  return resolved;
}

/**
 * Copy the seed into `appData` when that directory is absent or empty.
 *
 * Existing app data is never overwritten. A non-empty directory is left as it
 * is, so a user can keep runs and reports.
 */
export async function ensureAppDataSeed(
  appData: string,
  seedDirectory = defaultSeedDirectory(),
): Promise<boolean> {
  if (samePath(appData, seedDirectory)) {
    return false;
  }
  if (await pathExists(appData)) {
    const stat = await fs.stat(appData);
    if (!stat.isDirectory()) {
      throw new PaperLoopError(
        "INVALID_PATH",
        `The app data path is not a directory: ${appData}`,
      );
    }
    const entries = await fs.readdir(appData);
    if (entries.length > 0) {
      return false;
    }
  }
  await requireSeed(seedDirectory);
  await ensureDir(path.dirname(appData));
  await fs.cp(seedDirectory, appData, {
    recursive: true,
    force: false,
    errorOnExist: false,
  });
  return true;
}

/** Delete an app-data directory and copy the seed into its place. */
export async function resetAppData(
  appData: string,
  seedDirectory = defaultSeedDirectory(),
): Promise<void> {
  if (samePath(appData, seedDirectory)) {
    throw new PaperLoopError(
      "INVALID_PATH",
      "The default_app_data directory is the seed. It must not be reset.",
    );
  }
  await requireSeed(seedDirectory);
  await fs.rm(appData, { recursive: true, force: true });
  await ensureDir(path.dirname(appData));
  await fs.cp(seedDirectory, appData, {
    recursive: true,
    force: false,
    errorOnExist: false,
  });
}

/** Delete an app-data directory. The next access copies the seed again. */
export async function clearAppData(appData: string): Promise<void> {
  await fs.rm(appData, { recursive: true, force: true });
}

/** Count the files below the seed directory, for diagnostics. */
export async function seedFileCount(seedDirectory = defaultSeedDirectory()): Promise<number> {
  return countFiles(seedDirectory);
}

async function requireSeed(seedDirectory: string): Promise<void> {
  if (!(await pathExists(seedDirectory))) {
    throw new PaperLoopError(
      "CONFIG_INVALID",
      `The packaged default_app_data directory is missing: ${seedDirectory}`,
    );
  }
  const entries = await fs.readdir(seedDirectory);
  if (entries.length === 0) {
    throw new PaperLoopError(
      "CONFIG_INVALID",
      `The packaged default_app_data directory is empty: ${seedDirectory}`,
    );
  }
}
