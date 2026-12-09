<p align="center">
  <img src="docs-src/logo-lockup.svg" alt="PaperLoop" width="260" />
</p>

# aiaa5032-paperloop

A DeepSeek Harness plugin for autonomous paper reproduction, critical analysis, and self-evolution.

## What it does

PaperLoop takes one paper PDF and a public code repository.
A forward pass runs seven stages through isolated subagents: runtime setup, reproduction code,
reproduction report, exploration code, innovation code, innovation report, and self-evaluation.
A backward pass runs stage 8, self-evolution, and writes the next configuration revision.
The plugin treats one paper as one data item and the evaluator as the loss function. The loss has
three levels: one number for the whole loop, one number for each subagent, and one measured number
for each of twenty aspects. Every level is continuous, and no level uses a whole-number score or a
true-or-false switch. Each level-2 loss blends a long-run loss, measured from the artifacts of the
session, with a short-run loss, measured from the prompt and the configuration growth of the
subagent. The weight of the short-run loss starts at 0.95 and falls by 0.90 after each shot to a
floor of 0.50, so a short split pays for growth and a long run answers to its artifacts again. The
loss holds no task completion rate, no intervention burden, and no delegation cost, because the
plugin counts its own files instead of asking a model to grade a model. Each subagent also holds a read-only constitution with the range and the
largest step of every sampling parameter, and an append-only list of prompt statements.
Each stage has one reference time limit, and no limit stops a subagent, because a subagent may
run as long as it needs to. A stage that passes its reference limit keeps its result, and the
plugin records one overrun. You interrupt a subagent that runs for too long, and
`/paperloop_resume` continues the stage. The reference wall clock is 1080 seconds for each
forward, validation, and test pass, and 180 seconds for each backward pass.

The Coder subagent writes Python, C, C++, R, MATLAB, Fortran, TypeScript, JavaScript, and SQL.
These nine languages cover more than 93 percent of the academic papers that publish a code
repository.
The Coder refactors the reusable parts into a library under `code/source/` and generates a
documentation website with an `index.html` entry under `code/docs/`.

Read the full documentation at https://github.com/liu-yucheng/aiaa5032-paperloop-docs.

## Requirements

- DeepSeek Harness 0.2.0 or later.
- Node.js 22.19 or later, or Node.js 24 or later.
- `uv` for Python environments and dependencies.
- The native toolchain that the reproduced paper needs: a C, C++, or Fortran compiler, or
  an R, MATLAB, or Node.js runtime.
- At least one documentation generator: `pdoc` or MkDocs for Python, Doxygen for C, C++,
  MATLAB, and Fortran, `pkgdown` for R, TypeDoc or JSDoc for TypeScript and JavaScript, and
  SchemaSpy or `tbls` for SQL.
- Python with matplotlib for the report figures and the report animations.
- Git when the paper links a code repository.

## Install

```bash
npm install
npm run build
```

Add the absolute package directory as a bundle in the DeepSeek Harness profile.
The bundle patch adds this row:

```yaml
- insert:
    - id: aiaa5032-paperloop
      name: dsh-aiaa5032-paperloop
```

## Use

The plugin adds ten tools and nine commands.
The main command is `/paperloop` with the `train`, `forward`, `validate`, `test`, `feedback`,
`backward`, `help`, or `clear` action.
The shortcuts are `/paperloop_train`, `/paperloop_forward`, `/paperloop_validate`,
`/paperloop_test`, `/paperloop_feedback`, `/paperloop_backward`, `/paperloop_help`, and
`/paperloop_clear_appdata`.

- `/paperloop_train <pdf> [...]` runs the forward pass and its own backward pass for each paper,
  in the order that the caller supplies.
- `/paperloop_forward <pdf> [...]` runs stages 1 to 7 and writes the evaluation and the evolution plan
  to `evals/pending/` and `evolutions/pending/`.
- `/paperloop_backward [<index|session> ... | --all]` runs stage 8 and writes the next `configs_rw/v<N+1>/` revision.
- `/paperloop_validate <pdf> [...]` writes the loss to `evals/validated/` and one decision.
  A rollback needs a loss that grows worse for three consecutive passes by default, and the
  plugin settings page sets that number.
- `/paperloop_test <pdf> [...]` writes the loss to `evals/tested/` and one report.
- `/paperloop_feedback --session=<index|session> --feedback=<text> [...]` injects human feedback into one pending session.
- `/paperloop_help [--topics <topics>]` prints the usage line of every command and the live state.
  With `--topics` a subagent writes a detailed page for those topics, and the plugin caches the
  page in `<app_data>/help/`.
- `/paperloop_clear_appdata [--yes]` deletes the app data and restores the packaged seed.
  The seed holds `evals/{pending,applied,validated,tested}/`, the same four names below
  `evolutions/`, and `help/`, `history/`, and `sessions/`, each with one `__placeholder__` file, so
  the tree is visible before the first pass.
  With no option it prints what a reset would delete and changes nothing.

The forward, validation, and test commands accept a canonical rubric beside each paper:
`/paperloop_forward --paper=<paper.pdf> [--rubrics=<rubric.json>]`, repeated for each paper.
The rubric is a reference and not an authority.
The plugin copies it to `original/rubrics/` in the paper workspace and shows the criteria of one
task to the stage that owns the task.
A benchmark criterion of the category `Result Analysis` asks whether the reproduced result is
correct, which the agentic system cannot verify, so the plugin excludes it from every subagent.
The three tools accept a `rubrics` list that pairs with `papers` by position.
A bare paper path still means a paper without a rubric.

The ten tools cover the nine commands, and three of the ten have no command:
`paperloop_forward`, `paperloop_validate`, `paperloop_test`, `paperloop_feedback`,
`paperloop_backward`, `paperloop_help`, `paperloop_clear_appdata`, `paperloop_status`,
`paperloop_audit`, and `paperloop_config`.
The last three have no command.

## Chat and user interface

A PaperLoop line runs in every chat session, including a new empty session.
The plugin registers its own `/` input source for the eight names, so the line does not
depend on the Harness command catalogue.
The plugin removes one leading `@` from each argument, because the composer writes a file
reference in that form.
`/paperloop`, `/paperloop_forward`, `/paperloop_validate`, and `/paperloop_test` also accept
a paper PDF that the user attaches to the command.

A command writes one command row in the transcript.
The row carries the state, the elapsed time, the loss, one row for each session with the
session identifier and the workspace path, and the app data path.
The first PaperLoop command of a session that has no turn starts the first turn, so the row,
the context line, and the sidebar entry appear at once, and the session becomes persistent.
A command in a session that already has a turn appends one notice of at most 120 characters.

The first PaperLoop command of a session writes the title
`PaperLoop: <command> <paper stem>` once, and later commands keep it.

The plugin adds one `PaperLoop` tab next to Chat, Trajectory, and Git Graph.
The tab refreshes itself every five seconds, so it never lags the loop by more than half a
minute. It shows the live passes with one bar for the current stage and one bar for the
wall-clock budget, the loss of each split with the loss of each task, the backward passes
with the changes that each plan wrote, the measured effect of each change, the parameters
versions, the aspect heatmap, and the sessions with the artifact paths. It reads one
projection from the read-only route
`GET /api/dsh-aiaa5032-paperloop-settings/state`, and it reports only what the files on disk
support.

The plugin uses three names for its file locations.
App data is the app data directory of this plugin, and the default is `~/.dsh-aiaa5032-paperloop`.
The current workspace is the workspace of the session that invokes the plugin.
The paper workspace is the subdirectory of the current workspace for one paper pass, and its base
name is `<timestamp>_<paper_stem>_<rerun_count>`.

Each paper pass uses the paper workspace `<workspace>/<timestamp>_<paper_stem>_<rerun_count>/`.
The same name is the session identifier in the app data.
The rerun count starts at `0` and counts the earlier passes on the same paper and workspace.
The workspace root holds one paper workspace for each pass and no other plugin directory.
The app data holds the sessions, evaluations, evolution plans, and configuration revisions.

## Develop

AI agents develop and maintain this repository. Read [`AGENTS.md`](./AGENTS.md) before you edit a file.
Each agent must follow the two style guides in [`docs/`](./docs/): natural language, and code
styles for every language.
The documentation site holds six top-level pages: Overview, Changelogs, Learning Framework,
Subagent Contract, Regulations, and API Documentations.
Every page holds an English section and a Chinese section, and the top toolbar switches between
them.

- `npm run typecheck` type-checks the source.
- `npm test` builds the package and runs the tests.
- `npm run docs` regenerates the documentation.
- `npm run recompute` measures the stored sessions again from their artifacts and writes the
  corrected loss records. The flag `--dry-run` reports the change and writes nothing. The flag
  `--workspace-root` names the workspace of a delivered app-data copy, and the flag `--aspects`
  names the aspects to measure again.
- `npm run effort` prints the active running time of each subagent and the human hours that the
  self-evaluation estimates for the same tasks. The flag `--write` rebuilds the effort record of a
  session from its history files.

## The PaperLoop Team

The PaperLoop Team develops and maintains this plugin:

- CHEN Fangda
- HUANG Junkai
- LIU Chang
- LIU Yucheng
- RONG Yan

All members contribute equally.
Audit your contribution and treat your teammates equally.

## Copyright

```text
Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 and CC BY-NC-SA 4.0 Licenses.

Textual contents are released under the GNU AGPL 3.0 License.
See [LICENSE](./LICENSE) and https://www.gnu.org/licenses/agpl-3.0.txt.

Non-textual contents are released under the CC BY-NC-SA 4.0 License.
See [license-2](./license-2) and https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode.txt.
```

## Evaluator one-shot policy

Set `evaluatorOneShotEnabled: true` in the plugin configuration to enable scoped prompt refinements.
The default policy and native 0.22.0 loss schedule remain unchanged when this flag is absent.
The plugin records actual accepted additions in `evals/applied/<session>/prompt-updates.json`.
See [the contract](docs/contract.html) for the before/after comparison and validation limits.
