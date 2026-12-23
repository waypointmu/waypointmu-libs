-- SPDX-License-Identifier: GPL-3.0-or-later
-- Directions: short names, long names, grid offsets (x east, y north, z up) and opposites.

local J = require("jsobj")

local M = {}

M.OFFSETS = {
  n = { 0, 1, 0 }, ne = { 1, 1, 0 }, e = { 1, 0, 0 }, se = { 1, -1, 0 },
  s = { 0, -1, 0 }, sw = { -1, -1, 0 }, w = { -1, 0, 0 }, nw = { -1, 1, 0 },
  u = { 0, 0, 1 }, d = { 0, 0, -1 },
}

M.LONG = {
  n = "north", ne = "northeast", e = "east", se = "southeast", s = "south", sw = "southwest",
  w = "west", nw = "northwest", u = "up", d = "down", ["in"] = "in", out = "out",
}

M.OPPOSITE = {
  n = "s", s = "n", e = "w", w = "e", ne = "sw", sw = "ne", nw = "se", se = "nw", u = "d", d = "u",
  ["in"] = "out", out = "in",
}

local SHORT = {}
for k, v in pairs(M.LONG) do SHORT[k] = k; SHORT[v] = k end

local function clean(text)
  if text == nil then return "" end
  return (J.str(text):match("^%s*(.-)%s*$")):lower()
end

--- The short name of a direction, or nil when the text is not one.
function M.direction(text)
  return SHORT[clean(text)]
end

--- An exit key: the short direction, or the game's own command for a special exit.
function M.exitKey(text)
  local d = M.direction(text)
  if d ~= nil then return d end
  return J.str(text)
end

-- A ship's own directions, for placement and drawing. The exit keeps its own name (walking sends it); only the
-- cell it leads to comes from here. Fore is north and starboard is east.
local SHIP = {
  fore = "n", forward = "n", f = "n", aft = "s", a = "s", port = "w", p = "w", starboard = "e", sb = "e",
  foreport = "nw", fp = "nw", forestarboard = "ne", fsb = "ne", aftport = "sw", ap = "sw",
  aftstarboard = "se", asb = "se", forwardport = "nw", forwardstarboard = "ne",
}

--- The compass or vertical direction a name stands for (ship directions included), or nil.
function M.compass(text)
  local d = M.direction(text)
  if d ~= nil then
    if M.OFFSETS[d] then return d end
    return nil
  end
  local t = clean(text):gsub("[%s_%-]+", "")
  return SHIP[t]
end

--- Which way an exit leads, or nil when nobody has said. The game's own dir wins. An exit stored as special
--- keeps having no direction.
function M.headingOf(key, exit)
  if exit and J.truthy(exit.dir) then
    local d = M.compass(exit.dir)
    if d ~= nil then return d end
  end
  if exit and J.truthy(exit.special) then return nil end
  return M.compass(key)
end

--- How many cells an exit spans: 1 unless the game said otherwise.
M.MAX_LENGTH = 12

function M.lengthOf(exit)
  local n = math.floor(J.num(exit and exit.length) + 0.5)
  if n >= 1 then return math.min(n, M.MAX_LENGTH) end
  return 1
end

return M
