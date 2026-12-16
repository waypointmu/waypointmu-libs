-- SPDX-License-Identifier: GPL-3.0-or-later
-- Test runner for the Lua port. Test files only; the library never requires this.
-- Shims for Lua 5.1 names that later Lua versions dropped live here and nowhere else.

local H = {}
local J = require("json")
local O = require("jsobj")

H.unpack = unpack or table.unpack
local tests = {}

function H.test(name, fn)
  tests[#tests + 1] = { name = name, fn = fn }
end

local function show(v)
  if type(v) == "string" then return string.format("%q", v) end
  if type(v) == "table" then
    local ok, s = pcall(J.encode, v)
    if ok then return s end
  end
  return tostring(v)
end
H.show = show

function H.fail(msg)
  error(msg, 0)
end

function H.equal(actual, expected, msg)
  if actual ~= expected then
    H.fail((msg and (msg .. ": ") or "") .. "expected " .. show(expected) .. ", got " .. show(actual))
  end
end

function H.ok(v, msg)
  if not v then H.fail((msg or "expected a true value") .. ", got " .. show(v)) end
end

local function same(a, b)
  if type(a) ~= type(b) then return false end
  if type(a) ~= "table" then return a == b end
  if O.isarray(a) or O.isarray(b) then
    if not (O.isarray(a) and O.isarray(b)) or #a ~= #b then return false end
    for i = 1, #a do if not same(a[i], b[i]) then return false end end
    return true
  end
  local ka, kb = O.keys(a), O.keys(b)
  if #ka ~= #kb then return false end
  local set = {}
  for _, k in ipairs(kb) do set[k] = true end
  for _, k in ipairs(ka) do
    if not set[k] then return false end
    if not same(a[k], b[k]) then return false end
  end
  return true
end

function H.deep(actual, expected, msg)
  if not same(actual, expected) then
    H.fail((msg and (msg .. ": ") or "") .. "expected " .. show(expected) .. ", got " .. show(actual))
  end
end

function H.matches(s, pattern, msg)
  if type(s) ~= "string" or not s:find(pattern) then
    H.fail((msg and (msg .. ": ") or "") .. "expected a match for " .. pattern .. ", got " .. show(s))
  end
end

function H.throws(fn, pattern, msg)
  local ok, err = pcall(fn)
  if ok then H.fail((msg or "expected an error")) end
  if pattern then H.matches(tostring(err), pattern, msg) end
end

function H.log(line)
  print("# " .. line)
end

function H.run()
  local pass, fail = 0, 0
  for i, t in ipairs(tests) do
    local ok, err = xpcall(t.fn, function(e) return tostring(e) end)
    if ok then
      pass = pass + 1
      print(string.format("ok %d - %s", i, t.name))
    else
      fail = fail + 1
      print(string.format("not ok %d - %s\n  %s", i, t.name, tostring(err)))
    end
  end
  print(string.format("# pass %d fail %d", pass, fail))
  os.exit(fail == 0 and 0 or 1)
end

return H
