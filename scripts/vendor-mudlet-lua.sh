#!/bin/sh
# Copy Mudlet's Lua library, unmodified, from an official Mudlet release tag into mudlet-lua/files.
# usage: scripts/vendor-mudlet-lua.sh Mudlet-4.22.0
set -eu
tag=${1:?usage: $0 Mudlet-X.Y.Z}
case $tag in Mudlet-[0-9]*) ;; *) echo "not a Mudlet release tag: $tag" >&2; exit 2 ;; esac
here=$(cd "$(dirname "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git clone -q --depth 1 --branch "$tag" https://github.com/Mudlet/Mudlet.git "$tmp/Mudlet"
dst=$here/mudlet-lua/files
rm -rf "$dst/lua"
cp -R "$tmp/Mudlet/src/mudlet-lua/lua" "$dst/lua"
cp "$tmp/Mudlet/COPYING" "$dst/COPYING"
cp "$tmp/Mudlet/src/mudlet-lua/CONTRIBS" "$dst/CONTRIBS"
cp "$tmp/Mudlet/src/mudlet-lua/README.md" "$dst/README.md"
mkdir -p "$dst/translations/lua"
cp "$tmp/Mudlet/translations/lua/mudlet-lua.json" "$dst/translations/lua/mudlet-lua.json"
diff -r "$tmp/Mudlet/src/mudlet-lua/lua" "$dst/lua"
echo "$tag $(git -C "$tmp/Mudlet" rev-parse HEAD)"
echo "Now update the tag and commit in mudlet-lua/README.md and mudlet-lua/files/NOTICE.md."
