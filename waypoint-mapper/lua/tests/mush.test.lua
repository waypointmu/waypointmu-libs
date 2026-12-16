-- SPDX-License-Identifier: GPL-3.0-or-later
-- Port of tests/mush.test.js: directions, lengths, the tracker's ship and exit rules, relayout and the map file.
-- Excluded: the scene assertions (scene.js is not ported) and the GMCP and MSDP cases (layout-core is not ported).
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local D = require("dirs")
local J = require("jsobj")
local MD = require("mapdata")
local PL = require("place")
local RL = require("relayout")
local PA = require("path")

-- an exit as the game sends it; a table gives extra fields (length, dir, to)
local function E(v)
  local o = J.of("to", nil, "door", false, "locked", false, "closed", false)
  if type(v) == "table" then
    for _, e in ipairs(J.entries(v)) do J.set(o, e[1], e[2]) end
  else
    J.set(o, "to", v)
  end
  return o
end

-- an exits object from alternating key, target pairs, in that order
local function X(...)
  local t = J.object({})
  local a = { ... }
  for i = 1, select("#", ...), 2 do J.set(t, a[i], E(a[i + 1])) end
  return t
end

local function seen(id, exits, name)
  return { id = id, name = name or ("Room " .. tostring(id)), area = "Ship", x = nil, y = nil, z = nil,
    terrain = "", environment = "", exits = exits }
end

local function rig()
  local m = MD.MapData.new()
  return m, PL.createTracker(function() return m end)
end

local function xy(m, id)
  local r = m:get(id)
  return { r.x, r.y }
end

-- walk(t, {id, exits}, ...): each room the game reports, in order
local function walk(t, ...)
  for _, r in ipairs({ ... }) do t.room(seen(r[1], r[2])) end
end

local function cmds(steps)
  local out = {}
  for i, s in ipairs(steps) do out[i] = s.command end
  return out
end

H.test("ship directions read as compass directions, long and short", function()
  local want = {
    { "fore", "n" }, { "Forward", "n" }, { "f", "n" }, { "aft", "s" }, { "a", "s" }, { "port", "w" }, { "p", "w" },
    { "starboard", "e" }, { "sb", "e" }, { "fore-port", "nw" }, { "fp", "nw" }, { "fore starboard", "ne" },
    { "fsb", "ne" }, { "aft-port", "sw" }, { "ap", "sw" }, { "aft-starboard", "se" }, { "asb", "se" },
    { "north", "n" }, { "TF", nil }, { "in", nil },
  }
  for _, c in ipairs(want) do H.equal(D.compass(c[1]), c[2], c[1]) end
end)

H.test("a heading comes from dir first, then the name; a special exit has none", function()
  H.equal(D.headingOf("TF", {}), nil)
  H.equal(D.headingOf("TF", { dir = "port" }), "w")
  H.equal(D.headingOf("e", { dir = "aft" }), "s")
  H.equal(D.headingOf("aft", { special = true }), nil)
  H.equal(D.headingOf("aft", { special = true, dir = "aft" }), "s")
end)

H.test("lengths are bounded", function()
  H.equal(D.lengthOf({}), 1)
  H.equal(D.lengthOf({ length = -3 }), 1)
  H.equal(D.lengthOf({ length = "nonsense" }), 1)
  H.equal(D.lengthOf({ length = 6 }), 6)
  H.equal(D.lengthOf({ length = 1e9 }), D.MAX_LENGTH)
end)

H.test("an exit's length is the distance to the room", function()
  local m, t = rig()
  walk(t, { "1", X("e", { to = "2", length = 6 }) }, { "2", X("w", { to = "1", length = 6 }) })
  H.deep(xy(m, 2), { 6, 0 })
end)

H.test("a taken cell at the given length moves the room along the same line", function()
  local m, t = rig()
  walk(t, { "1", X() })
  m:add({ id = "x", area = "Ship", x = 3, y = 0, z = 0, pos = "user" })
  walk(t, { "1", X("e", { to = "2", length = 3 }) }, { "2", X() })
  H.deep(xy(m, 2), { 4, 0 })
end)

H.test("a ship direction places the room and is kept as the command to walk", function()
  local m, t = rig()
  walk(t, { "1", X("aft", "2") }, { "2", X("fore", nil, "starboard", "3") }, { "3", X("port", "2") })
  H.deep(xy(m, 2), { 0, -1 })
  H.deep(xy(m, 3), { 1, -1 })
  H.equal(m:get(2).exits.fore.to, "1", "the way back")
  H.deep(cmds(PA.route(m, "1", "3")), { "aft", "starboard" })
end)

H.test("without room numbers, a typed ship direction places the room", function()
  local m, t = rig()
  local a = t.room(seen(nil, X("aft", nil), "Bridge"))
  H.ok(t.knows("aft"))
  t.sent("aft")
  local b = t.room(seen(nil, X("fore", nil), "Ready room"))
  H.deep(xy(m, b.id), { 0, -1 })
  H.equal(m:get(b.id).exits.fore.to, a.id)
end)

H.test("a typed exit name matches without case", function()
  local m, t = rig()
  t.room(seen(nil, X("TF", nil), "Corridor"))
  H.ok(t.knows("tf"))
  H.ok(not t.knows("say hello"))
  t.sent("tf")
  local b = t.room(seen(nil, X("out", nil), "Ten Forward"))
  H.equal(m:get("r1").exits.TF.to, b.id)
end)

H.test("dir overrides where a named exit leads", function()
  local m, t = rig()
  walk(t, { "1", X("lounge", { to = "2", dir = "port" }) }, { "2", X() })
  H.deep(xy(m, 2), { -1, 0 })
  H.equal(m:get(1).exits.lounge.dir, "w")
  H.ok(not m:get(1).exits.lounge.special)
end)

H.test("an exit with no direction puts the room away from its neighbours, off the compass lines", function()
  local m, t = rig()
  walk(t, { "1", X("TF", "2") }, { "2", X("out", "1") })
  local p = xy(m, 2)
  local x, y = p[1], p[2]
  H.ok(math.max(math.abs(x), math.abs(y)) >= 2)
  H.ok(x ~= 0 and y ~= 0 and math.abs(x) ~= math.abs(y))
end)

H.test("the new room's own exit back gives the direction when the exit taken does not", function()
  local m, t = rig()
  walk(t, { "1", X("door", "2") }, { "2", X("port", { to = "1", length = 3 }) })
  H.deep(xy(m, 2), { 3, 0 })
end)

H.test("a saved map's special aft exit stays special when the game reports it again", function()
  local m, t = rig()
  local exits = J.object({})
  J.set(exits, "aft", J.of("to", "2", "door", 0, "weight", nil, "locked", false, "special", true))
  m:add({ id = "1", name = "Room 1", area = "Ship", x = 0, y = 0, z = 0, pos = "walked", exits = exits })
  m:add({ id = "2", name = "Room 2", area = "Ship", x = 1, y = -1, z = 0, pos = "walked" })
  walk(t, { "1", X("aft", "2") }, { "2", X() }, { "1", X("aft", "2") })
  H.equal(m:get(1).exits.aft.special, true)
  H.deep(xy(m, 2), { 1, -1 })
end)

H.test("plain exits without the new fields are stored as before", function()
  local m, t = rig()
  walk(t, { "1", X("e", "2") })
  H.deep(m:get(1).exits.e, J.of("to", "2", "door", 0, "weight", nil, "locked", false))
end)

H.test("length and dir survive the map file", function()
  local m, t = rig()
  walk(t, { "1", X("lounge", { to = "2", dir = "port", length = 4 }) })
  local back = MD.fromText(m:toText())
  H.equal(back:get(1).exits.lounge.length, 4)
  H.equal(back:get(1).exits.lounge.dir, "w")
end)

H.test("relayout follows ship directions and lengths", function()
  local m, t = rig()
  walk(t, { "1", X("starboard", { to = "2", length = 4 }, "TF", "3") }, { "2", X() })
  m:update("2", J.of("x", 9, "y", 9))
  RL.relayout(m, "1")
  H.deep(xy(m, 2), { 4, 0 })
end)

H.run()
