# Default PaperLoop app data

This directory is the only authentic version 0 configuration set.
The plugin copies it into an app-data directory when that directory is absent
or empty. The plugin never edits this directory.

- `configs_ro/v0/rsi.json` holds the policy, time limits, and evaluation targets.
- `configs_ro/v0/paperloop.json` holds the provider, audit, and report settings.
- `configs_ro/v0/loss/definitions.json` holds the three loss levels and the aspect list.
- `configs_ro/v0/<subagent>/constitution.json` holds the read-only limits and statements.
- `configs_rw/v0/loss-weights.json` holds the level-1 loss weights.
- `configs_rw/v0/<subagent>/` holds the first read-write revision of each subagent:
  `config.json` (job description and sampling values), `prompts.json` (append-only
  statements), `loss-weights.json` (level-2 weights), and `prompt.md` (rendered copy).
- `configs_rw/v0/CHECKPOINT.json` records the seed parameters and their losses.
- `evals/{pending,applied,validated,tested}/`, the same four names below `evolutions/`,
  and `help/`, `history/`, and `sessions/` hold one `__placeholder__` file each, so the tree
  is present before the first pass writes a session.

Regenerate it with `npm run seed` after a deliberate change to the defaults.
