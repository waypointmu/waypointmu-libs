-- SPDX-License-Identifier: GPL-3.0-or-later
-- JSON with JavaScript's JSON.stringify and JSON.parse output and key order (see jsobj.lua).

local J = require("jsobj")

local M = {}

local ESC = { ['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }

local function quote(s)
  local r = s:gsub('[%c"\\]', function(c)
    local e = ESC[c]
    if e then return e end
    local b = c:byte()
    if b < 32 then return string.format("\\u%04x", b) end
    return c
  end)
  return '"' .. r .. '"'
end

local function encode_into(v, out)
  local t = type(v)
  if v == nil then
    out[#out + 1] = "null"
  elseif t == "boolean" then
    out[#out + 1] = v and "true" or "false"
  elseif t == "number" then
    if v ~= v or v == math.huge or v == -math.huge then out[#out + 1] = "null"
    else out[#out + 1] = J.str(v) end
  elseif t == "string" then
    out[#out + 1] = quote(v)
  elseif t == "table" then
    if J.isarray(v) then
      out[#out + 1] = "["
      for i = 1, #v do
        if i > 1 then out[#out + 1] = "," end
        encode_into(v[i], out)
      end
      out[#out + 1] = "]"
    else
      out[#out + 1] = "{"
      for i, k in ipairs(J.keys(v)) do
        if i > 1 then out[#out + 1] = "," end
        out[#out + 1] = quote(k) .. ":"
        encode_into(v[k], out)
      end
      out[#out + 1] = "}"
    end
  else
    error("cannot encode a " .. t, 0)
  end
end

--- JSON.stringify(v) for values built with jsobj (or plain tables, read as in jsobj.isarray).
function M.encode(v)
  local out = {}
  encode_into(v, out)
  return table.concat(out)
end

local function utf8char(c)
  if c < 0x80 then return string.char(c) end
  if c < 0x800 then
    return string.char(0xC0 + math.floor(c / 64), 0x80 + c % 64)
  end
  if c < 0x10000 then
    return string.char(0xE0 + math.floor(c / 4096), 0x80 + math.floor(c / 64) % 64, 0x80 + c % 64)
  end
  return string.char(0xF0 + math.floor(c / 262144), 0x80 + math.floor(c / 4096) % 64,
    0x80 + math.floor(c / 64) % 64, 0x80 + c % 64)
end

local SIMPLE = { ['"'] = '"', ['\\'] = '\\', ['/'] = '/', b = '\b', f = '\f', n = '\n', r = '\r', t = '\t' }

local function fail(msg, pos)
  error("JSON: " .. msg .. " at " .. tostring(pos), 0)
end

--- JSON.parse(text): objects keep their key order, arrays are tagged. null reads as nil.
function M.decode(text)
  local pos = 1
  local len = #text
  local sub, find = string.sub, string.find

  local function ws()
    local _, e = find(text, "^[ \t\r\n]*", pos)
    pos = e + 1
  end

  local function parse_string()
    pos = pos + 1
    local buf = {}
    while true do
      local s = find(text, '["\\%c]', pos)
      if not s then fail("unterminated string", pos) end
      buf[#buf + 1] = sub(text, pos, s - 1)
      local c = sub(text, s, s)
      if c == '"' then
        pos = s + 1
        break
      elseif c == "\\" then
        local n = sub(text, s + 1, s + 1)
        if n == "u" then
          local hex = sub(text, s + 2, s + 5)
          if not hex:match("^%x%x%x%x$") then fail("bad \\u escape", s) end
          local cp = tonumber(hex, 16)
          pos = s + 6
          if cp >= 0xD800 and cp <= 0xDBFF and sub(text, pos, pos + 1) == "\\u" then
            local lo = tonumber(sub(text, pos + 2, pos + 5), 16)
            if lo and lo >= 0xDC00 and lo <= 0xDFFF then
              cp = 0x10000 + (cp - 0xD800) * 0x400 + (lo - 0xDC00)
              pos = pos + 6
            end
          end
          buf[#buf + 1] = utf8char(cp)
        elseif SIMPLE[n] then
          buf[#buf + 1] = SIMPLE[n]
          pos = s + 2
        else
          fail("bad escape", s)
        end
      else
        fail("control character in string", s)
      end
    end
    return table.concat(buf)
  end

  local value

  local function parse_number()
    local _, e = find(text, "^-?%d+", pos)
    if not e then fail("bad number", pos) end
    local p = e + 1
    local _, e2 = find(text, "^%.%d+", p)
    if e2 then p = e2 + 1 end
    local _, e3 = find(text, "^[eE][-+]?%d+", p)
    if e3 then p = e3 + 1 end
    local n = tonumber(sub(text, pos, p - 1))
    pos = p
    return n
  end

  local function parse_object()
    pos = pos + 1
    local obj = J.object({})
    ws()
    if sub(text, pos, pos) == "}" then
      pos = pos + 1
      return obj
    end
    while true do
      ws()
      if sub(text, pos, pos) ~= '"' then fail("expected a key", pos) end
      local k = parse_string()
      ws()
      if sub(text, pos, pos) ~= ":" then fail("expected ':'", pos) end
      pos = pos + 1
      ws()
      J.set(obj, k, value())
      ws()
      local c = sub(text, pos, pos)
      pos = pos + 1
      if c == "}" then break end
      if c ~= "," then fail("expected ',' or '}'", pos - 1) end
    end
    return obj
  end

  local function parse_array()
    pos = pos + 1
    local arr = J.array({})
    ws()
    if sub(text, pos, pos) == "]" then
      pos = pos + 1
      return arr
    end
    local n = 0
    while true do
      ws()
      n = n + 1
      arr[n] = value()
      ws()
      local c = sub(text, pos, pos)
      pos = pos + 1
      if c == "]" then break end
      if c ~= "," then fail("expected ',' or ']'", pos - 1) end
    end
    return arr
  end

  value = function()
    ws()
    local c = sub(text, pos, pos)
    if c == "{" then return parse_object() end
    if c == "[" then return parse_array() end
    if c == '"' then return parse_string() end
    if c == "t" and sub(text, pos, pos + 3) == "true" then pos = pos + 4; return true end
    if c == "f" and sub(text, pos, pos + 4) == "false" then pos = pos + 5; return false end
    if c == "n" and sub(text, pos, pos + 3) == "null" then pos = pos + 4; return nil end
    if c == "-" or c:match("^%d$") then return parse_number() end
    fail("unexpected " .. (c ~= "" and ("'" .. c .. "'") or "end of input"), pos)
  end

  local v = value()
  ws()
  if pos <= len then fail("trailing data", pos) end
  return v
end

return M
