#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Differential test of src/ops against the Go reference, under waypointmu's QuickJS. Works in a
# temporary copy; changes nothing in any checkout. Servers listen on 127.0.0.1 only.
#   sh tests/harness/run.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
editor=$(cd "$here/../.." && pwd)
root=$(cd "$editor/../.." && pwd) # the folder holding waypointmu, squatClientDaemon, squatClient
tmp=$(mktemp -d "${TMPDIR:-/tmp}/objedit-diff.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/scd"
(cd "$root/squatClientDaemon" && tar -cf - --exclude .git .) | (cd "$tmp/scd" && tar -xf -)
mkdir "$tmp/scd/pkg/appref"
for f in edit.go edit2.go props.go; do cp "$root/squatClient/internal/app/$f" "$tmp/scd/pkg/appref/"; done
cp "$here/ref.go.txt" "$tmp/scd/pkg/appref/ref.go"
cp "$here/diff_test.go.txt" "$tmp/scd/pkg/engine/objedit_diff_test.go"
cd "$tmp/scd"
export GOWORK=off GOFLAGS=-mod=mod
go mod edit -go=1.27 \
  -require=github.com/waypointmu/waypointmu@v0.0.0 -replace=github.com/waypointmu/waypointmu="$root/waypointmu" \
  -require=github.com/evanw/esbuild@v0.28.2
go mod tidy >/dev/null
OBJEDIT="$editor" go test ./pkg/engine -run 'TestPortAgainstReference' -count=1 -v "$@"
