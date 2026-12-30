#!/bin/bash
# Runs as root on the VM from notehub-update.timer. Installs the broker published by GitHub Actions when it changes.
# This script and apply-update.sh are installed by hand and never update themselves.
set -euo pipefail
host=$1
base=${NOTEHUB_RELEASE:-https://github.com/eduardgamez/NoteHub/releases/download/server-latest}
target=${NOTEHUB_TARGET:-/opt/notehub/server.mjs}
state=${NOTEHUB_STATE:-/var/lib/notehub-update}
here=$(cd "$(dirname "$0")" && pwd)

download() { curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 60 --max-filesize 30000000 "$1" -o "$2"; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
download "$base/server.sha256" "$work/sha" || { echo "Could not check for updates; will retry."; exit 0; }
sha=$(tr -d '[:space:]' < "$work/sha")
[[ $sha =~ ^[0-9a-f]{64}$ ]] || { echo "Invalid checksum published." >&2; exit 1; }
[ "$sha" != "$(sha256sum < "$target" | cut -d' ' -f1)" ] || exit 0
# A version that failed to start is not tried again; the next change is.
[ "$sha" != "$(cat "$state/rejected" 2>/dev/null || true)" ] || exit 0

download "$base/server.mjs" "$work/server.mjs" || { echo "Download failed; will retry."; exit 0; }
if [ "$(sha256sum < "$work/server.mjs" | cut -d' ' -f1)" != "$sha" ]; then
  echo "The published files do not match yet; will retry."
  exit 0
fi
code=0
bash "$here/apply-update.sh" "$work/server.mjs" "$sha" "$host" || code=$?
if [ "$code" = 75 ]; then exit 0; fi
if [ "$code" != 0 ]; then
  mkdir -p "$state"
  echo "$sha" > "$state/rejected"
  exit "$code"
fi
