/**
 * The JSONC reader and writer of the PaperLoop configuration trees.
 *
 * The two configuration trees hold JSON with comments. A human reads them and edits the
 * read-write tree, so a comment must stay beside a value that a human must understand.
 * `JSON.parse` refuses a comment, so this module removes the comments and the trailing commas
 * before it parses the text.
 */
/** The text of one parsed value, or the reason that the text is not JSONC. */
export interface JsoncParseResult {
    readonly value: unknown;
    readonly problems: readonly string[];
}
/**
 * Remove the comments and the trailing commas of one JSONC text.
 *
 * A comment inside a string stays a string. The scan tracks the quote state and the escape
 * state, so `"http://example.test"` keeps its two slashes.
 *
 * @param text The JSONC text.
 * @returns The text that `JSON.parse` accepts.
 */
export declare function stripJsonComments(text: string): string;
/**
 * Parse one JSONC text.
 *
 * The function never throws. A syntax error becomes one problem, so a hand-edited file reports a
 * readable reason instead of a stack trace.
 *
 * @param text The JSONC text.
 * @param label The file name that a problem names.
 * @returns The parsed value and the problems.
 */
export declare function parseJsonc(text: string, label?: string): JsoncParseResult;
/**
 * Render one value as JSONC with a header comment.
 *
 * A generated file states what writes it and what a human may change, so a reader does not
 * have to guess whether an edit survives the next pass.
 *
 * @param value The value.
 * @param header The comment lines, without the marker.
 * @returns The text of the file.
 */
export declare function renderJsonc(value: unknown, header?: readonly string[]): string;
