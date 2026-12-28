import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FAMILY_COMMANDS, familyOf, settingsFrom, cleanCommand, moveCommand, safeId, splitExits, exitsFromRoom, sectionsOf, buildBar, commandList, COMPASS, MAX_ITEMS, settingsFromFlat, parseCommandLine, SETTING_KEYS, COMMAND_SLOTS } from "../scripts/js/model.js";

const S = settingsFrom(null);
const ID_OK = /^[A-Za-z0-9._-]{1,64}$/;

test("family: MUSH games get WHO in capitals and the inventory alias, others lower case", () => {
  assert.equal(familyOf({ family: "mush" }), "mush");
  assert.equal(familyOf({ family: "lp" }), "mud");
  assert.equal(familyOf(null), "mud");
  assert.deepEqual(FAMILY_COMMANDS.mush.map((c) => c.command), ["look", "inventory", "WHO"]);
  assert.deepEqual(FAMILY_COMMANDS.mud.map((c) => c.command), ["look", "inventory", "who"]);
  assert.match(FAMILY_COMMANDS.mush[1].hint, /\(i\)/);
});

test("settings: bad or missing values fall back; a custom command list is cleaned and capped", () => {
  assert.deepEqual(settingsFrom(null), settingsFrom(undefined));
  const s = settingsFrom({ style: "square", exits: { layout: "wrap" }, commands: { items: [{ label: "Score", command: "score" }, { label: "", command: "x" }, { label: "Bad", command: "" }, null], hidden: ["who", 5] } });
  assert.equal(s.style, "");
  assert.equal(s.exits.layout, "wrap");
  assert.deepEqual(s.commands.items.map((c) => c.id), ["Score"]);
  assert.deepEqual(s.commands.hidden, ["who"]);
  assert.equal(commandList(s, "mush")[0].command, "score");
  assert.equal(commandList(S, "mush")[0].command, "look");
  const many = settingsFrom({ commands: { items: Array.from({ length: 30 }, (_, i) => ({ label: "C" + i, command: "c" + i })) } });
  assert.equal(many.commands.items.length, 12);
});

test("commands: ids are made valid and distinct; reordering is by one place and stops at the ends", () => {
  const used = new Set();
  assert.equal(cleanCommand({ label: "Look", command: "look" }, used).id, "Look");
  assert.equal(cleanCommand({ label: "Look", command: "l" }, used).id, "Look-2");
  const list = ["a", "b", "c"].map((id) => ({ id }));
  assert.deepEqual(moveCommand(list, "c", -1).map((x) => x.id), ["a", "c", "b"]);
  assert.deepEqual(moveCommand(list, "a", -1), list);
  assert.deepEqual(moveCommand(list, "c", 1), list);
  assert.equal(safeId("Admin's Nexus"), "Admin-s-Nexus");
  assert.equal(safeId("!!!"), "x");
  assert.equal(safeId("x".repeat(100)).length, 40);
});

test("compass: the directions that exist, in the order N NE E SE S SW W NW Up Down In Out, with arrows", () => {
  const ex = ["out", "w", "nw", "d", "n", "se", "in", "u"].map((d) => ({ id: d, label: d, command: d, dir: d }));
  const { compass, named } = splitExits(ex);
  assert.deepEqual(compass.map((c) => c.id), ["n", "se", "w", "nw", "u", "d", "in", "out"]);
  assert.deepEqual(compass.slice(0, 2).map((c) => c.icon), ["arrow-n", "arrow-se"]);
  assert.equal(named.length, 0);
  assert.equal(COMPASS.length, 12);
  assert.match(compass[0].hint, /north.*n$/);
});

test("exits: named exits keep their order by name and a locked one stays disabled; a made-up dir is not a compass arrow", () => {
  const { compass, named } = splitExits([{ id: "b", label: "Vault", command: "vault", disabled: true }, { id: "a", label: "Admin's Nexus", command: "an" }, { id: "x", label: "Sideways", command: "sw2", dir: "sideways" }]);
  assert.equal(compass.length, 0);
  assert.deepEqual(named.map((x) => x.label), ["Admin's Nexus", "Sideways", "Vault"]);
});

test("the Room.Info fallback: directions and named exits with aliases, doors and prefix", () => {
  const x = exitsFromRoom({ exits: { n: { id: 1 }, "Admin's Nexus;an;nexus": { id: 2, door: true }, Cobranet: { id: 3, locked: true }, out: 4 } }, "go ");
  const by = Object.fromEntries(x.map((e) => [e.label, e]));
  assert.equal(by.north.dir, "n");
  assert.equal(by["Admin's Nexus"].command, "go an");
  assert.equal(by["Admin's Nexus"].hint, "door");
  assert.equal(by.Cobranet.disabled, true);
  assert.ok(x.every((e) => ID_OK.test(e.id)));
  assert.deepEqual(exitsFromRoom(null), []);
});

const contributed = [{ provider: "c/waypointmu/waypoint-room", id: "exits", title: "Exits", order: 10, items: [{ id: "n", label: "north", command: "n", dir: "n" }, { id: "Cobranet", label: "Cobranet", command: "Cobranet" }] }];

test("sections: commands, compass, exits, then other contributions, sorted; nothing known hides the exit groups", () => {
  const sec = sectionsOf({ settings: S, family: "mush", contributed: [...contributed, { provider: "c/waypointmu/waypoint-chat", id: "pages", title: "Pages", order: 30, items: [{ id: "pg", label: "Pages (2)", command: "+pages" }] }] });
  assert.deepEqual(sec.map((s) => s.id), ["commands", "compass", "exits", "c-waypointmu-waypoint-chat.pages"]);
  assert.deepEqual(sectionsOf({ settings: S, family: "mud" }).map((s) => s.id), ["commands"]);
  assert.deepEqual(sectionsOf({ settings: settingsFrom({ commands: { show: false } }), family: "mud" }), []);
  const fall = sectionsOf({ settings: S, family: "mud", fallbackExits: exitsFromRoom({ exits: { e: 1 } }) });
  assert.deepEqual(fall.map((s) => s.id), ["commands", "compass"]);
  const off = sectionsOf({ settings: settingsFrom({ compass: { show: false }, exits: { show: false } }), family: "mud", contributed });
  assert.deepEqual(off.map((s) => s.id), ["commands"]);
});

test("bar: groups with dividers between, valid distinct ids, the settings entry in the menu, hidden commands moved to the menu", () => {
  const s = settingsFrom({ commands: { hidden: ["who"] }, style: "pills", exits: { layout: "wrap" } });
  const { spec, act } = buildBar({ sections: sectionsOf({ settings: s, family: "mush", contributed }), settings: s });
  const ids = spec.items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((i) => ID_OK.test(i)), ids.join());
  assert.deepEqual(spec.items.filter((i) => i.kind === "divider").length, 2);
  assert.equal(spec.items.find((i) => i.id === "commands.who").menu, true);
  assert.equal(spec.items.find((i) => i.id === "settings").menu, true);
  assert.deepEqual([spec.variant, spec.wrap, spec.fill, spec.caption], ["pills", true, true, undefined]);
  assert.equal(spec.items.find((i) => i.id === "compass.n").icon, "arrow-n");
  assert.equal(spec.items.find((i) => i.id === "commands.look").icon, "look");
  assert.equal(spec.items.find((i) => i.id === "exits.Cobranet").fold, true);
  assert.deepEqual(act.get("commands.look"), { command: "look" });
  assert.deepEqual(act.get("settings"), { settings: true });
  // no item is the divider/spacer of nothing: the first item is a button
  assert.equal(spec.items[0].kind, undefined);
});

test("bar: never more items than the shell takes, and a contributed item without a command routes back to its provider", () => {
  const many = { provider: "p/x", id: "big", title: "Big", order: 5, items: Array.from({ length: 24 }, (_, i) => ({ id: "i" + i, label: "I" + i })) };
  const ex = { provider: "p/room", id: "exits", title: "E", order: 1, items: Array.from({ length: 40 }, (_, i) => ({ id: "x" + i, label: "Exit" + i, command: "x" + i })) };
  const sec = sectionsOf({ settings: S, family: "mud", contributed: [many, many, ex].map((m, i) => ({ ...m, id: m.id + (m === many ? i : "") })) });
  const { spec, act } = buildBar({ sections: sec, settings: S });
  assert.ok(spec.items.length <= MAX_ITEMS);
  const routed = [...act.values()].find((a) => a.contributed);
  assert.equal(routed.contributed.section.provider, "p/x");
});


// what the shell's validator takes (lang/slotspec Parse): label 1-24, hint <= 120, icon <= 32, caption <= 120, ids [A-Za-z0-9._-]{1,64} distinct,
// kind button|divider|spacer, group id, role and hue from the lists, up to 64 items
function validatorTakes(spec) {
  const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, seen = new Set(), errs = [];
  if (spec.items.length > 64) errs.push("too many");
  if ((spec.caption || "").length > 120) errs.push("caption");
  if ((spec.title || "").length > 40) errs.push("title");
  if (spec.density && !["compact", "normal", "comfortable", "touch"].includes(spec.density)) errs.push("density");
  if (spec.height !== undefined && !(Number.isInteger(spec.height) && spec.height >= 22 && spec.height <= 60)) errs.push("height");
  for (const i of spec.items) {
    if (!ID.test(i.id) || seen.has(i.id)) errs.push("id " + i.id);
    seen.add(i.id);
    if (i.kind === "divider" || i.kind === "spacer") continue;
    if (!i.label || [...i.label].length > 24) errs.push("label " + i.label);
    if ((i.hint || "").length > 120 || [...(i.icon || "")].length > 32) errs.push("hint/icon " + i.id);
    if (i.group && !ID.test(i.group)) errs.push("group " + i.group);
    if (i.role && !["primary", "secondary", "ghost", "danger"].includes(i.role)) errs.push("role");
    if (i.hue && !["accent", "tertiary", "quaternary", "ok", "warn", "danger"].includes(i.hue)) errs.push("hue");
  }
  return errs;
}

test("the owner's CobraMUSH room: the bar spec passes the shell's checks (labels of 24, the settings entry too)", () => {
  const room = { name: "OOC Nexus", area: "A very long area name that goes on and on and on and on and on and on and on and on and on and on and on and on and on", exits: { "Admin's Nexus": { id: 1 }, Cobranet: { id: 2 }, "Defunct DSS": { id: 3 }, "KickAss Turbolift": { id: 4 }, Misc: { id: 5 }, "An exit with a very long name indeed;aex": { id: 6 }, n: { id: 7 } } };
  for (const family of ["mush", "mud"]) {
    const fb = exitsFromRoom(room);
    const { spec } = buildBar({ sections: sectionsOf({ settings: S, family, fallbackExits: fb }), settings: S });
    assert.deepEqual(validatorTakes(spec), [], family);
    assert.ok(spec.items.some((i) => i.label === "Defunct DSS"));
    assert.ok(spec.items.some((i) => i.label === "KickAss Turbolift"));
    assert.equal(spec.items.find((i) => i.id === "settings").label, "Settings");
    assert.equal(spec.items.find((i) => i.id === "commands.who").label, "Who");
  }
  const long = buildBar({ sections: sectionsOf({ settings: S, family: "mush", contributed: [{ provider: "c/waypointmu/waypoint-room", id: "exits", title: "Exits", order: 20, items: [{ id: "x", label: "An exit name that is much longer than twenty-four characters", command: "go" }] }] }), settings: S }).spec;
  assert.deepEqual(validatorTakes(long), []);
  const it = long.items.find((i) => i.id === "exits.x");
  assert.equal([...it.label].length, 24);
  assert.match(it.hint, /much longer than twenty-four/); // the full name stays in the tooltip
});

test("every setting combination keeps the spec valid", () => {
  const room = { name: "R", exits: { n: 1, Cobranet: 2 } };
  for (const style of ["", "blocks", "pills"]) for (const layout of ["scroll", "wrap"]) for (const hide of [[], ["look", "who"]]) {
    const s = settingsFrom({ style, exits: { layout }, commands: { hidden: hide } });
    assert.deepEqual(validatorTakes(buildBar({ sections: sectionsOf({ settings: s, family: "mush", fallbackExits: exitsFromRoom(room) }), settings: s }).spec), []);
  }
});

test("settings: the manifest's standard settings are the keys the bar reads, with valid types and defaults", () => {
  const m = JSON.parse(readFileSync(new URL("../mudpackage.json", import.meta.url), "utf8"));
  assert.deepEqual(m.settings.map((x) => x.key), SETTING_KEYS);
  assert.equal(m.settings.filter((x) => x.key.startsWith("command")).length, COMMAND_SLOTS);
  for (const x of m.settings) assert.ok(["bool", "int", "number", "string", "choice", "colour"].includes(x.type), x.key);
  assert.equal(m.attributes["waypointmu-client"].activeByDefault, true);
  // the defaults of the manifest give the default settings
  const flat = Object.fromEntries(m.settings.map((x) => [x.key, x.default]));
  assert.deepEqual(settingsFromFlat(flat), settingsFrom(null));
});

test("settings: flat values become the bar's settings; command lines, hidden names, choices", () => {
  assert.deepEqual(parseCommandLine("Score | score | score"), { label: "Score ", command: " score ", icon: " score" });
  assert.equal(parseCommandLine("  "), null);
  const s = settingsFromFlat({ style: "pills", exitsLayout: "wrap", showCompass: false, exitPrefix: "go ", hiddenCommands: "Who, score", command1: "Look | look | look", command2: "Score = score", command3: "", command4: "bad line without command |" });
  assert.equal(s.style, "pills");
  assert.equal(s.exits.layout, "wrap");
  assert.equal(s.compass.show, false);
  assert.equal(s.prefix, "go ");
  assert.deepEqual(s.commands.items.map((c) => [c.label, c.command, c.icon]), [["Look", "look", "look"], ["Score", "score", undefined]]);
  assert.deepEqual(s.commands.hidden, ["who", "score"]);
  const sec = sectionsOf({ settings: s, family: "mush" });
  assert.deepEqual(sec[0].items.map((i) => [i.label, i.menu]), [["Look", false], ["Score", true]]);
  assert.equal(settingsFromFlat({ style: "theme" }).style, "");
  assert.deepEqual(settingsFromFlat(null), settingsFrom(null));
  // hiding a standard command by its name
  assert.equal(sectionsOf({ settings: settingsFromFlat({ hiddenCommands: "WHO" }), family: "mush" })[0].items.find((i) => i.id === "who").menu, true);
});

test("room and bar together over one bus: the room's exits become the compass and the exits, the bar steps in for the room's own", async () => {
  const { provide, watch } = await import("../../waypoint-contrib/files/lib/contrib.js");
  const { exits } = await import("../../waypoint-room/scripts/js/view.js");
  const { exitSection } = await import("../../waypoint-room/scripts/js/contribute.js");
  const { createModel, reduce } = await import("../../layout-core/files/lib/layout-core.js");
  const subs = new Map(); let n = 0;
  const h = { log: { warn() {} }, events: { on(name, fn) { subs.set(++n, { name, fn }); return n; }, off(i) { subs.delete(i); }, raise(name, ...a) { for (const x of [...subs.values()]) if (x.name === name) x.fn(...a); } } };
  const told = [];
  let handle = null;
  // the room starts first, the bar later (and the other way round below)
  handle = provide("c/waypointmu/waypoint-quickbar/section", "exits", exitSection([]), { host: h, provider: "c/waypointmu/waypoint-room", onConsumer: (v) => told.push([v, typeof handle.consumer]) });
  let got = [];
  watch("c/waypointmu/waypoint-quickbar/section", (l) => { got = l; }, { host: h });
  await Promise.resolve();
  assert.deepEqual(told, [[true, "function"]]);
  assert.equal(handle.consumer(), true);
  const room = reduce(createModel(), "Room.Info", { name: "Nexus", exits: { "Admin's Nexus": 1, Cobranet: 2, "Defunct DSS": 3, "KickAss Turbolift": 4, Misc: 5, ne: 6, n: 7 } }).model.room;
  handle.update(exitSection(exits(room)));
  const sec = sectionsOf({ settings: S, family: "mush", contributed: got });
  assert.deepEqual(sec.map((x) => x.id), ["commands", "compass", "exits"]);
  assert.deepEqual(sec[1].items.map((i) => i.id), ["n", "ne"]);
  assert.deepEqual(sec[2].items.map((i) => i.label), ["Admin's Nexus", "Cobranet", "Defunct DSS", "KickAss Turbolift", "Misc"]);
  assert.deepEqual(validatorTakes(buildBar({ sections: sec, settings: S }).spec), []);
});

test("row height: the settings choose a density or a custom height in 22-60 px, the spec carries it", () => {
  const spec = (flat) => { const s = settingsFromFlat(flat); return buildBar({ sections: sectionsOf({ settings: s, family: "mud" }), settings: s }).spec; };
  assert.equal(spec({}).density, "normal");
  assert.equal(spec({}).height, undefined);
  for (const d of ["compact", "normal", "comfortable", "touch"]) assert.equal(spec({ rowHeight: d }).density, d);
  assert.deepEqual([spec({ rowHeight: "custom", customHeight: 34 }).height, spec({ rowHeight: "custom", customHeight: 34 }).density], [34, undefined]);
  assert.equal(spec({ rowHeight: "custom", customHeight: 5 }).height, 22);
  assert.equal(spec({ rowHeight: "custom", customHeight: 900 }).height, 60);
  assert.equal(spec({ rowHeight: "custom", customHeight: "x" }).height, 30);
  assert.equal(spec({ rowHeight: "huge" }).density, "normal");
  const m = JSON.parse(readFileSync(new URL("../mudpackage.json", import.meta.url), "utf8"));
  const h = m.settings.find((x) => x.key === "customHeight");
  assert.deepEqual([h.type, h.min, h.max, h.default], ["int", 22, 60, 30]);
  assert.deepEqual(m.settings.find((x) => x.key === "rowHeight").choices, ["compact", "normal", "comfortable", "touch", "custom"]);
});

import { HEIGHT_MARKS, heightOf, heightSettings, previewOf, settingsFormSpec, writesFor } from "../scripts/js/settingsform.js";

test("settings form: one slider for the height, named heights are marks, custom ones write rowHeight custom", () => {
  assert.equal(heightOf({ rowHeight: "touch" }), 44);
  assert.equal(heightOf({ rowHeight: "custom", customHeight: 50 }), 50);
  assert.equal(heightOf({ rowHeight: "custom", customHeight: 99 }), 60);
  assert.deepEqual(heightSettings(38), { rowHeight: "comfortable", customHeight: 38 });
  assert.deepEqual(heightSettings(33), { rowHeight: "custom", customHeight: 33 });
  assert.deepEqual(heightSettings(5), { rowHeight: "custom", customHeight: 22 });
  assert.deepEqual(writesFor("height", 44), [["rowHeight", "touch"], ["customHeight", 44]]);
  assert.deepEqual(writesFor("style", "pills"), [["style", "pills"]]);
  assert.equal(HEIGHT_MARKS.length, 4);
});

test("settings form: sections Look, Show and Commands; the spec's keys are the manifest's settings", () => {
  const spec = settingsFormSpec({ rowHeight: "comfortable", style: "blocks" });
  assert.deepEqual(spec.fields.filter((f) => f.kind === "section").map((f) => f.label), ["Look", "Show", "Commands"]);
  const range = spec.fields.find((f) => f.id === "height");
  assert.equal(range.kind, "range");
  assert.equal(range.value, 38);
  assert.equal(range.min, 22);
  assert.equal(range.max, 60);
  const keys = spec.fields.filter((f) => f.id && !["height", "preview"].includes(f.id)).map((f) => f.id);
  for (const k of keys) assert.ok(SETTING_KEYS.includes(k), k);
  assert.equal(spec.fields.find((f) => f.id === "style").value, "blocks");
  assert.equal(spec.package, "c/waypointmu/waypoint-quickbar");
});

test("settings form: the preview is the bar at the chosen look and height: Look, Inventory, Who and an exit", () => {
  const p = previewOf({ rowHeight: "custom", customHeight: 50, style: "pills" });
  assert.equal(p.height, 50);
  assert.equal(p.variant, "pills");
  const labels = p.items.filter((i) => i.label).map((i) => i.label);
  for (const want of ["Look", "Inventory", "Who"]) assert.ok(labels.includes(want), want + " in " + labels);
  assert.ok(labels.some((l) => /north/i.test(l)));
  assert.equal(previewOf({ rowHeight: "touch" }).density, "touch");
  assert.ok(p.items.every((i) => !i.menu));
});

test("exits stay on a row that scrolls, so a narrow screen reaches them", () => {
  const spec = buildBar({ sections: sectionsOf({ settings: S, family: "mud", contributed }), settings: S }).spec;
  assert.equal(spec.items.find((i) => i.id === "exits.Cobranet").fold, undefined);
});
