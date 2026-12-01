#!/usr/bin/env bash
# Start de Hub op Mac, Linux of Raspberry Pi:  bash start-hub.sh
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is niet gevonden. Installeer het van https://nodejs.org (kies LTS)."
  exit 1
fi
[ -d node_modules ] || npm install --no-audit --no-fund
exec node hub/server.js
