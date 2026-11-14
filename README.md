<p align="center">
  <img src="docs-src/logo-lockup.svg" alt="PaperLoop" width="260" />
</p>

# aiaa5032-paperloop

A DeepSeek Harness plugin for autonomous paper reproduction, critical analysis, and self-evolution.

## Introduction

PaperLoop reproduces the experimental setup of one paper and writes two critical reports.
A forward pass runs six stages in order through isolated subagents: runtime setup, reproduction code,
reproduction report, innovation code, innovation report, and self-evaluation.
A backward pass runs the seventh stage, self-evolution.

The plugin is a training loop. It trains, validates, and tests the agentic system as
you train a neural network:

| Neural-network part | PaperLoop part |
| --- | --- |
| Parameters | The files in `configs_rw/v<N>/` |
| Data item | One paper PDF file |
| Forward pass | Stages 1 to 6, which write one `loss.json` for the paper |
| Loss function | The evaluator, reduced to one scalar loss by the plugin |
| Gradient | The evolution plan in `evolutions/pending/` |
| Optimizer step | Stage 7, which writes `configs_rw/v<N+1>/` and one `CHECKPOINT.json` |
| Checkpoint | `configs_rw/v<N>/CHECKPOINT.json` |

The loss of one paper is `mean(1 - score / 5)` over the five forward stages.
A stage without a score counts as 1.0.
A validation pass keeps the parameters, or it copies the best version to a new version number.
A test pass changes no parameter.
Each stage has one explicit time limit, and a forward pass finishes within 30 minutes.
Runtime and Coder do not produce a computational result.
They prove that the code runs without a bug with one minimal setup that finishes in 30 seconds or less.
The main script also accepts `--reduced-scale` (5 minutes or less) and `--full-scale` (no limit) for a human user.
All subagents keep temporary files in dot-basename directories and delete them before a stage returns.
The plugin scores the session with TCR, HIB, DCC, report quality, and rubric agreement.
The plugin also checks each self-evaluation pair against the evidence before the stage can pass.
A backward pass turns a pending evolution plan into a new configuration revision.
Human feedback enters the loss and the gradient of one pending session, so a correction
changes the next parameters version and not a later one.
This repository is an implementation of AIAA5032 (taught at HKUST (GZ) in the Fall 2026-2027 semester)
course project PaperLoop.
View the documentations [at this link](https://github.com/liu-yucheng/aiaa5032-paperloop-docs).
The contract page shows two diagrams: one epoch of the loop, and the subagent of each stage.

![One epoch of the PaperLoop training loop](docs-src/self-improvement-loop.svg)

![Which subagent runs which stage](docs-src/subagent-stage-map.svg)

## AI agents

AI agents develop and maintain this repository. [`AGENTS.md`](./AGENTS.md) holds
the binding instructions for every agent that touches this repository.
Each agent must follow these style guides:

- [`natural_language_styles`](./docs/natural_language_styles.html)
- [`python_code_styles`](./docs/python_code_styles.html)
- [`typescript_code_styles`](./docs/typescript_code_styles.html)

The team does not recommend Anthropic AI models or software for work on this
repository. This is a recommendation, not a technical restriction.

## Usage

The plugin adds eight tools and six commands to DeepSeek Harness.
The main command is `/paperloop`. It takes the `forward`, `validate`, `test`, `feedback`, or
`backward` action.
The shortcuts are `/paperloop_forward`, `/paperloop_validate`, `/paperloop_test`,
`/paperloop_feedback`, and `/paperloop_backward`:

- `/paperloop_forward <pdf> [...]` is the training pass. It writes the loss to
  `evals/pending/` and the gradient to `evolutions/pending/`.
- `/paperloop_backward [<session> ... | --all]` applies one gradient and writes the next
  parameters version.
- `/paperloop_validate <pdf> [...]` is the validation pass. It writes the loss to
  `evals/validated/` and one decision to `evals/validated/decisions.json`.
- `/paperloop_test <pdf> [...]` is the test pass. It writes the loss to `evals/tested/` and
  one report to `evals/tested/reports.json`.
- `/paperloop_feedback --session=<id> --feedback=<text> [...]` injects human feedback into
  pending sessions. It appends the text to `evals/pending/<session>/feedback.json`, runs the
  evaluator again, and rewrites the pending gradient. It writes no parameters version.

The current DeepSeek Harness session workspace is the PaperLoop workspace.
Each paper gets its own sub-workspace at `<workspace>/<paper_stem>/`.
The app data holds the sessions, evaluations, evolution plans, and configuration revisions.

### Requirements

- DeepSeek Harness 0.2.0 or later.
- Node.js 22.19 or later, or Node.js 24 or later.
- `uv` for Python environments and dependencies.
- Typst, or `uvx --from typst typst` as a fallback. The researcher must compile `report.typ` to `report.pdf`.
- Git when the paper links a code repository.

The plugin lists optional peer dependencies.
It does not import them.
Install only the plugins that you use.

### Installation

Build the package first:

```bash
npm install
npm run build
```

Then add the absolute package directory as a bundle in the DeepSeek Harness profile. The patch adds this row:

```yaml
- insert:
    - id: aiaa5032-paperloop
      name: dsh-aiaa5032-paperloop
```

Do not edit the profile by hand, because the plugin manager validates the package and the bundle patch.

After the bundle is enabled, run `/paperloop_forward` and give one or more paper PDF files.
The plugin validates each PDF, creates `<workspace>/<paper_stem>/`, and runs stages 1 to 6.
A successful pass writes the self-evaluation to `<app_data>/evals/pending/` and the evolution plan to
`<app_data>/evolutions/pending/`.
Run `/paperloop_backward` to list the pending plans.
Select one or more sessions to run stage 7.
The backward pass updates `configs_rw/` and moves the plan and the evaluation to their `applied/` directories.
An empty selection exits without a file change.

## The PaperLoop Team

The PaperLoop Team develops and maintains this plugin:

- CHEN Fangda
- HUANG Junkai
- LIU Chang
- LIU Yucheng
- RONG Yan

All members contribute equally.
Audit your contribution and treat your teammates equally.

## Fonts

The web pages of this repository use free fonts only:

| Use | Font | License |
| --- | --- | --- |
| Sans-serif | Noto Sans | SIL Open Font License 1.1 |
| Serif | Noto Serif | SIL Open Font License 1.1 |
| Monospace | Cascadia Mono | SIL Open Font License 1.1 |

The stylesheet names no commercial font. The figures use the same sans-serif
stack. The fonts are named, not bundled, so a reader who lacks a font gets the
system fallback of the generic family. The wordmark of the logo is a vector
outline made from Noto Sans Bold, so the logo file needs no installed font.

The binding rules and the check commands are in
[docs/fonts.html](docs/fonts.html).

## Copyright

```text
Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 and CC BY-NC-SA 4.0 Licenses.

Textual contents are released under the GNU AGPL 3.0 License.
See [LICENSE](./LICENSE) and https://www.gnu.org/licenses/agpl-3.0.txt.

Non-textual contents are released under the CC BY-NC-SA 4.0 License.
See [license-2](./license-2) and https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode.txt.
```
