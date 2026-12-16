// The first-party waypoint-* packages take their UI colours from the client's theme: views name roles
// ("accent", "alert", "text"...). This fails on a colour written into a package's UI files.
//   node --test scripts/theme-colours.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skipDirs = new Set(["tests", "art", "node_modules", "dist"]);
const skipPackages = new Set([
  "waypoint-art-kit", // art
  "waypoint-favlayouts", // its page is being replaced by a themed dialog; drop this line with it
]);
// art and data, with how many lines each may hold
const allowed = {
  "waypoint-mapper/lib/terrain.js": 3, // terrain colours inside the map picture
  "waypoint-mapper/lib/scene.js": 1, // door strokes inside the map picture
  "waypoint-mapper/lib/ui.js": 1, // the colours a player can paint a room
};
const literal = /(^|[^&\w])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|\b(rgba?|hsla?)\(\s*[\d.]/;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (skipDirs.has(e.name) ? [] : files(join(dir, e.name))) : /\.(css|js|html|json|lua)$/.test(e.name) ? [join(dir, e.name)] : []);
}

test("waypoint-* package UI files hold no colour literals", () => {
  const bad = [];
  for (const d of readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory() || !d.name.startsWith("waypoint-") || skipPackages.has(d.name)) continue;
    for (const path of files(join(root, d.name))) {
      const name = relative(root, path);
      const found = readFileSync(path, "utf8").split("\n")
        .flatMap((line, i) => (literal.test(line) && !line.includes("theme-ok:") ? [`${name}:${i + 1}: ${line.trim().slice(0, 160)}`] : []));
      if (found.length > (allowed[name] ?? 0)) bad.push(...found);
    }
  }
  assert.deepEqual(bad, [], "name a theme role instead of a colour");
});
