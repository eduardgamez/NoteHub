#!/bin/bash
# Runs as root on the VM. Installs a new broker bundle, or puts the previous one back if it does not start.
# Usage: apply-update.sh <new-bundle> <expected-sha256> <public-host>
set -euo pipefail
new=$1 expected=$2 host=$3
target=${NOTEHUB_TARGET:-/opt/notehub/server.mjs}
service=notehub.service

exec 9>"${NOTEHUB_LOCK:-/run/notehub-update.lock}"
flock -n 9 || { echo "Another server update is running." >&2; exit 75; }

test "$(sha256sum < "$new" | cut -d' ' -f1)" = "$expected" || { echo "The upload is incomplete." >&2; exit 1; }
if cmp -s "$new" "$target"; then echo "UNCHANGED: the server already runs this version."; exit 0; fi
node --check "$new"

healthy() {
  # Through the local Caddy, so HTTPS and the proxy are checked too.
  local attempt
  for attempt in $(seq 1 20); do
    if systemctl is-active --quiet "$service" &&
      curl -fsS --max-time 3 --resolve "$host:443:127.0.0.1" "https://$host/api/health" 2>/dev/null | grep -q '"ok":true'; then
      return 0
    fi
    sleep 1
  done
  return 1
}

# The copy keeps the owner and mode; mv on the same disk replaces the file in one step.
backup="$target.bak-$(date -u +%Y%m%dT%H%M%SZ)"
cp -p "$target" "$backup"
cp -p "$target" "$target.new"
cat "$new" > "$target.new"
mv -f "$target.new" "$target"

if systemctl restart "$service" && healthy; then
  echo "UPDATED: backup in $backup"
  exit 0
fi

echo "The new version did not start. Restoring the previous one." >&2
journalctl -u "$service" -n 15 --no-pager >&2 || true
cp -p "$backup" "$target.new"
mv -f "$target.new" "$target"
systemctl restart "$service" || true
if healthy; then echo "RESTORED: the previous version is running." >&2; else echo "FAILED: the server is not healthy; backup in $backup" >&2; fi
exit 1
