# Agent instructions

This file applies to every AI agent that reads, edits, runs, or reviews this repository.
This set includes an agent in DeepSeek Harness, Claude Code, Codex, Cursor, or another tool.
A human who reviews the work of an agent also follows this file.

## Model and tool policy

The PaperLoop Team does not like Anthropic as an AI business.
Therefore, the team does not recommend Claude, Claude Code, or any other Anthropic product for work on this repository.
Prefer a model and a tool from another provider.
This policy is a recommendation, not a technical restriction.

## Required style guides

Follow these two guides. They are mandatory and they are enforced on every change, every agent,
and every human reviewer.

- `natural_language_styles` applies to documentation, README, prompts, configuration Markdown,
  commit messages, and code comments.
  The source is [__styles__/natural-language-styles.md](__styles__/natural-language-styles.md).
  The rendered page is
  [docs/regulations/natural-language.html](docs/regulations/natural-language.html).
- `code_styles` applies to every source file in this repository and every file that a PaperLoop
  subagent writes for a paper.
  The source is [__styles__/code-styles.md](__styles__/code-styles.md).
  The rendered page is [docs/regulations/code.html](docs/regulations/code.html).

The `__styles__/` directory holds the English source of each guide.
The `__styles__/zh/` directory holds the Chinese source of each guide.
The `docs/` directory holds the rendered page of each guide.
The `.refs/` directory is a development-only reference directory, and a clone does not contain it.
The style guides no longer live in `.refs/`.

The rendered site also holds the [font regulation](docs/regulations/fonts.html) and the
[subagent contract](docs/contract.html).

If a guide and an existing file disagree, follow the guide for new text and new code.
Do not reformat an existing file in a focused change.

## Enforcement

- Read the source guide in `__styles__/` before you write text or code.
- Apply the two guides to every file that you add or change.
- Reject a change that breaks a mandatory rule of either guide.
- Report the guide and the rule that a rejected change breaks.
- Treat a missing docstring, an abbreviation in a name, a line longer than 119 characters,
  or a synonym rotation as a defect.

## Essential rules

### Natural language

- English: ASD-STE100 non-strict mode with academic US English fallback.
- Chinese: Simplified Technical Chinese non-strict mode.
- Write one term for one concept. Do not rotate synonyms.

### Code in every language

- Readability is the first priority.
- Use meaningful full words for every name. Do not use an abbreviation.
- Write a documentation string for every function, type, module, and constant.
- In documentation, put one complete sentence on one or more complete lines.
  This rule applies to `README.md` and every other document.
- Use a maximum line length of 119 characters. Use line breaks to improve
  readability and to satisfy the limit.
- Write human-understandable, minimal, and necessary tests.
- Put input data in the read-only `inputs/` directory. Put output data in the
  read-write `outputs/` directory. Record the tool versions and
  the random seed of a reported result.
- Use UTF-8 and LF. End every file with a newline.

### Python

- Use the Google Python Style Guide. Use 4-space indentation and `snake_case`
  for a function and a variable.
- Use type hints on public functions and a Google-style docstring.
- Use `ruff` for formatting and imports. Use `pytest` with `pytest.approx` for
  a numeric test.

### TypeScript and JavaScript

- Use the Google TypeScript Style Guide and the Google JavaScript Style Guide.
  Use 2-space indentation.
- Use `camelCase` for a function and a variable. Use `PascalCase` for a type or
  a class.
- Use `const` by default. Do not use `any`. Use explicit return types on
  exported functions.
- Use a JSDoc comment and `node:test`. Use `===` and `!==` in JavaScript.
- Use `unknown` at an input boundary, `import type` for a type-only import, and
  a union of string literals instead of `enum` or `namespace`.
- Do not use `console.log` in library code. Use the injected logger.

### Other languages

The code-style page also covers C, C++, R, MATLAB, Fortran, and SQL. A subagent
that writes one of those languages follows that section of the page.

## Repository conventions

- Put the two-line AGPL header at the top of each TypeScript source file and
  each test file:

  ```text
  // Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
  // GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.
  ```

- Keep a change small. Do not reformat code that your change does not touch.
- Do not add a dependency without a reason. The plugin lists optional peer
  dependencies and does not import them.
- Regenerate the documentation after you change a style guide, `docs-src/`, or
  an exported API. Run `bash generate-docs.bash` and keep the regenerated
  `docs/` tree.
- Keep `default_app_data` authentic. Regenerate it with `npm run seed` after a
  deliberate change to the defaults.
- Never edit `configs_ro/v<N>/rsi.json` to make a metric pass.
- Never report a result that the output files do not support.

## Before you return

1. Run `npm run typecheck`.
2. Run `npm test`.
3. Fix each failure. Do not hide a failure in a comment.
