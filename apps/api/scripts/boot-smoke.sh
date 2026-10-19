#!/bin/sh
# Start the compiled API and require /v1/health to return 200.
# A missing runtime dependency (Cannot find module) fails the step.
set -eu

ROOT="$(CDPATH= cd -- "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT"

PORT="${PORT:-3001}"
export PORT
export SHUTDOWN_DRAIN_MS="${SHUTDOWN_DRAIN_MS:-200}"

LOG="$(mktemp)"
# Line-buffer so the Nest startup line is on disk before /v1/health returns 200.
if command -v stdbuf >/dev/null 2>&1; then
  stdbuf -oL -eL node apps/api/dist/main.js >"$LOG" 2>&1 &
else
  node apps/api/dist/main.js >"$LOG" 2>&1 &
fi
PID=$!

cleanup() {
  kill "$PID" 2>/dev/null || true
  wait "$PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

ok=0
i=0
while [ "$i" -lt 60 ]; do
  i=$((i + 1))
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "API process exited before /v1/health returned 200"
    cat "$LOG"
    exit 1
  fi
  if grep -q "Cannot find module" "$LOG"; then
    echo "API failed to load a module"
    cat "$LOG"
    exit 1
  fi
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/v1/health" || true)"
  if [ "$code" = "200" ]; then
    ok=1
    break
  fi
  sleep 1
done

if [ "$ok" != "1" ]; then
  echo "API /v1/health did not return 200"
  cat "$LOG"
  exit 1
fi

if grep -q "Cannot find module" "$LOG"; then
  echo "API log contains a missing module"
  cat "$LOG"
  exit 1
fi

if ! grep -q "Nest application successfully started" "$LOG"; then
  echo "API health returned 200 without the Nest startup line"
  cat "$LOG"
  exit 1
fi

probe_body="$(mktemp)"
probe_headers="$(mktemp)"
probe="$(curl -s -D "$probe_headers" -o "$probe_body" -w '%{http_code}' "http://127.0.0.1:${PORT}/api/health" || true)"
if [ "$probe" != "200" ]; then
  echo "API /api/health did not return 200"
  cat "$probe_body" "$LOG"
  exit 1
fi
if ! grep -q '"status":"ok"' "$probe_body"; then
  echo "API /api/health body was not {\"status\":\"ok\"}"
  cat "$probe_body"
  exit 1
fi
if ! grep -qi 'cache-control: no-store' "$probe_headers"; then
  echo "API /api/health did not set Cache-Control: no-store"
  cat "$probe_headers"
  exit 1
fi

echo "API boot smoke passed on port ${PORT}"
