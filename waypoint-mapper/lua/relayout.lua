-- SPDX-License-Identifier: GPL-3.0-or-later
-- Re-derives the positions of one area from its exits, outwards from an anchor room: two-way
-- exits first, then one-way ones. Rooms placed by the game or by the player stay where they are.
-- Port of lib/relayout.js.

local J = require("jsobj")
local D = require("dirs")
local PL = require("place")

local M = {}

local function pos_key(r)
  return J.str(r.x) .. "," .. J.str(r.y) .. "," .. J.str(r.z)
end

--- Returns how many rooms moved. Call inside map:edit() to make it undoable.
function M.relayout(map, anchorId)
  local anchor = map:get(anchorId)
  if not anchor then return 0 end
  local area = anchor.area
  local before = J.omap()
  local loose = J.omap()
  local areaSet = J.oget(map.areas, area)
  if areaSet then
    for _, id in ipairs(J.okeys(areaSet)) do
      local r = map:get(id)
      J.oset(before, id, pos_key(r))
      if r.pos ~= "game" and r.pos ~= "user" and id ~= anchor.id then J.oset(loose, id, true) end
    end
  end
  for _, id in ipairs(J.okeys(loose)) do
    map:update(id, J.of("x", nil, "y", nil, "z", nil))
  end
  if anchor.x == nil then map:update(anchor.id, J.of("x", 0, "y", 0, "z", 0)) end
  local queue = {}
  for _, id in ipairs(J.okeys(before)) do
    if not J.ohas(loose, id) then queue[#queue + 1] = id end
  end
  J.sort(queue, function(a, b)
    return (b == anchor.id and 1 or 0) - (a == anchor.id and 1 or 0)
  end)

  local function spread(twoWay, named)
    local i = 1
    while i <= #queue do
      local from = map:get(queue[i])
      for _, e in ipairs(J.entries(from.exits)) do
        local k, x = e[1], e[2]
        local h = D.headingOf(k, x)
        local skip = (not h and not named) or x.to == nil or not J.ohas(loose, x.to)
        if not skip and twoWay then
          local found = false
          local toExits = map:get(x.to).exits
          for _, be in ipairs(J.entries(toExits)) do
            local bk, b = be[1], be[2]
            if b.to == from.id and D.headingOf(bk, b) == D.OPPOSITE[h] then found = true; break end
          end
          if not found then skip = true end
        end
        if not skip then
          J.odelete(loose, x.to)
          local cell = PL.findCell(map, area, map:get(from.id), k, map:get(x.to).exits)
          map:update(x.to, J.of("x", cell.x, "y", cell.y, "z", cell.z, "pos", "walked"))
          queue[#queue + 1] = x.to
        end
      end
      i = i + 1
    end
  end

  spread(true, false)
  spread(false, false)
  spread(false, true)
  while J.osize(loose) > 0 do
    local id = J.okeys(loose)[1]
    J.odelete(loose, id)
    local cell = PL.findCell(map, area, nil, nil)
    map:update(id, J.of("x", cell.x, "y", cell.y, "z", cell.z, "pos", "walked"))
    queue[#queue + 1] = id
    spread(false, false)
    spread(false, true)
  end
  local moved = 0
  for _, id in ipairs(J.okeys(before)) do
    if pos_key(map:get(id)) ~= J.oget(before, id) then moved = moved + 1 end
  end
  return moved
end

return M
