#!/usr/bin/env bash
# Checks a deployed URL until it answers with the expected status (and text).
# Usage: smoke.sh <base-url> [path] [status] [text]
# Env: SMOKE_ATTEMPTS (default 10), SMOKE_DELAY seconds (default 6).
set -euo pipefail

base="${1:?base url required}"
path="${2:-/}"
want_status="${3:-200}"
want_text="${4:-}"
attempts="${SMOKE_ATTEMPTS:-10}"
delay="${SMOKE_DELAY:-6}"

url="${base%/}/${path#/}"
body="$(mktemp)"
trap 'rm -f "$body"' EXIT

for ((i = 1; i <= attempts; i++)); do
  status="$(curl -sS -L -o "$body" -w '%{http_code}' --max-time 20 "$url" || echo 000)"
  if [[ "$status" == "$want_status" ]]; then
    if [[ -z "$want_text" ]] || grep -qF -- "$want_text" "$body"; then
      echo "smoke ok: $url -> $status${want_text:+ (found text)}"
      exit 0
    fi
    reason="status ok but text not found"
  else
    reason="status $status, expected $want_status"
  fi
  echo "attempt $i/$attempts: $url $reason"
  (( i < attempts )) && sleep "$delay"
done

echo "::error::smoke test failed for $url ($reason)"
exit 1
