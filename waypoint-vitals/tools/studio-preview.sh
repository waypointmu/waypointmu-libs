#!/bin/sh
# Makes a copy of this package that Studio's Run panel and simulator can run today: Studio gives a
# running folder only the library cairn, so the copy carries layout-core as a file of its own.
# The copy is for previewing only and is not committed. usage: tools/studio-preview.sh [output-folder]
set -eu
pkg=$(cd "$(dirname "$0")/.." && pwd)
name=$(basename "$pkg")
out=${1:-$pkg/../dist/studio/$name}
mkdir -p "$out/scripts/js"
cp "$pkg"/scripts/js/*.js "$out/scripts/js/"
cp "${LAYOUT_CORE:-$pkg/../layout-core}/files/lib/layout-core.js" "$out/scripts/js/layout-core.js"
for d in art sim widgets; do
  if [ -d "$pkg/$d" ]; then mkdir -p "$out/$d"; cp "$pkg/$d"/* "$out/$d/"; fi
done
python3 -I - "$pkg/mudpackage.json" "$out" <<'PY'
import json, pathlib, sys
m = json.load(open(sys.argv[1]))
out = pathlib.Path(sys.argv[2])
m["requires"] = []
for e in m["entries"]:
    e["libraries"] = [l for l in e.get("libraries", []) if l["id"] != "layout-core"]
(out / "mudpackage.json").write_text(json.dumps(m, indent=2) + "\n")
main = out / "scripts/js/main.js"
main.write_text(main.read_text().replace('from "layout-core"', 'from "./layout-core.js"'))
PY
echo "Open in Studio: $(cd "$out" && pwd)"
