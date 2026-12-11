// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Shared runtime of one paper workspace.
 *
 * One paper workspace holds four code directories: the original code, the reproduction code,
 * the exploration code, and the innovation code. Each of them runs Python, and each of them needs
 * the same few packages. A separate virtual environment per code directory installs the same
 * packages four times, and the published sessions spent most of the Runtime stage on that work.
 *
 * This module prepares one runtime directory for the paper workspace:
 *
 * ```text
 * <pws>/runtime/pyproject.toml   the shared dependency manifest
 * <pws>/runtime/uv.lock          the resolved dependency lock
 * <pws>/runtime/.venv/           the shared virtual environment
 * <pws>/runtime/runtime.json     the machine-readable record of the shared runtime
 * ```
 *
 * Every code directory holds three activation scripts. Each script points at the shared
 * environment, so a subagent activates the environment from the directory of the code that it
 * runs.
 *
 * The plugin calls `prepareSharedRuntime` before the pass clock starts, so the plugin does not
 * charge the preparation time to a stage time limit. A stage subagent deletes the shared
 * environment when the paper finishes, because one environment of one paper workspace costs about
 * one gigabyte. The manifest, the lock file, and the record stay, and the next stage that needs
 * the environment recreates it from them with `uv sync`.
 */

import fs from "node:fs/promises";
import path from "node:path";

import {
  DEFAULT_RUNTIME_PROJECT_NAME,
  DEFAULT_RUNTIME_REQUIRES_PYTHON,
  PYPROJECT_FILE_NAME,
  RUNTIME_ACTIVATION_FILE_NAMES,
  RUNTIME_ACTIVATION_SHELLS,
  RUNTIME_LOCK_FILE_NAME,
  RUNTIME_RECORD_FILE_NAME,
  STATE_SCHEMA_VERSION,
  type RuntimeActivationShell,
} from "./constants.js";
import { runtimeActivationScript, toPromptPath, type PaperLoopLayout } from "./paths.js";

/**
 * The longest environment path that the plugin accepts without a warning.
 *
 * A Python 3 interpreter on Windows fails to unpack a package when the path of the environment is
 * deep, because the unpacked file path exceeds the path-length limit of the device. The limit is
 * a warning and not an error, because the limit depends on the packages of one paper.
 */
export const MAX_RUNTIME_ENVIRONMENT_PATH_LENGTH = 120;

/** The machine-readable record of one shared runtime. */
export interface RuntimeRecord {
  /** The schema version of the record. */
  readonly schemaVersion: number;
  /**
   * The dependency manifest that the plugin wrote when the runtime directory was new.
   *
   * The value stays the same after a subagent adds a dependency, so the record tells whether the
   * manifest still holds only the plugin defaults.
   */
  readonly initialManifest: string;
  /** The Python requirement that the plugin wrote. */
  readonly requiresPython: string;
  /** The absolute path of the shared virtual environment, with forward slashes. */
  readonly environment: string;
  /** The absolute path of the shared dependency manifest, with forward slashes. */
  readonly manifest: string;
  /** The absolute path of each activation script, with forward slashes. */
  readonly activationScripts: readonly string[];
  /** The time of the first preparation of the runtime directory. */
  readonly createdAt: string;
  /** The time of the last preparation of the runtime directory. */
  readonly updatedAt: string;
}

/** The result of one preparation of a shared runtime. */
export interface RuntimePreparationResult {
  /** True when the function created the dependency manifest. */
  readonly createdManifest: boolean;
  /** True when the function created the shared virtual environment directory. */
  readonly environmentExists: boolean;
  /** The absolute path of each activation script that the function wrote. */
  readonly activationScripts: readonly string[];
  /** One sentence for each condition that a reader must know. */
  readonly notes: readonly string[];
}

/**
 * Return the text of the shared dependency manifest.
 *
 * The manifest declares no dependency. A subagent adds a dependency with
 * `uv add --project <pws>/runtime <package>`, so the manifest and the lock file record every
 * dependency of the paper workspace in one place.
 */
export function runtimeManifestText(): string {
  return [
    "[project]",
    `name = "${DEFAULT_RUNTIME_PROJECT_NAME}"`,
    'version = "0.0.0"',
    `requires-python = "${DEFAULT_RUNTIME_REQUIRES_PYTHON}"`,
    "dependencies = []",
    "",
  ].join("\n");
}

/**
 * Return the text of one activation script.
 *
 * The script activates the shared environment of the paper workspace and sets the two
 * variables that `uv` reads. The script holds absolute paths, so a subagent can run it from any
 * directory and the boundary scan can verify each path.
 */
export function activationScriptText(
  layout: PaperLoopLayout,
  shell: RuntimeActivationShell,
): string {
  const environment = toPromptPath(layout.runtimeEnvironment);
  const manifest = toPromptPath(layout.runtimeManifest);
  const comment = [
    "Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.",
    "This file is generated by the PaperLoop plugin. Do not edit it.",
    `It activates the shared runtime environment of this paper workspace: ${environment}`,
  ];
  if (shell === "powershell") {
    return [
      ...comment.map((line) => `# ${line}`),
      `$env:VIRTUAL_ENV = "${environment}"`,
      `$env:UV_PROJECT_ENVIRONMENT = "${environment}"`,
      `$env:UV_PROJECT = "${manifest}"`,
      `$env:PATH = "$env:VIRTUAL_ENV/${process.platform === "win32" ? "Scripts" : "bin"}${path.delimiter}$env:PATH"`,
      "",
    ].join("\r\n");
  }
  if (shell === "command") {
    return [
      "@echo off",
      ...comment.map((line) => `rem ${line}`),
      `set "VIRTUAL_ENV=${environment}"`,
      `set "UV_PROJECT_ENVIRONMENT=${environment}"`,
      `set "UV_PROJECT=${manifest}"`,
      'set "PATH=%VIRTUAL_ENV%\\Scripts;%PATH%"',
      "",
    ]
      .join("\r\n");
  }
  return [
    "#!/bin/sh",
    ...comment.map((line) => `# ${line}`),
    `export VIRTUAL_ENV="${environment}"`,
    `export UV_PROJECT_ENVIRONMENT="${environment}"`,
    `export UV_PROJECT="${manifest}"`,
    "# A POSIX environment holds its programs in bin/. A Windows environment holds",
    "# them in Scripts/, and Git Bash runs the Windows one, so both directories go",
    "# first on PATH. A directory that does not exist costs nothing.",
    'export PATH="$VIRTUAL_ENV/bin:$VIRTUAL_ENV/Scripts:$PATH"',
    "",
  ].join("\n");
}

/**
 * Prepare the shared runtime of one paper workspace.
 *
 * The function creates the runtime directory, writes the dependency manifest when it is absent,
 * writes the three activation scripts into each code directory, and writes the runtime record.
 * The function never deletes or rewrites a manifest that a subagent extended.
 *
 * The plugin calls this function before the pass clock starts. A second call is safe and cheap.
 */
export async function prepareSharedRuntime(
  layout: PaperLoopLayout,
): Promise<RuntimePreparationResult> {
  const notes: string[] = [];
  await fs.mkdir(layout.runtimeDirectory, { recursive: true });

  let createdManifest = false;
  if (!(await pathExists(layout.runtimeManifest))) {
    await fs.writeFile(layout.runtimeManifest, runtimeManifestText(), "utf8");
    createdManifest = true;
  }

  const activationScripts: string[] = [];
  for (const codeDirectory of layout.codeDirectories) {
    await fs.mkdir(codeDirectory, { recursive: true });
    for (const shell of RUNTIME_ACTIVATION_SHELLS) {
      const script = runtimeActivationScript(codeDirectory, shell);
      await fs.writeFile(script, activationScriptText(layout, shell), "utf8");
      activationScripts.push(script);
    }
  }

  const environmentExists = await pathExists(layout.runtimeEnvironment);
  if (!environmentExists) {
    notes.push(
      "The shared virtual environment is absent. The first `uv sync` in the runtime directory " +
        "creates it before the pass clock starts.",
    );
  }
  const environmentPathLength = toPromptPath(layout.runtimeEnvironment).length;
  if (environmentPathLength > MAX_RUNTIME_ENVIRONMENT_PATH_LENGTH) {
    notes.push(
      `The shared environment path is ${environmentPathLength} characters long, which is more ` +
        `than the ${MAX_RUNTIME_ENVIRONMENT_PATH_LENGTH} characters that a Windows install ` +
        "supports with confidence. Move the paper workspace to a shorter path.",
    );
  }

  const previous = await readRuntimeRecord(layout);
  const now = new Date().toISOString();
  const record: RuntimeRecord = {
    schemaVersion: STATE_SCHEMA_VERSION,
    initialManifest: previous?.initialManifest ?? runtimeManifestText(),
    requiresPython: DEFAULT_RUNTIME_REQUIRES_PYTHON,
    environment: toPromptPath(layout.runtimeEnvironment),
    manifest: toPromptPath(layout.runtimeManifest),
    activationScripts: activationScripts.map((script) => toPromptPath(script)),
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
  await fs.writeFile(layout.runtimeRecord, `${JSON.stringify(record, undefined, 2)}\n`, "utf8");
  return { createdManifest, environmentExists, activationScripts, notes };
}

/**
 * Read the runtime record of one paper workspace.
 *
 * The function returns `undefined` when the record is absent or unreadable, because a missing
 * record only means that the plugin has not prepared the runtime yet.
 */
export async function readRuntimeRecord(
  layout: PaperLoopLayout,
): Promise<RuntimeRecord | undefined> {
  let text: string;
  try {
    text = await fs.readFile(layout.runtimeRecord, "utf8");
  } catch {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) {
      return undefined;
    }
    const record = value as Partial<RuntimeRecord>;
    if (typeof record.createdAt !== "string" || typeof record.manifest !== "string") {
      return undefined;
    }
    return record as RuntimeRecord;
  } catch {
    return undefined;
  }
}

/**
 * Return the files that the shared runtime must hold.
 *
 * A stage gate calls this function to report a missing manifest or a missing activation script as
 * a missing artifact instead of a time limit failure.
 */
export function runtimeRequiredFiles(layout: PaperLoopLayout): readonly string[] {
  const files: string[] = [layout.runtimeManifest];
  for (const codeDirectory of layout.codeDirectories) {
    for (const shell of RUNTIME_ACTIVATION_SHELLS) {
      files.push(runtimeActivationScript(codeDirectory, shell));
    }
  }
  return files;
}

/** Tell whether a path exists. */
async function pathExists(candidate: string): Promise<boolean> {
  try {
    await fs.access(candidate);
    return true;
  } catch {
    return false;
  }
}

/** The file names that the runtime directory holds, for one documentation sentence. */
export const RUNTIME_FILE_NAMES: readonly string[] = [
  PYPROJECT_FILE_NAME,
  RUNTIME_LOCK_FILE_NAME,
  RUNTIME_RECORD_FILE_NAME,
  ...RUNTIME_ACTIVATION_SHELLS.map((shell) => RUNTIME_ACTIVATION_FILE_NAMES[shell]),
];
