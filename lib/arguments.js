// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
/** Argument helpers that the PaperLoop commands share. */
/**
 * Split a raw command input into arguments.
 *
 * A double quote or a single quote groups a span. The quotes do not appear in the result.
 * A whitespace character ends an argument that is outside a quote group.
 */
export function splitArguments(rawInput) {
    const tokens = [];
    let current = "";
    let quote = "";
    for (const character of rawInput.trim()) {
        if (quote !== "") {
            if (character === quote) {
                quote = "";
            }
            else {
                current += character;
            }
            continue;
        }
        if (character === '"' || character === "'") {
            quote = character;
            continue;
        }
        if (/\s/.test(character)) {
            if (current !== "") {
                tokens.push(current);
                current = "";
            }
            continue;
        }
        current += character;
    }
    if (current !== "") {
        tokens.push(current);
    }
    return tokens;
}
/**
 * Remove the reference marker from one argument.
 *
 * The composer turns a typed `@` into a file reference. The reference keeps the marker in its
 * text projection, so a command argument can arrive as `@D:/papers/alpha.pdf`. The function
 * removes one leading marker. A lone `@` stays unchanged, because it is not a reference.
 */
export function stripReferenceMarker(token) {
    if (token.length > 1 && token.startsWith("@")) {
        return token.slice(1);
    }
    return token;
}
/**
 * Split a raw command input into arguments without the reference marker.
 *
 * `/paperloop_forward @D:/papers/alpha.pdf` and `/paperloop_forward D:/papers/alpha.pdf` must
 * name the same paper file. The function calls {@link splitArguments} and then removes one
 * leading reference marker from every argument.
 */
export function splitCommandArguments(rawInput) {
    return splitArguments(rawInput).map(stripReferenceMarker);
}
/**
 * Remove every flag from an argument list.
 *
 * A flag starts with two hyphens. The function returns the flags and the remaining words.
 */
export function splitFlags(tokens) {
    const flags = [];
    const words = [];
    for (const token of tokens) {
        if (token.startsWith("--")) {
            flags.push(token);
        }
        else {
            words.push(token);
        }
    }
    return { flags, words };
}
/**
 * Remove the optional language specification from an argument list.
 *
 * The function accepts `--language=<specification>` and `--language <specification>`. The
 * specification is free text, so the function keeps every word that does not belong to the flag.
 *
 * @param tokens The argument tokens of one split command.
 * @returns The specification, when the caller names one, and the remaining words.
 */
export function extractLanguageSpecification(tokens) {
    const words = [];
    let language;
    for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index];
        if (token === undefined) {
            continue;
        }
        if (token === "--language") {
            const value = tokens[index + 1];
            if (value !== undefined) {
                language = value;
                index += 1;
            }
            continue;
        }
        if (token.startsWith("--language=")) {
            language = token.slice("--language=".length);
            continue;
        }
        words.push(token);
    }
    return language === undefined ? { words } : { language, words };
}
/**
 * Split one topic list into names.
 *
 * The list accepts a comma, a space, or both as the separator. `--topics=a,b` and
 * `--topics a b` name the same two topics.
 *
 * @param raw The topic text of one `--topics` value.
 * @returns The topic names, without an empty entry and without a repeat.
 */
export function extractTopicNames(raw) {
    const names = [];
    for (const part of raw.split(/[,\s]+/)) {
        const name = part.trim().toLowerCase();
        if (name !== "" && !names.includes(name)) {
            names.push(name);
        }
    }
    return names;
}
/**
 * Remove the optional topic list from an argument list.
 *
 * The function accepts `--topics=<topics>` and `--topics <topics>`. It returns the topic text
 * and the remaining words.
 *
 * @param tokens The argument tokens of one help command.
 * @returns The topic text, when the caller names one, and the remaining words.
 */
export function extractTopicsArgument(tokens) {
    const words = [];
    let topics;
    for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index];
        if (token === undefined) {
            continue;
        }
        if (token === "--topics") {
            const value = tokens[index + 1];
            if (value !== undefined) {
                topics = value;
                index += 1;
            }
            continue;
        }
        if (token.startsWith("--topics=")) {
            topics = token.slice("--topics=".length);
            continue;
        }
        words.push(token);
    }
    return topics === undefined ? { words } : { topics, words };
}
