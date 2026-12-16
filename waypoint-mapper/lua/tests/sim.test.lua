-- SPDX-License-Identifier: GPL-3.0-or-later
-- Port of tests/sim.test.js: the demo tours through the tracker, the Mudlet round trip and the big import.
-- Difference: the JavaScript replays the GMCP messages through layout-core's normaliser. The Lua port has no
-- layout-core, so it replays the room snapshots that normaliser produced for the same two tours
-- (tests/fixtures/*.rooms.json, written from the JavaScript by the command in lua/README.md).
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local J = require("jsobj")
local JSON = require("json")
local MD = require("mapdata")
local PL = require("place")
local PA = require("path")
local MU = require("mudlet")

local function read_fixture(name)
  local f = assert(io.open(dir .. "/fixtures/" .. name .. ".rooms.json", "rb"))
  local text = f:read("*a")
  f:close()
  return text
end

local function replay(name)
  local m = MD.MapData.new()
  local t = PL.createTracker(function() return m end)
  for _, room in ipairs(JSON.decode(read_fixture(name))) do t.room(room) end
  return m
end

local function oneRoomPerCell(m)
  local cells, n = {}, 0
  for _, r in ipairs(J.ovalues(m.rooms)) do
    local k = r.area .. "|" .. J.str(r.x) .. "," .. J.str(r.y) .. "," .. J.str(r.z)
    if not cells[k] then cells[k] = true; n = n + 1 end
  end
  return n == m:size()
end

H.test("with coordinates: 30 rooms, 3 areas, floors -2 to 2, as the game placed them", function()
  local m = replay("evennia-tour")
  H.equal(m:size(), 30)
  H.equal(J.osize(m.areas), 3)
  local lo, hi = nil, nil
  local all_game = true
  local locked = nil
  for _, r in ipairs(J.ovalues(m.rooms)) do
    if lo == nil or r.z < lo then lo = r.z end
    if hi == nil or r.z > hi then hi = r.z end
    if r.pos ~= "game" then all_game = false end
    if r.name == "Tavern Cellar" then locked = r end
  end
  H.deep({ lo, hi }, { -2, 2 })
  H.ok(all_game, "every room is placed by the game")
  H.ok(locked ~= nil, "the Tavern Cellar is on the map")
  H.equal(PA.route(m, "1", locked.id), nil, "the locked trapdoor closes the only way down")
  H.ok(oneRoomPerCell(m))
end)

H.test("without coordinates: the same rooms, placed by their numbered exits", function()
  local m = replay("evennia-tour-no-coordinates")
  H.equal(m:size(), 30)
  H.ok(oneRoomPerCell(m))
  local all_walked = true
  for _, r in ipairs(J.ovalues(m.rooms)) do
    if r.pos ~= "walked" then all_walked = false end
  end
  H.ok(all_walked, "every room is placed by walking")
end)

H.test("Mudlet JSON: export and import again keeps rooms, exits, doors, weights and notes", function()
  local m = replay("evennia-tour")
  m:update("1", J.of("note", "start", "weight", 3, "symbol", "*", "color", "#aa3300"))
  local doc = MU.exportMudlet(m)
  H.equal(doc.roomCount, 30)
  local back = MD.MapData.new()
  H.equal(MU.importMudlet(back, doc).rooms, 30)
  for _, r in ipairs(J.ovalues(m.rooms)) do
    local b = back:get(r.id)
    H.deep({ b.name, b.area, b.x, b.y, b.z }, { r.name, r.area, r.x, r.y, r.z })
    H.deep(J.keys(b.exits), J.keys(r.exits))
    for _, k in ipairs(J.keys(r.exits)) do
      H.equal(b.exits[k].door, r.exits[k].door)
    end
  end
  local one = back:get("1")
  H.deep({ one.note, one.weight, one.symbol, one.color }, { "start", 3, "*", "#aa3300" })
  back:undo()
  H.equal(back:size(), 0)
end)

H.test("a 200,000-room Mudlet JSON map imports", function()
  local rooms = J.array({})
  for i = 1, 200000 do
    local exits = J.array({})
    if i < 200000 then exits[1] = J.of("exitId", i + 1, "name", "east") end
    rooms[i] = J.of("id", i, "name", "Room " .. i,
      "coordinates", J.array({ i % 450, math.floor(i / 450), 0 }), "exits", exits)
  end
  local m = MD.MapData.new()
  local t0 = os.clock()
  local r = MU.importMudlet(m, J.of("areas", J.array({ J.of("id", 1, "name", "Huge", "rooms", rooms) })))
  local ms = (os.clock() - t0) * 1000
  H.equal(r.rooms, 200000)
  H.equal(#PA.route(m, "1", "500"), 499)
  H.log(string.format("200000-room import: %.0f ms", ms))
end)

H.run()
