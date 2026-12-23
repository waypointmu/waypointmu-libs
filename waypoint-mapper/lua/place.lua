-- SPDX-License-Identifier: GPL-3.0-or-later
-- Automapping: turns "we are now in this room" into rooms, exits and grid positions.
--
-- One room is one cell of its area and floor. Game coordinates are used when the game sends them.
-- Otherwise a new room goes one cell from the room left, in the direction walked; if that cell is
-- taken the blocking rooms are pushed along, or the link is lengthened, or the nearest free cell
-- is used. Rooms the player placed (pos "user") are never moved.
-- Port of lib/place.js. Offsets are {dx, dy, dz} with Lua's 1-based indices: off[1], off[2], off[3].

local J = require("jsobj")
local D = require("dirs")

local M = {}

local PUSH_LIMIT = 40
local REACH = 6

local function truthy(v) return J.truthy(v) end

-- Rooms that shift with `block` when it is pushed: those joined to it beyond the cut, or nil.
local function pushSet(map, block, off, from)
  local dx, dy = off[1], off[2]
  local cut = block.x * dx + block.y * dy
  local set = J.omap()
  J.oset(set, block.id, block)
  local todo = { block }
  while #todo > 0 do
    local r = table.remove(todo)
    if r.pos == "user" or r.pos == "game" or J.osize(set) > PUSH_LIMIT then return nil end
    if from and r.id == from.id then return nil end
    for _, x in ipairs(J.values(r.exits)) do
      local o = nil
      if x.to ~= nil then o = map:get(x.to) end
      if o and not J.ohas(set, o.id) and o.area == block.area and o.z == block.z and o.x ~= nil then
        if not (o.x * dx + o.y * dy < cut) then
          J.oset(set, o.id, o)
          todo[#todo + 1] = o
        end
      end
    end
  end
  -- the shifted rooms must not land on a room that stays
  for _, r in ipairs(J.ovalues(set)) do
    local hit = map:at(r.area, r.x + dx, r.y + dy, r.z)
    if hit and not J.ohas(set, hit.id) then return nil end
  end
  return J.ovalues(set)
end

-- The nearest free cell to (x, y) on the floor z, searching outwards in square rings.
local function nearestFree(map, area, x, y, z)
  if not map:at(area, x, y, z) then return x, y end
  local ring = 1
  while true do
    local bx, by, bd = nil, nil, nil
    for dx = -ring, ring do
      for dy = -ring, ring do
        if math.max(math.abs(dx), math.abs(dy)) == ring and not map:at(area, x + dx, y + dy, z) then
          local d = dx * dx + dy * dy
          if bd == nil or d < bd then bx, by, bd = x + dx, y + dy, d end
        end
      end
    end
    if bd ~= nil then return bx, by end
    ring = ring + 1
  end
end

--- A free cell for a room joined to `from` by an exit with no known direction: two or more cells away, with
--- nothing beside it where that can be had, so that it does not look like a neighbour of anything.
local function looseSpot(map, area, from)
  local fallback = nil
  for ring = 2, 9 do
    -- off the eight compass lines first
    local cells = {}
    for dx = -ring, ring do
      for dy = -ring, ring do
        if math.max(math.abs(dx), math.abs(dy)) == ring then
          local line = dx == 0 or dy == 0 or math.abs(dx) == math.abs(dy)
          cells[#cells + 1] = { dx, dy, (line and 1000 or 0) + dx * dx + dy * dy }
        end
      end
    end
    J.sort(cells, function(a, b)
      if a[3] ~= b[3] then return a[3] - b[3] end
      if a[2] ~= b[2] then return b[2] - a[2] end
      return b[1] - a[1]
    end)
    for _, c in ipairs(cells) do
      local dx, dy = c[1], c[2]
      local x, y = from.x + dx, from.y + dy
      if not map:at(area, x, y, from.z) then
        if fallback == nil then fallback = { x, y } end
        local alone = true
        for _, d in pairs(D.OFFSETS) do
          if d[3] == 0 and map:at(area, x + d[1], y + d[2], from.z) then
            alone = false
            break
          end
        end
        if alone then return { x = x, y = y, z = from.z } end
      end
    end
  end
  local x, y
  if fallback then
    x, y = fallback[1], fallback[2]
  else
    x, y = nearestFree(map, area, from.x, from.y, from.z)
  end
  return { x = x, y = y, z = from.z }
end

-- The way the exit `key` of `from` leads and how far; when it does not say, the new room's exit back may.
local function wayOf(from, key, arriving)
  local exit = nil
  local h = nil
  if key ~= nil then
    exit = from.exits[key]
    h = D.headingOf(key, exit)
  end
  if h then return { heading = h, length = D.lengthOf(exit) } end
  if arriving then
    for _, e in ipairs(J.entries(arriving)) do
      local k, x = e[1], e[2]
      if x ~= nil and x.to ~= nil and J.str(x.to) == from.id then
        local back = D.headingOf(D.exitKey(k), x)
        if back then
          local lenSource = exit
          if truthy(x.length) then lenSource = x end
          return { heading = D.OPPOSITE[back], length = D.lengthOf(lenSource) }
        end
      end
    end
  end
  return { heading = nil, length = D.lengthOf(exit) }
end

--- A cell for a new room of `area` reached from `from` by the exit `key`; `arriving` is the new room's own
--- exits. May move other rooms (in map).
function M.findCell(map, area, from, key, arriving)
  if not from or from.x == nil or from.area ~= area then
    -- a new area starts at its origin; an unexplained jump starts a new piece to the right
    local right = nil
    local ids = J.oget(map.areas, area)
    if ids then
      for _, id in ipairs(J.okeys(ids)) do
        local r = map:get(id)
        if r.x ~= nil and (right == nil or r.x > right) then right = r.x end
      end
    end
    return { x = right == nil and 0 or right + 3, y = 0, z = 0 }
  end
  local way = wayOf(from, key, arriving)
  if not way.heading then return looseSpot(map, area, from) end
  local length = way.length
  local off = D.OFFSETS[way.heading]
  local z = from.z + off[3]
  if length > 1 and off[3] == 0 then
    -- a long way: the distance the game gave, else the nearest free cell along the same line
    local tries = {}
    for k = length, length + REACH do tries[#tries + 1] = k end
    for k = length - 1, 1, -1 do tries[#tries + 1] = k end
    for _, k in ipairs(tries) do
      local x, y = from.x + k * off[1], from.y + k * off[2]
      if not map:at(area, x, y, z) then return { x = x, y = y, z = z } end
    end
  end
  local x, y = from.x + off[1], from.y + off[2]
  local block = map:at(area, x, y, z)
  if not block then return { x = x, y = y, z = z } end
  if off[3] ~= 0 then
    local fx, fy = nearestFree(map, area, x, y, z)
    return { x = fx, y = fy, z = z }
  end
  local set = pushSet(map, block, off, from)
  if set then
    -- far side first, so that no room lands on one that has not moved yet
    J.sort(set, function(a, b)
      return (b.x * off[1] + b.y * off[2]) - (a.x * off[1] + a.y * off[2])
    end)
    for _, r in ipairs(set) do
      map:update(r.id, J.of("x", r.x + off[1], "y", r.y + off[2]))
    end
    if not map:at(area, x, y, z) then return { x = x, y = y, z = z } end
  end
  for k = 2, REACH do
    local cx, cy = from.x + k * off[1], from.y + k * off[2]
    if not map:at(area, cx, cy, z) then return { x = cx, y = cy, z = z } end
  end
  local fx, fy = nearestFree(map, area, x, y, z)
  return { x = fx, y = fy, z = z }
end

local function doorState(x)
  if truthy(x.locked) then return 3 end
  if truthy(x.closed) then return 2 end
  if truthy(x.door) then return 1 end
  return 0
end

-- Does a room seen without an id look like this stored room?
local function looksLike(r, seen)
  if not r or r.name ~= seen.name then return false end
  local known = J.keys(r.exits)
  local set = {}
  for _, k in ipairs(known) do set[k] = true end
  for _, d in ipairs(J.keys(seen.exits or {})) do
    if not set[D.exitKey(d)] then return false end
  end
  return true
end

-- The first truthy value of the arguments, JavaScript's ||.
local function any(...)
  for i = 1, select("#", ...) do
    local v = select(i, ...)
    if truthy(v) then return v end
  end
  return nil
end

--- The tracker: feed it each room the game reports and the commands the player sends; it keeps the map
--- up to date and says which room the player is in. getMap returns the map.
function M.createTracker(getMap)
  local here = nil
  local moves = {} -- exit keys or commands sent and not yet explained by a room change

  -- the exit a typed command names: games match their exit names without case
  local function keyFor(text)
    local key = D.exitKey(text)
    local exits = nil
    if here ~= nil then
      local r = getMap():get(here)
      exits = r and r.exits
    end
    if not exits or exits[key] ~= nil then return key end
    local low = J.str(text):lower()
    for _, k in ipairs(J.keys(exits)) do
      if k:lower() == low then return k end
    end
    return key
  end

  local function resolve(map, seen, from, dir)
    if seen.id ~= nil and seen.id ~= "" then return J.str(seen.id) end
    if from and dir then
      local ex = from.exits[dir]
      local t = ex and ex.to
      if t ~= nil then
        local tr = map:get(t)
        if tr and tr.name == seen.name then return t end
      end
      local off = D.OFFSETS[D.headingOf(dir, ex) or ""]
      local n = 1
      if not (off and off[3] ~= 0) then n = D.lengthOf(ex) end
      if off and from.x ~= nil then
        local r = map:at(from.area, from.x + n * off[1], from.y + n * off[2], from.z + off[3])
        if looksLike(r, seen) then return r.id end
      end
    end
    if from and not dir and looksLike(from, seen) then return from.id end
    if not from then
      local same = {}
      for _, r in ipairs(map:find(seen.name, 500)) do
        if looksLike(r, seen) then same[#same + 1] = r end
      end
      if #same == 1 then return same[1].id end
    end
    return map:nextId()
  end

  local t = {}

  function t.here()
    return here
  end

  --- A command on its way to the game.
  function t.sent(command)
    local s = J.str(command):match("^%s*(.-)%s*$")
    if s == "" then return end
    moves[#moves + 1] = keyFor(s)
    if #moves > 32 then table.remove(moves, 1) end
  end

  function t.moveFailed()
    table.remove(moves, 1)
  end

  --- Could this typed line be a move? A direction, a ship direction, or an exit of the room we are in.
  function t.knows(command)
    local s = J.str(command):match("^%s*(.-)%s*$")
    if s == "" then return false end
    if D.direction(s) ~= nil or D.compass(s) ~= nil then return true end
    if here == nil then return false end
    local r = getMap():get(here)
    return r ~= nil and r.exits[keyFor(s)] ~= nil
  end

  function t.setHere(id)
    if id == nil then here = nil else here = J.str(id) end
    moves = {}
  end

  function t.reset()
    here = nil
    moves = {}
  end

  --- Returns { id, created, moved }, or nil for a room that cannot be mapped.
  function t.room(seen)
    if not truthy(seen.name) and not truthy(seen.id) then return nil end
    local map = getMap()
    local from = nil
    if here ~= nil then from = map:get(here) end
    local id0 = nil
    if truthy(seen.id) then id0 = J.str(seen.id) end
    local dir = nil
    if from and id0 ~= from.id then
      -- the exit the game says leads here, else the oldest typed move the room left explains
      if id0 then
        for _, k in ipairs(J.keys(from.exits)) do
          if from.exits[k].to == id0 then dir = k; break end
        end
      end
      local found = nil
      for i, m in ipairs(moves) do
        local ok
        if dir ~= nil then
          ok = (m == dir)
        else
          ok = from.exits[m] ~= nil or D.OFFSETS[m] ~= nil or D.compass(m) ~= nil
        end
        if ok then found = i; break end
      end
      if found then
        if dir == nil then dir = moves[found] end
        for _ = 1, found do table.remove(moves, 1) end
      end
    end
    if not id0 and from and not dir and not looksLike(from, seen) then from = nil end
    -- automapping is not an undo step: undo is for what the player did
    local id = resolve(map, seen, from, dir)
    local old = map:get(id)
    local area = any(seen.area, old and old.area, from and from.area) or ""
    local coords = seen.x ~= nil and seen.y ~= nil
    local patch = J.of(
      "visited", true,
      "name", any(seen.name, old and old.name) or "",
      "area", area,
      "terrain", any(seen.terrain, seen.environment, old and old.terrain) or "")
    if old and old.pos == "user" then
      -- the player's placement stands
    elseif coords then
      J.set(patch, "x", seen.x)
      J.set(patch, "y", seen.y)
      J.set(patch, "z", seen.z ~= nil and seen.z or 0)
      J.set(patch, "pos", "game")
    elseif not old or old.x == nil then
      local c = M.findCell(map, area, from, dir, seen.exits)
      J.set(patch, "x", c.x)
      J.set(patch, "y", c.y)
      J.set(patch, "z", c.z)
      J.set(patch, "pos", "walked")
    end
    if old then
      local differs = false
      for _, e in ipairs(J.entries(patch)) do
        if old[e[1]] ~= e[2] then differs = true; break end
      end
      if differs then map:update(id, patch) end
    else
      local fields = J.of("id", id)
      for _, e in ipairs(J.entries(patch)) do J.set(fields, e[1], e[2]) end
      map:add(fields)
    end
    local room = map:get(id)
    for _, e in ipairs(J.entries(seen.exits or {})) do
      local k, x = e[1], e[2]
      local key = D.exitKey(k)
      local cur = room.exits[key]
      local said = J.object({})
      if J.num(x.length) > 1 then J.set(said, "length", D.lengthOf(x)) end
      if truthy(x.dir) and D.compass(x.dir) ~= nil then J.set(said, "dir", D.compass(x.dir)) end
      local nxt = J.object({})
      local to = x.to
      if to == nil and cur then to = cur.to end
      J.set(nxt, "to", to)
      local door
      if truthy(x.door) or truthy(x.locked) or truthy(x.closed) then
        door = doorState(x)
      elseif cur and cur.door ~= nil then
        door = cur.door
      else
        door = 0
      end
      J.set(nxt, "door", door)
      for _, s in ipairs(J.entries(said)) do J.set(nxt, s[1], s[2]) end
      if not cur and D.OPPOSITE[key] == nil and not D.headingOf(key, said) then
        J.set(nxt, "special", true)
      end
      local curTo = cur and cur.to or nil
      local nextTo = nil
      if nxt.to ~= nil then nextTo = J.str(nxt.to) end
      local changed = not cur or curTo ~= nextTo or cur.door ~= nxt.door
      if not changed then
        for _, f in ipairs(J.keys(said)) do
          if cur[f] ~= said[f] then changed = true; break end
        end
      end
      if changed then map:setExit(id, key, nxt) end
    end
    if from and dir and from.id ~= id then
      local way = D.headingOf(dir, from.exits[dir])
      local fe = from.exits[dir]
      if not (fe and fe.to == id) then
        local sp = J.of()
        if D.OPPOSITE[dir] == nil and way == nil then sp = J.of("special", true) end
        local patch2 = J.of("to", id)
        for _, e in ipairs(J.entries(sp)) do J.set(patch2, e[1], e[2]) end
        map:setExit(from.id, dir, patch2)
      end
      -- the way back is assumed only when the new room lists it without saying where it goes
      local exits = map:get(id).exits
      local back = D.OPPOSITE[dir]
      if not back or exits[back] == nil then
        if way then
          local found = nil
          for _, k in ipairs(J.keys(exits)) do
            if exits[k].to == nil and D.headingOf(k, exits[k]) == D.OPPOSITE[way] then found = k; break end
          end
          if found ~= nil then back = found end
        end
      end
      local b = back and exits[back]
      if b and b.to == nil then map:setExit(id, back, J.of("to", from.id)) end
    end
    local moved = here ~= id
    here = id
    return { id = id, created = old == nil, moved = moved }
  end

  return t
end

return M
