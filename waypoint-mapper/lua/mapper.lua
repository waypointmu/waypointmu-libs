-- SPDX-License-Identifier: GPL-3.0-or-later
-- The data layer of the waypoint mapper as one table of operations. Pure Lua 5.1: no host calls, no timers,
-- no files. The host supplies text and receives text; see README.md for what stays in JavaScript.
-- Modules are loaded by name (jsobj, json, dirs, ...), so the lua/ folder must be on the Lua path.

local M = {}

local MD = require("mapdata")
local PL = require("place")
local PA = require("path")
local RL = require("relayout")
local DI = require("dirs")
local TE = require("terrain")
local MU = require("mudlet")
local PE = require("persist")
local SW = require("speedwalk")
local JSON = require("json")

M.FORMAT = MD.FORMAT
M.DOOR = MD.DOOR
M.newRoom = MD.newRoom
--- A new empty map: MapData.new(). Maps are read with fromText (the saved file) or fromJSON (a parsed document).
M.MapData = MD.MapData
M.newMap = MD.MapData.new
M.fromText = MD.fromText
M.fromJSON = MD.fromJSON

M.route = PA.route
M.relayout = RL.relayout
M.findCell = PL.findCell
M.createTracker = PL.createTracker

M.OFFSETS = DI.OFFSETS
M.LONG = DI.LONG
M.OPPOSITE = DI.OPPOSITE
M.MAX_LENGTH = DI.MAX_LENGTH
M.direction = DI.direction
M.exitKey = DI.exitKey
M.compass = DI.compass
M.headingOf = DI.headingOf
M.lengthOf = DI.lengthOf

M.materialFor = TE.materialFor
M.kitFor = TE.kitFor
M.fillFor = TE.fillFor

M.importMudlet = MU.importMudlet
M.exportMudlet = MU.exportMudlet

M.FILE = PE.FILE
M.BACKUP = PE.BACKUP
M.saveText = PE.text
M.loadSaved = PE.load

M.parseSpeedwalk = SW.parseSpeedwalk

M.jsonEncode = JSON.encode
M.jsonDecode = JSON.decode

return M
