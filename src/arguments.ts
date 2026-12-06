// Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
// GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

/** Argument helpers that the PaperLoop commands share. */

/**
 * Split a raw command input into arguments.
 *
 * A double quote or a single quote groups a span. The quotes do not appear in the result.
 * A whitespace character ends an argument that is outside a quote group.
 */
export function splitArguments(rawInput: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote = "";
  for (const character of rawInput.trim()) {
    if (quote !== "") {
      if (character === quote) {
        quote = "";
      } else {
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
export function stripReferenceMarker(token: string): string {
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
export function splitCommandArguments(rawInput: string): string[] {
  return splitArguments(rawInput).map(stripReferenceMarker);
}

/**
 * Remove every flag from an argument list.
 *
 * A flag starts with two hyphens. The function returns the flags and the remaining words.
 */
export function splitFlags(tokens: readonly string[]): {
  flags: string[];
  words: string[];
} {
  const flags: string[] = [];
  const words: string[] = [];
  for (const token of tokens) {
    if (token.startsWith("--")) {
      flags.push(token);
    } else {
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
export function extractLanguageSpecification(tokens: readonly string[]): {
  language?: string;
  words: string[];
} {
  const words: string[] = [];
  let language: string | undefined;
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

/** One paper of a split command, with the rubric that the caller referenced for it. */
export interface SplitArgumentItem {
  readonly paper: string;
  readonly rubrics?: string;
}

/** The parsed argument list of one split command. */
export interface SplitArguments {
  readonly items: readonly SplitArgumentItem[];
  readonly language?: string;
  /** What the caller wrote wrong. An empty list means the list is usable. */
  readonly problems: readonly string[];
}

/**
 * Read the paper list and the rubric list of one split command.
 *
 * The function accepts `--paper=<file>` and `--rubrics=<file>` in both the joined and the
 * separated form. A rubric belongs to the paper that the caller named just before it. A bare word
 * is a paper without a rubric, so a command of an earlier release keeps its meaning.
 *
 * @param tokens The argument tokens of one split command.
 * @returns The items in the order that the caller wrote them, the language, and any problem.
 */
export function parseSplitArguments(tokens: readonly string[]): SplitArguments {
  const items: { paper: string; rubrics?: string }[] = [];
  const problems: string[] = [];
  let language: string | undefined;
  const readValue = (token: string, name: string, index: number): [string, number] => {
    const joined = `--${name}=`;
    if (token.startsWith(joined)) {
      return [token.slice(joined.length), index];
    }
    const next = tokens[index + 1];
    return next === undefined ? ["", index] : [next, index + 1];
  };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (token === "--language" || token.startsWith("--language=")) {
      const [value, next] = readValue(token, "language", index);
      language = value;
      index = next;
      continue;
    }
    if (token === "--paper" || token.startsWith("--paper=")) {
      const [value, next] = readValue(token, "paper", index);
      if (value.trim() === "") {
        problems.push("--paper needs the path of one paper file.");
      } else {
        items.push({ paper: value });
      }
      index = next;
      continue;
    }
    if (token === "--rubrics" || token.startsWith("--rubrics=")) {
      const [value, next] = readValue(token, "rubrics", index);
      const owner = items[items.length - 1];
      if (value.trim() === "") {
        problems.push("--rubrics needs the path of one rubric JSON file.");
      } else if (owner === undefined) {
        problems.push("--rubrics must follow the --paper that it describes.");
      } else if (owner.rubrics !== undefined) {
        problems.push(`The paper ${owner.paper} already has a rubric.`);
      } else {
        owner.rubrics = value;
      }
      index = next;
      continue;
    }
    if (token.startsWith("--")) {
      problems.push(`Unknown flag: ${token}.`);
      continue;
    }
    items.push({ paper: token });
  }
  return language === undefined ? { items, problems } : { items, language, problems };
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
export function extractTopicNames(raw: string): string[] {
  const names: string[] = [];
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
export function extractTopicsArgument(tokens: readonly string[]): {
  topics?: string;
  words: string[];
} {
  const words: string[] = [];
  let topics: string | undefined;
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
