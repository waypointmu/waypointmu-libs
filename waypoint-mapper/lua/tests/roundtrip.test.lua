-- SPDX-License-Identifier: GPL-3.0-or-later
-- Round trip with the JavaScript: fixtures/js-saved-map.json is MapData.toText() from lib/mapdata.js for a
-- map that uses every field, a key that JavaScript lists first (integer-like), null, unicode, numbers in
-- exponent form and a control character. fixtures/js-saved-map-whole.json is JSON.stringify(toJSON()) of the
-- same map. The fixtures were written by a node script that built the map through the JavaScript MapData.
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local MD = require("mapdata")
local PS = require("persist")

local function read_fixture(name)
  local f = assert(io.open(dir .. "/fixtures/" .. name, "rb"))
  local text = f:read("*a")
  f:close()
  return text
end

H.test("a map saved by the JavaScript loads in Lua and saves back byte for byte", function()
  local saved = read_fixture("js-saved-map.json")
  local m = MD.fromText(saved)
  H.equal(m:size(), 4)
  H.equal(m.seq, 7)
  H.equal(m:toText(), saved)
end)

H.test("the whole JSON form loads to the same map and saves the same file", function()
  local saved = read_fixture("js-saved-map.json")
  local whole = read_fixture("js-saved-map-whole.json")
  H.equal(MD.fromText(whole):toText(), saved)
end)

H.test("the room and exit fields read back as the JavaScript stored them", function()
  local m = MD.fromText(read_fixture("js-saved-map.json"))
  local r = m:get("1")
  H.equal(r.name, 'Town "Square"\n\tline\1 caf\195\169 \240\159\152\128')
  H.equal(r.weight, 2.5)
  H.equal(r.exits["10"].special, true)
  H.equal(m:get("10").x, nil)
  H.equal(m:get("2").exits.w.dir, "w")
  H.equal(m:get("x9").exits.n.to, "1")
end)

H.test("the saved file is read from the first file that parses, else the previous save", function()
  local saved = read_fixture("js-saved-map.json")
  local files = { ["map.json"] = "{ broken", ["map.prev.json"] = saved }
  local function read(name)
    if files[name] == nil then error("no such file") end
    return files[name]
  end
  local warned = nil
  local m = PS.load(read, function(msg) warned = msg end)
  H.equal(m:size(), 4)
  H.matches(warned, "map.json")
  H.equal(PS.load(function() error("none") end):size(), 0)
end)

H.run()
