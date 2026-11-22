// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** File helpers: atomic writes, JSON with comments, checksums, and asset checks. */

import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

import { PaperLoopError } from "./errors.js";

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

/** The result of one standalone HTML page check. */
export interface PageCheck {
  readonly valid: boolean;
  readonly bytes: number;
  readonly embeddedAssets: number;
  readonly reason: string;
}

/**
 * Validate a standalone HTML page.
 *
 * A standalone page carries its figures and its animations as base64 data URIs. The check
 * rejects a page that loads an asset from a relative path or from a remote URL, because such a
 * page is not portable and it does not show its figure when another program reads it.
 *
 * @param file The HTML file.
 * @param minimumBytes The smallest accepted size in bytes.
 * @returns The check result, with the number of embedded assets when the page is valid.
 */
export async function validateHtmlPage(
  file: string,
  minimumBytes: number,
  requireAsset = true,
): Promise<PageCheck> {
  if (!(await pathExists(file))) {
    return { valid: false, bytes: 0, embeddedAssets: 0, reason: "The HTML page is absent." };
  }
  const info = await fs.stat(file);
  if (info.size < minimumBytes) {
    return {
      valid: false,
      bytes: info.size,
      embeddedAssets: 0,
      reason: `The HTML page holds ${info.size} bytes and is below ${minimumBytes} bytes.`,
    };
  }
  const text = await fs.readFile(file, "utf8");
  const lower = text.toLowerCase();
  const problems: string[] = [];
  if (!lower.includes("<html")) {
    problems.push("it has no html element");
  }
  if (!lower.includes("</html>")) {
    problems.push("it has no closing html tag");
  }
  if (requireAsset && !lower.includes("data:image/")) {
    problems.push("it embeds no base64 image");
  }
  const referencePattern = /(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  const references = [...text.matchAll(referencePattern)].map((match) => match[1] ?? "");
  const external = references.filter(
    (value) => !value.startsWith("data:") && !value.startsWith("#") && !value.startsWith("mailto:"),
  );
  if (external.length > 0) {
    problems.push(`it loads ${external.slice(0, 3).join(", ")} from outside the page`);
  }
  const embedded = (lower.match(/data:image\//g) ?? []).length;
  return {
    valid: problems.length === 0,
    bytes: info.size,
    embeddedAssets: embedded,
    reason:
      problems.length === 0
        ? `The page embeds ${embedded} asset(s) and loads no external resource.`
        : `The page is not standalone: ${problems.join("; ")}.`,
  };
}

/** The result of one asset file check. */
export interface AssetCheck {
  readonly valid: boolean;
  readonly format: string;
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  readonly seconds: number;
  readonly framesPerSecond: number;
  readonly animation: boolean;
  readonly reason: string;
}

/** The pixel, duration, and frame rate limits of one report asset. */
export interface AssetLimits {
  readonly maxImageWidth: number;
  readonly maxImageHeight: number;
  readonly maxAnimationWidth: number;
  readonly maxAnimationHeight: number;
  readonly maxAnimationSeconds: number;
  readonly maxAnimationFramesPerSecond: number;
}

/** The formats that one report asset may use. */
export const ASSET_EXTENSIONS: readonly string[] = [".png", ".jpg", ".jpeg", ".gif"];

/**
 * Validate one figure or one animation against the configured limits.
 *
 * A PNG file and a JPEG file are figures. A GIF file is an animation, so it must also stay
 * inside the animation duration limit and the animation frame rate limit.
 *
 * @param file The asset file.
 * @param limits The pixel, duration, and frame rate limits.
 * @returns The check result, with the observed size when the header is valid.
 */
export async function validateAsset(file: string, limits: AssetLimits): Promise<AssetCheck> {
  const extension = path.extname(file).toLowerCase();
  const animation = extension === ".gif";
  const format = animation ? "gif" : extension.replace(".", "");
  if (!ASSET_EXTENSIONS.includes(extension)) {
    return {
      valid: false,
      format,
      width: 0,
      height: 0,
      frames: 0,
      seconds: 0,
      framesPerSecond: 0,
      animation,
      reason: "The asset format is not PNG, JPEG, or GIF.",
    };
  }
  const data = await fs.readFile(file);
  if (animation) {
    const info = gifInfo(data);
    if (info === undefined) {
      return {
        valid: false,
        format,
        width: 0,
        height: 0,
        frames: 0,
        seconds: 0,
        framesPerSecond: 0,
        animation,
        reason: "The GIF header is invalid.",
      };
    }
    const problems: string[] = [];
    if (info.width > limits.maxAnimationWidth || info.height > limits.maxAnimationHeight) {
      problems.push(
        `it is ${info.width} by ${info.height} pixels and exceeds ` +
          `${limits.maxAnimationWidth} by ${limits.maxAnimationHeight} pixels`,
      );
    }
    if (info.seconds > limits.maxAnimationSeconds) {
      problems.push(
        `it runs ${info.seconds.toFixed(2)} seconds and exceeds ${limits.maxAnimationSeconds}`,
      );
    }
    if (info.framesPerSecond > limits.maxAnimationFramesPerSecond) {
      problems.push(
        `it runs ${info.framesPerSecond.toFixed(2)} frames per second and exceeds ` +
          `${limits.maxAnimationFramesPerSecond}`,
      );
    }
    return {
      valid: problems.length === 0,
      format,
      width: info.width,
      height: info.height,
      frames: info.frames,
      seconds: roundValue(info.seconds, 3),
      framesPerSecond: roundValue(info.framesPerSecond, 3),
      animation,
      reason:
        problems.length === 0
          ? `The animation is ${info.width} by ${info.height} pixels, ` +
            `${info.frames} frames, ${info.seconds.toFixed(2)} seconds, ` +
            `${info.framesPerSecond.toFixed(2)} frames per second.`
          : `The animation is outside the limit: ${problems.join("; ")}.`,
    };
  }
  const dimensions = extension === ".png" ? pngSize(data) : jpegSize(data);
  if (dimensions === undefined) {
    return {
      valid: false,
      format,
      width: 0,
      height: 0,
      frames: 1,
      seconds: 0,
      framesPerSecond: 0,
      animation,
      reason: "The image header is invalid.",
    };
  }
  const { width, height } = dimensions;
  const withinLimit = width <= limits.maxImageWidth && height <= limits.maxImageHeight;
  return {
    valid: withinLimit,
    format,
    width,
    height,
    frames: 1,
    seconds: 0,
    framesPerSecond: 0,
    animation,
    reason: withinLimit
      ? `The figure is ${width} by ${height} pixels.`
      : `The figure is ${width} by ${height} pixels and exceeds ${limits.maxImageWidth} by ` +
        `${limits.maxImageHeight} pixels.`,
  };
}

/** The measured timing of one GIF animation. */
export interface GifInfo {
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  readonly seconds: number;
  readonly framesPerSecond: number;
}

/**
 * Measure the size, the frame count, and the duration of a GIF file.
 *
 * @param data The bytes of the GIF file.
 * @returns The measured values, or undefined when the header is not a GIF header.
 */
export function gifInfo(data: Buffer): GifInfo | undefined {
  if (data.length < 13) {
    return undefined;
  }
  const signature = data.toString("latin1", 0, 6);
  if (signature !== "GIF87a" && signature !== "GIF89a") {
    return undefined;
  }
  const width = data.readUInt16LE(6);
  const height = data.readUInt16LE(8);
  const flags = data[10] ?? 0;
  let offset = 13;
  if ((flags & 0x80) !== 0) {
    offset += 3 * 2 ** ((flags & 0x07) + 1);
  }
  let frames = 0;
  let totalHundredths = 0;
  let delay = 0;
  while (offset < data.length) {
    const block = data[offset] ?? 0;
    if (block === 0x3b) {
      break;
    }
    if (block === 0x21) {
      const label = data[offset + 1] ?? 0;
      offset += 2;
      if (label === 0xf9 && (data[offset] ?? 0) >= 4) {
        delay = data.readUInt16LE(offset + 2);
        offset += 1 + (data[offset] ?? 0);
      }
      offset = skipSubBlocks(data, offset);
      continue;
    }
    if (block === 0x2c) {
      const localFlags = data[offset + 9] ?? 0;
      offset += 10;
      if ((localFlags & 0x80) !== 0) {
        offset += 3 * 2 ** ((localFlags & 0x07) + 1);
      }
      offset = skipSubBlocks(data, offset + 1);
      frames += 1;
      totalHundredths += delay === 0 ? 7 : delay;
      delay = 0;
      continue;
    }
    break;
  }
  const seconds = totalHundredths / 100;
  return {
    width,
    height,
    frames,
    seconds,
    framesPerSecond: seconds > 0 ? frames / seconds : frames,
  };
}

/** Skip the data sub-blocks of one GIF block. */
function skipSubBlocks(data: Buffer, start: number): number {
  let offset = start;
  while (offset < data.length) {
    const size = data[offset] ?? 0;
    offset += 1;
    if (size === 0) {
      return offset;
    }
    offset += size;
  }
  return offset;
}

/** Round a measured value to a fixed number of decimals. */
function roundValue(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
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
