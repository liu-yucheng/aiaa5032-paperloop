/** Argument helpers that the PaperLoop commands share. */
/**
 * Split a raw command input into arguments.
 *
 * A double quote or a single quote groups a span. The quotes do not appear in the result.
 * A whitespace character ends an argument that is outside a quote group.
 */
export declare function splitArguments(rawInput: string): string[];
/**
 * Remove the reference marker from one argument.
 *
 * The composer turns a typed `@` into a file reference. The reference keeps the marker in its
 * text projection, so a command argument can arrive as `@D:/papers/alpha.pdf`. The function
 * removes one leading marker. A lone `@` stays unchanged, because it is not a reference.
 */
export declare function stripReferenceMarker(token: string): string;
/**
 * Split a raw command input into arguments without the reference marker.
 *
 * `/paperloop_forward @D:/papers/alpha.pdf` and `/paperloop_forward D:/papers/alpha.pdf` must
 * name the same paper file. The function calls {@link splitArguments} and then removes one
 * leading reference marker from every argument.
 */
export declare function splitCommandArguments(rawInput: string): string[];
/**
 * Remove every flag from an argument list.
 *
 * A flag starts with two hyphens. The function returns the flags and the remaining words.
 */
export declare function splitFlags(tokens: readonly string[]): {
    flags: string[];
    words: string[];
};
/**
 * Remove the optional language specification from an argument list.
 *
 * The function accepts `--language=<specification>` and `--language <specification>`. The
 * specification is free text, so the function keeps every word that does not belong to the flag.
 *
 * @param tokens The argument tokens of one split command.
 * @returns The specification, when the caller names one, and the remaining words.
 */
export declare function extractLanguageSpecification(tokens: readonly string[]): {
    language?: string;
    words: string[];
};
/**
 * Split one topic list into names.
 *
 * The list accepts a comma, a space, or both as the separator. `--topics=a,b` and
 * `--topics a b` name the same two topics.
 *
 * @param raw The topic text of one `--topics` value.
 * @returns The topic names, without an empty entry and without a repeat.
 */
export declare function extractTopicNames(raw: string): string[];
/**
 * Remove the optional topic list from an argument list.
 *
 * The function accepts `--topics=<topics>` and `--topics <topics>`. It returns the topic text
 * and the remaining words.
 *
 * @param tokens The argument tokens of one help command.
 * @returns The topic text, when the caller names one, and the remaining words.
 */
export declare function extractTopicsArgument(tokens: readonly string[]): {
    topics?: string;
    words: string[];
};
