#!/bin/sh
# Runs the package through the real desktop engine (waypointmu/app/engine). The test file is laid over a
# waypointmu checkout with `go test -overlay`, so nothing is written there.
#   tests/engine/run.sh [path to waypointmu]   (default: beside this repository)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$(cd "$here/../.." && pwd)
engine=${1:-$(cd "$pkg/../../waypointmu" && pwd)}
tmp=$(mktemp -d "${TMPDIR:-/tmp}/favlayouts.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
# link a copy of only what the package is (no tests)
mkdir "$tmp/pkg"
cp "$pkg/mudpackage.json" "$pkg/main.js" "$pkg/layouts.html" "$tmp/pkg/"
printf '{"Replace":{"%s":"%s"}}\n' "$engine/app/engine/zz_favlayouts_test.go" "$here/favlayouts_test.go" > "$tmp/overlay.json"
cd "$engine"
FAVLAYOUTS_DIR="$tmp/pkg" go test -overlay "$tmp/overlay.json" ./app/engine -run '^TestFavLayoutsThroughTheEngine$' -count=1 -v
