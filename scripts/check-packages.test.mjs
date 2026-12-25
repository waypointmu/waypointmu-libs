// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPackage, packages } from "./check-packages.mjs";

test("every first-party package declares what it sends and logs valid levels", () => {
  for (const d of packages()) assert.deepEqual(checkPackage(d).problems, [], d);
});

test("the guard catches an undeclared send and a bad level", () => {
  const d = mkdtempSync(join(tmpdir(), "chk-"));
  mkdirSync(join(d, "scripts"));
  writeFileSync(join(d, "mudpackage.json"), JSON.stringify({ id: "x/y", permissions: [{ name: "waypointmu-engine/gmcp:Comm.Channel", reason: "r" }] }));
  writeFileSync(join(d, "scripts", "a.js"), 'cairn.gmcp.send("Comm.Channel.List"); cairn.gmcp.send("Char.Vitals"); api.log("debug", "x"); api.log("warn", "ok"); // api.log("trace","c")\n');
  const p = checkPackage(d).problems;
  assert.equal(p.length, 2, p.join("\n"));
  assert.match(p[0], /Char\.Vitals/);
  assert.match(p[1], /"debug"/);
});
