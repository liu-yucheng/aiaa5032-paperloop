// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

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

/** The line comment marker and the block comment markers. */
const LINE_COMMENT = "//";
const BLOCK_COMMENT_OPEN = "/*";
const BLOCK_COMMENT_CLOSE = "*/";

/**
 * Remove the comments and the trailing commas of one JSONC text.
 *
 * A comment inside a string stays a string. The scan tracks the quote state and the escape
 * state, so `"http://example.test"` keeps its two slashes.
 *
 * @param text The JSONC text.
 * @returns The text that `JSON.parse` accepts.
 */
export function stripJsonComments(text: string): string {
  const withoutComments: string[] = [];
  let index = 0;
  let inString = false;
  let escaped = false;
  while (index < text.length) {
    const character = text[index];
    const next = text[index + 1];
    if (inString) {
      withoutComments.push(character);
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      index += 1;
      continue;
    }
    if (character === '"') {
      inString = true;
      withoutComments.push(character);
      index += 1;
      continue;
    }
    if (character === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") {
        index += 1;
      }
      continue;
    }
    if (character === "/" && next === "*") {
      index += 2;
      while (index < text.length && !(text[index] === "*" && text[index + 1] === "/")) {
        if (text[index] === "\n") {
          withoutComments.push("\n");
        }
        index += 1;
      }
      index += 2;
      continue;
    }
    withoutComments.push(character);
    index += 1;
  }
  return removeTrailingCommas(withoutComments.join(""));
}

/**
 * Remove each trailing comma of one JSON text.
 *
 * A comma stays when the next non-space character is a value, and it goes when the next
 * non-space character closes an object or an array.
 *
 * @param text The JSON text.
 * @returns The text without a trailing comma.
 */
function removeTrailingCommas(text: string): string {
  const characters = [...text];
  const output: string[] = [];
  for (let position = 0; position < characters.length; position += 1) {
    const character = characters[position];
    if (character === ",") {
      let lookahead = position + 1;
      while (lookahead < characters.length && /\s/u.test(characters[lookahead])) {
        lookahead += 1;
      }
      const following = characters[lookahead];
      if (following === "}" || following === "]") {
        continue;
      }
    }
    output.push(character);
  }
  return output.join("");
}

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
export function parseJsonc(text: string, label = "the file"): JsoncParseResult {
  const stripped = stripJsonComments(text);
  if (stripped.trim() === "") {
    return { value: undefined, problems: [`${label} is empty.`] };
  }
  try {
    return { value: JSON.parse(stripped), problems: [] };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { value: undefined, problems: [`${label} is not valid JSONC: ${reason}`] };
  }
}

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
export function renderJsonc(value: unknown, header: readonly string[] = []): string {
  const comment = header.map((line) => (line === "" ? "//" : `// ${line}`)).join("\n");
  const body = `${JSON.stringify(value, null, 2)}\n`;
  return comment === "" ? body : `${comment}\n${body}`;
}
