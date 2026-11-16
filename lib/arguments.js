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
