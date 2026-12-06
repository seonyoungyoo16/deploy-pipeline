#!/usr/bin/env bash
# Runs the build action's steps locally against a checkout (A5). Usage: simulate-build.sh <dir> [build-command] [test-command] [output-dir]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
detect="$here/.github/actions/build/detect.mjs"
cd "$1"
export INPUT_BUILD_COMMAND="${2:-}" INPUT_TEST_COMMAND="${3:-}" INPUT_OUTPUT_DIR="${4:-}"
plan="$(node "$detect" plan .)"; echo "$plan"
get() { printf '%s\n' "$plan" | sed -n "s/^$1=//p"; }
install="$(get install-command)"; test="$(get test-command)"; build="$(get build-command)"
[ -n "$install" ] && { echo "+ $install"; $install >/dev/null 2>&1 || { echo "install failed"; exit 1; }; }
[ -n "$build" ] && { echo "+ $build"; eval "$build" > ../build.log 2>&1 || { tail -20 ../build.log; exit 1; }; }
[ -n "$test" ] && { echo "+ $test"; eval "$test" > ../test.log 2>&1 || { tail -20 ../test.log; exit 1; }; tail -3 ../test.log; }
BUILD_RAN=$([ -n "$build" ] && echo true || echo false) node "$detect" output .
