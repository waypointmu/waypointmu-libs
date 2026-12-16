-- SPDX-License-Identifier: GPL-3.0-or-later
-- Shortest routes: Dijkstra with a binary heap over exits and special exits. A step costs the
-- exit's weight, else the destination room's weight; locked exits and locked rooms are not used.
-- Port of lib/path.js. The heap and the exit order are the JavaScript ones, so ties break the same way.

local J = require("jsobj")

local M = {}

--- The steps from fromId to toId, as { from, to, command, door } records; {} when they are the same room;
--- nil when there is no way.
function M.route(map, fromId, toId)
  local start, goal = map:get(fromId), map:get(toId)
  if not start or not goal then return nil end
  if start.id == goal.id then return {} end
  local dist = { [start.id] = 0 }
  local prev = {}
  -- binary min-heap over (id, distance), 1-based
  local hid, hd = { start.id }, { 0 }
  local function push(id, d)
    local n = #hid
    hid[n + 1] = id
    hd[n + 1] = d
    local i = n + 1
    while i > 1 do
      local p = math.floor(i / 2)
      if hd[p] <= d then break end
      hid[i] = hid[p]
      hd[i] = hd[p]
      i = p
    end
    hid[i] = id
    hd[i] = d
  end
  local function pop()
    local id = hid[1]
    local n = #hid
    local lid, ld = hid[n], hd[n]
    hid[n] = nil
    hd[n] = nil
    n = n - 1
    if n > 0 then
      local i = 1
      while true do
        local c = 2 * i
        if c > n then break end
        if c + 1 <= n and hd[c + 1] < hd[c] then c = c + 1 end
        if hd[c] >= ld then break end
        hid[i] = hid[c]
        hd[i] = hd[c]
        i = c
      end
      hid[i] = lid
      hd[i] = ld
    end
    return id
  end
  while #hid > 0 do
    local d = hd[1]
    local id = pop()
    if not (d > dist[id]) then
      if id == goal.id then break end
      for _, e in ipairs(J.entries(map:get(id).exits)) do
        local key, x = e[1], e[2]
        if x.to ~= nil and not J.truthy(x.locked) and x.door ~= 3 then
          local o = map:get(x.to)
          if o and not J.truthy(o.locked) then
            local w = x.weight
            if w == nil then w = o.weight end
            if w == nil then w = 1 end
            local cost = w + (x.door == 2 and 2 or 0)
            local nd = d + math.max(cost, 0.001)
            local old = dist[o.id]
            if old == nil or nd < old then
              dist[o.id] = nd
              prev[o.id] = { from = id, key = key, door = x.door }
              push(o.id, nd)
            end
          end
        end
      end
    end
  end
  if prev[goal.id] == nil then return nil end
  local steps = {}
  local at = goal.id
  while at ~= start.id do
    local p = prev[at]
    table.insert(steps, 1, { from = p.from, to = at, command = p.key, door = p.door })
    at = p.from
  end
  return steps
end

return M
