#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
./node_modules/.bin/tsc src/lib/agents/engine.ts src/lib/agents/model.ts --outDir "$tmp" --module commonjs --target es2022 --skipLibCheck --esModuleInterop --strict
AGENTS_COMPILED="$tmp" node --test tests/agents.test.cjs
