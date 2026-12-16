-- SPDX-License-Identifier: GPL-3.0-or-later
-- Port of tests/place.test.js. Lua has no object literals with null, so an exit's target is given as a
-- value (nil for null) and exits are built with X(...) in their JavaScript order.
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local J = require("jsobj")
local MD = require("mapdata")
local PL = require("place")
local RL = require("relayout")

-- an exit as the game sends it: target and flags, with a table for extra fields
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
  local n = select("#", ...)
  local a = { ... }
  for i = 1, n, 2 do J.set(t, a[i], E(a[i + 1])) end
  return t
end

local function seen(name, exits, more)
  local s = { id = nil, name = name, area = "Town", x = nil, y = nil, z = nil, terrain = "", environment = "",
    exits = exits }
  for k, v in pairs(more or {}) do s[k] = v end
  return s
end

local function rig()
  local m = MD.MapData.new()
  return m, PL.createTracker(function() return m end)
end

local function xyz(m, id)
  local r = m:get(id)
  return { r.x, r.y, r.z }
end

H.test("game coordinates are used as sent", function()
  local m, t = rig()
  t.room(seen("A", X("e", "2"), { id = "1", x = 4, y = 7, z = -1 }))
  H.deep(xyz(m, 1), { 4, 7, -1 })
  H.equal(m:get(1).pos, "game")
end)

H.test("numbered exits without coordinates place by the exit that leads there", function()
  local m, t = rig()
  t.room(seen("A", X("e", "2", "u", "3"), { id = "1" }))
  t.room(seen("B", X("w", "1"), { id = "2" }))
  H.deep(xyz(m, 2), { 1, 0, 0 })
  t.room(seen("A", X("e", "2", "u", "3"), { id = "1" }))
  t.room(seen("Loft", X("d", "1"), { id = "3" }))
  H.deep(xyz(m, 3), { 0, 0, 1 })
end)

H.test("exits-only rooms are placed by the typed direction and re-found on the way back", function()
  local m, t = rig()
  local a = t.room(seen("Square", X("n", nil, "e", nil)))
  t.sent("north")
  local b = t.room(seen("North Road", X("s", nil, "e", nil)))
  t.sent("e")
  local c = t.room(seen("Orchard", X("w", nil)))
  H.deep(xyz(m, b.id), { 0, 1, 0 })
  H.deep(xyz(m, c.id), { 1, 1, 0 })
  t.sent("w")
  H.equal(t.room(seen("North Road", X("s", nil, "e", nil))).id, b.id)
  t.sent("s")
  H.equal(t.room(seen("Square", X("n", nil, "e", nil))).id, a.id)
  H.equal(m:size(), 3)
  H.equal(m:get(a.id).exits.n.to, b.id)
end)

H.test("a command that is not a direction becomes a special exit", function()
  local m, t = rig()
  t.room(seen("Cave", X("crack", "9"), { id = "8" }))
  t.sent("crack")
  t.room(seen("Grotto", X(), { id = "9" }))
  H.equal(m:get(8).exits.crack.special, true)
  H.ok(m:get(9).x ~= nil)
end)

H.test("collision: the blocking room is pushed along the walked direction", function()
  local m = MD.MapData.new()
  m:add({ id = "a", area = "T", x = 0, y = 0, z = 0, pos = "walked" })
  m:add({ id = "b", area = "T", x = 1, y = 0, z = 0, pos = "walked" })
  H.deep(PL.findCell(m, "T", m:get("a"), "e"), { x = 1, y = 0, z = 0 })
  H.equal(m:get("b").x, 2)
end)

H.test("collision: a pinned blocker stays and the link is lengthened", function()
  local m = MD.MapData.new()
  m:add({ id = "a", area = "T", x = 0, y = 0, z = 0, pos = "walked" })
  m:add({ id = "b", area = "T", x = 1, y = 0, z = 0, pos = "user" })
  H.deep(PL.findCell(m, "T", m:get("a"), "e"), { x = 2, y = 0, z = 0 })
  H.equal(m:get("b").x, 1)
end)

H.test("collision: a full row falls back to the nearest free cell", function()
  local m = MD.MapData.new()
  m:add({ id = "a", area = "T", x = 0, y = 0, z = 0, pos = "walked" })
  for i = 1, 7 do m:add({ id = "b" .. i, area = "T", x = i, y = 0, z = 0, pos = "user" }) end
  local c = PL.findCell(m, "T", m:get("a"), "e")
  H.equal(m:at("T", c.x, c.y, 0), nil)
end)

H.test("automapping is not an undo step", function()
  local m, t = rig()
  t.room(seen("A", X(), { id = "1" }))
  m:edit("note", function() m:update("1", { note = "x" }) end)
  t.room(seen("B", X(), { id = "2" }))
  H.equal(m:undo(), "note")
  H.equal(m:size(), 2)
end)

H.test("relayout re-derives walked rooms from their exits, and undo puts them back", function()
  local m = MD.MapData.new()
  m:add({ id = "a", area = "T", x = 0, y = 0, z = 0, pos = "walked" })
  m:add({ id = "b", area = "T", x = 9, y = 9, z = 0, pos = "walked" })
  m:add({ id = "c", area = "T", x = -4, y = 3, z = 0, pos = "walked" })
  m:setExit("a", "e", { to = "b" }); m:setExit("b", "w", { to = "a" })
  m:setExit("b", "u", { to = "c" })
  H.equal(m:edit("relayout", function() return RL.relayout(m, "a") end), 2)
  H.deep(xyz(m, "b"), { 1, 0, 0 })
  H.deep(xyz(m, "c"), { 1, 0, 1 })
  m:undo()
  H.deep(xyz(m, "b"), { 9, 9, 0 })
end)

H.test("a random exits-only walk never puts two rooms on one cell", function()
  local m, t = rig()
  local seed = 7
  local function rnd(n)
    seed = (seed * 48271) % 2147483647
    return seed % n
  end
  local dirs = { "n", "e", "s", "w" }
  t.room(seen("r0", X(), { id = "0" }))
  for i = 1, 599 do
    t.sent(dirs[rnd(4) + 1])
    t.room(seen("r" .. i, X(), { id = tostring(i) }))
    if rnd(3) == 0 then t.setHere(tostring(rnd(i))) end
  end
  local cells, n = {}, 0
  for _, r in ipairs(J.ovalues(m.rooms)) do
    local k = r.x .. "," .. r.y .. "," .. r.z
    if not cells[k] then cells[k] = true; n = n + 1 end
  end
  H.equal(n, m:size())
end)

H.run()
