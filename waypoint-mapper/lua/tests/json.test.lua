-- SPDX-License-Identifier: GPL-3.0-or-later
-- Tests for jsobj.lua and json.lua. Not a port of a JavaScript test file: the JavaScript side relies on
-- its engine for key order, number formatting and JSON, so these pin the Lua side to the same results.
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local J = require("jsobj")
local JSON = require("json")

H.test("numbers print as JavaScript prints them", function()
  local cases = {
    { 1, "1" }, { 0, "0" }, { -0.0, "0" }, { 1.5, "1.5" }, { 0.1, "0.1" }, { -2, "-2" },
    { 1e21, "1e+21" }, { 1e20, "100000000000000000000" }, { 1e-7, "1e-7" }, { 0.000001, "0.000001" },
    { 0.1 + 0.2, "0.30000000000000004" }, { 5e-324, "5e-324" }, { 123456789, "123456789" },
    { 1.5e300, "1.5e+300" }, { 0.00001, "0.00001" },
  }
  for _, c in ipairs(cases) do H.equal(J.str(c[1]), c[2], "number " .. c[2]) end
end)

H.test("strings escape as JSON.stringify does", function()
  H.equal(JSON.encode("a\"b\\c\n\t\1\127"), '"a\\"b\\\\c\\n\\t\\u0001\127"')
  H.equal(JSON.encode("caf\195\169"), '"caf\195\169"', "UTF-8 passes through")
end)

H.test("objects keep insertion order, integer-like keys first, null as null", function()
  local o = J.object({})
  J.set(o, "name", "x")
  J.set(o, "b", nil)
  J.set(o, "2", 1)
  J.set(o, "10", 2)
  J.set(o, "1", 3)
  J.set(o, "a", true)
  H.equal(JSON.encode(o), '{"1":3,"2":1,"10":2,"name":"x","b":null,"a":true}')
  J.set(o, "name", "y")
  H.equal(JSON.encode(o), '{"1":3,"2":1,"10":2,"name":"y","b":null,"a":true}', "reassign keeps position")
  J.delete(o, "name")
  H.equal(JSON.encode(o), '{"1":3,"2":1,"10":2,"b":null,"a":true}', "delete")
end)

H.test("arrays and empty objects", function()
  H.equal(JSON.encode(J.array({})), "[]")
  H.equal(JSON.encode(J.object({})), "{}")
  H.equal(JSON.encode({ 1, 2 }), "[1,2]", "untagged sequence")
end)

H.test("decode keeps key order, arrays and escapes", function()
  local v = JSON.decode('{"b":[1,2.5,-3e2],"a":{"x":"\\u00e9\\ud83d\\ude00\\n"},"c":null,"d":false}')
  H.equal(JSON.encode(v), '{"b":[1,2.5,-300],"a":{"x":"\195\169\240\159\152\128\\n"},"c":null,"d":false}')
end)

H.test("decode refuses broken text", function()
  H.throws(function() JSON.decode('{"a":') end)
  H.throws(function() JSON.decode('[1 2]') end)
  H.throws(function() JSON.decode('{} x') end)
end)

H.test("clone keeps order and tags", function()
  local o = J.object({})
  J.set(o, "z", 1)
  J.set(o, "a", J.array({}))
  H.equal(JSON.encode(J.clone(o)), '{"z":1,"a":[]}')
end)

H.test("stable sort keeps equal items in order", function()
  local list = { { 1, "a" }, { 0, "b" }, { 1, "c" }, { 0, "d" } }
  J.sort(list, function(p, q) return p[1] - q[1] end)
  local names = {}
  for i, p in ipairs(list) do names[i] = p[2] end
  H.deep(names, { "b", "d", "a", "c" })
end)

H.run()
