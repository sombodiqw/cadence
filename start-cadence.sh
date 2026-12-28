#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 18+ is required to run Cadence." >&2
  echo "Install it from https://nodejs.org/ and try again." >&2
  exit 1
fi

PORT="${PORT:-4173}"
URL="http://localhost:${PORT}"

if [ ! -f "dist/index.html" ]; then
  if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
  fi
  echo "Building Cadence..."
  npm run build
fi

echo "Starting Cadence on ${URL} ..."
(
  sleep 1
  if command -v open >/dev/null 2>&1; then
    open "${URL}" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "${URL}" >/dev/null 2>&1 || true
  fi
) &

exec env PORT="${PORT}" node server/standalone.mjs
