#!/bin/sh
# Runs the built library in the engine's JavaScript runtime. WAYPOINTMU is a checkout of the engine
# (default: the sibling "waypointmu"); nothing is written into it: the test is added with -overlay.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$(cd "$here/../.." && pwd)
engine=$(cd "${WAYPOINTMU:-$pkg/../../waypointmu}" && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/layout-core.XXXXXX")
trap 'rm -f "$tmp/overlay.json"; rmdir "$tmp"' EXIT
printf '{"Replace":{"%s/lang/js/layoutcore_overlay_test.go":"%s/layoutcore_test.go.txt"}}\n' "$engine" "$here" > "$tmp/overlay.json"
cd "$engine"
LAYOUT_CORE_DIR="$pkg" GOFLAGS=-mod=readonly GOPROXY=off go test -count=1 -overlay="$tmp/overlay.json" -run 'TestLayoutCore' "$@" ./lang/js
