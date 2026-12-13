<p align="center">
  <img src="docs-src/logo-lockup.svg" alt="PaperLoop" width="260" />
</p>

# aiaa5032-paperloop

🧪 A DeepSeek Harness plugin for autonomous paper reproduction, critical analysis, and self-evolution.

## What it does

🔁 **Data item** — one paper PDF plus one public code repository.

- ➡️ **Forward pass** — seven stages, each in an isolated subagent.
  - 🛠️ 1 · runtime setup.
  - 🧱 2 · reproduction code.
  - 📊 3 · reproduction report.
  - 🔍 4 · exploration code.
  - 💡 5 · innovation code.
  - 🧾 6 · innovation report.
  - 🧮 7 · self-evaluation.
- ⬅️ **Backward pass** — stage 8, self-evolution, and the next `configs_rw/v<N+1>/` revision.
- 📉 **Loss function** — the evaluator.
  - 3️⃣ **Three levels** — one number for the loop, one number for each subagent, and one number for
    each of twenty aspects.
  - ➿ **Continuous** — no level uses a whole-number score or a true-or-false switch.
  - ⚖️ **Blend** — level 2 mixes a long-run loss, measured from the session artifacts, with a
    short-run loss, measured from the prompt and the configuration growth of the subagent.
  - 📉 **Schedule** — the short-run weight starts at 0.95, falls by 0.90 after each shot, and stops
    at 0.50.
  - 🚫 **No proxies** — no task completion rate, no intervention burden, and no delegation cost.
    The plugin counts its own files.
- 📜 **Constitution** — each subagent holds a read-only range and largest step of every sampling
  parameter, plus an append-only list of prompt statements.
- ⏱️ **Reference limit** — one limit for each stage, and no limit stops a subagent.
  - ✅ **Overrun** — a stage that passes its limit keeps its result, and the plugin records one
    overrun.
  - ⏸️ **Resume** — `/paperloop_resume` continues a stage that you interrupt.
  - 🕐 **Wall clock** — 1080 seconds for a forward, validation, or test pass, and 180 seconds for a
    backward pass.

🐍 **Coder languages** — Python, C, C++, R, MATLAB, Fortran, TypeScript, JavaScript, and SQL.

- 📈 **Coverage** — these nine languages cover more than 93 percent of the academic papers that
  publish a code repository.
- 📚 **Artifacts** — a reusable library under `code/source/` and a documentation website with an
  `index.html` entry under `code/docs/`.

🐍 **Shared runtime** — one environment for each paper workspace.

- ♻️ **One install** — every code tree activates `<pws>/runtime/.venv`, so no stage pays for the
  download of another stage.
- 🧹 **No gigabyte left** — the stage that finishes the paper deletes the environment and keeps
  `pyproject.toml`, `uv.lock`, and `runtime.json`, so a finished paper keeps no environment.

📖 **Full documentation** — https://github.com/liu-yucheng/aiaa5032-paperloop-docs

## Requirements

- 🧰 **DeepSeek Harness** — tested on **v0.2.2-rc5** only.
  - ✅ **Verified** — every pass in this document ran on v0.2.2-rc5.
  - ⚠️ **Not verified** — v0.3.0-rc1 might work. This project does not guarantee it.
- 🟢 **Node.js** — 22.19 or later, or 24 or later.
- 🐍 **uv** — for Python environments and dependencies.
- 🏗️ **Native toolchain** — the compiler or runtime that the paper needs.
  - A C, C++, or Fortran compiler.
  - An R, MATLAB, or Node.js runtime.
- 📚 **Documentation generator** — at least one of these.
  - `pdoc` or MkDocs for Python.
  - Doxygen for C, C++, MATLAB, and Fortran.
  - `pkgdown` for R.
  - TypeDoc or JSDoc for TypeScript and JavaScript.
  - SchemaSpy or `tbls` for SQL.
- 📊 **Figures** — Python with matplotlib for the report figures and the report animations.
- 🌿 **Git** — when the paper links a code repository.

## Install

🧰 **Harness version** — this release holds a guarantee for DeepSeek Harness **v0.2.2-rc5** only.

- ✅ **This release** — every install step and every test step below ran on v0.2.2-rc5.
- ⚠️ **v0.3.0-rc1** — this release might work on it. This project does not guarantee it. Start a
  session and run the test section before you rely on a pass.

🛠️ **Build the package** — run these commands in the package directory:

```bash
npm install
npm run build
```

- 🧪 **Check the build** — `npm run typecheck`, `npm test`, and `npm run smoke`. The tests cover the
  command surface, the two app-data commands, and the ZIP codec.
- 🚪 **Open a session** — start a DeepSeek Harness session in any workspace. The session holds the
  tools and the commands that install this plugin.
- 📦 **Install the bundle** — ask the session to install this package. The agent calls
  `plugin_manager` with `action: install_bundle`, and it passes the absolute package directory as
  `target`.
  - 🖱️ **By hand** — **Plugins** > **Add plugin** installs the same directory.
  - 🔐 **Approval** — the action needs Full access. Approve the request when DeepSeek Harness asks.
- 🩹 **Patch row** — the bundle patch adds this row, and the installation writes it into the
  profile:

```yaml
- insert:
    - id: aiaa5032-paperloop
      name: dsh-aiaa5032-paperloop
```

- ✅ **Read the result** — the `application` field of the installation result decides whether the
  change is live.
  - 📗 **`applied`** — the plugin is in effect, and **Plugins** lists the row
    `aiaa5032-paperloop`.
  - ⏭️ **Another value** — `nextStep` names the restart that the change needs.
- 🔗 **Link mount** — the profile holds the package as `link:<package directory>`. A later
  `npm run build` takes effect after one restart of DeepSeek Harness and one refresh of the page.
- ⚙️ **App data** — the first pass creates the app data below `~/.dsh-aiaa5032-paperloop`. The
  plugin setting `appDataRoot` moves it, and an empty value keeps that directory.

### Test the installation

Run these steps in the same session, in the order below. The first four answer without a subagent
and without a training pass.

- ⌨️ **`/paperloop_help`** — the answer lists the commands from `/paperloop_train` to
  `/paperloop_export_appdata`, and it states the live state of the machine.
- 📊 **`/paperloop_status`** — the answer states the parameters version, the best validation loss,
  the latest loss of each split, the pending gradients, and the latest session.
- 🔍 **Config check** — ask the session to call `paperloop_config` with `action: show` and
  `subagent: core`. The answer states the read-only configuration, and the action starts no
  subagent.
- 🧹 **`/paperloop_clear_appdata`** — the answer states what a reset would delete. Without `--yes`
  the command changes nothing.
- 📦 **`/paperloop_export_appdata`** — the answer states
  `<workspace>/<timestamp>_paperloop-app-data.zip`, and that file exists in the workspace.
- 📥 **`/paperloop_import_appdata <that ZIP file>`** — the answer states that the app data is
  imported, with the file count and the session count. The file count and the parameters version
  must match the export.
- 📄 **`/paperloop_forward <paper.pdf>`** — one training pass. The answer states the session
  identifier, and the workspace holds one paper workspace with the base name
  `<timestamp>_<paper_stem>_<rerun_count>`.
  - 📉 **Loss** — `<app_data>/evals/pending/<session_id>/` holds the loss, and
    `<app_data>/evolutions/pending/<session_id>/` holds the gradient.
- 📐 **`/paperloop_audit`** — after one pass, the answer states the six scores of the latest
  session, and it writes `scores.json` and `scores.md` into the session evaluation directory.
- ⬅️ **`/paperloop_backward`** — stage 8 writes the next `configs_rw/v<N+1>/` revision.
- 🕐 **Settings page** — the stage time limits live on the plugin settings page. A field value of 0
  keeps the value of the read-only configuration.

## Use

🧭 **Surface** — thirteen tools and twelve commands.

- ⌨️ **Main command** — `/paperloop` with the `train`, `forward`, `validate`, `test`, `feedback`,
  `backward`, `help`, or `clear` action.
- 🔤 **Shortcuts** — `/paperloop_train`, `/paperloop_forward`, `/paperloop_validate`,
  `/paperloop_test`, `/paperloop_feedback`, `/paperloop_backward`, `/paperloop_resume`,
  `/paperloop_help`, `/paperloop_clear_appdata`, `/paperloop_import_appdata`, and
  `/paperloop_export_appdata`.
  - `/paperloop_train <pdf> [...]` — runs the forward pass and its own backward pass for each paper,
    in the order that the caller supplies.
  - `/paperloop_forward <pdf> [...]` — stages 1 to 7. Writes to `evals/pending/` and
    `evolutions/pending/`.
  - `/paperloop_backward [<index|session> ... | --all]` — stage 8. Writes the next
    `configs_rw/v<N+1>/` revision.
  - `/paperloop_resume [<session_id>] [--stage <stage>]` — continues a stopped session from the
    stage that stopped. A stage with an OK status stays.
  - `/paperloop_validate <pdf> [...]` — writes the loss to `evals/validated/` and one decision.
    - A rollback needs a loss that grows worse for three consecutive passes by default.
    - The plugin settings page sets that number.
  - `/paperloop_test <pdf> [...]` — writes the loss to `evals/tested/` and one report.
  - `/paperloop_feedback --session=<index|session> --feedback=<text> [...]` — injects human
    feedback into one pending session.
  - `/paperloop_help [--topics <topics>]` — prints the usage line of every command and the live
    state.
    - With `--topics`, a subagent writes a detailed page, and the plugin caches it in
      `<app_data>/help/`.
  - `/paperloop_clear_appdata [--yes]` — deletes the app data and restores the packaged seed.
    - The seed holds `evals/{pending,applied,validated,tested}/`, the same four names below
      `evolutions/`, and `help/`, `history/`, and `sessions/`, each with one `__placeholder__` file.
    - With no option the command prints what a reset would delete and changes nothing.
  - `/paperloop_import_appdata <app-data.zip|app-data-directory>` — checks whether the source is
    valid and compatible PaperLoop app data, and then applies it to the app-data directory.
    - The command reads the configuration schema version of the source. A source of a newer
      schema is incompatible, and it changes no file.
    - A ZIP file that holds one wrapper directory imports as it is.
  - `/paperloop_export_appdata` — packages the app-data directory into
    `<workspace>/<timestamp>_paperloop-app-data.zip`.
    - The archive leaves out the shared download cache, because the next pass rebuilds it.
    - The command states the archive path in the chat.
- 🧪 **Rubric** — an optional canonical rubric beside each paper:
  `/paperloop_forward --paper=<paper.pdf> [--rubrics=<rubric.json>]`.
  - 🔁 **Repeat** — one such pair for each paper.
  - 📌 **Reference** — the rubric is a reference and not an authority. The plugin copies it to
    `original/rubrics/` and shows the criteria of one task to the stage that owns the task.
  - 🚫 **Excluded** — a criterion of the category `Result Analysis` asks whether the reproduced
    result is correct. The plugin excludes it from every subagent.
  - 🧰 **Tool argument** — the three pass tools accept a `rubrics` list that pairs with `papers` by
    position. A bare paper path means a paper without a rubric.
- 🔨 **Tools** — the thirteen tools cover the twelve commands.
  - `paperloop_forward`, `paperloop_validate`, `paperloop_test`, `paperloop_feedback`,
    `paperloop_backward`, `paperloop_resume`, `paperloop_help`, `paperloop_clear_appdata`,
    `paperloop_import_appdata`, and `paperloop_export_appdata`.
  - `paperloop_status`, `paperloop_audit`, and `paperloop_config` have no command.

## Chat and user interface

- 💬 **Every session** — a PaperLoop line runs in every chat session, including a new empty session.
  - 🔌 **Input source** — the plugin registers its own `/` input source for the eight names, so the
    line does not depend on the Harness command catalogue.
  - 📎 **Reference marker** — the plugin removes one leading `@` from each argument, because the
    composer writes a file reference in that form.
  - 📄 **Attachment** — `/paperloop`, `/paperloop_forward`, `/paperloop_validate`, and
    `/paperloop_test` also accept a paper PDF that the user attaches to the command.
- 🧾 **Command row** — a command writes one command row in the transcript.
  - 📋 **Content** — the state, the elapsed time, the loss, one row for each session with the
    session identifier and the workspace path, and the app data path.
  - 🆕 **First command** — starts the first turn of a session that has no turn, so the row, the
    context line, and the sidebar entry appear at once, and the session becomes persistent.
  - ➕ **Later command** — appends one notice of at most 120 characters.
  - 🏷️ **Title** — the first command writes `PaperLoop: <command> <paper stem>` once, and later
    commands keep it.
- 🗂️ **Tab** — one `PaperLoop` tab next to Chat, Trajectory, and Git Graph.
  - 🔄 **Refresh** — every five seconds, so the tab never lags the loop by more than half a minute.
  - 📊 **Content** — the live passes with one bar for the current stage and one bar for the
    wall-clock budget, the loss of each split with the loss of each task, the backward passes with
    the changes that each plan wrote and the measured effect of each change, the parameters
    versions, the aspect heatmap, and the sessions with the artifact paths.
  - 🔒 **Source** — one projection from the read-only route
    `GET /api/dsh-aiaa5032-paperloop-settings/state`. The tab reports only what the files on disk
    support.
- 📍 **Locations** — three names for the file locations of the plugin.
  - 📦 **App data** — the app data directory of this plugin. The default is
    `~/.dsh-aiaa5032-paperloop`.
  - 🗂️ **Current workspace** — the workspace of the session that invokes the plugin.
  - 📁 **Paper workspace** — the subdirectory
    `<workspace>/<timestamp>_<paper_stem>_<rerun_count>/` of one paper pass.
    - 🏷️ **Session identifier** — the same base name in the app data.
    - 🔁 **Rerun count** — starts at `0` and counts the earlier passes on the same paper and
      workspace.
    - 📚 **Roots** — the workspace root holds one paper workspace for each pass and no other plugin
      directory. The app data holds the sessions, evaluations, evolution plans, and configuration
      revisions.

## Develop

- 🤖 **Agents** — AI agents develop and maintain this repository. Read [`AGENTS.md`](./AGENTS.md)
  before you edit a file.
- 📏 **Style** — each agent follows the two style guides in [`docs/`](./docs/): natural language,
  and code styles for every language.
- 🧭 **Site** — the documentation site holds six top-level pages: Overview, Changelogs, Learning
  Framework, Subagent Contract, Regulations, and API Documentations.
  - 🌐 **Languages** — every page holds an English section and a Chinese section, and the top
    toolbar switches between them.
- 🛠️ **Commands**:
  - `npm run typecheck` — type-checks the source.
  - `npm test` — builds the package and runs the tests.
  - `npm run docs` — regenerates the documentation.
  - `npm run recompute` — measures the stored sessions again from their artifacts and writes the
    corrected loss records.
    - `--dry-run` reports the change and writes nothing.
    - `--workspace-root` names the workspace of a delivered app-data copy.
    - `--aspects` names the aspects to measure again.
  - `npm run effort` — prints the active running time of each subagent and the human hours that the
    self-evaluation estimates for the same tasks.
    - `--write` rebuilds the effort record of a session from its history files.

## The PaperLoop Team

The PaperLoop Team develops and maintains this plugin:

- LIU Yucheng
- HUANG Junkai
- RONG Yan
- CHEN Fangda
- LIU Chang

All members are supposed to contribute equally.
Audit your contribution and treat your teammates equally.

## Copyright

```text
Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 and CC BY-NC-SA 4.0 Licenses.

Textual contents are released under the GNU AGPL 3.0 License.
See [LICENSE](./LICENSE) and https://www.gnu.org/licenses/agpl-3.0.txt.

Non-textual contents are released under the CC BY-NC-SA 4.0 License.
See [license-2](./license-2) and https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode.txt.
```
