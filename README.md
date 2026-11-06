# dsh-aiaa5032-paperloop

PaperLoop is a DeepSeek Harness plugin for autonomous paper reproduction and
critical analysis. It runs seven stages with five specialized subagents, then
scores the run and, when enabled, proposes a new configuration for the next
session.

The plugin is the reference implementation for the HKUST (GZ)
Fall 2026-2027 AIAA5032 course project.

## What the plugin does

The plugin adds five tools and the `/paperloop` command to DeepSeek Harness:

| Tool | Purpose |
| --- | --- |
| `paperloop_setup` | Create the app-data tree for one paper. Copy a local paper and write configuration revision 1. |
| `paperloop_run` | Run the seven stages through isolated subagents. Use `dry_run` to plan a run. |
| `paperloop_status` | Read the current run state and the artifact checks. |
| `paperloop_audit` | Recompute TCR, HIB, DCC, and the quality gates from the files on disk. |
| `paperloop_config` | Show, validate, list, or write a subagent configuration. |

The seven stages are:

1. `runtime`: copy the paper into the workspace, clone the original code,
   install the environment, and debug a minimal run.
2. `reprod_code`: refactor the debugged code and write reproducible outputs.
3. `reprod_report`: write a critical reproduction report in Typst and compile
   it to PDF.
4. `innov_code`: select one limitation and run a small bounded experiment.
5. `innov_report`: report what the experiment proves and what it does not
   prove.
6. `self_eval`: evaluate stages 1 to 5 with TCR, HIB, and DCC.
7. `self_evolve`: propose the next configuration revision for each subagent.

Every stage has one explicit time limit in seconds. Stages 1 to 5 have a limit
of 600 seconds. Stages 6 and 7 have a limit of 300 seconds. The limit is a
float. A plugin setting can override each limit. The settings value 0 means
"use the value in `configs_ro/v<N>/rsi.json`". The Evolver cannot change a
stage time limit.

The five subagents are `runtime`, `coder`, `researcher`, `evaluator`, and
`evolver`. A stage runs in a child session and returns a result to the plugin,
so the main conversation receives a summary instead of the full transcript.

## Requirements

- DeepSeek Harness 0.2.0 or later.
- Node.js 22.19 or later, or Node.js 24 or later.
- `uv` for Python environments and dependencies.
- Typst, or `uvx --from typst typst` as a fallback. The researcher must compile
  `report.typ` to `report.pdf`.
- Git for the original code repository.

The plugin lists the course plugins as optional peer dependencies. It does not
import them. Install only the plugins that you use.

| Upstream repository | Package name |
| --- | --- |
| `dsh-free-search` | `dsh-free-search` |
| `modsearch` | `@liustack/modsearch` |
| `dsh-mnemon` | `dsh-mnemon` |
| `cc-safety-net` | `cc-safety-net` |
| `dsh-context` | `dsh-context` |
| `dsh-skills-manager` | `@michengai/dsh-skills-manager` |
| `billion-context` | `billion-context` |
| `dsh-ops` | `dsh-ops` |
| `dsh-gitbash-new` | `@riverzh/dsh-gitbash` |

## Install

Build the package first:

```bash
npm install
npm run build
```

Then add the absolute package directory as a bundle in the DeepSeek Harness
profile. The bundle patch adds one row:

```yaml
- insert:
    - id: aiaa5032-paperloop
      name: dsh-aiaa5032-paperloop
```

Do not edit the profile by hand. Use the plugin manager of DeepSeek Harness,
which validates the package and the bundle patch.

## Quick start

Ask the agent to set up and run PaperLoop:

```text
Use paperloop_setup with paper "papers/attention.pdf" and repository
"https://github.com/example/attention.git". Then call paperloop_run.
```

The default app data is `~/.dsh-aiaa5032-paperloop`. The default workspace is
`<app data>/workspace`. A relative `workspace` value resolves against the
session workspace, so you can keep the workspace in a sibling directory such
as `.workspace`. An absolute `app_data` value may be outside the session
workspace.

The package ships `default_app_data/` with the only authentic version 0
configuration set. The plugin copies that tree into an absent or empty
app-data directory. It never edits the seed. Open the plugin settings page to
set another app-data directory, use the default again, clear the directory, or
reset it from `default_app_data/`.

A dry run shows the planned stages without starting a subagent:

```text
Call paperloop_run with dry_run true.
```

The `/paperloop status` and `/paperloop audit` commands are short aliases for
the matching tools.

## App data layout

```text
<app data>/
  input.json                         paper, repository, language, workspace
  README.md                          short operator notes
  paper/                             local copy of the paper PDF
  configs_ro/
    v0/
      rsi.json                       read-only limits and targets
      paperloop.json                 read-only plugin settings
  configs_rw/
    v0/
      runtime/config.json            per-subagent configuration
      runtime/prompt.md              rendered prompt review copy
      coder/
      researcher/
      evaluator/
      evolver/
  workspace/
    original/paper/                  paper PDF copy made by the runtime stage
    original/code/
      RUNTIME_NOTES.md               exact command, run time, and changes
      source/                        original code clone and its .venv/
    reproduction/
      code/
        source/                      refactored code
        output/                      reproducible outputs
        run_manifest.json            command, seed, device, and output list
      report/report.typ
      report/report.pdf
      report/media/                  Python figure scripts and PNG files
    innovation/
      code/
        source/                      innovation experiment code
        output/                      experiment outputs
        run_manifest.json            hypothesis, command, and output list
      report/report.typ
      report/report.pdf
      report/media/
  evals/
    v1/
      evals.json                     evaluator result
      evals.md                       evaluator report
      scores.json                    deterministic audit result
      scores.md                      deterministic audit report
  history/
    <timestamp>/
      runtime.json
      coder_reproduction.json
      coder_innovation.json
      researcher_reproduction.json
      researcher_innovation.json
      evaluator.json
      evolver.json
  state/current.json                 current run state
```

The evaluation version increases with each run. A current run writes
`evals/v<N>/`. A configuration revision changes only when the Evolver
writes `configs_rw/v<N+1>/`. The core reads the read-only files from the latest
`configs_ro/v<N>/` directory. The seed starts both trees at version 0. Each
evolution proposal writes the next read-write version.

## Default app data

`default_app_data/` is a package asset. It holds the canonical version 0
configuration set:

```text
default_app_data/
  README.md
  configs_ro/v0/rsi.json
  configs_ro/v0/paperloop.json
  configs_rw/v0/runtime/{config.json,prompt.md}
  configs_rw/v0/coder/{config.json,prompt.md}
  configs_rw/v0/researcher/{config.json,prompt.md}
  configs_rw/v0/evaluator/{config.json,prompt.md}
  configs_rw/v0/evolver/{config.json,prompt.md}
```

The seed has no `input.json`, workspace, evaluation, or history. The plugin
copies it into an absent or empty app-data directory. `paperloop_setup` then
adds the input, the workspace, and the run directories. Do not edit the seed
to change one run. Regenerate it with `npm run seed` only when a default
changes for every new installation.

## Settings page

Open the plugin manager and select the PaperLoop row. The page shows the
effective app-data directory, the default directory, and the seed location. It
offers these actions:

- **Save location** stores a new directory. An empty value uses the default
  directory. A leading `~` expands to the user home directory. A relative value
  resolves against the user home directory.
- **Clear app data** deletes the effective app-data directory. The next access
  copies the seed again. This action deletes every run and report under that
  directory.
- **Reset from default_app_data** replaces the effective directory with the
  packaged seed.
- **Save time limits** stores one float override in seconds for each stage. An
  empty field, or 0, uses the value in `configs_ro/v<N>/rsi.json`.
- **Reset time limits** clears all seven overrides, so every stage uses the
  read-only value again.

The plugin suppresses the automatic Config form because the custom page owns
these actions. The host bridge accepts only same-origin POST requests.
The `app_data` argument of a tool call overrides the setting for that call.

## Configuration

`configs_ro/v<N>/rsi.json` controls the evaluation and evolution gates:

```json
{
  "self_evaluation_enabled": true,
  "self_evolution_enabled": true,
  "maxRetries": 2,
  "codeTimeLimitSeconds": 300,
  "stageTimeLimitSeconds": {
    "runtime": 600,
    "reprod_code": 600,
    "reprod_report": 600,
    "innov_code": 600,
    "innov_report": 600,
    "self_eval": 300,
    "self_evolve": 300
  },
  "evaluation": {
    "paperCount": 6,
    "sessionCount": 3,
    "taskCompletionRateTarget": 0.667,
    "reportCompileRateTarget": 0.95,
    "mediaValidityRateTarget": 0.95,
    "outputParityTargetPercent": 10,
    "rubricAgreementTarget": 0.75
  }
}
```

Each `stageTimeLimitSeconds` value is a float in seconds from 1 to 21600. A
missing or invalid value falls back to the built-in default. The plugin
resolves the limit in this order: the plugin setting, then
`stageTimeLimitSeconds`, then the built-in default.

Self-evolution requires self-evaluation. If `self_evaluation_enabled` is
false, the plugin disables evolution and the `self_eval` and `self_evolve`
stages are skipped.

`configs_ro/v<N>/paperloop.json` controls the provider, the language, the run
budget, and the audit flags. An empty `agentProvider` selects the first
available provider that does not inherit the parent context. Set a provider
name only when the profile has that provider. Each subagent configuration
contains the LLM sample parameters, the prompt text, the skills, the tools, and
the memories of that subagent. `paperloop_config` with action `write` creates
the next revision. It cannot change the read-only files, the stage time limits,
or the integrity rules.

## Stage results

Each stage subagent must end with one fenced JSON object:

```json
{
  "status": "OK",
  "summary": "The reproduction ran and the report compiled.",
  "artifacts": ["workspace/reproduction/report/report.pdf"],
  "notes": [],
  "retry_reason": ""
}
```

The status is `OK`, `RETRY`, or `BLOCKED`.

- `OK` continues to the next stage. A failed artifact check changes the result
  to `RETRY`.
- `RETRY` runs the stage again. The default limit is two retries (three
  attempts).
- `BLOCKED` records one intervention and stops the run. The run waits for a
  user decision.

The plugin writes every attempt to `state/current.json` and to the history
directory.

## Metrics

- **TCR**: task completion rate. The share of papers with a reproduced result
  and a compiled reproduction report. The target is at least 4 of 6.
- **HIB**: human intervention burden. The weighted sum of interventions. The
  weights are 0.5 for a missing link, 3.0 for an environment fault, 1.0 for a
  parameter override, 8.0 for an agent crash, 2.0 for a content edit, and 5.0
  for a rollback.
- **DCC**: delegation completion cost in minutes. The plugin reports the mean
  and the maximum time from delegation to a verified result. The maximum per
  event is 30 minutes.
- **Output parity**: the relative difference from the reference output. The
  target is at most 10 percent.
- **Report compile rate**: the share of reports that compile. The target is at
  least 95 percent.
- **Media validity**: the share of inserted images that are valid PNG or JPEG
  files at or below 3840 by 3840 pixels. The target is at least 95 percent.
- **Rubric agreement**: the coverage of the rubric. The target is at least
  0.75.

`paperloop_audit` computes the values from the files on disk. It does not trust
a value that a subagent reports. It writes `scores.json` and `scores.md` next
to the evaluator report.

## Report format

The researcher writes Typst source that follows
`./.refs/report-format-template.pdf`:

- A4 paper and 25 mm margins.
- 1.5 line spacing for the body. Single spacing for the abstract, a long
  quotation, and a footnote.
- A title block and an abstract of at most 300 words.
- Numbered chapters and a reference list.
- IEEE numbered citations in square brackets, for example `[1]`.
- Lowercase Roman numerals for preliminary pages and Arabic numerals for the
  body.
- A limitations section and a future work section.

All code follows `./.refs/python-code-styles.md`. All natural-language text
follows `./.refs/natural-language-styles.md`: ASD-STE100 non-strict, with
academic US English as the fallback.

## Development

```bash
npm install
npm run typecheck
npm test
npm run smoke
```

`npm test` builds the package and runs the integration tests. `npm run smoke`
checks the bundle exports, the five tool schemas, and a setup and status
round-trip in a temporary directory.

The TypeScript style is in `./.refs/typescript-code-styles.md`. The plugin uses
NodeNext modules, strict TypeScript, and structural host types in
`src/dsh.ts`, so the package builds without a DeepSeek Harness source checkout.

## Documentation

```bash
npm run docs
```

`npm run docs` calls `./generate-docs.bash`. The script installs the development
dependencies when needed, runs TypeDoc over `src/`, and renders the custom
pages. The result opens at `docs/index.html`.

- `docs/contract.html` describes the input, the workspace, and the output of
  every subagent task.
- `docs/natural_language_styles.html`, `docs/python_code_styles.html`, and
  `docs/typescript_code_styles.html` render the three reference style files.

## Team

- CHEN Fangda
- HUANG Junkai
- LIU Chang
- LIU Yucheng
- RONG Yan

All members contribute equally. Audit your contribution and treat your
teammates equally.

## Copyright

Text and code are under the GNU Affero General Public License 3.0. See
[LICENSE](./LICENSE).

Other content is under the Creative Commons Attribution-ShareAlike 4.0
International License. See [license-2](./license-2).
