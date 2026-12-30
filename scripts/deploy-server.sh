#!/bin/bash
# Updates the NoteHub AI broker on Google Cloud from this Mac over a single SSH connection.
# --check builds and validates the bundle without contacting Google Cloud.
set -euo pipefail
cd "$(dirname "$0")/.."
project=gen-lang-client-0437462707
host=${NOTEHUB_SERVER_HOST:-notehub.35.207.0.156.sslip.io}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
started=$SECONDS

if [ "${1:-}" != --check ]; then
  git fetch -q origin main
  if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ] ||
    ! git diff --quiet HEAD -- server deploy scripts package.json package-lock.json; then
    echo "The checkout must match origin/main, without local server changes." >&2
    exit 1
  fi
fi

npx --no-install esbuild server/index.ts --bundle --platform=node --format=esm --target=node22 --log-level=warning \
  --banner:js="import{createRequire}from'node:module';const require=createRequire(import.meta.url);" \
  --outfile="$work/server.mjs"
node --check "$work/server.mjs"
cp deploy/gcp/apply-update.sh "$work/"
sha=$(shasum -a 256 "$work/server.mjs" | cut -d' ' -f1)
echo "Bundle ready: $(git rev-parse --short HEAD), $sha"
[ "${1:-}" != --check ] || exit 0

ip=$(echo "$host" | grep -oE '[0-9]+(\.[0-9]+){3}')
vm=$(gcloud compute instances list --project "$project" --format='value(name,zone.basename())' \
  --filter="status=RUNNING AND networkInterfaces[].accessConfigs[].natIP=$ip")
[ "$(printf '%s\n' "$vm" | grep -c .)" = 1 ] || { echo "No single running VM has the address $ip." >&2; exit 1; }
read -r name zone <<< "$vm"

COPYFILE_DISABLE=1 tar -czf "$work/update.tgz" -C "$work" server.mjs apply-update.sh
gcloud compute ssh "$name" --project "$project" --zone "$zone" --tunnel-through-iap --quiet \
  --command "set -e; d=\$(mktemp -d); trap 'rm -rf \"\$d\"' EXIT; tar -xzf - -C \"\$d\"; sudo bash \"\$d/apply-update.sh\" \"\$d/server.mjs\" $sha $host" \
  < "$work/update.tgz"

curl -fsS --max-time 10 "https://$host/api/health" | grep -q '"ok":true'
echo "Server healthy from this Mac. Total: $((SECONDS - started)) s"
