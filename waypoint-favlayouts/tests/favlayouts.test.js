// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import * as f from "../main.js";
import { freshCairn } from "./fresh-cairn.js";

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
  assert.equal(s.title, "Layouts");
  assert.deepEqual(s.items.map((i) => [i.label, i.checked, i.hint]), [["Combat", false, "mush"], ["Compact", false, "mush"], ["RP", true, "mush"]]);
  s.items[2].run();
  s.footer.forEach((i) => i.run());
  assert.deepEqual(calls, [["mush", "RP"], "save", "load", "manage"]);
  assert.deepEqual(s.footer.map((i) => i.label), ["Save Layout...", "Load Layout...", "Manage Layouts..."]);
  assert.deepEqual(f.sectionSpec({ world: "", names: ["x"], usage: {} }).items, []);
});

// start() against a fake client: what a connection does.
function client({ gplus, fields, legacy = {}, kv = {}, worlds = [{ name: "w" }], perms = () => true, arr = { floats: [{ key: "now" }] } }) {
  const events = {}, loaded = [], timers = [], handlers = {}, posted = [], fieldSpecs = {}, sections = [];
  const night = { gui: { floats: [{ key: "night" }] } };
  if (!kv.layouts) kv.layouts = { worlds: { w: { Night: night, Old: night } }, imported: { w: true } };
  globalThis.wpmu = {
    perm: { request: async (c) => perms(c) },
    log: { info() {}, warn() {}, error() {} },
    store: { kv: { get: async (k) => (kv[k] ? JSON.parse(JSON.stringify(kv[k])) : null), set: async (k, v) => void (kv[k] = JSON.parse(JSON.stringify(v))) } },
    events: { on: (n, fn) => void (events[n] = fn) },
    timer: { after: (ms, fn) => timers.push(fn), cancel() {} },
    screen: { available: () => true, register: (s) => Object.assign(handlers, s), show: async () => {}, post: (id, m) => posted.push(m) },
    world: { gplus: () => gplus },
    worlds: {
      list: () => worlds, getField: (w, id) => fields[w + ":" + id] ?? fields[id] ?? null,
      setField: (w, id, v) => void (fields[id] = v),
      fields: { register: (f) => void (fieldSpecs[f.id] = f) },
    },
    ui: {
      menu: { section: { set: (x) => void sections.push(x) } },
      arrangement: {
        get: () => arr,
        set: (a, o) => loaded.push(o.world + ":" + ((a.floats || [])[0] || {}).key),
        legacy: () => legacy,
      },
    },
  };
  return { events, loaded, timers, handlers, fields, kv, posted, fieldSpecs, sections };
}

test("connect: no field, nothing happens", async () => {
  const c = client({ gplus: null, fields: {} });
  await (f.useCairn(await freshCairn()), f.start());
  c.events["world.connected"]({ name: "w" });
  assert.deepEqual([c.loaded, c.timers.length], [[], 0]);
});

test("connect: waits for GMCP+, then applies or yields", async () => {
  for (const [gplus, want] of [[{ views: [] }, ["w:night"]], [{ layout: "game", views: [] }, []]]) {
    const c = client({ gplus, fields: { layout: "Night" } });
    await (f.useCairn(await freshCairn()), f.start());
    c.events["world.connected"]({ name: "w" });
    assert.deepEqual(c.loaded, []);
    c.timers[0]();
    assert.deepEqual(c.loaded, want);
  }
});

test("connect: use my layout anyway applies at once", async () => {
  const c = client({ gplus: { layout: "game", views: [] }, fields: { layout: "Night", anyway: true } });
  await (f.useCairn(await freshCairn()), f.start());
  c.events["world.connected"]({ name: "w" });
  assert.deepEqual(c.loaded, ["w:night"]);
});

test("rename and delete keep the world's Use Layout in step", async () => {
  const c = client({ gplus: null, fields: { layout: "Old" } });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "rename", name: "Old", to: "New" }, "w");
  assert.equal(c.fields.layout, "New");
  c.handlers.message({ op: "remove", name: "New" }, "w");
  assert.equal(c.fields.layout, null);
});

test("layouts an earlier build kept in the client are imported once, every front", async () => {
  const bridge = { gui: { widgets: { v: 1 } }, tui: { corners: "sides" } };
  const kv = { layouts: { worlds: {}, imported: {} } };
  let c = client({ gplus: null, fields: {}, legacy: { Bridge: bridge }, kv });
  await (f.useCairn(await freshCairn()), f.start());
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(kv.layouts.worlds.w, { Bridge: bridge });
  c.handlers.message({ op: "remove", name: "Bridge" }, "w");
  await new Promise((r) => setTimeout(r, 0));
  c = client({ gplus: null, fields: {}, legacy: { Bridge: bridge }, kv });
  await (f.useCairn(await freshCairn()), f.start());
  assert.deepEqual(kv.layouts.worlds.w, {}, "a deleted layout does not come back");
});

test("import and export are the package's own", async () => {
  const c = client({ gplus: null, fields: {} });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "export", name: "Night" }, "w");
  const doc = c.posted.at(-1).doc;
  assert.deepEqual(f.readDoc(doc), { Night: { gui: { floats: [{ key: "night" }] } } });
  c.handlers.message({ op: "import", doc: doc.replace('"Night"', '"Copy"') }, "w");
  assert.deepEqual(c.posted.at(-1).layouts.map((l) => l.name), ["Copy", "Night", "Old"]);
  for (const bad of ["x", "{}", '{"version":1,"profiles":{"a/b":{}}}', '{"version":1,"profiles":{"ok":3}}']) assert.throws(() => f.readDoc(bad), bad);
});

test("picking a layout applies it and tells the dialog to close", async () => {
  const c = client({ gplus: null, fields: {} });
  await (f.useCairn(await freshCairn()), f.start());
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
  await (f.useCairn(await freshCairn()), f.start());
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
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "view", view: "list" }, "w");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(kv.state.view, "list");
  c = client({ gplus: null, fields: {}, kv });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "ready" }, "w");
  assert.equal(c.posted.at(-1).view, "list");
});

// ---- general layouts, per-world assignment, games, Custom
const bar = (x) => ({ gui: { edges: { left: { depth: { frac: x }, slots: [{ tabs: ["map"], shown: "map" }] } } } });
const tick = () => new Promise((r) => setTimeout(r, 0));

test("custom: moves within the tolerance do not count, real ones do; what is on top does not", () => {
  const a = { edges: { left: { depth: { frac: 0.3 }, slots: [{ tabs: ["map", "chat"], shown: "map" }] } }, floats: [{ key: "bag", x: 0.1, y: 0.1, w: 0.3, h: 0.3 }] };
  const b = JSON.parse(JSON.stringify(a));
  b.edges.left.depth.frac = 0.31;
  b.edges.left.slots[0].shown = "chat";
  b.floats[0].x = 0.12;
  assert.equal(f.deviates(a, b), false);
  b.edges.left.depth.frac = 0.4;
  assert.equal(f.deviates(a, b), true);
  const c = JSON.parse(JSON.stringify(a));
  c.panels = { map: { hidden: true } };
  assert.equal(f.deviates(a, c), true, "hidden");
  assert.equal(f.deviates({}, { edges: { left: { slots: [] } } }), false, "an empty edge is no placement");
  const w = (sizes, tabs) => ({ widgets: JSON.stringify({ root: { kind: "split", dir: "row", sizes, kids: [{ kind: "text" }, { kind: "region", tabs }] }, closed: [], floats: {} }) });
  assert.equal(f.deviates(w([0.7, 0.3], ["win:chat"]), w([7, 3], ["win:chat"])), false, "sizes are shares");
  assert.equal(f.deviates(w([0.7, 0.3], ["win:chat"]), w([0.5, 0.5], ["win:chat"])), true);
  assert.equal(f.deviates(w([0.7, 0.3], ["win:chat"]), w([0.7, 0.3], ["win:chat", "win:map"])), true);
});

test("loading a layout on a world makes it that world's layout", async () => {
  const c = client({ gplus: null, fields: {} });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "load", name: "Night" }, "w");
  assert.equal(c.fields.layout, "Night");
});

test("saving asks where: this world or the general layouts", async () => {
  const kv = {};
  const c = client({ gplus: null, fields: {}, kv });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "Mine" }, "w");
  c.handlers.message({ op: "save", name: "Shared", scope: "general" }, "w");
  await tick();
  assert.deepEqual(Object.keys(kv.layouts.worlds.w), ["Night", "Old", "Mine"].filter((n) => kv.layouts.worlds.w[n]));
  assert.ok(kv.layouts.worlds.w.Mine && !kv.layouts.general.Mine);
  assert.ok(kv.layouts.general.Shared && !kv.layouts.worlds.w.Shared);
  assert.equal(c.fields.layout, "Shared", "the layout just saved is the world's");
  assert.deepEqual(c.posted.at(-1).layouts.map((l) => [l.name, l.scope]), [["Mine", "world"], ["Night", "world"], ["Old", "world"], ["Shared", "general"]]);
  c.handlers.message({ op: "save", name: "Shared" }, "w");
  assert.match(c.posted.at(-1).error, /general layout is already called/);
  c.handlers.message({ op: "save", name: "Night", scope: "general" }, "w");
  assert.match(c.posted.at(-1).error, /already has a layout/);
});

test("the World Manager offers the general layouts only (and the world's own choice)", async () => {
  const kv = { layouts: { worlds: { a: { Priv: bar(0.2) }, b: { Other: bar(0.2) } }, general: { Gen: bar(0.3) }, imported: { a: true, b: true } } };
  const c = client({ gplus: null, fields: { layout: "Priv" }, kv, worlds: [{ name: "a", id: "a" }, { name: "b", id: "b" }], arr: bar(0.2).gui });
  await (f.useCairn(await freshCairn()), f.start());
  const labels = (w) => c.fieldSpecs.layout.options(w).map((o) => o.label);
  assert.equal(c.fieldSpecs.layout.label, "Layout");
  assert.deepEqual(labels(""), ["Keep the last one", "Gen", "Default (preset)", "Compact (preset)", "Minimal (preset)"]);
  assert.deepEqual(labels("b"), labels(""), "another world's private layouts are not offered");
  assert.ok(labels("a").includes("Priv (this world)"));
  assert.ok(!labels("a").some((l) => /Custom/.test(l)), "on screen as saved");
  c.fieldSpecs.layout.options("a"); // no throw
});

test("the chosen layout says (Custom) once the arrangement has moved", async () => {
  const kv = { layouts: { worlds: {}, general: { Gen: bar(0.3) }, imported: {} } };
  const c = client({ gplus: null, fields: { layout: "Gen" }, kv, worlds: [{ name: "a", id: "a" }], arr: bar(0.5).gui });
  await (f.useCairn(await freshCairn()), f.start());
  assert.ok(c.fieldSpecs.layout.options("a").some((o) => o.value === "Gen" && o.label === "Gen (Custom)"));
});

test("editing or deleting a general layout leaves worlds that use it a private copy", async () => {
  const kv = { layouts: { worlds: {}, general: { Gen: bar(0.3) }, imported: {} } };
  const c = client({ gplus: null, fields: { layout: "Gen" }, kv, worlds: [{ name: "a", id: "a" }, { name: "b", id: "b" }] });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "remove", name: "Gen" }, "b");
  await tick();
  assert.equal(kv.layouts.general.Gen, undefined);
  assert.deepEqual(kv.layouts.worlds.a.Gen, bar(0.3), "a keeps it");
  assert.equal(kv.layouts.worlds.b.Gen, undefined, "the world it was deleted from does not");
});

test("a game's layout follows the exact game under any world name; the world's own wins", async () => {
  const worlds = [{ name: "x", id: "1", game: "mud.example:4201" }, { name: "my x", id: "2", game: "mud.example:4201" }, { name: "y", id: "3", game: "other:1" }];
  const kv = { layouts: { worlds: { 1: { Night: { gui: { floats: [{ key: "night" }] } } } }, general: { Day: { gui: { floats: [{ key: "day" }] } } }, imported: { 1: true, 2: true, 3: true } } };
  const c = client({ gplus: null, fields: {}, kv, worlds });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "game", name: "Day" }, "x");
  await tick();
  assert.equal(kv.layouts.games["mud.example:4201"].name, "Day");
  c.handlers.message({ op: "game", name: "Nope" }, "x");
  assert.match(c.posted.at(-1).error, /no saved layout/);
  c.events["world.connected"]({ name: "my x" });
  c.timers.at(-1)();
  assert.deepEqual(c.loaded, ["my x:day"]);
  assert.equal(c.fields.layout, undefined, "the world does not take the game's layout as its own");
  c.events["world.connected"]({ name: "y" });
  assert.equal(c.timers.length, 1, "another game: nothing");
  // the world's own layout beats the game's
  c.fields.layout = "Night";
  c.events["world.connected"]({ name: "x" });
  c.timers.at(-1)();
  assert.equal(c.loaded.at(-1), "x:night");
  assert.equal(c.posted.at(-1).gameLayout, "Day");
});

test("a refused ui:client leaves layouts working without the menu; a refused ui:worlds stops it", async () => {
  let c = client({ gplus: null, fields: {}, perms: (cap) => cap !== "ui:client" });
  await (f.useCairn(await freshCairn()), f.start());
  assert.equal(c.sections.length, 0);
  assert.ok(c.fieldSpecs.layout);
  c = client({ gplus: null, fields: {}, perms: (cap) => cap !== "ui:worlds" });
  await (f.useCairn(await freshCairn()), f.start());
  assert.equal(c.fieldSpecs.layout, undefined);
});

test("the section is set again after it was refused, and a throwing set is survived", async () => {
  const c = client({ gplus: null, fields: {} });
  let n = 0;
  globalThis.wpmu.ui.menu.section.set = () => { if (n++ === 0) throw new Error("permission denied"); };
  await (f.useCairn(await freshCairn()), f.start());
  c.events["world.opened"]({ name: "w" });
  assert.equal(n, 2);
});

test("command: -g keeps a layout general", () => {
  assert.deepEqual(f.parseCommand("save -g Big fight"), { verb: "save", name: "Big fight", general: true });
  assert.deepEqual(f.parseCommand("save --general X"), { verb: "save", name: "X", general: true });
});
