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
function client({ gplus, fields, legacy = {}, kv = {} }) {
  const events = {}, loaded = [], timers = [], handlers = {}, posted = [];
  const night = { gui: { floats: [{ key: "night" }] } };
  if (!kv.layouts) kv.layouts = { worlds: { w: { Night: night, Old: night } }, imported: { w: true } };
  globalThis.wpmu = {
    perm: { request: async () => true },
    log: { info() {}, warn() {}, error() {} },
    store: { kv: { get: async (k) => (kv[k] ? JSON.parse(JSON.stringify(kv[k])) : null), set: async (k, v) => void (kv[k] = JSON.parse(JSON.stringify(v))) } },
    events: { on: (n, fn) => void (events[n] = fn) },
    timer: { after: (ms, fn) => timers.push(fn), cancel() {} },
    screen: { available: () => true, register: (s) => Object.assign(handlers, s), show: async () => {}, post: (id, m) => posted.push(m) },
    world: { gplus: () => gplus },
    worlds: {
      list: () => [{ name: "w" }], getField: (w, id) => fields[id] ?? null,
      setField: (w, id, v) => void (fields[id] = v),
      fields: { register() {} },
    },
    ui: {
      menu: { section: { set() {} } },
      arrangement: {
        get: () => ({ floats: [{ key: "now" }] }),
        set: (a, o) => loaded.push(o.world + ":" + ((a.floats || [])[0] || {}).key),
        legacy: () => legacy,
      },
    },
  };
  return { events, loaded, timers, handlers, fields, kv, posted };
}

test("connect: no field, nothing happens", async () => {
  const c = client({ gplus: null, fields: {} });
  await f.start();
  c.events["world.connected"]({ name: "w" });
  assert.deepEqual([c.loaded, c.timers.length], [[], 0]);
});

test("connect: waits for GMCP+, then applies or yields", async () => {
  for (const [gplus, want] of [[{ views: [] }, ["w:night"]], [{ layout: "game", views: [] }, []]]) {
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
  assert.deepEqual(c.loaded, ["w:night"]);
});

test("rename and delete keep the world's Use Layout in step", async () => {
  const c = client({ gplus: null, fields: { layout: "Old" } });
  await f.start();
  c.handlers.message({ op: "rename", name: "Old", to: "New" }, "w");
  assert.equal(c.fields.layout, "New");
  c.handlers.message({ op: "remove", name: "New" }, "w");
  assert.equal(c.fields.layout, null);
});

test("layouts an earlier build kept in the client are imported once, every front", async () => {
  const bridge = { gui: { widgets: { v: 1 } }, tui: { corners: "sides" } };
  const kv = { layouts: { worlds: {}, imported: {} } };
  let c = client({ gplus: null, fields: {}, legacy: { Bridge: bridge }, kv });
  await f.start();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(kv.layouts.worlds.w, { Bridge: bridge });
  c.handlers.message({ op: "remove", name: "Bridge" }, "w");
  await new Promise((r) => setTimeout(r, 0));
  c = client({ gplus: null, fields: {}, legacy: { Bridge: bridge }, kv });
  await f.start();
  assert.deepEqual(kv.layouts.worlds.w, {}, "a deleted layout does not come back");
});

test("import and export are the package's own", async () => {
  const c = client({ gplus: null, fields: {} });
  await f.start();
  c.handlers.message({ op: "export", name: "Night" }, "w");
  const doc = c.posted.at(-1).doc;
  assert.deepEqual(f.readDoc(doc), { Night: { gui: { floats: [{ key: "night" }] } } });
  c.handlers.message({ op: "import", doc: doc.replace('"Night"', '"Copy"') }, "w");
  assert.deepEqual(c.posted.at(-1).layouts.map((l) => l.name), ["Copy", "Night", "Old"]);
  for (const bad of ["x", "{}", '{"version":1,"profiles":{"a/b":{}}}', '{"version":1,"profiles":{"ok":3}}']) assert.throws(() => f.readDoc(bad), bad);
});

test("picking a layout applies it and tells the dialog to close", async () => {
  const c = client({ gplus: null, fields: {} });
  await f.start();
  assert.equal(c.handlers.present, "dialog");
  c.handlers.message({ op: "load", name: "Night" }, "w");
  assert.deepEqual(c.loaded, ["w:night"]);
  assert.equal(c.posted.at(-1).close, true);
  c.handlers.message({ op: "load", name: "Nope" }, "w");
  assert.equal(c.posted.at(-1).close, undefined);
});

// ---- miniatures and Duplicate
const region = (tabs, active) => ({ kind: "region", id: "r", tabs, active });
const text = { kind: "text" };
const round = (cells) => cells.map((c) => [c.text ? "text" : c.names.join("+"), ...[c.x, c.y, c.w, c.h].map((v) => Math.round(v * 100) / 100)]);

test("miniature: nested splits become boxes; empty and closed regions take no room", () => {
  const m = f.miniature({ widgets: { v: 1, input: "full", closed: ["win:map"], floats: {}, root: { kind: "split", dir: "row", sizes: [0.2, 0.6, 0.2], kids: [
    region(["win:map"]),
    text,
    { kind: "split", dir: "col", sizes: [0.25, 0.25, 0.5], kids: [region(["win:vitals"]), region([]), region(["gp:ship/status", "win:cargo"], "win:cargo")] },
  ] } } });
  assert.equal(m.input, "full");
  assert.deepEqual(round(m.cells), [["text", 0, 0, 0.75, 1], ["Vitals", 0.75, 0, 0.25, 0.33], ["Cargo+Status", 0.75, 0.33, 0.25, 0.67]]);
  assert.equal(f.describe(m), "Vitals, Cargo, Status right");
});

test("miniature: sides, floats and words", () => {
  const m = f.miniature({ widgets: { floats: { "win:map": { x: 0.9, y: 0.1, w: 0.3, h: 0.4 }, "win:gone": { x: 0, y: 0, w: 0.5, h: 0.5 } }, closed: ["win:gone"], root: { kind: "split", dir: "col", sizes: [0.7, 0.3], kids: [
    { kind: "split", dir: "row", sizes: [0.25, 0.75], kids: [region(["win:who"]), text] },
    region(["win:chat"]),
  ] } } });
  assert.deepEqual(m.floats, [{ x: 0.7, y: 0.1, w: 0.3, h: 0.4, names: ["Map"] }]);
  assert.equal(f.describe(m), "Who left \u00b7 Chat bottom \u00b7 Map floating");
});

test("miniature: docked panel edges without a widget tree; hidden panels left out", () => {
  const m = f.miniature({ edges: { left: { depth: { frac: 0.25 }, slots: [{ tabs: ["map"] }] }, top: { depth: { frac: 0.2 }, slots: [{ tabs: ["clock"] }] } }, panels: { clock: { hidden: true } } });
  assert.deepEqual(round(m.cells), [["Map", 0, 0, 0.25, 1], ["text", 0.25, 0, 0.75, 1]]);
});

test("miniature: unknown or empty is the game text alone", () => {
  for (const a of [null, undefined, {}, 7, { widgets: "nope" }, { widgets: { root: { kind: "weird" } } }, { widgets: { root: text } }]) {
    const m = f.miniature(a);
    assert.deepEqual(round(m.cells), [["text", 0, 0, 1, 1]], JSON.stringify(a));
    assert.equal(f.describe(m), "Just the game text");
  }
});

test("copy names are free and within the length rule", () => {
  assert.equal(f.copyName("Combat", ["Combat"]), "Combat copy");
  assert.equal(f.copyName("Combat", ["Combat", "Combat copy", "Combat copy 2"]), "Combat copy 3");
  const long = f.copyName("x".repeat(64), []);
  assert.equal(f.nameProblem(long), "");
});

test("duplicate copies every front under a new name and leaves the one in use alone", async () => {
  const both = { gui: { floats: [{ key: "a" }] }, tui: { corners: "sides" } };
  const kv = { layouts: { worlds: { w: { Night: both } }, imported: { w: true } } };
  const c = client({ gplus: null, fields: {}, kv });
  await f.start();
  c.handlers.message({ op: "duplicate", name: "Night" }, "w");
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(kv.layouts.worlds.w["Night copy"], both);
  assert.deepEqual(c.posted.at(-1).layouts.map((l) => l.name), ["Night", "Night copy"]);
  assert.equal(c.posted.at(-1).applied, "");
  c.handlers.message({ op: "duplicate", name: "Nope" }, "w");
  assert.match(c.posted.at(-1).error, /no saved layout/);
});

test("the view is remembered", async () => {
  const kv = {};
  let c = client({ gplus: null, fields: {}, kv });
  await f.start();
  c.handlers.message({ op: "view", view: "list" }, "w");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(kv.state.view, "list");
  c = client({ gplus: null, fields: {}, kv });
  await f.start();
  c.handlers.message({ op: "ready" }, "w");
  assert.equal(c.posted.at(-1).view, "list");
});
