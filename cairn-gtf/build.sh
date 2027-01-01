#!/bin/sh
# Builds the cairn-gtf release into dist/: the whole standard library a WaypointMU client loads.
#   sh build.sh VERSION
# The file ENGINE names the gtfparser2 release whose gtflib folder (the source of the standard library) goes in,
# and whose gtfx compiles the bundle. dist/ holds cairn-gtf.gtfx (compiled; an engine of another
# instruction set cannot run it) and every .tf source beside it, which is what such an engine loads.
set -eu
[ $# -eq 1 ] || { echo "usage: $0 VERSION" >&2; exit 2; }
version=$1
cd "$(dirname "$0")"
engine=$(cat ENGINE)
mod=github.com/waypointmu/gtfparser2/v2
GOWORK=off GOFLAGS=-mod=mod go mod download "$mod@$engine"
std=$(GOWORK=off go list -m -f '{{.Dir}}' "$mod@$engine")
rm -rf dist
mkdir -p dist
for f in "$std"/gtflib/*.tf files/*.tf; do
	name=${f##*/}
	[ ! -e "dist/$name" ] || { echo "$0: $name is both gtflib's and cairn-gtf's" >&2; exit 1; }
	cp "$f" "dist/$name"
	chmod u+w "dist/$name"
done
GOWORK=off go run "$mod/cmd/gtfx@$engine" compile -name cairn-gtf -version "$version" -entry cairn-gtf.tf -o dist/cairn-gtf.gtfx dist
rm dist/cairn-gtf.gtfx.map
cp LICENCE dist/LICENCE
cp "$std/LICENSE" dist/LICENSE.gtflib
