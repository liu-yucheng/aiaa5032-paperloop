#!/usr/bin/env bash
# Regenerate the PaperLoop documentation site in ./docs.
#
# Requirements: Node.js 22 or later and npm.
# The script installs the development dependencies when they are absent.

set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -d node_modules/typedoc || ! -d node_modules/marked ]]; then
  npm install --no-audit --no-fund
fi

npx tsc
npx typedoc
node scripts/render-docs.mjs
