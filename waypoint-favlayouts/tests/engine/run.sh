#!/bin/sh
# Runs the package through the real desktop engine. The test file is laid over a waypointmu-client
# checkout with `go test -overlay`, so nothing is written there.
#   tests/engine/run.sh [path to waypointmu-client]   (default: beside this repository)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$(cd "$here/../.." && pwd)
client=${1:-$(cd "$pkg/../../waypointmu-client" && pwd)}
tmp=$(mktemp -d "${TMPDIR:-/tmp}/favlayouts.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
# link a copy of only what the package is (no tests)
mkdir "$tmp/pkg"
cp "$pkg/mudpackage.json" "$pkg/main.js" "$pkg/layouts.html" "$tmp/pkg/"
printf '{"Replace":{"%s":"%s"}}\n' "$client/internal/engine/zz_favlayouts_test.go" "$here/favlayouts_test.go" > "$tmp/overlay.json"
cd "$client"
FAVLAYOUTS_DIR="$tmp/pkg" go test -overlay "$tmp/overlay.json" ./internal/engine -run '^TestFavLayoutsThroughTheEngine$' -count=1 -v
