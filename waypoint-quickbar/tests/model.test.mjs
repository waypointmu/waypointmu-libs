import { test } from "node:test";
import assert from "node:assert/strict";
import { FAMILY_COMMANDS, familyOf, settingsFrom, cleanCommand, moveCommand, safeId, splitExits, exitsFromRoom, sectionsOf, buildBar, commandList, captionFor, COMPASS, MAX_ITEMS } from "../scripts/js/model.js";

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
  assert.deepEqual(compass.slice(0, 2).map((c) => c.icon), ["\u2191", "\u2198"]);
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

const contributed = [{ provider: "waypointmu/waypoint-room", id: "exits", title: "Exits", order: 10, items: [{ id: "n", label: "north", command: "n", dir: "n" }, { id: "Cobranet", label: "Cobranet", command: "Cobranet" }] }];

test("sections: commands, compass, exits, then other contributions, sorted; nothing known hides the exit groups", () => {
  const sec = sectionsOf({ settings: S, family: "mush", contributed: [...contributed, { provider: "waypointmu/waypoint-chat", id: "pages", title: "Pages", order: 30, items: [{ id: "pg", label: "Pages (2)", command: "+pages" }] }] });
  assert.deepEqual(sec.map((s) => s.id), ["commands", "compass", "exits", "waypointmu-waypoint-chat.pages"]);
  assert.deepEqual(sectionsOf({ settings: S, family: "mud" }).map((s) => s.id), ["commands"]);
  assert.deepEqual(sectionsOf({ settings: settingsFrom({ commands: { show: false } }), family: "mud" }), []);
  const fall = sectionsOf({ settings: S, family: "mud", fallbackExits: exitsFromRoom({ exits: { e: 1 } }) });
  assert.deepEqual(fall.map((s) => s.id), ["commands", "compass"]);
  const off = sectionsOf({ settings: settingsFrom({ compass: { show: false }, exits: { show: false } }), family: "mud", contributed });
  assert.deepEqual(off.map((s) => s.id), ["commands"]);
});

test("bar: groups with dividers between, valid distinct ids, the settings entry in the menu, hidden commands moved to the menu", () => {
  const s = settingsFrom({ commands: { hidden: ["who"] }, style: "pills", exits: { layout: "wrap" } });
  const { spec, act } = buildBar({ sections: sectionsOf({ settings: s, family: "mush", contributed }), settings: s, caption: captionFor({ name: "Cobranet", area: "OOC Nexus" }) });
  const ids = spec.items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((i) => ID_OK.test(i)), ids.join());
  assert.deepEqual(spec.items.filter((i) => i.kind === "divider").length, 2);
  assert.equal(spec.items.find((i) => i.id === "commands.who").menu, true);
  assert.equal(spec.items.find((i) => i.id === "settings").menu, true);
  assert.deepEqual([spec.variant, spec.wrap, spec.fill, spec.caption], ["pills", true, true, "Cobranet \u00b7 OOC Nexus"]);
  assert.equal(spec.items.find((i) => i.id === "compass.n").icon, "\u2191");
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

test("caption: the room and its area, nothing without a room", () => {
  assert.equal(captionFor(null), "");
  assert.equal(captionFor({ name: "Hall" }), "Hall");
});
