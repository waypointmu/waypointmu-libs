#!/usr/bin/env python3
"""Writes sim/*.gmcp.json walk timelines from the Evennia demo world's room data.

Usage: python3 -I tools/make-sim.py <path to gmcp-demo/world/data.py>
"""
import json, os, sys

d = {}
exec(open(sys.argv[1]).read(), d)
rooms, areas = d["ROOMS"], d["AREAS"]
num = {rid: i + 1 for i, rid in enumerate(rooms)}
exits = {rid: {} for rid in rooms}
doors = {rid: {} for rid in rooms}
opp = {k: v[2] for k, v in d["DIRS"].items()}
for a, dr, b, kw in d["LINKS"]:
    back = kw.get("rev") or opp.get(dr, dr)
    exits[a][dr] = b
    exits[b][back] = a
    if kw.get("door"):
        door = {"name": kw["door"], "locked": bool(kw.get("locked"))}
        doors[a][dr] = door
        doors[b][back] = door

def info(rid, coords):
    name, area, x, y, z, terrain, env, _ = rooms[rid]
    out = {"num": num[rid], "name": name, "area": area, "environment": env, "terrain": terrain,
           "exits": {k: num[v] for k, v in exits[rid].items()}}
    if coords:
        out["coords"] = "%d,%d,%d,%d" % (areas[area], x, y, z)
        out["coord"] = {"id": areas[area], "x": x, "y": y, "z": z}
    if doors[rid]:
        out["doors"] = doors[rid]
    return out

walk, seen = [d["START"]], set()
def dfs(rid):
    seen.add(rid)
    for dr in sorted(exits[rid]):
        to = exits[rid][dr]
        if to not in seen:
            walk.append(to)
            dfs(to)
            walk.append(rid)
dfs(d["START"])

def write(file, title, coords, step=700):
    msgs = [{"at": 0, "gmcp": "Char.Status", "data": {"name": "Demo"}},
            {"at": 0, "gmcp": "Char.Group.List", "data": {"leader": "Demo", "count": 3, "members": [
                {"name": n, "hp": 100, "maxhp": 100, "here": True} for n in ["Demo", "Brenna", "Tomas"]]}}]
    for i, rid in enumerate(walk):
        msgs.append({"at": i * step, "gmcp": "Room.Info", "data": info(rid, coords)})
        if rooms[rid][0] == "Market Row":
            msgs.append({"at": i * step + 50, "gmcp": "Room.Players", "data": [{"name": "Demo2", "fullname": "Demo2"}]})
        elif i and rooms[walk[i - 1]][0] == "Market Row":
            msgs.append({"at": i * step + 50, "gmcp": "Room.Players", "data": []})
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "sim", file)
    with open(path, "w") as f:
        f.write('{\n  "title": %s,\n  "messages": [\n    ' % json.dumps(title))
        f.write(",\n    ".join(json.dumps(m) for m in msgs))
        f.write("\n  ]\n}\n")
    print(file, len(msgs), "messages,", len(set(walk)), "rooms,", len(walk) - 1, "moves")

write("evennia-tour.gmcp.json", "Evennia demo tour: 30 rooms, 3 areas, floors -2 to 2", True)
write("evennia-tour-no-coordinates.gmcp.json", "The same tour from a game that sends room numbers but no coordinates", False)
