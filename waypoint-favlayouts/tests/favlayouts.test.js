// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import * as f from "../main.js";

test("names", () => {
  assert.equal(f.nameProblem("Combat"), "");
  assert.equal(f.nameProblem("Café RP 2"), "");
  for (const bad of ["", "  ", " x", "a/b", "a\\b", "a..b", "a\nb", "x".repeat(65), "default", "compact", "Minimal (preset)"]) {
    assert.notEqual(f.nameProblem(bad), "", JSON.stringify(bad));
  }
});

test("rank: recent first, then most used, then by name, at most 8", () => {
  const usage = { b: { count: 1, last: 20 }, c: { count: 9, last: 10 }, z: { count: 4, last: 0 } };
  assert.deepEqual(f.rank(["a", "b", "c", "z", "k"], usage), ["b", "c", "z", "a", "k"]);
  assert.equal(f.rank([..."abcdefghijkl"], {}).length, 8);
  const many = Object.fromEntries([..."abcdefg"].map((n, i) => [n, { count: i, last: i + 1 }]));
  assert.deepEqual(f.rank([..."abcdefg"], many), ["g", "f", "e", "d", "c", "b", "a"]);
});

test("presets", () => {
  const cur = {
    edges: { left: { depth: { frac: 0.4 }, slots: [{ tabs: ["map"] }] }, right: { depth: { frac: 0.1 }, slots: [{ tabs: ["chat"] }] }, top: { depth: { cells: 9 } } },
    floats: [{ key: "bag" }],
    panels: { vitals: { pinned: true } },
  };
  assert.deepEqual(f.presetProfile("Default", cur), {});
  const c = f.presetProfile("Compact", cur);
  assert.deepEqual([c.edges.left.depth.frac, c.edges.right.depth.frac, c.edges.top.depth.frac], [0.18, 0.1, 0.18]);
  const m = f.presetProfile("Minimal", cur);
  for (const k of ["map", "chat", "bag", "vitals"]) assert.equal(m.panels[k].hiddenByUser, true, k);
  assert.equal(m.panels.vitals.pinned, true);
  assert.equal(cur.edges.left.depth.frac, 0.4, "the input is not changed");
  assert.throws(() => f.presetProfile("Huge", cur));
});

test("command", () => {
  assert.deepEqual(f.parseCommand(""), { verb: "manage", name: "" });
  assert.deepEqual(f.parseCommand(" SAVE  Big fight "), { verb: "save", name: "Big fight" });
  assert.deepEqual(f.parseCommand("load"), { verb: "load", name: "" });
});

test("GMCP+ worlds keep their own screens unless told otherwise", () => {
  assert.equal(f.yields(null, false), false);
  assert.equal(f.yields({ active: true, layout: null, views: [] }, false), false);
  assert.equal(f.yields({ active: true, layout: "game", views: [] }, false), true);
  assert.equal(f.yields({ active: true, layout: null, views: [{ id: "map" }] }, false), true);
  assert.equal(f.yields({ active: true, layout: "game", views: [] }, true), false);
});

test("section: checkmark, hint, footer", () => {
  const calls = [];
  const s = f.sectionSpec({ world: "mush", names: ["RP", "Combat", "Compact (preset)"], usage: {}, applied: "RP",
    apply: (...a) => calls.push(a), open: (m) => calls.push(m) });
  assert.equal(s.title, "Recent");
  assert.deepEqual(s.items.map((i) => [i.label, i.checked, i.hint]), [["Combat", false, "mush"], ["Compact", false, "mush"], ["RP", true, "mush"]]);
  s.items[2].run();
  s.footer.forEach((i) => i.run());
  assert.deepEqual(calls, [["mush", "RP"], "save", "load", "manage"]);
  assert.deepEqual(s.footer.map((i) => i.label), ["Save Layout...", "Load Layout...", "Manage Layouts..."]);
  assert.deepEqual(f.sectionSpec({ world: "", names: ["x"], usage: {} }).items, []);
});

// start() against a fake client: what a connection does.
function client({ gplus, fields }) {
  const events = {}, loaded = [], timers = [], handlers = {};
  globalThis.wpmu = {
    perm: { request: async () => true },
    log: { info() {}, warn() {}, error() {} },
    store: { kv: { get: async () => null, set: async () => {} } },
    events: { on: (n, fn) => void (events[n] = fn) },
    timer: { after: (ms, fn) => timers.push(fn), cancel() {} },
    screen: { available: () => true, register: (s) => Object.assign(handlers, s), show: async () => {}, post() {} },
    world: { gplus: () => gplus },
    worlds: {
      list: () => [{ name: "w" }], getField: (w, id) => fields[id] ?? null,
      setField: (w, id, v) => void (fields[id] = v),
      fields: { register() {} },
    },
    ui: {
      menu: { section: { set() {} } },
      layouts: {
        list: () => ["Night"], save() {}, remove() {},
        load: (n, o) => loaded.push(o.world + ":" + n),
        export: (n) => ({ version: 1, profiles: { [n]: { gui: {} } } }),
        import: (d) => Object.keys(d.profiles),
      },
    },
  };
  return { events, loaded, timers, handlers, fields };
}

test("connect: no field, nothing happens", async () => {
  const c = client({ gplus: null, fields: {} });
  await f.start();
  c.events["world.connected"]({ name: "w" });
  assert.deepEqual([c.loaded, c.timers.length], [[], 0]);
});

test("connect: waits for GMCP+, then applies or yields", async () => {
  for (const [gplus, want] of [[{ views: [] }, ["w:Night"]], [{ layout: "game", views: [] }, []]]) {
    const c = client({ gplus, fields: { layout: "Night" } });
    await f.start();
    c.events["world.connected"]({ name: "w" });
    assert.deepEqual(c.loaded, []);
    c.timers[0]();
    assert.deepEqual(c.loaded, want);
  }
});

test("connect: use my layout anyway applies at once", async () => {
  const c = client({ gplus: { layout: "game", views: [] }, fields: { layout: "Night", anyway: true } });
  await f.start();
  c.events["world.connected"]({ name: "w" });
  assert.deepEqual(c.loaded, ["w:Night"]);
});

test("rename and delete keep the world's Use Layout in step", async () => {
  const c = client({ gplus: null, fields: { layout: "Old" } });
  await f.start();
  c.handlers.message({ op: "rename", name: "Old", to: "New" }, "w");
  assert.equal(c.fields.layout, "New");
  c.handlers.message({ op: "remove", name: "New" }, "w");
  assert.equal(c.fields.layout, null);
});
