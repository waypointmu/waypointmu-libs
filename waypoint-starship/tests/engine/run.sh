#!/bin/sh
# Runs the package in the engine's JavaScript runtime and plays its three feeds into it. WAYPOINTMU is a
# checkout of the engine (default: the sibling "waypointmu"); nothing is written into it (-overlay).
# STARSHIP_DUMP=<dir> also writes the mapview's props after chosen messages (see dump in the test).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$(cd "$here/../.." && pwd)
engine=$(cd "${WAYPOINTMU:-$pkg/../../waypointmu}" && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/waypoint-starship.XXXXXX")
trap 'rm -f "$tmp/overlay.json"; rmdir "$tmp"' EXIT
printf '{"Replace":{"%s/lang/js/waypointstarship_overlay_test.go":"%s/starship_test.go.txt"}}\n' "$engine" "$here" > "$tmp/overlay.json"
cd "$engine"
STARSHIP_DIR="$pkg" GOFLAGS=-mod=readonly GOPROXY=off go test -count=1 -overlay="$tmp/overlay.json" -run 'TestStarship' "$@" ./lang/js
