#!/usr/bin/env bash
# Puts the church map on Vercel. The first run asks you to sign in. Keys go
# from this folder's .env to Vercel's settings without being printed.
#
# The Google key is left out: a web page shows its key to visitors, so the
# public site needs one limited to its own address. Once you have it, add it
# in Vercel as GOOGLE_MAPS_API_KEY and run this again.
set -euo pipefail
cd "$(dirname "$0")/../.."
vercel() { npx -y vercel@latest "$@"; }
scope="${VERCEL_SCOPE:-trip-nines-projects}"
project="${VERCEL_PROJECT:-church-map}"

vercel whoami >/dev/null 2>&1 || vercel login
vercel link --yes --scope "$scope" --project "$project"
have="$(vercel env ls production --scope "$scope" 2>/dev/null || true)"
for key in FIRMS_MAP_KEY MAPILLARY_CLIENT_TOKEN OPENAQ_API_KEY WORLDNEWSAPI_KEY; do
  value="$(sed -n "s/^$key=//p" .env 2>/dev/null | tail -n 1)"
  value="${value%\"}" value="${value#\"}" value="${value%\'}" value="${value#\'}"
  [ -n "$value" ] || continue
  case "$have" in *"$key"*) echo "  already set  $key"; continue ;; esac
  printf '%s' "$value" | vercel env add "$key" production --scope "$scope" >/dev/null
  echo "  added        $key"
done
unset value
vercel deploy --prod --yes --scope "$scope"
