// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** File helpers: atomic writes, JSON with comments, checksums, media checks. */

import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

import { PaperLoopError } from "./errors.js";
import { inspectMp4 } from "./media.js";

export interface FileEntry {
  readonly absolutePath: string;
  readonly relativePath: string;
  readonly size: number;
  readonly modifiedMs: number;
}

/** Create a directory and all its parents. */
export async function ensureDir(directory: string): Promise<void> {
  await fs.mkdir(directory, { recursive: true });
}

/** Return true when a path exists. */
export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

/** Read a UTF-8 text file. Throw a PaperLoopError with the path on failure. */
export async function readTextFile(file: string): Promise<string> {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    throw new PaperLoopError("FILE_IO", `Cannot read ${file}: ${errorMessageOf(error)}`, {
      file,
    });
  }
}

/** Write a UTF-8 text file through a temporary file and a rename. */
export async function writeTextFile(file: string, content: string): Promise<void> {
  const directory = path.dirname(file);
  await ensureDir(directory);
  const temporary = path.join(
    directory,
    `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`,
  );
  try {
    await fs.writeFile(temporary, content, "utf8");
    await fs.rename(temporary, file);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
    throw new PaperLoopError("FILE_IO", `Cannot write ${file}: ${errorMessageOf(error)}`, {
      file,
    });
  }
}

/** Write a JSON file with stable two-space formatting and a final newline. */
export async function writeJsonFile(file: string, value: unknown): Promise<void> {
  await writeTextFile(file, JSON.stringify(value, null, 2) + "\n");
}

/** Read and parse a JSON file. Return undefined when the file is absent or invalid. */
export async function readJsonFile<T>(file: string): Promise<T | undefined> {
  if (!(await pathExists(file))) {
    return undefined;
  }
  const text = await readTextFile(file);
  try {
    return JSON.parse(stripBom(text)) as T;
  } catch {
    return undefined;
  }
}

/** Parse JSON or JSON with line and block comments. Return undefined on failure. */
export function parseJsonWithComments<T>(text: string): T | undefined {
  try {
    return JSON.parse(stripJsonComments(stripBom(text))) as T;
  } catch {
    return undefined;
  }
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Remove line and block comments outside of string literals.
 *
 * This parser is deliberately small: configuration files do not use regular
 * expressions, and a string that contains `//` keeps its content.
 */
export function stripJsonComments(text: string): string {
  let output = "";
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? "";
    const next = text[index + 1] ?? "";
    if (inString) {
      output += character;
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
      output += character;
      continue;
    }
    if (character === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") {
        index += 1;
      }
      output += "\n";
      continue;
    }
    if (character === "/" && next === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) {
        if (text[index] === "\n") {
          output += "\n";
        }
        index += 1;
      }
      index += 1;
      continue;
    }
    output += character;
  }
  return output;
}

/** Return the SHA-256 checksum of a file. */
export async function fileSha256(file: string): Promise<string> {
  const data = await fs.readFile(file);
  return createHash("sha256").update(data).digest("hex");
}

/** List all regular files under a directory. Missing directories give an empty list. */
export async function listFiles(directory: string): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  async function walk(current: string): Promise<void> {
    let dirents;
    try {
      dirents = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const dirent of dirents) {
      const absolutePath = path.join(current, dirent.name);
      if (dirent.isDirectory()) {
        await walk(absolutePath);
      } else if (dirent.isFile()) {
        const info = await fs.stat(absolutePath);
        entries.push({
          absolutePath,
          relativePath: path.relative(directory, absolutePath).replaceAll("\\", "/"),
          size: info.size,
          modifiedMs: info.mtimeMs,
        });
      }
    }
  }
  await walk(directory);
  entries.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  return entries;
}

/** Count files under a directory. */
export async function countFiles(directory: string, extension?: string): Promise<number> {
  const files = await listFiles(directory);
  if (extension === undefined) {
    return files.length;
  }
  const suffix = extension.startsWith(".") ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
  return files.filter((file) => file.absolutePath.toLowerCase().endsWith(suffix)).length;
}

/** Return the total size of a directory in bytes. */
export async function directorySize(directory: string): Promise<number> {
  const files = await listFiles(directory);
  return files.reduce((total, file) => total + file.size, 0);
}

/** Validate a PDF header and a minimum body size. */
export async function validatePdf(file: string): Promise<{ valid: boolean; reason: string }> {
  if (!(await pathExists(file))) {
    return { valid: false, reason: "The PDF is absent." };
  }
  const info = await fs.stat(file);
  if (info.size < 200) {
    return { valid: false, reason: "The PDF is too small to contain a document." };
  }
  const handle = await fs.open(file, "r");
  try {
    const buffer = Buffer.alloc(5);
    await handle.read(buffer, 0, 5, 0);
    return buffer.toString("latin1") === "%PDF-"
      ? { valid: true, reason: "The PDF header is valid." }
      : { valid: false, reason: "The file does not start with %PDF-." };
  } finally {
    await handle.close();
  }
}

/** The result of one media file check. */
export interface MediaCheck {
  readonly valid: boolean;
  readonly format: string;
  readonly width: number;
  readonly height: number;
  readonly reason: string;
}

/** The pixel limit of one report image. */
export interface ImageLimits {
  readonly maxWidth: number;
  readonly maxHeight: number;
}

/** The frame limit of one report video. */
export interface VideoLimits {
  readonly maxSeconds: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Validate a PNG or JPEG image against the width and the height limit.
 *
 * @param file The image file.
 * @param limits The maximum width and the maximum height in pixels.
 * @returns The check result, with the observed size when the header is valid.
 */
export async function validateMedia(file: string, limits: ImageLimits): Promise<MediaCheck> {
  const extension = path.extname(file).toLowerCase();
  if (![".png", ".jpg", ".jpeg"].includes(extension)) {
    return {
      valid: false,
      format: extension.replace(".", ""),
      width: 0,
      height: 0,
      reason: "The image format is not PNG or JPEG.",
    };
  }
  const data = await fs.readFile(file);
  const dimensions = extension === ".png" ? pngSize(data) : jpegSize(data);
  if (dimensions === undefined) {
    return {
      valid: false,
      format: extension === ".png" ? "png" : "jpeg",
      width: 0,
      height: 0,
      reason: "The image header is invalid.",
    };
  }
  const { width, height } = dimensions;
  const withinLimit = width <= limits.maxWidth && height <= limits.maxHeight;
  return {
    valid: withinLimit,
    format: extension === ".png" ? "png" : "jpeg",
    width,
    height,
    reason: withinLimit
      ? `The image is ${width} by ${height} pixels.`
      : `The image is ${width} by ${height} pixels and exceeds ${limits.maxWidth} by ` +
        `${limits.maxHeight} pixels.`,
  };
}

/**
 * Validate an MP4 video against the duration limit and the frame size.
 *
 * @param file The video file.
 * @param limits The maximum duration in seconds and the required frame size.
 * @returns The check result, with the observed duration when the file is readable.
 */
export async function validateVideo(file: string, limits: VideoLimits): Promise<MediaCheck> {
  const extension = path.extname(file).toLowerCase();
  if (extension !== ".mp4") {
    return {
      valid: false,
      format: extension.replace(".", ""),
      width: 0,
      height: 0,
      reason: "The video format is not MP4.",
    };
  }
  const facts = inspectMp4(await fs.readFile(file));
  if (facts === null) {
    return {
      valid: false,
      format: "mp4",
      width: 0,
      height: 0,
      reason: "The file has no moov box.",
    };
  }
  const width = facts.width ?? 0;
  const height = facts.height ?? 0;
  if (facts.durationSeconds === null || width === 0 || height === 0) {
    return {
      valid: false,
      format: "mp4",
      width,
      height,
      reason: "The file has no readable duration or video track.",
    };
  }
  const durationOk = facts.durationSeconds <= limits.maxSeconds + 0.5;
  const sizeOk = width === limits.width && height === limits.height;
  const reason = durationOk && sizeOk
    ? `The video is ${width} by ${height} pixels and ${facts.durationSeconds.toFixed(1)} seconds long.`
    : `The video is ${width} by ${height} pixels and ${facts.durationSeconds.toFixed(1)} ` +
      `seconds long. It must be ${limits.width} by ${limits.height} pixels and at most ` +
      `${limits.maxSeconds} seconds long.`;
  return { valid: durationOk && sizeOk, format: "mp4", width, height, reason };
}

function pngSize(data: Buffer): { width: number; height: number } | undefined {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (data.length < 24 || signature.some((byte, index) => data[index] !== byte)) {
    return undefined;
  }
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

function jpegSize(data: Buffer): { width: number; height: number } | undefined {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) {
    return undefined;
  }
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = data[offset + 1] ?? 0;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segmentLength = data.readUInt16BE(offset + 2);
    const isStartOfFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isStartOfFrame) {
      return {
        height: data.readUInt16BE(offset + 5),
        width: data.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + segmentLength;
  }
  return undefined;
}

/** Return a heading for a generated Markdown report. */
export function markdownHeading(title: string): string {
  return `# ${title}\n`;
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
