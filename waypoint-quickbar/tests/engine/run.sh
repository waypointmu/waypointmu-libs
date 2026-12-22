#!/bin/sh
# Loads this package in the real engine (headless host) and feeds it GMCP. WAYPOINTMU is a checkout of
# the engine and LAYOUT_CORE the layout-core folder; nothing is written into either (go test -overlay).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$(cd "$here/../.." && pwd)
engine=$(cd "${WAYPOINTMU:-$pkg/../../waypointmu}" && pwd)
core=$(cd "${LAYOUT_CORE:-$pkg/../layout-core}" && pwd)
name=$(basename "$pkg" | sed 's/^waypoint-//')
tmp=$(mktemp -d "${TMPDIR:-/tmp}/waypoint-$name.XXXXXX")
trap 'rm -f "$tmp/overlay.json"; rmdir "$tmp"' EXIT
printf '{"Replace":{"%s/headless/waypoint_%s_overlay_test.go":"%s/%s_test.go.txt"}}\n' "$engine" "$name" "$here" "$name" > "$tmp/overlay.json"
cd "$engine"
WP_PKG_DIR="$pkg" WP_LAYOUT_CORE="$core" WP_CONTRIB="${WP_CONTRIB:-$pkg/../waypoint-contrib}" WP_ROOM_DIR="${WP_ROOM_DIR:-$pkg/../waypoint-room}" GOFLAGS=-mod=readonly GOPROXY=off go test -count=1 -overlay="$tmp/overlay.json" -run 'TestWaypoint' "$@" ./headless
