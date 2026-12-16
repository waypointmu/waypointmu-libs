-- SPDX-License-Identifier: GPL-3.0-or-later
-- Port of tests/store.test.js. The autosave case is split: its load and fallback part is ported here (persist.lua
-- with a fake file reader); the debounce timer and the host's file writes stay in persist.js.
local dir = debug.getinfo(1, "S").source:match("^@(.*)/[^/]*$") or "."
package.path = dir .. "/../?.lua;" .. dir .. "/?.lua;" .. package.path
local H = require("harness")
local J = require("jsobj")
local JSON = require("json")
local MD = require("mapdata")
local MapData = MD.MapData
local PS = require("persist")

H.test("rooms, exits, areas and the cell index", function()
  local m = MapData.new()
  m:add({ id = 1, name = "Square", area = "Town", x = 0, y = 0, z = 0 })
  m:add({ id = 2, name = "Gate", area = "Town", x = 1, y = 0, z = 0 })
  m:setExit(1, "east", { to = 2, door = 2 })
  m:setExit(1, "enter mirror", { to = 2, special = true, weight = 5 })
  H.equal(m:get(1).exits.e.to, "2")
  H.equal(m:get(1).exits.e.door, 2)
  H.equal(m:get(1).exits["enter mirror"].weight, 5)
  H.equal(m:at("Town", 1, 0, 0).name, "Gate")
  m:update(2, { x = 3 })
  H.equal(m:at("Town", 1, 0, 0), nil)
  H.deep(J.okeys(m.areas), { "Town" })
end)

H.test("delete clears exits into the room, undo restores exactly", function()
  local m = MapData.new()
  m:add({ id = 1, area = "A", x = 0, y = 0, z = 0 })
  m:add({ id = 2, area = "A", x = 1, y = 0, z = 0 })
  m:setExit(1, "e", { to = 2 })
  local before = JSON.encode(m:toJSON())
  m:edit("delete", function() m:remove(2) end)
  H.equal(m:get(1).exits.e.to, nil)
  H.equal(m:undo(), "delete")
  local rooms = m:toJSON().rooms
  J.sort(rooms, function(a, b) return tonumber(a.id) - tonumber(b.id) end)
  H.deep(rooms, JSON.decode(before).rooms)
  H.equal(m:at("A", 1, 0, 0).id, "2")
end)

H.test("the map file reads back room by room, and a cut one is refused", function()
  local m = MapData.new()
  m:add({ id = 1, name = "One\nline", area = "A", x = 0, y = 0, z = 0 })
  m:add({ id = 2, name = "Two", area = "A", x = 1, y = 0, z = 0 })
  local text = m:toText()
  H.deep(MD.fromText(text):toJSON(), m:toJSON())
  H.deep(MD.fromText(MapData.new():toText()):toJSON(), MapData.new():toJSON())
  H.deep(MD.fromText(JSON.encode(m:toJSON())):toJSON(), m:toJSON())
  H.throws(function() MD.fromText(text:sub(1, -6)) end)
end)

H.test("find by name and note", function()
  local m = MapData.new()
  m:add({ id = 1, name = "Market Row" })
  m:add({ id = 2, name = "Well", note = "bring the market key" })
  H.equal(#m:find("market"), 2)
end)

H.test("autosave writes once after a burst and loads back, with the previous save as fallback", function()
  -- the files the save leaves behind: each save writes the text it replaces to map.prev.json
  local files = {}
  local function read(n)
    if files[n] == nil then error("no file") end
    return files[n]
  end
  local function save(m)
    if files[PS.FILE] ~= nil then files[PS.BACKUP] = files[PS.FILE] end
    files[PS.FILE] = PS.text(m)
  end
  local m = MapData.new()
  m:add({ id = 1, name = "One" })
  m:add({ id = 2, name = "Two" })
  save(m)
  H.equal(PS.load(read):size(), 2)
  m:add({ id = 3 })
  save(m)
  files[PS.FILE] = "{ broken"
  H.equal(PS.load(read):size(), 2)
end)

H.run()
