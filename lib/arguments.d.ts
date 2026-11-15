/** Argument helpers that the PaperLoop commands share. */
/**
 * Split a raw command input into arguments.
 *
 * A double quote or a single quote groups a span. The quotes do not appear in the result.
 * A whitespace character ends an argument that is outside a quote group.
 */
export declare function splitArguments(rawInput: string): string[];
/**
 * Remove every flag from an argument list.
 *
 * A flag starts with two hyphens. The function returns the flags and the remaining words.
 */
export declare function splitFlags(tokens: readonly string[]): {
    flags: string[];
    words: string[];
};
