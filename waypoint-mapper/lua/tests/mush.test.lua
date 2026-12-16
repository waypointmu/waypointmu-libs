-- SPDX-License-Identifier: GPL-3.0-or-later
-- Port of tests/mush.test.js: the parts that need only the data layer (directions, lengths).
-- Excluded: the scene assertions (scene.js is not ported) and the GMCP and MSDP cases (layout-core).
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local D = require("dirs")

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

H.run()
