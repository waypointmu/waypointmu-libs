-- SPDX-License-Identifier: GPL-3.0-or-later
-- JavaScript-style values for the waypoint-mapper data layer. An object remembers the order its
-- keys were first set in, as a JavaScript object does, so JSON written from it matches
-- JSON.stringify. Keys are strings. Null is nil: a key that holds null is still listed by keys().
-- Arrays are tables with entries 1..n, tagged by array() so an empty array is not an empty object.

local M = {}

-- table -> { kind = "object" | "array", keys = {ordered names}, index = {name = true} }
local meta = setmetatable({}, { __mode = "k" })

local function registry(t)
  local m = meta[t]
  if not m then
    m = { kind = "object", keys = {}, index = {} }
    meta[t] = m
  end
  return m
end

-- JavaScript's String(v) for the values this package uses.
local function num_to_string(v)
  if v ~= v then return "NaN" end
  if v == math.huge then return "Infinity" end
  if v == -math.huge then return "-Infinity" end
  if v == 0 then return "0" end
  if v < 0 then return "-" .. num_to_string(-v) end
  local digits, e
  for p = 0, 16 do
    local s = string.format("%." .. p .. "e", v)
    if tonumber(s) == v then
      local m, ex = s:match("^(%d[%.%d]*)e([-+]%d+)$")
      digits = m:gsub("%.", "")
      digits = digits:gsub("0+$", "")
      if digits == "" then digits = "0" end
      e = tonumber(ex)
      break
    end
  end
  local k, n = #digits, e + 1
  if k <= n and n <= 21 then
    return digits .. string.rep("0", n - k)
  elseif 0 < n and n <= 21 then
    return digits:sub(1, n) .. "." .. digits:sub(n + 1)
  elseif -6 < n and n <= 0 then
    return "0." .. string.rep("0", -n) .. digits
  end
  local exp = n - 1
  local es = (exp >= 0 and "+" or "-") .. tostring(math.abs(exp))
  if k == 1 then return digits .. "e" .. es end
  return digits:sub(1, 1) .. "." .. digits:sub(2) .. "e" .. es
end

--- JavaScript String(v). nil stands for undefined.
function M.str(v)
  local t = type(v)
  if t == "string" then return v end
  if t == "number" then return num_to_string(v) end
  if t == "boolean" then return v and "true" or "false" end
  if v == nil then return "undefined" end
  error("cannot convert a " .. t .. " to a string", 2)
end

--- JavaScript Number(v). nil (undefined or null) gives NaN here.
function M.num(v)
  local t = type(v)
  if t == "number" then return v end
  if t == "boolean" then return v and 1 or 0 end
  if t == "string" then
    local s = v:match("^%s*(.-)%s*$")
    if s == "" then return 0 end
    if s == "Infinity" or s == "+Infinity" then return math.huge end
    if s == "-Infinity" then return -math.huge end
    return tonumber(s) or 0 / 0
  end
  return 0 / 0
end

--- JavaScript truthiness: false, 0, "", NaN and nil are false.
function M.truthy(v)
  return v ~= nil and v ~= false and v ~= 0 and v ~= "" and v == v
end

--- An object from alternating key, value arguments, in that order. A nil value is kept as null.
function M.of(...)
  local t = M.object({})
  local n = select("#", ...)
  local args = { ... }
  for i = 1, n, 2 do M.set(t, args[i], args[i + 1]) end
  return t
end

--- Tags t as a JavaScript object (the default for registered tables).
function M.object(t)
  t = t or {}
  registry(t)
  return t
end

--- Tags t as a JavaScript array.
function M.array(t)
  t = t or {}
  registry(t).kind = "array"
  return t
end

function M.kind(t)
  local m = meta[t]
  return m and m.kind or nil
end

local function has_text_keys(t)
  for k in pairs(t) do
    if type(k) ~= "number" then return true end
  end
  return false
end

--- Is t an array? Tagged tables by their tag; untagged ones by having no text keys and some entries.
function M.isarray(t)
  if type(t) ~= "table" then return false end
  local k = M.kind(t)
  if k then return k == "array" end
  return not has_text_keys(t) and next(t) ~= nil
end

-- JavaScript array index keys (canonical integers below 2^32 - 1) are listed first, in order.
local function index_key(k)
  if not k:match("^%d+$") then return nil end
  if #k > 1 and k:sub(1, 1) == "0" then return nil end
  local n = tonumber(k)
  if n < 4294967295 then return n end
  return nil
end

--- The keys of an object in JavaScript's order. Keys assigned without set() are listed last, sorted.
function M.keys(t)
  local m = meta[t]
  local list, seen = {}, {}
  if m and m.kind ~= "array" then
    for _, k in ipairs(m.keys) do list[#list + 1] = k; seen[k] = true end
  end
  local extra = {}
  for k in pairs(t) do
    if type(k) == "string" and not seen[k] then extra[#extra + 1] = k end
  end
  table.sort(extra)
  for _, k in ipairs(extra) do list[#list + 1] = k end
  local ints, rest = {}, {}
  for _, k in ipairs(list) do
    if index_key(k) then ints[#ints + 1] = k else rest[#rest + 1] = k end
  end
  table.sort(ints, function(a, b) return tonumber(a) < tonumber(b) end)
  for _, k in ipairs(rest) do ints[#ints + 1] = k end
  return ints
end

--- Sets t[k] = v, keeping the key's first position (as a JavaScript assignment does).
function M.set(t, k, v)
  k = M.str(k)
  local m = registry(t)
  if not m.index[k] then
    m.keys[#m.keys + 1] = k
    m.index[k] = true
  end
  t[k] = v
  return t
end

function M.has(t, k)
  k = M.str(k)
  if t[k] ~= nil then return true end
  local m = meta[t]
  return m ~= nil and m.index[k] ~= nil
end

function M.delete(t, k)
  k = M.str(k)
  local m = meta[t]
  if m and m.index[k] then
    m.index[k] = nil
    for i, x in ipairs(m.keys) do
      if x == k then table.remove(m.keys, i); break end
    end
  end
  t[k] = nil
end

--- A snapshot of { key, value } pairs in JavaScript's order (Object.entries).
function M.entries(t)
  local out = {}
  for _, k in ipairs(M.keys(t)) do out[#out + 1] = { k, t[k] } end
  return out
end

--- A snapshot of the values in JavaScript's order (Object.values).
function M.values(t)
  local out = {}
  for _, k in ipairs(M.keys(t)) do out[#out + 1] = t[k] end
  return out
end

--- Deep copy with the same key order and tags (what JSON.parse(JSON.stringify(v)) gives in JavaScript).
function M.clone(v)
  if type(v) ~= "table" then return v end
  local out = {}
  if M.isarray(v) then
    M.array(out)
    for i = 1, #v do out[i] = M.clone(v[i]) end
  else
    M.object(out)
    for _, k in ipairs(M.keys(v)) do M.set(out, k, M.clone(v[k])) end
  end
  return out
end

--- A stable sort (JavaScript's Array.prototype.sort is stable; table.sort is not). cmp returns a number.
function M.sort(list, cmp)
  local dec = {}
  for i = 1, #list do dec[i] = { v = list[i], i = i } end
  table.sort(dec, function(p, q)
    local c = cmp(p.v, q.v)
    if c ~= c then c = 0 end
    if c ~= 0 then return c < 0 end
    return p.i < q.i
  end)
  for i = 1, #dec do list[i] = dec[i].v end
  return list
end

--- An insertion-ordered map (JavaScript Map). Values must not be nil. Also used as an ordered set.
function M.omap()
  return { keys = {}, vals = {} }
end

function M.oget(m, k) return m.vals[k] end

function M.oset(m, k, v)
  if m.vals[k] == nil then m.keys[#m.keys + 1] = k end
  m.vals[k] = v
end

function M.odelete(m, k)
  if m.vals[k] == nil then return end
  m.vals[k] = nil
  for i, x in ipairs(m.keys) do
    if x == k then table.remove(m.keys, i); break end
  end
end

function M.ohas(m, k) return m.vals[k] ~= nil end

function M.osize(m) return #m.keys end

--- The keys in insertion order, as a new list.
function M.okeys(m)
  local out = {}
  for i, k in ipairs(m.keys) do out[i] = k end
  return out
end

--- The values in insertion order, as a new list.
function M.ovalues(m)
  local out = {}
  for i, k in ipairs(m.keys) do out[i] = m.vals[k] end
  return out
end

return M
