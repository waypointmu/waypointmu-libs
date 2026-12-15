#!/bin/sh
# Runs the package in the engine's JavaScript runtime. WAYPOINTMU is a checkout of the engine
# (default: the sibling "waypointmu"); nothing is written into it: the test is added with -overlay.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$(cd "$here/../.." && pwd)
engine=$(cd "${WAYPOINTMU:-$pkg/../../waypointmu}" && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/waypoint-mapper.XXXXXX")
trap 'rm -f "$tmp/overlay.json"; rmdir "$tmp"' EXIT
printf '{"Replace":{"%s/lang/js/waypointmapper_overlay_test.go":"%s/mapper_test.go.txt"}}\n' "$engine" "$here" > "$tmp/overlay.json"
cd "$engine"
MAPPER_DIR="$pkg" GOFLAGS=-mod=readonly GOPROXY=off go test -count=1 -overlay="$tmp/overlay.json" -run 'TestMapper' "$@" ./lang/js
