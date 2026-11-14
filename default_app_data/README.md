# Default PaperLoop app data

This directory is the only authentic version 0 configuration set.
The plugin copies it into an app-data directory when that directory is absent
or empty. The plugin never edits this directory.

- `configs_ro/v0/rsi.json` holds the policy, time limits, and evaluation targets.
- `configs_ro/v0/paperloop.json` holds the language, provider, audit, and report settings.
- `configs_rw/v0/<subagent>/` holds the first read-write revision of each subagent.
- `configs_rw/v0/CHECKPOINT.json` records the seed parameters and their losses.

Regenerate it with `npm run seed` after a deliberate change to the defaults.
