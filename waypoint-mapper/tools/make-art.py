#!/usr/bin/env python3
"""Writes art/map-symbols.mudart: the parts of the shared map kit, each centred in its own 48-unit box.

A mapview draws a symbol into a square around the room, and the kit's parts sit where they are on
the kit's sheet. The drawings and their colour slots are unchanged; only the placement differs.
Usage: python3 -I tools/make-art.py ../waypoint-art-kit/map-kit.mudart
"""
import json, os, sys

kit = json.load(open(sys.argv[1]))
layers = []
for l in kit["layers"]:
    if not l.get("id") or not l.get("svg") or "origin" not in l:
        continue
    ox, oy = l["origin"]
    layers.append({"id": l["id"], "box": [0, 0, 48, 48], "slots": l.get("slots", {}),
                   "svg": '<g transform="translate(%g %g)">%s</g>' % (24 - ox, 24 - oy, l["svg"])})
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "art", "map-symbols.mudart")
with open(out, "w") as f:
    json.dump({"format": 1, "viewBox": [0, 0, 48, 48], "layers": layers}, f, separators=(",", ":"))
    f.write("\n")
print(len(layers), "symbols")
