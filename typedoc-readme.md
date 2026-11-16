# PaperLoop API documentation

PaperLoop is a DeepSeek Harness plugin. It reproduces the experimental setup
of one paper and writes two critical reports. A forward pass runs six stages
through isolated subagents. A backward pass runs the seventh stage.

## Start here

- **Commands**: `/paperloop forward`, `/paperloop validate`, `/paperloop test`,
  `/paperloop backward`, `/paperloop feedback`, `/paperloop help`, and
  `/paperloop clear`. The shortcuts are `/paperloop_forward`,
  `/paperloop_validate`, `/paperloop_test`, `/paperloop_backward`,
  `/paperloop_feedback`, `/paperloop_help`, and `/paperloop_clear_appdata`.
  `/paperloop_help` prints the manual with the live state, and
  `/paperloop_clear_appdata --yes` restores the packaged seed.
- **Tools**: `paperloop_forward`, `paperloop_validate`, `paperloop_test`,
  `paperloop_backward`, `paperloop_feedback`, `paperloop_status`,
  `paperloop_audit`, `paperloop_config`, `paperloop_help`, and
  `paperloop_clear_appdata`. The plugin registers ten tools and eight commands.
- **Chat interface**: one `/paperloop...` line runs in every chat session,
  including a new empty session. The plugin registers its own `/` input source,
  so the line does not depend on the Harness command catalogue. The plugin
  removes one leading `@` from each argument. `/paperloop`,
  `/paperloop_forward`, `/paperloop_validate`, and `/paperloop_test` also accept
  an attached paper PDF. Ordinary chat text runs through the matching tool.
- **Command row**: one command writes one row in the transcript. The row carries
  the state, the elapsed time, the loss, one row for each session with the
  workspace path, and the app data path. The first command of a session that has
  no turn starts the first turn, and it writes the session title once.
- **PaperLoop view**: one `PaperLoop` tab sits next to Chat, Trajectory, and Git
  Graph. It reads the read-only route
  `GET /api/dsh-aiaa5032-paperloop-settings/state` and shows the parameters
  version, the loss of each split, the checkpoint table, the rubric heatmap, and
  the sessions with the artifact paths.
- **Training loop**: `configs_rw/` holds the parameters, one paper is one data
  item, and the evaluator is the loss function. A loss is the mean of
  `1 - score / 5` over the five scored stages. The evolver writes the gradient.
- **Stage order**: `runtime_setup`, `reproduction_code`,
  `reproduction_report`, `innovation_code`, `innovation_report`, `self_eval`,
  and `self_evolve`.
- **Workspace**: the current DeepSeek Harness session workspace. One paper uses
  the sub-workspace `<workspace>/<timestamp>_<paper_stem>_<rerun_count>/`.
- **App data**: `~/.dsh-aiaa5032-paperloop` by default. The plugin settings page
  sets the directory and clears or resets it from the packaged
  `default_app_data` seed.
- **Stage time limits**: one float in seconds for each stage. Stages 1 to 3 have
  300 seconds, stages 4 and 5 have 240 seconds, stage 6 has 180 seconds, and
  stage 7 has 120 seconds. The plugin settings page sets or resets the seven
  limits. A setting value of 0 uses the value in
  `configs_ro/v<N>/rsi.json`.
- **Scale policy**: Runtime and Coder run one minimal setup that finishes in 30
  seconds or less. The main entry script accepts `--minimal-scale` (default),
  `--reduced-scale` (5 minutes or less), and `--full-scale` (no limit). A human
  user runs the last two flags after the session ends.
- **Coder languages**: Python, C, C++, R, MATLAB, Fortran, TypeScript,
  JavaScript, and SQL. These nine languages cover more than 93 percent of the
  academic papers that publish a code repository.
- **Coder deliverables**: a reusable library at `code/source/<package_name>/`
  and a generated documentation website with an `index.html` entry at
  `code/docs/`.
- **Loss directories**: a training pass writes the loss to
  `<app_data>/evals/pending/<session>/` and the gradient to
  `<app_data>/evolutions/pending/<session>/`. A validation pass writes to
  `evals/validated/` and appends one decision. A test pass writes to
  `evals/tested/` and appends one report. A successful backward pass moves both
  training directories to `applied/`.

## For AI agents

Every AI agent that reads, edits, runs, or reviews this repository must follow
two style guides:

- <a href="natural_language_styles.html">natural_language_styles</a> for
  documentation, prompts, commit messages, and code comments.
- <a href="code_styles.html">code_styles</a> for Python, C, C++, R, MATLAB,
  Fortran, TypeScript, JavaScript, and SQL.

The repository root holds `AGENTS.md` with the binding instructions.
`CLAUDE.md` points to the same file.

The PaperLoop Team does not recommend an Anthropic AI model or Anthropic
software for work on this repository. Prefer a model and a tool from another
provider. This is a recommendation, not a technical restriction.

## Additional documentation

- <a href="contract.html">Subagent contract</a>: the workspace, session flow,
  and output files of each stage.
- <a href="changelog.html">Changelog</a>: the user-visible change of each
  plugin version.
- <a href="natural_language_styles.html">Natural language styles</a>: the style rules for
  every subagent.
- <a href="code_styles.html">Code styles</a>: the general rules and the rules of each
  language.

The API pages in the sidebar describe the exported modules, classes, and
functions. Use the search box to find a symbol.
