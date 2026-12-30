#!/bin/bash
# Bundles the AI broker into one file. Usage: build-server.sh <output.mjs>
set -euo pipefail
cd "$(dirname "$0")/.."
npx --no-install esbuild server/index.ts --bundle --platform=node --format=esm --target=node22 --log-level=warning \
  --banner:js="import{createRequire}from'node:module';const require=createRequire(import.meta.url);" \
  --outfile="$1"
node --check "$1"
