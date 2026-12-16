-- SPDX-License-Identifier: GPL-3.0-or-later
-- The saved file's names and its load rule: map.json, with the previous save beside it as map.prev.json.
-- Port of the format and load part of lib/persist.js. The host's file access and the save timer stay in
-- persist.js: they are host calls. A save writes map:toText() to FILE, and the text it replaces to BACKUP.

local MD = require("mapdata")

local M = {}

M.FILE = "map.json"
M.BACKUP = "map.prev.json"

--- The text that goes to FILE for a map.
function M.text(map)
  return map:toText()
end

--- Loads the map from the first of FILE and BACKUP that reads and parses; an empty map when neither does.
--- read(name) returns the file's text, or nil or raises when there is no such file. warn(message) is optional.
function M.load(read, warn)
  for _, name in ipairs({ M.FILE, M.BACKUP }) do
    local ok, text = pcall(read, name)
    if ok and text ~= nil then
      local parsed, m = pcall(MD.fromText, text)
      if parsed then return m end
      if warn then warn("waypoint-mapper: " .. name .. ": " .. tostring(m)) end
    end
  end
  return MD.MapData.new()
end

return M
