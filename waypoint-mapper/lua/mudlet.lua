-- SPDX-License-Identifier: GPL-3.0-or-later
-- Import and export of Mudlet's JSON map format (saveJsonMap / loadJsonMap).
-- Port of lib/mudlet.js. Output objects get their keys in the JavaScript order, and a field the
-- JavaScript leaves out (undefined) is left out here too.

local J = require("jsobj")
local D = require("dirs")
local MD = require("mapdata")

local M = {}

local DOORS = { [0] = "", [1] = "open", [2] = "closed", [3] = "locked" }

local function doorIndex(v)
  for i = 0, 3 do
    if DOORS[i] == v then return i end
  end
  return -1
end

local function hex2(n)
  if n ~= n then return "NaN" end
  local s = string.format("%x", n)
  if #s < 2 then s = "0" .. s end
  return s
end

local function colourOf(env, table_)
  if env == nil then return "" end
  local c = J.oget(table_, env)
  if c == nil then return "" end
  local out = {}
  for i = 1, math.min(3, #c) do out[i] = hex2(J.num(c[i])) end
  return "#" .. table.concat(out)
end

-- Sets key on t only when the value is not undefined (what JSON.stringify would leave out).
local function put(t, k, v)
  if v ~= nil then J.set(t, k, v) end
  return t
end

--- Adds the rooms of a Mudlet JSON document to map as one undoable step. Returns { rooms, areas, skipped }.
function M.importMudlet(map, doc)
  if type(doc) ~= "table" or not J.isarray(doc.areas) then
    error("not a Mudlet JSON map: it has no areas", 0)
  end
  local colours = J.omap()
  for _, c in ipairs(doc.customEnvColors or {}) do
    if c.id ~= nil then
      local rgb = c.color24RGB or c.color32RGBA or J.array({})
      J.oset(colours, c.id, rgb)
    end
  end
  local out = { rooms = 0, areas = 0, skipped = 0 }
  map:edit("import", function()
    for _, a in ipairs(doc.areas) do
      local area
      if J.truthy(a.name) then
        area = J.str(a.name)
      elseif a.id ~= nil and a.id ~= -1 then
        area = "Area " .. J.str(a.id)
      else
        area = ""
      end
      if #(a.rooms or {}) > 0 then out.areas = out.areas + 1 end
      for _, r in ipairs(a.rooms or {}) do
        local c = r.coordinates
        local rid = J.num(r.id)
        if rid ~= rid or rid == math.huge or rid == -math.huge or not J.isarray(c) then
          out.skipped = out.skipped + 1
        else
          local data = J.object({})
          if type(r.userData) == "table" then
            for _, e in ipairs(J.entries(r.userData)) do J.set(data, e[1], e[2]) end
          end
          if r.environment ~= nil then J.set(data, "mudletEnvironment", J.str(r.environment)) end
          local exits = J.object({})
          for _, x in ipairs(r.exits or {}) do
            if x.exitId ~= nil and J.truthy(x.name) then
              local d = D.direction(x.name)
              local key = d or J.str(x.name)
              local ex = J.of(
                "to", J.str(x.exitId),
                "door", math.max(0, doorIndex(x.door or "")),
                "weight", x.weight,
                "locked", J.truthy(x.locked))
              if d == nil then J.set(ex, "special", true) end
              J.set(exits, key, ex)
            end
          end
          local symbol = ""
          if type(r.symbol) == "table" and r.symbol.text ~= nil then
            symbol = J.str(r.symbol.text)
          elseif type(r.symbol) == "string" then
            symbol = r.symbol
          end
          local cz = c[3]
          if cz == nil then cz = 0 end
          local terrain = data.terrain
          if terrain == nil then terrain = "" end
          local note = data.note
          if note == nil then note = "" end
          local weight = r.weight
          if weight == nil then weight = 1 end
          map:add(J.of(
            "id", J.str(r.id),
            "name", r.name ~= nil and r.name or "",
            "area", area,
            "x", c[1],
            "y", c[2],
            "z", cz,
            "pos", "import",
            "terrain", terrain,
            "exits", exits,
            "weight", weight,
            "locked", J.truthy(r.locked),
            "note", note,
            "color", colourOf(r.environment, colours),
            "symbol", symbol,
            "data", data,
            "visited", true))
          out.rooms = out.rooms + 1
        end
      end
    end
  end)
  return out
end

--- The Mudlet JSON document for the map (saveJsonMap's shape).
function M.exportMudlet(map)
  local ids = J.omap() -- room id -> Mudlet id (a number)
  local top = 0
  for _, id in ipairs(J.okeys(map.rooms)) do
    if id:match("^[1-9]%d*$") then
      local n = tonumber(id)
      J.oset(ids, id, n)
      if n > top then top = n end
    end
  end
  for _, id in ipairs(J.okeys(map.rooms)) do
    if not J.ohas(ids, id) then
      top = top + 1
      J.oset(ids, id, top)
    end
  end
  local envs = J.omap() -- hex colour -> environment id
  local function envOf(hex)
    if not hex:match("^#%x%x%x%x%x%x$") then return -1 end
    if not J.ohas(envs, hex) then J.oset(envs, hex, 300 + #envs.keys) end
    return J.oget(envs, hex)
  end
  local areas = J.array({})
  local areaId = 0
  for _, name in ipairs(J.okeys(map.areas)) do
    local members = J.oget(map.areas, name)
    local rooms = J.array({})
    for _, id in ipairs(J.okeys(members)) do
      local r = map:get(id)
      local userData = J.object({})
      for _, e in ipairs(J.entries(r.data)) do
        if e[1] ~= "mudletEnvironment" then J.set(userData, e[1], J.str(e[2])) end
      end
      if J.truthy(r.terrain) then J.set(userData, "terrain", r.terrain) end
      if J.truthy(r.note) then J.set(userData, "note", r.note) end
      if J.str(J.oget(ids, id)) ~= id then J.set(userData, "waypointId", id) end
      local exits = J.array({})
      for _, e in ipairs(J.entries(r.exits)) do
        local k, x = e[1], e[2]
        if x.to ~= nil and J.ohas(ids, x.to) then
          local ex = J.object({})
          J.set(ex, "exitId", J.oget(ids, x.to))
          J.set(ex, "name", D.LONG[k] or k)
          if J.truthy(x.door) then put(ex, "door", DOORS[math.floor(x.door)]) end
          if x.weight ~= nil then J.set(ex, "weight", x.weight) end
          if J.truthy(x.locked) then J.set(ex, "locked", true) end
          exits[#exits + 1] = ex
        end
      end
      local env = envOf(J.str(r.color))
      local room = J.object({})
      J.set(room, "id", J.oget(ids, id))
      J.set(room, "name", r.name)
      J.set(room, "coordinates", J.array({ r.x or 0, r.y or 0, r.z or 0 }))
      if env ~= -1 then
        J.set(room, "environment", env)
      else
        J.set(room, "environment", J.num(r.data.mudletEnvironment or -1))
      end
      if r.weight ~= 1 and r.weight ~= nil then J.set(room, "weight", r.weight) end
      if J.truthy(r.locked) then J.set(room, "locked", true) end
      if J.truthy(r.symbol) then J.set(room, "symbol", J.of("text", r.symbol)) end
      if #J.keys(userData) > 0 then J.set(room, "userData", userData) end
      J.set(room, "exits", exits)
      rooms[#rooms + 1] = room
    end
    areaId = areaId + 1
    local area = J.object({})
    J.set(area, "id", areaId)
    J.set(area, "name", J.truthy(name) and name or "Unnamed")
    J.set(area, "roomCount", #rooms)
    J.set(area, "rooms", rooms)
    areas[#areas + 1] = area
  end
  local colours = J.array({})
  for _, hex in ipairs(J.okeys(envs)) do
    local rgb = J.array({})
    for i = 1, 3 do rgb[i] = tonumber(hex:sub(2 * i, 2 * i + 1), 16) end
    colours[#colours + 1] = J.of("id", J.oget(envs, hex), "color24RGB", rgb)
  end
  return J.of(
    "formatVersion", 1,
    "areaCount", #areas,
    "roomCount", map:size(),
    "labelCount", 0,
    "areas", areas,
    "customEnvColors", colours)
end

return M
