-- SPDX-License-Identifier: GPL-3.0-or-later
-- Port of the speedwalk and terrain cases of tests/path.test.js. The route cases are added with path.lua.
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local SW = require("speedwalk")
local T = require("terrain")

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
