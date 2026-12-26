// SPDX-License-Identifier: GPL-3.0-or-later
// Every JSON parses, every scene points at things that exist, and the timelines are in time order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const solution = join(root, "..");
const read = (...p) => JSON.parse(readFileSync(join(...p), "utf8"));
const preview = read(root, "preview.json");
const manifest = read(root, "mudpackage.json");

test("every JSON file parses", () => {
  for (const f of readdirSync(root, { recursive: true })) if (f.endsWith(".json")) read(root, f);
});

test("the manifest has no code of its own and requires the widgets", () => {
  assert.equal(manifest.kind, "world");
  assert.equal(manifest.entries, undefined);
  const ids = manifest.requires.map((r) => r.id);
  for (const p of ["layout-core", "waypoint-mapper", "waypoint-vitals", "waypoint-chat"]) assert.ok(ids.includes("c/waypointmu/" + p), p);
});

test("the project is in the solution", () => {
  assert.ok(read(solution, "Waypoint.mudsln").projects.includes("waypoint-showcase"));
});

test("scenes name folders and files that exist", () => {
  assert.equal(preview.format, 1);
  assert.deepEqual(preview.scenes.map((s) => s.title), ["Exploring", "Combat", "Roleplay"]);
  for (const s of preview.scenes) {
    assert.equal(s.preview, "client");
    for (const w of s.with) assert.ok(statSync(join(solution, w, "mudpackage.json")).isFile(), w);
    for (const f of [s.layout, s.file]) assert.ok(existsSync(join(root, f)), f);
  }
});

test("layouts are layout export documents whose windows the scene's packages open", () => {
  // window id -> the source file that opens it
  const source = { map: "lib/ui.js", "waypoint-vitals": "scripts/js/main.js", "waypoint-chat": "scripts/js/main.js" };
  for (const s of preview.scenes) {
    const doc = read(root, s.layout);
    assert.equal(doc.version, 1);
    const [profile] = Object.values(doc.profiles);
    for (const front of ["gui", "tui"]) {
      const slots = profile[front].edges.right.slots;
      assert.ok(slots.length > 0);
      for (const key of slots.flatMap((x) => x.tabs)) {
        const m = /^pkg:c\/waypointmu\/([^/]+)\/([^/]+)$/.exec(key);
        assert.ok(m, key);
        assert.ok(s.with.includes(m[1]), `${key} is not loaded by ${s.title}`);
        assert.ok(readFileSync(join(solution, m[1], source[m[2]]), "utf8").includes(`id: "${m[2]}"`), key);
      }
    }
  }
});

test("timelines are time-ordered and run 40 to 60 seconds", () => {
  for (const s of preview.scenes) {
    const { messages } = read(root, s.file);
    messages.forEach((m, i) => {
      assert.ok(Number.isInteger(m.at) && m.at >= 0);
      assert.ok((typeof m.gmcp === "string") !== (typeof m.line === "string"), `${s.file} #${i}`);
      if (i) assert.ok(m.at >= messages[i - 1].at, `${s.file} #${i} goes back in time`);
    });
    const end = messages.at(-1).at;
    assert.ok(end >= 40000 && end <= 60000, `${s.file} lasts ${end} ms`);
    assert.ok(messages.some((m) => m.gmcp) && messages.some((m) => m.line));
  }
});

test("controls and buttons are complete", () => {
  for (const c of preview.controls) assert.ok(["slider", "toggle", "select", "text"].includes(c.type) && c.label && c.message && c.path);
  for (const b of preview.buttons) {
    assert.ok(b.label && b.send.length);
    for (const x of b.send) assert.equal(["gmcp", "line", "input"].filter((k) => k in x).length, 1);
  }
});
