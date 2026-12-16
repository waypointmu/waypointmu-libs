import { test } from "node:test";
import assert from "node:assert/strict";
import { MapData } from "../lib/mapdata.js";
import { createTracker, findCell } from "../lib/place.js";
import { relayout } from "../lib/relayout.js";
import { route } from "../lib/path.js";
import { compass, headingOf, lengthOf, MAX_LENGTH } from "../lib/dirs.js";
import { areaScene, sidesOf } from "../lib/scene.js";
import { reduce, reduceMsdp, resetSession } from "../../layout-core/files/lib/layout-core.js";

const exit = (v) => (typeof v === "object" && v !== null ? { door: false, locked: false, closed: false, ...v } : { to: v, door: false, locked: false, closed: false });
const seen = (id, exits) => ({ id, name: `Room ${id}`, area: "Ship", x: null, y: null, z: null, terrain: "", environment: "",
  exits: Object.fromEntries(Object.entries(exits).map(([k, v]) => [k, exit(v)])) });
const rig = () => { const m = new MapData(); return { m, t: createTracker(() => m) }; };
const xy = (m, id) => { const r = m.get(id); return [r.x, r.y]; };
const walk = (t, ...rooms) => rooms.forEach(([id, exits]) => t.room(seen(id, exits)));

test("ship directions read as compass directions, long and short", () => {
  const want = { fore: "n", Forward: "n", f: "n", aft: "s", a: "s", port: "w", p: "w", starboard: "e", sb: "e",
    "fore-port": "nw", fp: "nw", "fore starboard": "ne", fsb: "ne", "aft-port": "sw", ap: "sw", "aft-starboard": "se", asb: "se", north: "n", TF: null, in: null };
  for (const [k, v] of Object.entries(want)) assert.equal(compass(k), v, k);
});

test("a heading comes from dir first, then the name; a special exit has none", () => {
  assert.equal(headingOf("TF", {}), null);
  assert.equal(headingOf("TF", { dir: "port" }), "w");
  assert.equal(headingOf("e", { dir: "aft" }), "s");
  assert.equal(headingOf("aft", { special: true }), null);
  assert.equal(headingOf("aft", { special: true, dir: "aft" }), "s");
});

test("lengths are bounded", () => {
  assert.equal(lengthOf({}), 1);
  assert.equal(lengthOf({ length: -3 }), 1);
  assert.equal(lengthOf({ length: "nonsense" }), 1);
  assert.equal(lengthOf({ length: 6 }), 6);
  assert.equal(lengthOf({ length: 1e9 }), MAX_LENGTH);
});

test("an exit's length is the distance to the room", () => {
  const { m, t } = rig();
  walk(t, ["1", { e: { to: "2", length: 6 } }], ["2", { w: { to: "1", length: 6 } }]);
  assert.deepEqual(xy(m, 2), [6, 0]);
});

test("a taken cell at the given length moves the room along the same line", () => {
  const { m, t } = rig();
  walk(t, ["1", {}]);
  m.add({ id: "x", area: "Ship", x: 3, y: 0, z: 0, pos: "user" });
  walk(t, ["1", { e: { to: "2", length: 3 } }], ["2", {}]);
  assert.deepEqual(xy(m, 2), [4, 0]);
});

test("a ship direction places the room and is kept as the command to walk", () => {
  const { m, t } = rig();
  walk(t, ["1", { aft: "2" }], ["2", { fore: null, starboard: "3" }], ["3", { port: "2" }]);
  assert.deepEqual(xy(m, 2), [0, -1]);
  assert.deepEqual(xy(m, 3), [1, -1]);
  assert.equal(m.get(2).exits.fore.to, "1", "the way back");
  assert.deepEqual(route(m, "1", "3").map((s) => s.command), ["aft", "starboard"]);
});

test("without room numbers, a typed ship direction places the room", () => {
  const { m, t } = rig();
  const a = t.room({ ...seen(null, { aft: null }), name: "Bridge" });
  assert.ok(t.knows("aft"));
  t.sent("aft");
  const b = t.room({ ...seen(null, { fore: null }), name: "Ready room" });
  assert.deepEqual(xy(m, b.id), [0, -1]);
  assert.equal(m.get(b.id).exits.fore.to, a.id);
});

test("a typed exit name matches without case", () => {
  const { m, t } = rig();
  t.room({ ...seen(null, { TF: null }), name: "Corridor" });
  assert.ok(t.knows("tf"));
  assert.ok(!t.knows("say hello"));
  t.sent("tf");
  const b = t.room({ ...seen(null, { out: null }), name: "Ten Forward" });
  assert.equal(m.get("r1").exits.TF.to, b.id);
});

test("dir overrides where a named exit leads", () => {
  const { m, t } = rig();
  walk(t, ["1", { lounge: { to: "2", dir: "port" } }], ["2", {}]);
  assert.deepEqual(xy(m, 2), [-1, 0]);
  assert.equal(m.get(1).exits.lounge.dir, "w");
  assert.ok(!m.get(1).exits.lounge.special);
});

test("an exit with no direction puts the room away from its neighbours, off the compass lines", () => {
  const { m, t } = rig();
  walk(t, ["1", { TF: "2" }], ["2", { out: "1" }]);
  const [x, y] = xy(m, 2);
  assert.ok(Math.max(Math.abs(x), Math.abs(y)) >= 2);
  assert.ok(x !== 0 && y !== 0 && Math.abs(x) !== Math.abs(y));
});

test("the new room's own exit back gives the direction when the exit taken does not", () => {
  const { m, t } = rig();
  walk(t, ["1", { door: "2" }], ["2", { port: { to: "1", length: 3 } }]);
  assert.deepEqual(xy(m, 2), [3, 0]);
});

test("a saved map's special aft exit stays special when the game reports it again", () => {
  const { m, t } = rig();
  m.add({ id: "1", name: "Room 1", area: "Ship", x: 0, y: 0, z: 0, pos: "walked", exits: { aft: { to: "2", door: 0, weight: null, locked: false, special: true } } });
  m.add({ id: "2", name: "Room 2", area: "Ship", x: 1, y: -1, z: 0, pos: "walked" });
  walk(t, ["1", { aft: "2" }], ["2", {}], ["1", { aft: "2" }]);
  assert.equal(m.get(1).exits.aft.special, true);
  assert.deepEqual(xy(m, 2), [1, -1]);
  const s = areaScene(m, "Ship");
  assert.equal(s.links[0].named, true);
  assert.equal(s.links[0].label, "aft");
  assert.equal(sidesOf(m, m.get(1)), 0);
});

test("plain exits without the new fields are stored as before", () => {
  const { m, t } = rig();
  walk(t, ["1", { e: "2" }]);
  assert.deepEqual(m.get(1).exits.e, { to: "2", door: 0, weight: null, locked: false });
});

test("length and dir survive the map file", () => {
  const { m, t } = rig();
  walk(t, ["1", { lounge: { to: "2", dir: "port", length: 4 } }]);
  const back = MapData.fromText(m.toText());
  assert.equal(back.get(1).exits.lounge.length, 4);
  assert.equal(back.get(1).exits.lounge.dir, "w");
});

test("the scene: a long link has a direction, a named one a label, and only directions open sides", () => {
  const { m, t } = rig();
  walk(t, ["1", { e: { to: "2", length: 5 }, TF: "3" }], ["2", { w: { to: "1", length: 5 } }], ["1", { e: { to: "2", length: 5 }, TF: "3" }], ["3", { out: "1" }]);
  const s = areaScene(m, "Ship");
  const by = Object.fromEntries(s.links.map((l) => [l.id, l]));
  assert.ok(!by["1|2"].named);
  assert.equal(by["1|3"].named, true);
  assert.equal(by["1|3"].label, "TF / out");
  assert.equal(s.rooms.find((r) => r.id === "1").sides, 1 << 2);
});

test("relayout follows ship directions and lengths", () => {
  const { m, t } = rig();
  walk(t, ["1", { starboard: { to: "2", length: 4 }, TF: "3" }], ["2", {}]);
  m.update("2", { x: 9, y: 9 });
  relayout(m, "1");
  assert.deepEqual(xy(m, 2), [4, 0]);
});

test("GMCP Room.Info carries length and dir through layout-core", () => {
  const r = reduce(resetSession({}), "Room.Info", { num: 1, name: "A", exits: { TF: { to: 5, dir: "port", length: 3 }, e: 2 } });
  const x = r.model.room.exits;
  assert.equal(x.TF.to, "5");
  assert.equal(x.TF.dir, "port");
  assert.equal(x.TF.length, 3);
  assert.equal(x.e.length, undefined);
});

test("MSDP ROOM carries length and dir through layout-core", () => {
  const r = reduceMsdp(resetSession({}), { ROOM: { VNUM: "1", NAME: "A", EXITS: { aft: { to: "7", length: "6" } } } });
  assert.equal(r.model.room.exits.aft.length, 6);
  assert.equal(r.model.room.exits.aft.to, "7");
});
