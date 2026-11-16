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
export declare function validateMedia(file: string, limits: ImageLimits): Promise<MediaCheck>;
/**
 * Validate an MP4 video against the duration limit and the frame size.
 *
 * @param file The video file.
 * @param limits The maximum duration in seconds and the required frame size.
 * @returns The check result, with the observed duration when the file is readable.
 */
export declare function validateVideo(file: string, limits: VideoLimits): Promise<MediaCheck>;
/** Return a heading for a generated Markdown report. */
export declare function markdownHeading(title: string): string;
