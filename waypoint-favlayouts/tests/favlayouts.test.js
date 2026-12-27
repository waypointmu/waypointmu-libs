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

test("section: the launcher's order, group and icon", () => {
  const s = f.sectionSpec({ world: "mush", names: ["RP"], usage: {}, applied: "RP", apply() {}, open() {} });
  assert.deepEqual([s.order, s.group, s.heading, s.icon], [20, "Layouts", "Layouts", "layout"]);
  assert.equal(s.id, "recent");
  assert.ok(s.footer.some((i) => i.id === "manage"), "the layout manager stays in the section");
  assert.ok(s.items[0].label && !("icon" in s.items[0]) , "entries take the section's icon");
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
function client({ gplus, fields, legacy = {}, kv = {}, worlds = [{ name: "w" }], perms = () => true, arr = { floats: [{ key: "now" }] }, widgets = null, postFails = 0, storeFails = false }) {
  const logs = [];
  const events = {}, loaded = [], timers = [], handlers = {}, posted = [], fieldSpecs = {}, sections = [], sets = [], cur = { arr };
  const night = { gui: { floats: [{ key: "night" }] } };
  if (!kv.layouts) kv.layouts = { worlds: { w: { Night: night, Old: night } }, imported: { w: true } };
  globalThis.wpmu = {
    perm: { request: async (c) => perms(c) },
    log: { info: (m) => logs.push(["info", String(m)]), warn: (m) => logs.push(["warn", String(m)]), error: (m) => logs.push(["error", String(m)]) },
    store: { kv: { get: async (k) => (kv[k] ? JSON.parse(JSON.stringify(kv[k])) : null), set: async (k, v) => { if (storeFails && k === "layouts") throw new Error("disk full"); kv[k] = JSON.parse(JSON.stringify(v)); } } },
    events: { on: (n, fn) => void (events[n] = fn) },
    timer: { after: (ms, fn) => timers.push(fn), cancel() {} },
    screen: { available: () => true, register: (s) => Object.assign(handlers, s), show: async () => {}, post: (id, m) => { if (postFails > 0) { postFails--; throw new Error("window gone"); } posted.push(m); } },
    world: { gplus: () => gplus },
    worlds: {
      list: () => worlds, getField: (w, id) => fields[w + ":" + id] ?? fields[id] ?? null,
      setField: (w, id, v) => void (fields[id] = v),
      fields: { register: (f) => void (fieldSpecs[f.id] = f) },
    },
    ui: {
      menu: { section: { set: (x) => void sections.push(x) } },
      arrangement: {
        get: () => cur.arr,
        set: (a, o) => loaded.push(o.world + ":" + ((a.floats || [])[0] || {}).key),
        legacy: () => legacy,
      },
    },
  };
  if (widgets) globalThis.wpmu.widgets = { list: () => widgets, set: (w, id, on) => void sets.push(w + ":" + id + ":" + on) };
  else delete globalThis.wpmu.widgets;
  return { events, loaded, timers, handlers, fields, kv, posted, fieldSpecs, sections, sets, cur, logs };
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

// ---- the dock model of today: input mode, regions, package windows, widget sets, relay worlds, game types
const tree = (input, extra = {}) => ({ widgets: JSON.stringify({ v: 1, input, floats: {}, closed: [], collapsed: [], root: { kind: "split", dir: "row", sizes: [0.7, 0.3], kids: [{ kind: "text" }, { kind: "region", id: "right-top", tabs: ["win:waypoint-chat", "win:waypoint-room"], active: "win:waypoint-chat" }] }, ...extra }) });

test("the input bar's mode is part of the layout: pinned, beside the text, floating", () => {
  assert.equal(f.inputModeOf(tree("full")), "pinned");
  assert.equal(f.inputModeOf(tree("text")), "text");
  assert.equal(f.inputModeOf(tree("float")), "float");
  assert.equal(f.inputModeOf({}), "pinned");
  assert.equal(f.deviates(tree("full"), tree("text")), true);
  assert.equal(f.deviates(tree("full"), tree("float")), true);
  assert.equal(f.deviates(tree("full"), tree("full")), false);
  const a = tree("float", { inputBox: { x: 0.2, y: 0.8, w: 0.5, h: 0.08 } }), b = tree("float", { inputBox: { x: 0.2, y: 0.8, w: 0.5, h: 0.08 } });
  assert.equal(f.deviates(a, b), false);
  b.widgets = b.widgets.replace('"x":0.2', '"x":0.5');
  assert.equal(f.deviates(a, b), true, "the floating bar moved");
  assert.equal(f.miniature(tree("float", { inputBox: { x: 0.2, y: 0.8, w: 0.5, h: 0.08 } })).input, "float");
  assert.equal(f.miniature(tree("full")).input, "full");
  assert.match(f.describe(f.miniature(tree("float"))), /floating input bar/);
});

test("regions and package windows: found by id, tabs of unknown packages are kept, not judged", () => {
  const a = tree("full", { floats: { "win:waypoint-vitals": { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }, closed: ["win:waypoint-mapper"] });
  assert.deepEqual(f.regionsOf(a), { "right-top": ["win:waypoint-chat", "win:waypoint-room"] });
  assert.deepEqual(f.widgetIds(a), ["win:waypoint-chat", "win:waypoint-mapper", "win:waypoint-room", "win:waypoint-vitals"]);
  const list = [
    { id: "waypoint-chat", name: "Chat", package: "c/waypointmu/waypoint-chat", installed: true, on: true },
    { id: "w-room", name: "Room", package: "c/waypointmu/waypoint-room", installed: true, on: false },
    { id: "waypoint-vitals", name: "Vitals", package: "c/waypointmu/waypoint-vitals", installed: false, on: false },
  ];
  assert.deepEqual(f.unavailableWindows(a, list).map((u) => [u.id, u.why]), [["win:waypoint-room", "off"], ["win:waypoint-vitals", "not installed"]]);
  assert.deepEqual(f.unavailableWindows(a, null), []);
  assert.deepEqual(f.widgetSetOf(list).map((w) => w.id), ["waypoint-chat"]);
  const plan = f.widgetPlan([{ id: "waypoint-chat" }, { id: "w-room" }, { id: "waypoint-vitals" }, { id: "gone" }], list);
  assert.deepEqual([plan.on, plan.turnOn, plan.missing].map((l) => l.map((x) => x.id)), [["waypoint-chat"], ["w-room"], ["waypoint-vitals", "gone"]]);
  assert.deepEqual(f.widgetPlan([{ id: "waypoint-room" }], list).turnOn.map((x) => x.id), ["w-room"], "a package's last name finds it");
});

const WL = [
  { id: "waypoint-chat", name: "Chat", package: "c/waypointmu/waypoint-chat", installed: true, on: true },
  { id: "waypoint-room", name: "Room", package: "c/waypointmu/waypoint-room", installed: true, on: false },
  { id: "waypoint-vitals", name: "Vitals", package: "c/waypointmu/waypoint-vitals", installed: false, on: false },
];

test("a layout can record the widget set; putting it back asks before switching anything on", async () => {
  const kv = {};
  const c = client({ gplus: null, fields: {}, kv, widgets: WL, arr: tree("text") });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "With", widgets: true }, "w");
  c.handlers.message({ op: "save", name: "Without" }, "w");
  await tick();
  assert.deepEqual(kv.layouts.worlds.w.With.extras.widgets.on.map((x) => x.id), ["waypoint-chat"]);
  assert.equal(kv.layouts.worlds.w.Without.extras, undefined);
  assert.deepEqual(kv.layouts.worlds.w.With.gui, tree("text"), "the input mode is saved");
  // the player turned Room on in another layout, then loads this one with Room wanted
  kv.layouts.worlds.w.With.extras.widgets.on.push({ id: "waypoint-room", name: "Room", package: "c/waypointmu/waypoint-room" }, { id: "waypoint-vitals", name: "Vitals", package: "c/waypointmu/waypoint-vitals" });
  const c2 = client({ gplus: null, fields: {}, kv, widgets: WL, arr: tree("full") });
  await (f.useCairn(await freshCairn()), f.start());
  c2.handlers.message({ op: "load", name: "With" }, "w");
  assert.deepEqual(c2.sets, [], "nothing is switched on by itself");
  c2.handlers.message({ op: "ready" }, "w");
  const v = c2.posted.at(-1);
  assert.deepEqual(v.offer.turnOn.map((x) => x.id), ["waypoint-room"]);
  assert.deepEqual(v.offer.missing.map((x) => x.id), ["waypoint-vitals"]);
  assert.ok(v.notes.some((n) => /Vitals is not installed/.test(n)));
  c2.handlers.message({ op: "widgets-on", ids: ["waypoint-room", "waypoint-chat", "waypoint-vitals"] }, "w");
  assert.deepEqual(c2.sets, ["w:waypoint-room:true"], "only what was offered, only what the player agreed to");
  assert.equal(c2.posted.at(-1).offer, null);
  assert.deepEqual(c2.loaded.length, 1);
});

test("a layout with windows of a package that is not installed or off still applies; the note says so", async () => {
  const kv = { layouts: { worlds: { w: { Chatty: { gui: tree("full") } } }, imported: { w: true } } };
  const c = client({ gplus: null, fields: {}, kv, widgets: WL });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "load", name: "Chatty" }, "w");
  assert.equal(c.loaded.length, 1);
  c.handlers.message({ op: "ready" }, "w");
  assert.deepEqual(c.posted.at(-1).notes.map((n) => n.split(" is ")[0] + "|" + /off|not installed/.exec(n)[0]), ["Room|off"]);
});

test("without ui:widgets (or a widget API) layouts save and load as before", async () => {
  const c = client({ gplus: null, fields: {}, widgets: WL, perms: (cap) => cap !== "ui:widgets" });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "Plain", widgets: true }, "w");
  assert.match(c.posted.at(-1).error, /widgets cannot be read/);
  c.handlers.message({ op: "save", name: "Plain" }, "w");
  assert.equal(c.posted.at(-1).error, undefined);
  assert.equal(c.posted.at(-1).canWidgets, false);
  const d = client({ gplus: null, fields: {} });
  await (f.useCairn(await freshCairn()), f.start());
  d.handlers.message({ op: "load", name: "Night" }, "w");
  assert.equal(d.loaded.length, 1);
});

test("Update: the saved layout becomes what is on screen; the menu offers it once the windows moved", async () => {
  const kv = { layouts: { worlds: { w: { Mine: { gui: tree("full") } } }, general: { Gen: { gui: tree("full") } }, imported: { w: true } } };
  const c = client({ gplus: null, fields: {}, kv, arr: tree("full") });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "load", name: "Mine" }, "w");
  const footer = () => c.sections.at(-1).footer.map((i) => i.id);
  assert.deepEqual(footer(), ["save", "load", "manage"]);
  c.cur.arr = tree("text");
  c.events["arrangement.changed"]({ world: "w" });
  c.timers.at(-1)();
  assert.deepEqual(footer(), ["update", "save", "load", "manage"], "moved: update is offered");
  c.sections.at(-1).footer[0].run();
  await tick();
  assert.deepEqual(kv.layouts.worlds.w.Mine.gui, tree("text"));
  assert.deepEqual(footer(), ["save", "load", "manage"], "custom no more");
  // a general layout: the world that uses it keeps its own copy of the old one
  const c2 = client({ gplus: null, fields: { layout: "Gen" }, kv, worlds: [{ name: "w", id: "w" }, { name: "v", id: "v" }], arr: tree("float") });
  await (f.useCairn(await freshCairn()), f.start());
  c2.handlers.message({ op: "update", name: "Gen" }, "w");
  await tick();
  assert.deepEqual(kv.layouts.general.Gen.gui, tree("float"));
  assert.match(c2.posted.at(-1).done, /Updated/);
  c2.handlers.message({ op: "update", name: "Default (preset)" }, "w");
  assert.match(c2.posted.at(-1).error, /preset/);
  c2.handlers.message({ op: "update", name: "Nope" }, "w");
  assert.match(c2.posted.at(-1).error, /no saved layout/);
});

test("Update keeps a recorded widget set current", async () => {
  const kv = { layouts: { worlds: { w: { Mine: { gui: tree("full"), extras: { widgets: { on: [{ id: "x", name: "X", package: "" }] } } } } }, imported: { w: true } } };
  const c = client({ gplus: null, fields: {}, kv, widgets: WL });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "update", name: "Mine" }, "w");
  await tick();
  assert.deepEqual(kv.layouts.worlds.w.Mine.extras.widgets.on.map((x) => x.id), ["waypoint-chat"]);
  c.handlers.message({ op: "update", name: "Mine", widgets: false }, "w");
  await tick();
  assert.equal(kv.layouts.worlds.w.Mine.extras, undefined);
});

test("a world that follows its layout has it updated after the windows stay still; its own change is not a drag", async () => {
  const kv = { layouts: { worlds: { w: { Mine: { gui: tree("full") } } }, imported: { w: true } } };
  const c = client({ gplus: null, fields: {}, kv, arr: tree("full") });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "load", name: "Mine" }, "w");
  c.handlers.message({ op: "follow", on: true }, "w");
  c.cur.arr = tree("text");
  c.events["arrangement.changed"]({ world: "w" });
  c.timers.at(-1)(); // inside the settle time of the layout's own set
  await tick();
  assert.deepEqual(kv.layouts.worlds.w.Mine.gui, tree("full"), "just applied: not taken for a drag");
  await new Promise((r) => setTimeout(r, 1300));
  c.events["arrangement.changed"]({ world: "w" });
  c.timers.at(-1)();
  await tick();
  assert.deepEqual(kv.layouts.worlds.w.Mine.gui, tree("text"));
});

test("a world a relay holds is kept by its canonical key, whatever tab it is on", async () => {
  const key = "game.example:4201 @home";
  const kv = {};
  const relay = (tab) => [{ name: tab, id: key, group: "@home", game: "game.example:4201", host: "game.example", port: 4201 }];
  let c = client({ gplus: null, fields: {}, kv, worlds: relay("@home/s1"), arr: tree("text") });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "Relayed" }, "@home/s1");
  await tick();
  assert.deepEqual(Object.keys(kv.layouts.worlds[key]), ["Relayed"], "kept under the key, not the tab");
  assert.equal(kv.layouts.assigned[key], "Relayed", "its layout is assigned without a saved-world record");
  assert.equal(c.fields.layout, undefined, "no field was written to a record it does not have");
  // reconnect: a new tab for the same game
  c = client({ gplus: null, fields: {}, kv, worlds: relay("@home/s2") });
  await (f.useCairn(await freshCairn()), f.start());
  c.events["world.connected"]({ name: "@home/s2" });
  c.timers.at(-1)();
  assert.deepEqual(c.loaded, ["@home/s2:undefined"], "the layout follows the game to the new tab");
  c.handlers.message({ op: "ready" }, "@home/s2");
  assert.deepEqual(c.posted.at(-1).layouts.map((l) => l.name), ["Relayed"]);
  // and the game's layout is by host:port, the same for a direct world
  c.handlers.message({ op: "game", name: "Relayed" }, "@home/s2");
  await tick();
  assert.equal(kv.layouts.games["game.example:4201"].name, "Relayed");
});

test("game types: rules by kind then family; the player's over the built-in; widgets are offered, not set", () => {
  assert.equal(f.kindFamily("cobramush"), "mush");
  assert.equal(f.kindFamily("lpmud"), "lp");
  assert.equal(f.kindFamily("mush"), "mush");
  assert.equal(f.kindFamily("nonsense"), "");
  assert.deepEqual(f.typeRule("cobramush", {}).widgets, ["waypoint-chat", "waypoint-room"]);
  assert.equal(f.typeRule("cobramush", {}).builtin, true);
  assert.deepEqual(f.typeRule("circlemud", {}).widgets, ["waypoint-mapper", "waypoint-vitals"]);
  assert.equal(f.typeRule("", {}), null);
  const mine = { mush: { layout: "Day", widgets: ["waypoint-chat"] }, cobramush: { layout: "Night", widgets: [] } };
  assert.deepEqual([f.typeRule("pennmush", mine).layout, f.typeRule("cobramush", mine).layout], ["Day", "Night"]);
  assert.equal(f.typeRule("cobramush", mine).builtin, false);
  assert.deepEqual(f.typeRule("tinymux", { mush: { layout: "", widgets: ["a b", "ok"] } }).widgets, ["a b", "ok"].filter((x) => typeof x === "string"));
});

test("connecting: own layout, then game, then the game type's layout; its widgets are offered", async () => {
  const kv = { layouts: { worlds: {}, general: { Day: { gui: { floats: [{ key: "day" }] } } }, types: { mush: { layout: "Day", widgets: ["waypoint-room"] } }, imported: {} } };
  const worlds = [{ name: "g", id: "1", game: "m:1", gameType: "cobramush" }, { name: "h", id: "2", game: "h:1", gameType: "circlemud" }, { name: "u", id: "3", game: "u:1" }];
  const c = client({ gplus: null, fields: {}, kv, worlds, widgets: WL });
  await (f.useCairn(await freshCairn()), f.start());
  c.events["world.connected"]({ name: "g" });
  c.timers.at(-1)();
  assert.deepEqual(c.loaded, ["g:day"], "a CobraMUSH takes the MUSH family's layout");
  assert.equal(c.fields.layout, undefined, "not assigned to the world");
  c.handlers.message({ op: "ready" }, "g");
  assert.deepEqual(c.posted.at(-1).offer.turnOn.map((x) => x.id), ["waypoint-room"]);
  assert.deepEqual(c.sets, []);
  assert.ok(c.sections.at(-1).footer.some((i) => /Turn on widgets/.test(i.label)));
  // a game of another family has no rule for a layout: nothing applied, its built-in widget suggestion offered
  const before = c.loaded.length;
  c.events["world.connected"]({ name: "h" });
  c.timers.at(-1)();
  assert.equal(c.loaded.length, before);
  // the player tells what an unknown game is
  c.handlers.message({ op: "kind", kind: "pennmush" }, "u");
  await tick();
  assert.equal(kv.layouts.kinds["u:1"], "pennmush");
  c.handlers.message({ op: "kind", kind: "nonsense" }, "u");
  assert.match(c.posted.at(-1).error, /not a game type/);
  c.events["world.connected"]({ name: "u" });
  c.timers.at(-1)();
  assert.equal(c.loaded.at(-1), "u:day");
});

test("a game type's rule: a general layout or a preset only; reset puts the built-in one back", async () => {
  const kv = {};
  const c = client({ gplus: null, fields: {}, kv });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "type-rule", key: "diku", layout: "Night", widgets: [] }, "w");
  assert.match(c.posted.at(-1).error, /general layout or a preset/);
  c.handlers.message({ op: "type-rule", key: "diku", layout: "Compact (preset)", widgets: ["waypoint-mapper", "bad name"] }, "w");
  await tick();
  assert.deepEqual(kv.layouts.types.diku, { layout: "Compact (preset)", widgets: ["waypoint-mapper"] });
  c.handlers.message({ op: "type-rule", key: "nope", layout: "" }, "w");
  assert.match(c.posted.at(-1).error, /not a game type/);
  c.handlers.message({ op: "type-reset", key: "diku" }, "w");
  await tick();
  assert.equal(kv.layouts.types.diku, undefined);
  assert.equal(c.posted.at(-1).rules.find((r) => r.key === "diku").builtin, true);
});

test("/favlayouts update and type", async () => {
  const kv = { layouts: { worlds: { w: { Mine: { gui: tree("full") } } }, imported: { w: true } } };
  const c = client({ gplus: null, fields: {}, kv, worlds: [{ name: "w", id: "w", game: "g:1" }], arr: tree("text") });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "load", name: "Mine" }, "w");
  c.cur.arr = tree("float");
  c.handlers.open("update", "w");
  await tick();
  assert.deepEqual(kv.layouts.worlds.w.Mine.gui, tree("float"));
  c.handlers.open("type cobramush", "w");
  await tick();
  assert.equal(kv.layouts.kinds["g:1"], "cobramush");
});

// ---- relay worlds as the real client lists them (one entry per game on a relay; Name is the tab, ID the key)
const KEY = "startrekkin.net:27027 @Tailscale";
const TAB = "@sq941663338e4d2235/gmy0eobme-5";
const relayEntry = (name, extra = {}) => ({ name, id: KEY, group: "@Tailscale", connected: true, host: "startrekkin.net", port: 27027, game: "startrekkin.net:27027", ...extra });

test("relay: Save on a relay tab keeps the layout under the game's key and shows it", async () => {
  const kv = {};
  const c = client({ gplus: null, fields: {}, kv, worlds: [{ name: "MUSH", id: "MUSH", group: "" }, relayEntry(TAB)], arr: tree("text") });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "Bridge", scope: "world" }, TAB);
  await tick();
  assert.deepEqual(Object.keys(kv.layouts.worlds[KEY]), ["Bridge"]);
  assert.equal(c.posted.at(-1).done, 'Saved "Bridge".');
  assert.deepEqual(c.posted.at(-1).layouts.map((l) => l.name), ["Bridge"]);
  assert.equal(Object.keys(kv.layouts.worlds).some((k) => k.startsWith("@")), false, "nothing under a tab id");
});

test("relay: the selector names a relay world by game and relay, and drops the tabs that are closed", async () => {
  const worlds = [{ name: "MUSH", id: "MUSH", group: "" }, relayEntry("@sq1/old-2", { id: "old.example:1 @Tailscale", game: "old.example:1", connected: false }), relayEntry(TAB)];
  const c = client({ gplus: null, fields: {}, worlds });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "ready" }, TAB);
  const v = c.posted.at(-1);
  assert.deepEqual(v.worlds, ["MUSH", TAB]);
  assert.equal(v.worldLabels[TAB], "startrekkin.net:27027 @Tailscale");
  assert.equal(v.worldLabels.MUSH, "MUSH");
  // a closed tab that is the one being shown stays listed
  c.handlers.message({ op: "ready", world: "@sq1/old-2" }, TAB);
  assert.deepEqual(c.posted.at(-1).worlds, ["MUSH", "@sq1/old-2", TAB]);
});

test("relay: a layout saved on one tab is there on the tab that replaces it", async () => {
  const kv = {};
  let c = client({ gplus: null, fields: {}, kv, worlds: [relayEntry(TAB)], arr: tree("text") });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "Bridge" }, TAB);
  await tick();
  const TAB2 = "@sq941663338e4d2235/gmy0f0000-6";
  c = client({ gplus: null, fields: {}, kv, worlds: [relayEntry(TAB, { connected: false }), relayEntry(TAB2)] });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "ready" }, TAB2);
  assert.deepEqual(c.posted.at(-1).layouts.map((l) => l.name), ["Bridge"]);
});

test("relay: layouts an earlier build kept under a tab id move to the game's key", async () => {
  const kv = { layouts: { worlds: { [TAB]: { Old: { gui: tree("text") } } }, imported: { [TAB]: true }, assigned: { [TAB]: "Old" }, games: { "startrekkin.net:27027": { name: "Old", owner: TAB } } } };
  const c = client({ gplus: null, fields: {}, kv, worlds: [relayEntry(TAB)] });
  await (f.useCairn(await freshCairn()), f.start());
  await tick();
  assert.deepEqual(Object.keys(kv.layouts.worlds), [KEY]);
  assert.deepEqual(Object.keys(kv.layouts.worlds[KEY]), ["Old"]);
  assert.deepEqual([kv.layouts.assigned, kv.layouts.games["startrekkin.net:27027"].owner], [{ [KEY]: "Old" }, KEY]);
  assert.deepEqual(c.logs.filter(([l]) => l !== "info"), []);
});

test("relay: a tab the client does not list cannot be saved to, and the window says so", async () => {
  const kv = {};
  const c = client({ gplus: null, fields: {}, kv, worlds: [{ name: "MUSH", id: "MUSH", group: "" }] });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "Lost" }, "@sq9/gone-1");
  await tick();
  assert.match(c.posted.at(-1).error, /not in the client's list/);
  assert.equal(Object.keys(kv.layouts.worlds).some((k) => k.startsWith("@")), false);
  assert.ok(c.logs.some(([l, m]) => l === "warn" && /not in the client's list/.test(m)), "and it is logged");
});

test("no silent failure: a window that cannot be updated is logged and told what went wrong", async () => {
  const c = client({ gplus: null, fields: {}, worlds: [relayEntry(TAB)], arr: tree("text") });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "Bridge" }, TAB);
  assert.ok(c.posted.some((p) => p.done), "control: a working window gets the result");
  const d = client({ gplus: null, fields: {}, worlds: [relayEntry(TAB)], arr: tree("text"), postFails: 1 });
  await (f.useCairn(await freshCairn()), f.start());
  d.handlers.message({ op: "save", name: "Bridge" }, TAB);
  assert.ok(d.logs.some(([l, m]) => l === "error" && /window could not be updated/.test(m)));
  assert.match(d.posted.at(-1).error, /could not be updated/);
});

test("no silent failure: a store that refuses the layouts is reported in the window", async () => {
  const c = client({ gplus: null, fields: {}, worlds: [relayEntry(TAB)], arr: tree("text"), storeFails: true });
  await (f.useCairn(await freshCairn()), f.start());
  c.handlers.message({ op: "save", name: "Bridge" }, TAB);
  await tick();
  await tick();
  assert.match(c.posted.at(-1).error, /Not stored.*disk full/);
  assert.ok(c.logs.some(([l, m]) => l === "error" && /not saved/.test(m)));
});
