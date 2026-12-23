-- SPDX-License-Identifier: GPL-3.0-or-later
-- Port of tests/path.test.js: the route cases, the speedwalk and terrain cases. Excluded: the walker cases
-- (walker.js is not ported) and the scene assertions (scene.js is not ported).
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local SW = require("speedwalk")
local T = require("terrain")
local MD = require("mapdata")
local P = require("path")
local J = require("jsobj")

local function town()
  local m = MD.MapData.new()
  for _, c in ipairs({ { "a", 0, 0 }, { "b", 1, 0 }, { "c", 2, 0 }, { "d", 1, 1 } }) do
    m:add({ id = c[1], area = "T", x = c[2], y = c[3], z = 0 })
  end
  m:setExit("a", "e", { to = "b" }); m:setExit("b", "w", { to = "a" })
  m:setExit("b", "e", { to = "c" }); m:setExit("c", "w", { to = "b" })
  m:setExit("a", "ne", { to = "d" }); m:setExit("d", "se", { to = "c" })
  return m
end

local function cmds(steps)
  if not steps then return nil end
  local out = {}
  for i, s in ipairs(steps) do out[i] = s.command end
  return out
end

H.test("shortest route, weights and locks", function()
  local m = town()
  H.deep(cmds(P.route(m, "a", "c")), { "e", "e" })
  m:update("b", { weight = 10 })
  H.deep(cmds(P.route(m, "a", "c")), { "ne", "se" })
  m:update("b", { weight = 1 })
  m:setExit("b", "e", { door = 3 })
  H.deep(cmds(P.route(m, "a", "c")), { "ne", "se" })
  m:update("d", { locked = true })
  H.equal(P.route(m, "a", "c"), nil)
  m:setExit("a", "enter portal", { to = "c", special = true })
  H.deep(cmds(P.route(m, "a", "c")), { "enter portal" })
end)

H.test("50k rooms: build, index and route corner to corner", function()
  local n = 224
  local m = MD.MapData.new()
  local t0 = os.clock()
  for y = 0, n - 1 do
    for x = 0, n - 1 do
      local exits = J.object({})
      local function e(k, dx, dy)
        J.set(exits, k, J.of("to", tostring((y + dy) * n + x + dx), "door", 0, "weight", nil, "locked", false))
      end
      if x > 0 then e("w", -1, 0) end
      if x < n - 1 then e("e", 1, 0) end
      if y > 0 then e("s", 0, -1) end
      if y < n - 1 then e("n", 0, 1) end
      m:add({ id = tostring(y * n + x), name = "Room " .. x .. "," .. y, area = "Big", x = x, y = y, z = 0,
        exits = exits, visited = true })
    end
  end
  local build = os.clock() - t0
  t0 = os.clock()
  local steps = P.route(m, "0", tostring(n * n - 1))
  local path = os.clock() - t0
  H.equal(m:size(), 50176)
  H.equal(#steps, 2 * (n - 1))
  H.log(string.format("50176 rooms: build %.0f ms, route of %d steps %.0f ms", build * 1000, #steps, path * 1000))
end)

H.test("speedwalk parser", function()
  local function steps(text) return SW.parseSpeedwalk(text).steps end
  H.deep(steps("3n2e s"), { "n", "n", "n", "e", "e", "s" })
  H.deep(steps("2ne (open gate) u"), { "ne", "ne", "open gate", "u" })
  H.ok(SW.parseSpeedwalk("3n2x").error)
  H.ok(SW.parseSpeedwalk("(open").error)
  H.ok(SW.parseSpeedwalk("5000n").error)
end)

H.test("terrain head noun", function()
  H.equal(T.materialFor("Deep Forest"), "forest")
  H.equal(T.materialFor("Seaside Cliffs"), "rock")
  H.equal(T.materialFor("City Sewers"), "sewer")
  H.equal(T.materialFor("SECT_WATER_SWIM"), "water")
  H.equal(T.materialFor("42"), "floor")
end)

H.run()
