-- SPDX-License-Identifier: GPL-3.0-or-later
-- The map of one world: rooms, their exits and areas, with an occupancy index, change tracking
-- and undo. No host calls: persistence is in persist.lua.
-- Port of lib/mapdata.js. The JavaScript getter `size` is the method size().

local J = require("jsobj")
local D = require("dirs")
local JSON = require("json")

local M = {}

M.FORMAT = 1
-- Door states of an exit, in increasing order of how shut they are.
M.DOOR = { none = 0, open = 1, closed = 2, locked = 3 }

local function cellKey(area, x, y, z)
  return area .. "\0" .. J.str(x) .. "\0" .. J.str(y) .. "\0" .. J.str(z)
end

local function lower(s)
  return (s or ""):lower()
end

--- A room with every field the JavaScript newRoom gives it, in the same key order.
function M.newRoom(id, init)
  local r = J.object({})
  J.set(r, "id", J.str(id))
  J.set(r, "name", "")
  J.set(r, "area", "")
  J.set(r, "x", nil)
  J.set(r, "y", nil)
  J.set(r, "z", nil)
  J.set(r, "pos", "none")
  J.set(r, "terrain", "")
  J.set(r, "exits", J.object({}))
  J.set(r, "weight", 1)
  J.set(r, "locked", false)
  J.set(r, "note", "")
  J.set(r, "color", "")
  J.set(r, "symbol", "")
  J.set(r, "flags", J.array({}))
  J.set(r, "data", J.object({}))
  J.set(r, "visited", false)
  if init then
    for _, e in ipairs(J.entries(init)) do J.set(r, e[1], e[2]) end
  end
  J.set(r, "id", J.str(r.id))
  -- a null area cannot be a Lua key: it is read as "" (the one place a saved null is not kept)
  if r.area == nil then J.set(r, "area", "") end
  if not J.isarray(r.flags) or #r.flags == 0 then J.set(r, "flags", J.array({})) end
  if type(r.data) ~= "table" or #J.keys(r.data) == 0 then J.set(r, "data", J.object({})) end
  return r
end

local MapData = {}
MapData.__index = MapData
M.MapData = MapData

--- A new, empty map.
function MapData.new()
  local self = setmetatable({}, MapData)
  self.rooms = J.omap()   -- id -> room, in insertion order
  self.areas = J.omap()   -- area -> ordered set of room ids
  self.cells = {}         -- cell key -> the id of the room there, or a list of ids where several are
  self.seq = 0            -- for rooms the game gives no id
  self.undoStack = {}
  self.batch = nil        -- id -> room before (or false for none), while an undoable change runs
  self.changed = J.omap()
  self.rev = 0
  return self
end

function MapData:size()
  return J.osize(self.rooms)
end

function MapData:get(id)
  return J.oget(self.rooms, J.str(id))
end

function MapData:nextId()
  local id
  repeat
    self.seq = self.seq + 1
    id = "r" .. J.str(self.seq)
  until not J.ohas(self.rooms, id)
  return id
end

function MapData:at(area, x, y, z)
  local c = self.cells[cellKey(area, x, y, z)]
  if c == nil then return nil end
  if type(c) == "string" then return J.oget(self.rooms, c) end
  return J.oget(self.rooms, c[1])
end

local function contains(list, v)
  for _, x in ipairs(list) do
    if x == v then return true end
  end
  return false
end

function MapData:_index(r, add)
  local a = J.oget(self.areas, r.area)
  if add then
    if not a then
      a = J.omap()
      J.oset(self.areas, r.area, a)
    end
    J.oset(a, r.id, true)
  elseif a then
    J.odelete(a, r.id)
    if J.osize(a) == 0 then J.odelete(self.areas, r.area) end
  end
  if r.x == nil then return end
  local k = cellKey(r.area, r.x, r.y, r.z)
  local c = self.cells[k]
  if add then
    if c == nil then
      self.cells[k] = r.id
    elseif type(c) == "string" then
      if c ~= r.id then self.cells[k] = { c, r.id } end
    elseif not contains(c, r.id) then
      c[#c + 1] = r.id
    end
  elseif type(c) == "string" then
    if c == r.id then self.cells[k] = nil end
  elseif c then
    local rest = {}
    for _, id in ipairs(c) do
      if id ~= r.id then rest[#rest + 1] = id end
    end
    if #rest == 1 then self.cells[k] = rest[1] else self.cells[k] = rest end
  end
end

function MapData:_record(id)
  J.oset(self.changed, id, true)
  self.rev = self.rev + 1
  if self.batch and not J.ohas(self.batch, id) then
    local r = J.oget(self.rooms, id)
    J.oset(self.batch, id, r and J.clone(r) or false)
  end
end

--- Runs fn as one undoable step. Returns what fn returns.
function MapData:edit(label, fn)
  if self.batch then return fn() end
  self.batch = J.omap()
  local ok, res = pcall(fn)
  if J.osize(self.batch) > 0 then
    table.insert(self.undoStack, { label = label, before = self.batch })
    if #self.undoStack > 50 then table.remove(self.undoStack, 1) end
  end
  self.batch = nil
  if not ok then error(res, 0) end
  return res
end

--- Undoes the last step; returns its label, or nil when there is none.
function MapData:undo()
  local step = table.remove(self.undoStack)
  if not step then return nil end
  for _, id in ipairs(J.okeys(step.before)) do
    local before = J.oget(step.before, id)
    local cur = J.oget(self.rooms, id)
    if cur then self:_index(cur, false) end
    J.oset(self.changed, id, true)
    if before then
      J.oset(self.rooms, id, before)
      self:_index(before, true)
    else
      J.odelete(self.rooms, id)
    end
  end
  self.rev = self.rev + 1
  return step.label
end

function MapData:add(room)
  local r = M.newRoom(room.id, room)
  self:_record(r.id)
  local old = J.oget(self.rooms, r.id)
  if old then self:_index(old, false) end
  J.oset(self.rooms, r.id, r)
  self:_index(r, true)
  return r
end

--- Sets the fields of patch (a JavaScript object, see jsobj.of) on a room.
function MapData:update(id, patch)
  local r = self:get(id)
  if not r then return nil end
  self:_record(r.id)
  self:_index(r, false)
  for _, e in ipairs(J.entries(patch)) do J.set(r, e[1], e[2]) end
  self:_index(r, true)
  return r
end

function MapData:remove(id)
  local r = self:get(id)
  if not r then return false end
  self:_record(r.id)
  self:_index(r, false)
  J.odelete(self.rooms, r.id)
  for _, o in ipairs(J.ovalues(self.rooms)) do
    for _, e in ipairs(J.entries(o.exits)) do
      if e[2].to == r.id then self:setExit(o.id, e[1], J.of("to", nil)) end
    end
  end
  return true
end

--- Merges fields into one exit ({to, door, weight, locked, special}); creates it if needed.
function MapData:setExit(id, key, patch)
  local r = self:get(id)
  if not r then return end
  local k = D.exitKey(key)
  local nxt = J.of("to", nil, "door", 0, "weight", nil, "locked", false)
  local old = r.exits[k]
  if old then
    for _, e in ipairs(J.entries(old)) do J.set(nxt, e[1], e[2]) end
  end
  for _, e in ipairs(J.entries(patch)) do J.set(nxt, e[1], e[2]) end
  if nxt.to ~= nil then J.set(nxt, "to", J.str(nxt.to)) end
  self:_record(r.id)
  J.set(r.exits, k, nxt)
end

function MapData:removeExit(id, key)
  local r = self:get(id)
  local k = D.exitKey(key)
  if not r or r.exits[k] == nil then return end
  self:_record(r.id)
  J.delete(r.exits, k)
end

--- Returns the changed ids since the last call (an ordered set) and clears it.
function MapData:takeChanged()
  local c = self.changed
  self.changed = J.omap()
  return c
end

--- Rooms whose id equals text, or whose name or note contains it (case ignored), up to limit.
function MapData:find(text, limit)
  limit = limit or 50
  local q = J.str(text):lower()
  local out = {}
  for _, r in ipairs(J.ovalues(self.rooms)) do
    if lower(r.id) == q or lower(r.name):find(q, 1, true) ~= nil or lower(r.note):find(q, 1, true) ~= nil then
      out[#out + 1] = r
      if #out >= limit then break end
    end
  end
  return out
end

--- The JavaScript object toJSON() returns: { format, seq, rooms }.
function MapData:toJSON()
  local rooms = J.array({})
  for i, r in ipairs(J.ovalues(self.rooms)) do rooms[i] = r end
  return J.of("format", M.FORMAT, "seq", self.seq, "rooms", rooms)
end

--- The map file: JSON with one room to a line, so it can be read back a room at a time.
function MapData:toText()
  local lines = {}
  for _, r in ipairs(J.ovalues(self.rooms)) do lines[#lines + 1] = JSON.encode(r) end
  return '{"format":' .. J.str(M.FORMAT) .. ',"seq":' .. J.str(self.seq) .. ',"rooms":[\n'
    .. table.concat(lines, ",\n") .. "\n]}"
end

--- Reads a map file written by toText (or a whole JSON map, as toJSON writes it).
function M.fromText(text)
  local hs, he, seq = text:find('^{"format":1,"seq":(%d+),"rooms":%[\n')
  if not hs then return M.fromJSON(JSON.decode(text)) end
  local m = MapData.new()
  m.seq = J.num(seq)
  local at = he + 1
  while true do
    local e = text:find("\n", at, true)
    if not e then break end
    if e > at then
      local stop = e
      if text:sub(e - 1, e - 1) == "," then stop = e - 1 end
      m:add(JSON.decode(text:sub(at, stop - 1)))
    end
    at = e + 1
  end
  if text:sub(at) ~= "]}" then error("the map file is cut short", 0) end
  m.changed = J.omap()
  return m
end

--- Reads a parsed JSON map document, as toJSON writes it.
function M.fromJSON(doc)
  if type(doc) ~= "table" or doc.format ~= M.FORMAT or not J.isarray(doc.rooms) then
    error("not a waypoint-mapper map file", 0)
  end
  local m = MapData.new()
  local n = J.num(doc.seq)
  if n ~= n then n = 0 end
  m.seq = n
  for i = 1, #doc.rooms do
    local r = doc.rooms[i]
    doc.rooms[i] = nil
    if type(r) == "table" and r.id ~= nil then m:add(r) end
  end
  m.changed = J.omap()
  return m
end

MapData.fromText = M.fromText
MapData.fromJSON = M.fromJSON

return M
