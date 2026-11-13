# PaperLoop Evaluator V1

This offline prototype replays saved POT and TDGNN Texas evidence. It scores the `reprod_code` and `reprod_report` stages against two profile-specific criteria and records the reason, evidence reference, and uncertainty for each score. It uses Python 3.10+ and the standard library. Replay uses bundled fixtures and requires no experiment execution, network access, or API credentials.

## Run a replay

From this directory, use a fresh output directory ending in `evals/vN`.

```sh
python -X utf8 -B evaluate.py examples/pot_normal.json --output runs/pot_normal/evals/v1
```

The evaluator writes `evals.json`, `evals.md`, and `rubrics.json`. The report text is in Chinese. Use `--previous-rubrics <path>` to carry forward earlier entries while writing a new output version. An existing rubric ID must retain the same content.

## Examples

Each case JSON resolves its evidence paths relative to itself. The fixtures contain excerpts from saved runs, an injected time-budget failure, and synthetic report errors.

| Case | Code score | Report score | What it checks |
| --- | ---: | ---: | --- |
| `pot_normal` | 5 | 5 | The four run gates pass and the exact OT cost matches. |
| `pot_timeout` | 1 | 5 | The time-budget gate fails while the reported exact OT cost matches. |
| `pot_wrong_method` | 5 | 1 | The report attributes the Sinkhorn cost to `ot.emd`. |
| `tdgnn_texas_smoke` | 5 | 5 | A 10-epoch run and its reported accuracy of 64.86% agree. |
| `tdgnn_texas_single` | 5 | 5 | One run with the author settings supports the reported accuracy of 75.68%. |
| `tdgnn_texas_overclaim` | 5 | 1 | The report claims paper-level agreement from the same single run. |

Supported evidence scores 5, contradicted evidence scores 1, and insufficient evidence has a `null` score and an uncertainty flag. The TDGNN profile checks a structured Markdown table against one Texas TDGNN-w run. Paper-level numerical agreement remains unassessed because the paper's result aggregates multiple runs and splits.

Token cost efficiency is the number of task pairs scoring at least 3 per million billed tokens. The evaluator uses recorded `tokenUsage.totalTokens` once per stage and attempt number and excludes self-evaluation and self-evolution. All bundled examples have empty attempt lists, so their efficiency is `null`.

The CLI uses an offline case manifest. A live `self_eval` adapter would need to map the plugin's session state, attempt history, and workspace evidence to the evaluator inputs. This prototype covers the two reproduction-stage checks above.
