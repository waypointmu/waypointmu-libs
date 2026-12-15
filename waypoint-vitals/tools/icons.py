#!/usr/bin/env python3
"""Cuts the three vitals icons out of the shared art kit into art/, one small .mudart each.
A package cannot read files of a library it requires, so the icons it draws ship inside it.
usage: tools/icons.py [path/to/waypoint-art-kit]"""
import json, pathlib, sys
pkg = pathlib.Path(__file__).resolve().parent.parent
kit = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pkg.parent / "waypoint-art-kit"
doc = json.loads((kit / "widget-kit.mudart").read_text())
for name in ("hp", "mp", "mv"):
    layer = next(l for l in doc["layers"] if l["id"] == f"icon.{name}")
    x, y, w, h = layer["box"]
    side = max(w, h) + 4
    out = {"format": doc["format"], "viewBox": [round(x + (w - side) / 2, 3), round(y + (h - side) / 2, 3), round(side, 3), round(side, 3)], "layers": [layer]}
    (pkg / "art" / f"icon-{name}.mudart").write_text(json.dumps(out, separators=(",", ":")) + "\n")
