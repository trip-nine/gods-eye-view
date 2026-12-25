#!/usr/bin/env bash
# Starts the church map on this computer with the keys of a God's Eye View
# that is already set up here. Key values are copied file to file and never
# printed. Usage: scripts/churches/start-local.sh [port of the other one]
set -euo pipefail
cd "$(dirname "$0")/../.."
from_port="${1:-42003}"
port="${PORT:-4180}"

keys="GOOGLE_MAPS_API_KEY GOOGLE_MAPS_SERVER_API_KEY CESIUM_ION_TOKEN FIRMS_MAP_KEY
MAPILLARY_CLIENT_TOKEN OPENAQ_API_KEY LIVEUAMAP_API_KEY WORLDNEWSAPI_KEY
TOMTOM_API_KEY OPENAI_API_KEY GEMINI_API_KEY AISSTREAM_API_KEY
OPENSKY_CLIENT_ID OPENSKY_CLIENT_SECRET LL2_API_TOKEN OTTAWA_CAMERA_CERTIFICATE"

git check-ignore -q .env || { echo ".env is not ignored by git; stopping."; exit 1; }
[ -f .env ] || cp .env.example .env
chmod 600 .env

has() { grep -Eq "^$1=.+" "$2" 2>/dev/null; }

pid="$(lsof -nP -tiTCP:"$from_port" -sTCP:LISTEN 2>/dev/null | head -n 1 || true)"
if [ -n "$pid" ]; then
  home="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1)"
  for file in "$home/.env" "$home/.env.local" "$home/pinokio/ENVIRONMENT" \
    "$home/ENVIRONMENT" "$home/../ENVIRONMENT"; do
    [ -f "$file" ] && [ "$file" != "$PWD/.env" ] || continue
    for key in $keys; do
      has "$key" .env && continue
      has "$key" "$file" || continue
      grep -Ev "^$key=" .env > .env.next || true
      grep -E "^$key=.+" "$file" | tail -n 1 >> .env.next
      mv .env.next .env
      chmod 600 .env
    done
  done
else
  echo "Nothing is running on port $from_port, so no keys were copied from it."
  echo "Start your God's Eye View first and run this again to bring them over."
fi

echo "Keys in place:"
for key in $keys; do has "$key" .env && echo "  yes  $key" || echo "  -    $key"; done

run=()
if [ "$(node -v 2>/dev/null | cut -d. -f1)" != "v24" ]; then
  echo "Using Node 24 for this app only."
  run=(npx -y -p node@24)
fi
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then
  PUPPETEER_SKIP_DOWNLOAD=1 npm ci --no-audit --no-fund
fi
(sleep 6; open "http://127.0.0.1:$port/" 2>/dev/null || true) &
echo "Opening http://127.0.0.1:$port/ — press Control and C here to stop."
HOST=127.0.0.1 PORT="$port" ${run[@]+"${run[@]}"} node node_modules/vite/bin/vite.js
