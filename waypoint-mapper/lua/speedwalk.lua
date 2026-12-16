-- SPDX-License-Identifier: GPL-3.0-or-later
-- Typed speedwalks: "3n2e s", "2n (open gate) e", "u3ne". The whole text is parsed before
-- anything is sent; a part that cannot be read refuses the lot.

local J = require("jsobj")

local M = {}

local DIRS = { "ne", "nw", "se", "sw", "n", "e", "s", "w", "u", "d" }

--- Returns { steps = {commands...} } or { error = message }.
function M.parseSpeedwalk(text, max)
  max = max or 1000
  local out = {}
  local t = J.str(text)
  local i = 1
  local len = #t
  while i <= len do
    local c = t:sub(i, i)
    if c:match("[%s,;]") then
      i = i + 1
    else
      local count = 1
      local _, e = t:find("^%d+", i)
      if e then
        count = J.num(t:sub(i, e))
        i = e + 1
      end
      if count < 1 then return { error = "a count must be 1 or more" } end
      local cmd
      if t:sub(i, i) == "(" then
        local close = t:find(")", i, true)
        if not close then return { error = "a ( has no closing )" } end
        cmd = t:sub(i + 1, close - 1):match("^%s*(.-)%s*$")
        if cmd == "" then return { error = "empty ( )" } end
        i = close + 1
      else
        local rest = t:sub(i):lower()
        for _, d in ipairs(DIRS) do
          if rest:sub(1, #d) == d then cmd = d; break end
        end
        if not cmd then return { error = '"' .. t:sub(i, i + 7) .. '" is not a direction' } end
        i = i + #cmd
      end
      if #out + count > max then return { error = "more than " .. max .. " steps" } end
      for _ = 1, count do out[#out + 1] = cmd end
    end
  end
  if #out > 0 then return { steps = out } end
  return { error = "no steps" }
end

return M
