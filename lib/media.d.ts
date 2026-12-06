/** Minimal MP4 box parsing for the report video check. */
/** The facts that the plugin reads from one MP4 file. */
export interface Mp4Facts {
    /** The duration in seconds, or null when the file has no timing box. */
    readonly durationSeconds: number | null;
    /** The width in pixels of the first video track, or null when no track is present. */
    readonly width: number | null;
    /** The height in pixels of the first video track, or null when no track is present. */
    readonly height: number | null;
}
/**
 * Read the duration and the first video track size of one MP4 file.
 *
 * @param buffer The complete file content.
 * @returns The parsed facts, or null when the file has no `moov` box.
 */
export declare function inspectMp4(buffer: Buffer): Mp4Facts | null;
