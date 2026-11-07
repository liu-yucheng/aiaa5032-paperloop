# PaperLoop API documentation

PaperLoop is a DeepSeek Harness plugin. It reproduces the computational result
of one paper and writes two critical reports. The plugin runs seven stages
through five isolated subagents.

## Start here

- **Tools**: `paperloop_setup`, `paperloop_run`, `paperloop_status`,
  `paperloop_audit`, and `paperloop_config`.
- **Stage order**: `runtime`, `reprod_code`, `reprod_report`, `innov_code`,
  `innov_report`, `self_eval`, and `self_evolve`.
- **App data**: `~/.dsh-aiaa5032-paperloop` by default. The plugin settings page
  sets the directory and clears or resets it from the packaged
  `default_app_data` seed.
- **Stage time limits**: one float in seconds for each stage. Stages 1 to 5 have
  600 seconds. Stages 6 and 7 have 300 seconds. The plugin settings page sets or
  resets the seven limits. A setting value of 0 uses the value in
  `configs_ro/v<N>/rsi.json`.

## For AI agents

Every AI agent that reads, edits, runs, or reviews this repository must follow
three style guides:

- <a href="natural_language_styles.html">natural_language_styles</a> for
  documentation, prompts, commit messages, and code comments.
- <a href="python_code_styles.html">python_code_styles</a> for Python code.
- <a href="typescript_code_styles.html">typescript_code_styles</a> for
  TypeScript code, tests, and scripts.

The repository root holds `AGENTS.md` with the binding instructions.
`CLAUDE.md` points to the same file.

The PaperLoop Team does not recommend an Anthropic AI model or Anthropic
software for work on this repository. Prefer a model and a tool from another
provider. This is a recommendation, not a technical restriction.

## Additional documentation

- <a href="contract.html">Subagent contract</a>: the input, workspace, and output files of
  each stage.
- <a href="natural_language_styles.html">Natural language styles</a>: the style rules for
  every subagent.
- <a href="python_code_styles.html">Python code styles</a>: the Python rules for code
  stages.
- <a href="typescript_code_styles.html">TypeScript code styles</a>: the TypeScript rules
  for this plugin.

The API pages in the sidebar describe the exported modules, classes, and
functions. Use the search box to find a symbol.
