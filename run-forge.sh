#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [[ ! -x "$ROOT/node_modules/.bin/electron" ]]; then
  echo "Forge desktop dependencies are missing. Run: cd '$ROOT' && npm install" >&2
  exit 1
fi

exec npm run desktop
