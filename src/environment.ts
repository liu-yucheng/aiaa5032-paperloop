// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/**
 * Session environment of a PaperLoop pass.
 *
 * A stage subagent runs a Python environment, a package manager, and several tool caches. Each of
 * them writes in the user profile by default: `uv` keeps a virtual environment beside the project
 * and a cache in `AppData`, and PyTorch, Matplotlib, Hugging Face, and NumPy keep a cache in the
 * user home directory. Those paths are outside the three write roots of the plugin.
 *
 * This module points every such variable at one root. Two roots are persistent and one root is
 * temporary:
 *
 * - The runtime root `<pws>/runtime` holds the shared virtual environment and the shared
 *   dependency manifest. Every code directory of the paper workspace uses it, so one install
 *   serves every task and every later pass.
 * - The shared cache root under the app data holds each download cache, so a download survives the
 *   pass that made it.
 * - The temporary root of one session holds the scratch files of one pass. The plugin deletes it
 *   after the stage sequence.
 *
 * The module has three tasks:
 *
 * - `prepareSessionEnvironment` creates the three roots.
 * - `removeSessionEnvironment` deletes the temporary root, and `cleanupSessionTemporaryPaths` also
 *   deletes each leftover path of the paper workspace.
 * - `externalEnvironmentProblems` reads the workspace text files and reports an assignment that
 *   points outside the roots. The report is advisory: the plugin records it as a note and does
 *   not fail a stage.
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { TEMPORARY_ROOT_PREFIX } from "./constants.js";
import {
  deleteLeftovers,
  isIgnoredDirectoryName,
  isTemporaryDirectoryName,
  protectedHygienePaths,
} from "./hygiene.js";
import { isInside, samePath, toPromptPath, type PaperLoopLayout } from "./paths.js";

/** The largest file that the boundary scan reads, in bytes. */
export const MAX_SCANNED_FILE_SIZE = 262_144;

/** The largest number of files that the boundary scan reads. */
export const MAX_SCANNED_FILES = 500;

/** The file name suffixes that the boundary scan reads. */
export const SCANNED_FILE_SUFFIXES: readonly string[] = [
  ".bat",
  ".cfg",
  ".cmd",
  ".ini",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".ps1",
  ".py",
  ".r",
  ".sh",
  ".toml",
  ".ts",
  ".txt",
  ".yaml",
  ".yml",
];

/** The names of the environment variables that name a write path of a tool. */
export const BOUNDARY_VARIABLE_NAMES: readonly string[] = [
  "CUDA_CACHE_PATH",
  "HF_HOME",
  "JUPYTER_CONFIG_DIR",
  "JUPYTER_DATA_DIR",
  "KERAS_HOME",
  "MPLCONFIGDIR",
  "NUMBA_CACHE_DIR",
  "PIP_CACHE_DIR",
  "PYTHONPYCACHEPREFIX",
  "TORCH_HOME",
  "TRITON_CACHE_DIR",
  "UV_CACHE_DIR",
  "UV_PROJECT_ENVIRONMENT",
  "UV_PYTHON_INSTALL_DIR",
  "UV_TOOL_BIN_DIR",
  "UV_TOOL_DIR",
  "VIRTUAL_ENV",
  "XDG_CACHE_HOME",
  "YARN_CACHE_FOLDER",
];

/** One environment variable that the plugin sets for a session. */
export interface SessionEnvironmentVariable {
  /** The name of the environment variable. */
  readonly name: string;
  /** The absolute value, with forward slashes. */
  readonly value: string;
  /** One sentence that states what the variable controls. */
  readonly purpose: string;
}

/** The result of one cleanup of the temporary paths of a session. */
export interface SessionCleanupResult {
  /** True when the plugin deleted the temporary root of the session. */
  readonly removedEnvironmentRoot: boolean;
  /** The removed workspace-relative paths, with forward slashes. */
  readonly removedWorkspacePaths: readonly string[];
}

/**
 * Return the environment variables of one session.
 *
 * Every value is inside the temporary root of the session. The plugin uses one short root, so a
 * deep paper path cannot exceed the path-length limit of a Windows device. The list covers the
 * Python package manager, the Python interpreter, the model and kernel caches of the common
 * machine-learning library, and the package manager of another language.
 */
export function sessionEnvironmentVariables(
  layout: PaperLoopLayout,
): SessionEnvironmentVariable[] {
  const cache = toPromptPath(layout.sharedCache);
  return [
    {
      name: "UV_PROJECT_ENVIRONMENT",
      value: toPromptPath(layout.runtimeEnvironment),
      purpose: "The shared virtual environment of every Python task.",
    },
    { name: "UV_CACHE_DIR", value: `${cache}/uv`, purpose: "The uv download cache." },
    {
      name: "UV_PYTHON_INSTALL_DIR",
      value: `${cache}/python`,
      purpose: "The Python interpreters that uv installs.",
    },
    { name: "PIP_CACHE_DIR", value: `${cache}/pip`, purpose: "The pip download cache." },
    {
      name: "PYTHONPYCACHEPREFIX",
      value: `${cache}/pycache`,
      purpose: "The bytecode cache of the Python interpreter.",
    },
    { name: "HF_HOME", value: `${cache}/huggingface`, purpose: "The Hugging Face cache." },
    { name: "TORCH_HOME", value: `${cache}/torch`, purpose: "The PyTorch model cache." },
    { name: "MPLCONFIGDIR", value: `${cache}/matplotlib`, purpose: "The Matplotlib cache." },
    { name: "NUMBA_CACHE_DIR", value: `${cache}/numba`, purpose: "The Numba cache." },
    {
      name: "XDG_CACHE_HOME",
      value: `${cache}/xdg`,
      purpose: "The cache of a tool that follows the XDG rule.",
    },
    { name: "npm_config_cache", value: `${cache}/npm`, purpose: "The npm download cache." },
    {
      name: "YARN_CACHE_FOLDER",
      value: `${cache}/yarn`,
      purpose: "The Yarn download cache.",
    },
    {
      name: "UV_TOOL_DIR",
      value: `${cache}/uv-tools`,
      purpose: "The uv tool environments.",
    },
    {
      name: "UV_TOOL_BIN_DIR",
      value: `${cache}/uv-bin`,
      purpose: "The uv tool programs.",
    },
    { name: "KERAS_HOME", value: `${cache}/keras`, purpose: "The Keras cache." },
    {
      name: "TRITON_CACHE_DIR",
      value: `${cache}/triton`,
      purpose: "The Triton kernel cache.",
    },
    {
      name: "CUDA_CACHE_PATH",
      value: `${cache}/cuda`,
      purpose: "The CUDA compute cache.",
    },
    {
      name: "JUPYTER_CONFIG_DIR",
      value: `${cache}/jupyter/config`,
      purpose: "The Jupyter configuration.",
    },
    {
      name: "JUPYTER_DATA_DIR",
      value: `${cache}/jupyter/data`,
      purpose: "The Jupyter data files.",
    },
  ];
}

/**
 * Render the environment variables as shell commands.
 *
 * The result holds one `export` line for the Bash shell and one `$env:` line for PowerShell. A
 * subagent runs the commands before the first command that installs a package.
 */
export function renderSessionEnvironmentCommands(layout: PaperLoopLayout): string {
  const variables = sessionEnvironmentVariables(layout);
  const bash = variables.map((variable) => `export ${variable.name}="${variable.value}"`);
  const powershell = variables.map(
    (variable) => `$env:${variable.name} = "${variable.value}"`,
  );
  return [...bash, "# PowerShell:", ...powershell].join("\n");
}

/**
 * Create the three environment roots of one session.
 *
 * The function creates the runtime root of the paper workspace, the shared cache root of the
 * app data, and the temporary root of the session. A second call is safe.
 *
 * The function does not create the shared virtual environment itself. The `uv sync` command
 * creates it, and an empty directory at that path would confuse `uv`.
 */
export async function prepareSessionEnvironment(layout: PaperLoopLayout): Promise<void> {
  await fs.mkdir(layout.runtimeDirectory, { recursive: true });
  await fs.mkdir(layout.sharedCache, { recursive: true });
  await fs.mkdir(layout.temporaryRoot, { recursive: true });
  await writeTaskSetDeclaration(layout);
}

/**
 * Write the task set that one paper workspace expects.
 *
 * The declaration names the three code tasks and the number of runs that each one owes. The
 * Coder measurement reads it, so a pass that skips a task is scored against the set that the
 * workspace declared and not against a mean that hides the skip. The function keeps an existing
 * declaration, because a resumed pass holds the set of its first attempt.
 *
 * @param layout The layout of the session.
 * @returns A promise that resolves when the declaration exists.
 */
async function writeTaskSetDeclaration(layout: PaperLoopLayout): Promise<void> {
  const existing = await fs.readFile(layout.taskSet, "utf8").catch(() => "");
  if (existing.trim() !== "") {
    return;
  }
  const declaration = {
    schemaVersion: 1,
    tasks: ["reproduction", "exploration", "innovation"],
    expected: { reproduction: 2, exploration: 1, innovation: 2 },
    note: "The declared task set of this pass. The Coder measurement scores these tasks only.",
  };
  await fs.mkdir(path.dirname(layout.taskSet), { recursive: true });
  await fs.writeFile(layout.taskSet, `${JSON.stringify(declaration, null, 2)}
`, "utf8");
}

/**
 * Delete the temporary root of one session.
 *
 * The function deletes only a path that is a direct child of the temporary directory of the
 * system and whose name starts with the temporary prefix, so a wrong layout cannot delete a user
 * directory. The result reports whether the root existed.
 *
 * The function never deletes the runtime root or the shared cache root, because both roots must
 * serve the next pass.
 */
export async function removeSessionEnvironment(layout: PaperLoopLayout): Promise<boolean> {
  const temporaryDirectory = path.resolve(os.tmpdir());
  const target = path.resolve(layout.temporaryRoot);
  const parent = path.dirname(target);
  const name = path.basename(target);
  if (parent !== temporaryDirectory || !name.startsWith(TEMPORARY_ROOT_PREFIX)) {
    return false;
  }
  let exists = true;
  try {
    await fs.access(target);
  } catch {
    exists = false;
  }
  if (!exists) {
    return false;
  }
  await fs.rm(target, { recursive: true, force: true });
  return true;
}

/**
 * Delete the temporary root of one session and each leftover path of the paper workspace.
 *
 * The plugin calls this function after the stage sequence of a pass, so the pass leaves no
 * temporary path on disk. The function is safe when the directories are absent. The function
 * keeps the shared runtime directory, because a stage subagent writes the runtime manifest and
 * the runtime record, and the shared environment belongs to the subagents of the pass.
 */
export async function cleanupSessionTemporaryPaths(
  layout: PaperLoopLayout,
): Promise<SessionCleanupResult> {
  const removedWorkspacePaths = await deleteLeftovers(layout);
  const removedEnvironmentRoot = await removeSessionEnvironment(layout);
  return { removedEnvironmentRoot, removedWorkspacePaths };
}

/**
 * Return the paths outside the write roots that a workspace file names.
 *
 * The scan reads the text files of the paper workspace and reports each assignment of a
 * boundary variable whose value is not inside the paper workspace, the app data directory, or
 * the session temporary root. An indirect value, for example `%LOCALAPPDATA%/uv`, is also a note,
 * because the plugin cannot verify an indirect value and the value usually points in the user
 * profile.
 *
 * The report is advisory. The runner records each entry as a stage note, and the audit renders
 * each entry as an advisory row. The plugin does not fail a stage because of an entry.
 *
 * The result is empty when the workspace names no such path. Each entry is one sentence.
 */
export async function externalEnvironmentProblems(
  layout: PaperLoopLayout,
): Promise<string[]> {
  const problems: string[] = [];
  const counter = { files: 0 };
  await scanDirectory(layout.workspace, layout, problems, counter);
  return problems;
}

/**
 * Tell whether a path value stays inside the write roots of one session.
 *
 * A relative value is inside the paper workspace, because a subagent runs there. An indirect
 * value, for example `%LOCALAPPDATA%/uv`, is never inside a write root, because the plugin cannot
 * verify the expanded path and the expansion usually points at the user profile.
 */
export function isInsideWriteRoots(layout: PaperLoopLayout, value: string): boolean {
  if (value.includes("..")) {
    return false;
  }
  if (value.startsWith("%") || value.startsWith("$") || value.startsWith("~")) {
    return false;
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*%|\$\{/u.test(value)) {
    return false;
  }
  const normalized = value.replaceAll("\\", "/");
  if (!path.isAbsolute(normalized)) {
    return !path.win32.isAbsolute(normalized);
  }
  return (
    isInside(layout.workspace, normalized) ||
    isInside(layout.appData, normalized) ||
    isInside(layout.temporaryRoot, normalized)
  );
}

/** Read one directory and append each problem of a boundary assignment. */
async function scanDirectory(
  directory: string,
  layout: PaperLoopLayout,
  problems: string[],
  counter: { files: number },
): Promise<void> {
  if (counter.files >= MAX_SCANNED_FILES) {
    return;
  }
  let dirents;
  try {
    dirents = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const dirent of dirents) {
    if (counter.files >= MAX_SCANNED_FILES) {
      return;
    }
    const absolute = path.join(directory, dirent.name);
    if (dirent.isDirectory()) {
      if (isIgnoredDirectoryName(dirent.name) || isTemporaryDirectoryName(dirent.name)) {
        continue;
      }
      if (isProtectedDirectory(absolute, layout)) {
        continue;
      }
      await scanDirectory(absolute, layout, problems, counter);
      continue;
    }
    if (!dirent.isFile() || !isScannedFileName(dirent.name)) {
      continue;
    }
    counter.files += 1;
    const text = await readSmallFile(absolute);
    if (text === undefined) {
      continue;
    }
    for (const problem of fileBoundaryProblems(absolute, text, layout)) {
      problems.push(problem);
    }
  }
}

/** Tell whether the boundary scan reads a file with the given name. */
function isScannedFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return SCANNED_FILE_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/** Read a file that is no larger than the scan limit. Return `undefined` for a larger file. */
async function readSmallFile(file: string): Promise<string | undefined> {
  try {
    const stat = await fs.stat(file);
    if (stat.size > MAX_SCANNED_FILE_SIZE) {
      return undefined;
    }
    return await fs.readFile(file, "utf8");
  } catch {
    return undefined;
  }
}

/** Return each problem of one file text. */
function fileBoundaryProblems(
  file: string,
  text: string,
  layout: PaperLoopLayout,
): string[] {
  const problems: string[] = [];
  const lines = text.split("\n");
  for (const [index, line] of lines.entries()) {
    const assignment = readBoundaryAssignment(line);
    if (assignment === undefined) {
      continue;
    }
    if (isInsideWriteRoots(layout, assignment)) {
      continue;
    }
    const shown = assignment.replaceAll("\\", "/");
    problems.push(
      "an environment variable that points outside the write roots, as an advisory note " +
        `(\`${relativeName(file, layout.workspace)}\` line ${index + 1} sets a variable to ` +
        `\`${shown}\`)`,
    );
    if (problems.length >= 5) {
      return problems;
    }
  }
  return problems;
}

/** Return the value of a boundary variable on one line, or `undefined`. */
function readBoundaryAssignment(line: string): string | undefined {
  for (const name of BOUNDARY_VARIABLE_NAMES) {
    const pattern =
      `(?:^|[^A-Za-z0-9_])${name}\\s*(?:=|:(?=[\\s"']))\\s*("([^"]*)"|'([^']*)'|(.+))`;
    const match = new RegExp(pattern, "u").exec(line);
    if (match === null) {
      continue;
    }
    const value = match[2] ?? match[3] ?? trimStatementValue(match[4] ?? "");
    const trimmed = value.trim();
    if (trimmed === "") {
      continue;
    }
    return trimmed;
  }
  return undefined;
}

/**
 * Return the value of one unquoted assignment.
 *
 * A command shell writes `set VIRTUAL_ENV=C:\\Program Files\\venv` without a quotation mark, so a
 * reader that stops at the first space truncates a legal path and then reports a boundary problem
 * for a path that no file names. The reader keeps the rest of the statement instead, and it stops
 * only at a command chain or at a comment.
 */
function trimStatementValue(text: string): string {
  const chain = /\s+(?:&&|\|\|)\s+|\s+#|\s+rem\s/iu.exec(text);
  const value = chain === null ? text : text.slice(0, chain.index);
  return value.trim().replace(/["']+$/u, "");
}

/** Return the workspace-relative name of a file, with forward slashes. */
function relativeName(file: string, workspace: string): string {
  return path.relative(workspace, file).replaceAll("\\", "/");
}

/** Tell whether a directory holds the records of the plugin. */
function isProtectedDirectory(candidate: string, layout: PaperLoopLayout): boolean {
  return protectedHygienePaths(layout).some(
    (protectedPath) => samePath(protectedPath, candidate) || isInside(protectedPath, candidate),
  );
}
