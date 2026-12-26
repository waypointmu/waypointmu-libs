// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { exits, group, rowText, itemCommand, settingsFrom, splitAliases, view, bindings, DEFAULTS } from "../scripts/js/view.js";
import { createBar, BAR_ID } from "../scripts/js/bar.js";
import { createModel, reduce } from "../../layout-core/files/lib/layout-core.js";

const feed = (...messages) => messages.reduce((m, [name, data]) => reduce(m, name, data).model, createModel());
const NEXUS = ["Room.Info", { area: "OOC Nexus", exits: { "Admin's Nexus": 1876, Cobranet: 850, "Defunct DSS": 85 } }];
const ITEMS = ["Char.Items.List", { items: [{ id: "5981", name: "A bar of gold pressed latinum" }, { id: "4681", name: "A badge" }, { id: "4682", name: "A badge" }] }];

test("exits: directions first in compass order, then names alphabetically", () => {
  const m = feed(["Room.Info", { name: "X", exits: { out: 1, "Zed Lane": 2, west: 3, North: 4, down: 5, "Alpha Gate": 6, e: 7 } }]);
  assert.deepEqual(exits(m.room).map((x) => x.id), ["n", "e", "w", "d", "out", "Alpha-Gate", "Zed-Lane"]);
});
test("exits: a direction is labelled with its word and sends the short form, even with a prefix", () => {
  const x = exits(feed(["Room.Info", { exits: { n: 1, se: 2 } }]).room, { ...DEFAULTS, prefix: "go " });
  assert.deepEqual(x.map((e) => [e.label, e.command]), [["north", "n"], ["southeast", "se"]]);
});
test("exits: a named exit sends its name, with the prefix when one is set", () => {
  const m = feed(NEXUS);
  assert.deepEqual(exits(m.room).map((e) => [e.label, e.command]), [["Admin's Nexus", "Admin's Nexus"], ["Cobranet", "Cobranet"], ["Defunct DSS", "Defunct DSS"]]);
  assert.equal(exits(m.room, { ...DEFAULTS, prefix: "go " })[1].command, "go Cobranet");
});
test("exits: an alias list gives the first name as label and the shortest alias as command", () => {
  assert.deepEqual(splitAliases("Admin's Nexus;an;nexus"), { label: "Admin's Nexus", command: "an" });
  assert.deepEqual(splitAliases("Plain"), { label: "Plain", command: "Plain" });
  const x = exits(feed(["Room.Info", { exits: { "Admin's Nexus;an;nexus": 1 } }]).room, { ...DEFAULTS, prefix: "go " });
  assert.deepEqual([x[0].label, x[0].command], ["Admin's Nexus", "go an"]);
});
test("exits: doors, locks and closed doors give a hint; a locked one is disabled", () => {
  const m = feed(["Room.Info", { exits: { n: { id: 1, name: "oak door" }, e: { id: 2, flags: ["closed"] }, s: { id: 3, flags: ["locked"] }, w: 4 } }]);
  const x = Object.fromEntries(exits(m.room).map((e) => [e.id, e]));
  assert.deepEqual([x.n.hint, x.n.disabled], ["door", false]);
  assert.deepEqual([x.e.hint, x.e.disabled], ["closed", false]);
  assert.deepEqual([x.s.hint, x.s.disabled], ["locked", true]);
  assert.deepEqual([x.w.hint, x.w.disabled], ["", false]);
});
test("exits: long names are cut to 24 characters", () => {
  const x = exits(feed(["Room.Info", { exits: { "A very very long exit name indeed": 1 } }]).room);
  assert.equal(x[0].label.length, 24);
  assert.ok(x[0].label.endsWith("\u2026"));
});

test("items: the real CobraMUSH list has no location and is the inventory", () => {
  const m = feed(ITEMS);
  assert.equal(m.items.inv.length, 3);
  assert.deepEqual(group(m.items.inv).map(rowText), ["A bar of gold pressed latinum", "A badge (x2)"]);
});
test("items: add and remove keep working without a location", () => {
  let m = feed(ITEMS, ["Char.Items.Add", { item: { id: "7", name: "A data pad" } }]);
  assert.equal(m.items.inv.length, 4);
  m = reduce(m, "Char.Items.Remove", { item: { id: "7" } }).model;
  assert.equal(m.items.inv.length, 3);
});
test("items: the click command is the setting and the item name", () => {
  assert.equal(itemCommand(DEFAULTS, "A badge"), "look A badge");
  assert.equal(itemCommand(settingsFrom({ itemCmd: "examine" }), "A badge"), "examine A badge");
});
test("settings: bad or missing values fall back to the defaults", () => {
  assert.deepEqual(settingsFrom(null), { bar: false, prefix: "", itemCmd: "look" });
  assert.deepEqual(settingsFrom({ v: 2, bar: "no", prefix: 3, itemCmd: "  " }), { bar: false, prefix: "", itemCmd: "look" });
  assert.deepEqual(settingsFrom({ v: 2, bar: true, prefix: "go ", itemCmd: "exam" }), { bar: true, prefix: "go ", itemCmd: "exam" });
});
test("settings: the legacy exits row is off by default, and an old saved bar:true is not honoured", () => {
  assert.equal(DEFAULTS.bar, false);
  assert.equal(settingsFrom({ bar: true, prefix: "go " }).bar, false);
  assert.equal(settingsFrom({ bar: true, prefix: "go " }).prefix, "go ");
  assert.equal(settingsFrom({ v: 2, bar: true }).bar, true);
});

test("view: nothing before the game sends something for it", () => {
  assert.equal(view(createModel()), null);
  assert.equal(view(feed(["Char.Vitals", { hp: 4 }])), null);
});
test("view: each part appears only with data", () => {
  const room = view(feed(NEXUS));
  assert.deepEqual([room.hasRoom, room.hasInv], [true, false]);
  const inv = view(feed(ITEMS));
  assert.deepEqual([inv.hasRoom, inv.hasInv, inv.invCount], [false, true, 3]);
  assert.equal(bindings(inv, "room", DEFAULTS).pane.inv, true);
  const both = bindings(view(feed(NEXUS, ITEMS)), "inv", DEFAULTS);
  assert.deepEqual([both.tabbed, both.pane.inv, both.inv.tab], [true, true, "Inventory (3)"]);
});
test("view: players are listed without yourself", () => {
  const v = view(feed(NEXUS, ["Room.Players", [{ fullname: "Nveid", name: "Nveid" }, { name: "Me", fullname: "Me" }]]), DEFAULTS, "Me");
  assert.deepEqual(v.players, ["Nveid"]);
  assert.equal(bindings(v, "room", DEFAULTS).room.players, "Here: Nveid");
});

// the bar, against a stub of wpmu.ui.bar
function rig({ failWith } = {}) {
  const calls = [], sent = [];
  const api = {
    set: (id, spec) => { calls.push(["set", id, spec]); if (failWith) throw new Error(failWith); },
    remove: (id) => { calls.push(["remove", id]); },
  };
  const bar = createBar({ bar: () => api, send: (l) => sent.push(l), log: () => {} });
  return { calls, sent, bar };
}
const list = (settings = DEFAULTS) => exits(feed(NEXUS).room, settings);

test("bar: one button per exit, with the bar contract's fields", () => {
  const { calls, bar } = rig();
  bar.sync(list(), true);
  assert.equal(calls.length, 1);
  const [, id, spec] = calls[0];
  assert.equal(id, BAR_ID);
  assert.deepEqual(spec.items.map((i) => i.label), ["Admin's Nexus", "Cobranet", "Defunct DSS"]);
  assert.ok(spec.items.every((i) => typeof i.run === "function" && i.label.length <= 24));
});
test("bar: a click sends the move command", () => {
  const { calls, sent, bar } = rig();
  bar.sync(list({ ...DEFAULTS, prefix: "go " }), true);
  calls[0][2].items[1].run();
  assert.deepEqual(sent, ["go Cobranet"]);
});
test("bar: set is called again only when the exits change", () => {
  const { calls, bar } = rig();
  bar.sync(list(), true); bar.sync(list(), true); bar.sync(list(), true);
  assert.equal(calls.length, 1);
  bar.sync(exits(feed(["Room.Info", { exits: { n: 1 } }]).room), true);
  assert.equal(calls.length, 2);
  bar.sync(exits(feed(["Room.Info", { exits: { n: 1 } }]).room), true);
  assert.equal(calls.length, 2);
});
test("bar: no exits, the setting off, or a clear removes it once", () => {
  const { calls, bar } = rig();
  bar.sync(list(), true);
  bar.sync([], true);
  bar.sync([], true);
  assert.deepEqual(calls.map((c) => c[0]), ["set", "remove"]);
  bar.sync(list(), true);
  bar.sync(list(), false);
  bar.clear();
  assert.deepEqual(calls.map((c) => c[0]), ["set", "remove", "set", "remove"]);
});
test("bar: more than 32 exits are cut to 32", () => {
  const many = {};
  for (let i = 0; i < 40; i++) many["Exit " + String(i).padStart(2, "0")] = i;
  const { calls, bar } = rig();
  bar.sync(exits(feed(["Room.Info", { exits: many }]).room), true);
  assert.equal(calls[0][2].items.length, 32);
});
test("bar: disabled and hint pass through", () => {
  const m = feed(["Room.Info", { exits: { s: { id: 3, flags: ["locked"] } } }]);
  const { calls, bar } = rig();
  bar.sync(exits(m.room), true);
  const it = calls[0][2].items[0];
  assert.deepEqual([it.hint, it.disabled, it.label], ["locked", true, "south"]);
});
test("bar: 'not available on this front end' is swallowed and the bar is never asked again", () => {
  const { calls, bar } = rig({ failWith: "not available on this front end" });
  bar.sync(list(), true);
  assert.equal(bar.dead(), true);
  bar.sync(exits(feed(["Room.Info", { exits: { n: 1 } }]).room), true);
  bar.clear();
  assert.equal(calls.length, 1);
});
test("bar: the same message returned or rejected is swallowed too", async () => {
  for (const make of [() => "not available on this front end", () => Promise.reject(new Error("not available on this front end"))]) {
    const bar = createBar({ bar: () => ({ set: make, remove: () => {} }), send: () => {} });
    bar.sync(list(), true);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(bar.dead(), true);
  }
});
test("bar: a host with no bar at all does nothing", () => {
  const bar = createBar({ bar: () => undefined, send: () => {} });
  bar.sync(list(), true);
  bar.clear();
  assert.equal(bar.dead(), true);
});
test("bar: another error is logged and the bar may be tried again later", () => {
  const logs = [];
  let n = 0;
  const bar = createBar({ bar: () => ({ set: () => { if (n++ === 0) throw new Error("boom"); }, remove: () => {} }), send: () => {}, log: (l, t) => logs.push(t) });
  bar.sync(list(), true);
  assert.equal(bar.dead(), false);
  assert.match(logs[0], /boom/);
});

test("exits: ids are valid button ids even for names with quotes and spaces, and stay distinct", () => {
  const m = feed(["Room.Info", { exits: { "Admin's Nexus": 1, "Admin s Nexus": 2, "!!!": 3 } }]);
  const ids = exits(m.room).map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[A-Za-z0-9._-]{1,64}$/);
});

// The layout may use only style roles of the shared widget vocabulary (ui/widget-roles.json): an unknown word makes
// the whole role an ARIA role and the part is drawn as a plain box (exit chips ran off the edge that way).
import { readFileSync } from "node:fs";
const ROLES = new Set(["widget", "card", "section", "identity", "meters", "danger", "title", "dim", "strong", "badge", "avatar", "members",
  "health", "mana", "moves", "xp", "foe", "percent", "low", "chat", "tabs", "tab", "on", "muted", "actions", "quiet", "say", "messages",
  "mapper", "tools", "where", "map", "hue0", "hue1", "hue2", "hue3", "hue4", "hue5"]);
test("the room layout uses only shared style roles, and its exits wrap as a row of quiet buttons", () => {
  const xml = readFileSync(new URL("../widgets/room.layout.xml", import.meta.url), "utf8");
  for (const m of xml.matchAll(/\sstyle="([^"]*)"/g)) for (const w of m[1].split(/\s+/)) assert.ok(ROLES.has(w), "unknown style role " + w);
  assert.match(xml, /<hbox id="exits" style="actions"\/>/);
  assert.match(xml, /id="invempty"/);
  const main = readFileSync(new URL("../scripts/js/main.js", import.meta.url), "utf8");
  for (const m of main.matchAll(/role: "([^"]*)"/g)) for (const w of m[1].split(/\s+/)) if (w !== "room") assert.ok(ROLES.has(w), "unknown role " + w);
});

import { exitSection, POINT } from "../scripts/js/contribute.js";
test("contribution: the exits as data for the Quick Actions Bar, directions carry their short form", () => {
  const x = exits(feed(["Room.Info", { exits: { n: 1, "Admin's Nexus": 2, Vault: { id: 3, flags: ["locked"] } } }]).room);
  const s = exitSection(x);
  assert.equal(POINT, "c/waypointmu/waypoint-quickbar/section");
  assert.deepEqual(s.items.map((i) => [i.id, i.dir]), [["n", "n"], ["Admin-s-Nexus", undefined], ["Vault", undefined]]);
  assert.equal(s.items[2].disabled, true);
  assert.equal(s.items[2].hint, "locked");
  assert.deepEqual(exitSection(null).items, []);
});
test("settings pane: Quick Actions Bar owns the bar and the prefix when it is there", () => {
  assert.deepEqual([bindings(null, "settings", DEFAULTS).set.own, bindings(null, "settings", DEFAULTS).set.moved], [true, false]);
  assert.deepEqual([bindings(null, "settings", DEFAULTS, "", true).set.own, bindings(null, "settings", DEFAULTS, "", true).set.moved], [false, true]);
});
