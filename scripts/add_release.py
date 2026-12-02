#!/usr/bin/env python3
"""Add a release to LIB/owner.json: add_release.py LIB VERSION PACK_JSON COMMIT"""
import json, os, sys

lib, ver, packjson, commit = sys.argv[1:5]
p = os.path.join(lib, "owner.json")
om = json.load(open(p)) if os.path.exists(p) else {"id": lib, "releases": []}
info = json.load(open(packjson))
if any(r["version"] == ver for r in om["releases"]):
    sys.exit(f"{lib} {ver} is already released; releases are never edited")
om["releases"].append({
    "version": ver,
    "url": f"https://github.com/itsnotyoutoday/waypointmu-libs/releases/download/{lib}-v{ver}/{lib}-{ver}.wpk",
    "sha256": info["sha256"],
    "size": info["size"],
    "licence": open(os.path.join(lib, "LICENCE")).read().strip(),
    "source": {"repo": "https://github.com/itsnotyoutoday/waypointmu-libs", "commit": commit},
})
with open(p, "w") as f:
    json.dump(om, f, indent=2)
    f.write("\n")
print(f"added {lib} {ver} to {p}")
