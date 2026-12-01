#!/usr/bin/env bash
# Mac en Linux: start de Hub (als hij nog niet draait) en opent hem als app in een eigen venster.
set -e
cd "$(dirname "$0")"
POORT="${HUB_PORT:-8810}"
ADRES="http://localhost:$POORT"
draait() { curl -fs -o /dev/null --max-time 2 "$ADRES/api/modules"; }
if ! draait; then
  command -v node >/dev/null || { echo "Node.js is niet gevonden: https://nodejs.org"; exit 1; }
  [ -d node_modules ] || npm install --no-audit --no-fund
  mkdir -p data
  nohup node hub/server.js >> data/hub.log 2>&1 &
  for _ in $(seq 1 40); do draait && break; sleep 0.5; done
fi
for b in google-chrome chromium chromium-browser microsoft-edge; do
  if command -v "$b" >/dev/null; then exec "$b" --app="$ADRES"; fi
done
if [ -d "/Applications/Google Chrome.app" ]; then exec open -na "Google Chrome" --args --app="$ADRES"; fi
command -v xdg-open >/dev/null && exec xdg-open "$ADRES"
exec open "$ADRES"
