export interface FileEntry {
    readonly absolutePath: string;
    readonly relativePath: string;
    readonly size: number;
    readonly modifiedMs: number;
}
/** Create a directory and all its parents. */
export declare function ensureDir(directory: string): Promise<void>;
/** Return true when a path exists. */
export declare function pathExists(target: string): Promise<boolean>;
/** Read a UTF-8 text file. Throw a PaperLoopError with the path on failure. */
export declare function readTextFile(file: string): Promise<string>;
/** Write a UTF-8 text file through a temporary file and a rename. */
export declare function writeTextFile(file: string, content: string): Promise<void>;
/** Write a JSON file with stable two-space formatting and a final newline. */
export declare function writeJsonFile(file: string, value: unknown): Promise<void>;
/** Read and parse a JSON file. Return undefined when the file is absent or invalid. */
export declare function readJsonFile<T>(file: string): Promise<T | undefined>;
/** Parse JSON or JSON with line and block comments. Return undefined on failure. */
export declare function parseJsonWithComments<T>(text: string): T | undefined;
/**
 * Remove line and block comments outside of string literals.
 *
 * This parser is deliberately small: configuration files do not use regular
 * expressions, and a string that contains `//` keeps its content.
 */
export declare function stripJsonComments(text: string): string;
/** Return the SHA-256 checksum of a file. */
export declare function fileSha256(file: string): Promise<string>;
/** List all regular files under a directory. Missing directories give an empty list. */
export declare function listFiles(directory: string): Promise<FileEntry[]>;
/** Count files under a directory. */
export declare function countFiles(directory: string, extension?: string): Promise<number>;
/** Return the total size of a directory in bytes. */
export declare function directorySize(directory: string): Promise<number>;
/** Validate a PDF header and a minimum body size. */
export declare function validatePdf(file: string): Promise<{
    valid: boolean;
    reason: string;
}>;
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
export declare function validateHtmlPage(file: string, minimumBytes: number, requireAsset?: boolean): Promise<PageCheck>;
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
export declare const ASSET_EXTENSIONS: readonly string[];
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
export declare function validateAsset(file: string, limits: AssetLimits): Promise<AssetCheck>;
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
export declare function gifInfo(data: Buffer): GifInfo | undefined;
/** Return a heading for a generated Markdown report. */
export declare function markdownHeading(title: string): string;
