#!/usr/bin/env bash
# Copyright (C) 2026 The PaperLoop Team. Released under the GNU AGPL 3.0 License.
# GNU AGPL 3.0 License: https://www.gnu.org/licenses/agpl-3.0.txt.

# Regenerate the PaperLoop documentation site in ./docs.
#
# Requirements: Node.js 22 or later and npm.
# The script installs the development dependencies when they are absent.

set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -d node_modules/typedoc || ! -d node_modules/marked ]]; then
  npm install --no-audit --no-fund
fi

# The English API tree and the Chinese API tree. Each tree holds its own interface language.
npx tsc
npx typedoc
npx typedoc --options typedoc.zh.json
node scripts/render-docs.mjs
