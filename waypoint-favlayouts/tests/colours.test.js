// SPDX-License-Identifier: GPL-3.0-or-later
// The client's theme is the only source of colour for our packages' UI: a colour written into a
// page, a stylesheet, a layout or a script of any waypoint-* package fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
// art, not interface: the map's terrain and door colours and the colours a player may give a room
const ART = new Set(["waypoint-mapper/lib/terrain.js", "waypoint-mapper/lib/scene.js", "waypoint-mapper/lib/ui.js", "waypoint-mapper/lua/terrain.lua"]);
const literal = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|\b(?:rgba?|hsla?)\(/;

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || ["node_modules", "tests", "dist"].includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if (/\.(html|css|js|mjs|ts|lua|xml)$/.test(e.name)) yield p;
  }
}

test("no waypoint-* package UI file hardcodes a colour", () => {
  const bad = [];
  let seen = 0;
  for (const d of readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory() || !d.name.startsWith("waypoint-")) continue;
    for (const p of files(join(root, d.name))) {
      seen++;
      const name = relative(root, p);
      if (ART.has(name)) continue;
      readFileSync(p, "utf8").split("\n").forEach((line, i) => {
        if (name.endsWith(".lua") && !/["']#[0-9a-fA-F]{3,8}["']/.test(line)) return; // Lua's length operator is #name
        const m = literal.exec(line);
        if (m) bad.push(`${name}:${i + 1}: ${m[0]}`);
      });
    }
  }
  assert.ok(seen > 5, "the packages were found");
  assert.deepEqual(bad, []);
});
