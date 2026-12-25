// SPDX-License-Identifier: GPL-3.0-or-later
// Static guard over every first-party package (a folder with a mudpackage.json):
//   1. every literal GMCP message a package sends (gmcp.send("Name"...), sendGMCP) has a declared permission
//      "waypointmu-engine/gmcp:<Name>" (or a dotted prefix of it); the engine refuses an undeclared send;
//   2. every literal log level (api.log / cairn.log / gnext.log / wpmu.log) is info, warn or error: the host rejects others.
// A log call that only forwards a variable level (api.log(level, text)) is allowed: its callers (log("warn", ...)) are checked.
// A gmcp.send of a variable name is allowed only in a file that lists what it can send in a comment: // gmcp-sends: A.B, C.D
// (each listed name must be declared).
// Run: node scripts/check-packages.mjs   (or: node --test scripts/check-packages.test.mjs)
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LEVELS = new Set(["info", "warn", "error"]);
const SKIP = new Set(["node_modules", "dist", ".git", "tests", "test", "sim", "tools", "worktrees"]);

function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (SKIP.has(n)) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.(js|mjs|lua)$/.test(n)) out.push(p);
  }
  return out;
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1").replace(/(^|\n)\s*--[^\n]*/g, "$1");

/** Problems of one package folder, as strings. */
export function checkPackage(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, "mudpackage.json"), "utf8"));
  const declared = (manifest.permissions || []).map((p) => p.name).filter((n) => n.startsWith("waypointmu-engine/gmcp:")).map((n) => n.slice("waypointmu-engine/gmcp:".length));
  const covered = (msg) => declared.some((d) => msg === d || msg.startsWith(d + "."));
  const problems = [], used = new Set();
  for (const f of walk(dir)) {
    const raw = readFileSync(f, "utf8"), src = stripComments(raw);
    const listed = [...raw.matchAll(/gmcp-sends:\s*([A-Za-z0-9_., ]+)/g)].flatMap((m) => m[1].split(",").map((x) => x.trim()).filter(Boolean));
    const where = (i) => relative(root, f) + ":" + (src.slice(0, i).split("\n").length);
    for (const m of src.matchAll(/\bgmcp\s*\.\s*send\s*\(\s*(?:(["'`])([^"'`]*)\1)?/g)) {
      if (m[2] === undefined) {
        if (!listed.length) problems.push(where(m.index) + ": gmcp.send with a variable message name; list what it can send in a comment (gmcp-sends: A.B, C.D) and declare each");
        for (const l of listed) if (!covered(l)) problems.push(where(m.index) + ': may send GMCP "' + l + '" but ' + manifest.id + ' does not declare "waypointmu-engine/gmcp:' + l + '"');
        continue;
      }
      used.add(m[2]);
      if (!covered(m[2])) problems.push(where(m.index) + ': sends GMCP "' + m[2] + '" but ' + manifest.id + ' does not declare "waypointmu-engine/gmcp:' + m[2] + '"');
    }
    for (const m of src.matchAll(/(?:\b(?:api|cairn|gnext|wpmu)\s*\.\s*|(?<![.\w$]))log\s*\(\s*(?:(["'`])([^"'`]*)\1)?/g)) {
      if (m[2] === undefined) continue; // a forwarded variable level
      if (!LEVELS.has(m[2])) problems.push(where(m.index) + ': log level "' + m[2] + '" is not info, warn or error');
    }
  }
  // a message the package names in its own constants for sending (cobra.js style) must be declared too: any declared name that nothing sends is stale
  return { problems, declared, used };
}

export function packages() {
  return readdirSync(root).map((n) => join(root, n)).filter((d) => existsSync(join(d, "mudpackage.json")));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let bad = 0;
  for (const d of packages()) for (const p of checkPackage(d).problems) { console.error(p); bad++; }
  if (bad) { console.error(bad + " problem(s)"); process.exit(1); }
  console.log("packages ok: " + packages().length);
}
