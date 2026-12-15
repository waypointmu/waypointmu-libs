import { test } from "node:test";
import assert from "node:assert/strict";
import { MapData } from "../lib/mapdata.js";
import { createTracker, findCell } from "../lib/place.js";
import { relayout } from "../lib/relayout.js";

const seen = (name, exits, more = {}) => ({
  id: null, name, area: "Town", x: null, y: null, z: null, terrain: "", environment: "",
  exits: Object.fromEntries(Object.entries(exits).map(([k, to]) => [k, { to, door: false, locked: false, closed: false }])),
  ...more,
});
const rig = () => { const m = new MapData(); return { m, t: createTracker(() => m) }; };
const xyz = (m, id) => { const r = m.get(id); return [r.x, r.y, r.z]; };

test("game coordinates are used as sent", () => {
  const { m, t } = rig();
  t.room(seen("A", { e: "2" }, { id: "1", x: 4, y: 7, z: -1 }));
  assert.deepEqual(xyz(m, 1), [4, 7, -1]);
  assert.equal(m.get(1).pos, "game");
});

test("numbered exits without coordinates place by the exit that leads there", () => {
  const { m, t } = rig();
  t.room(seen("A", { e: "2", u: "3" }, { id: "1" }));
  t.room(seen("B", { w: "1" }, { id: "2" }));
  assert.deepEqual(xyz(m, 2), [1, 0, 0]);
  t.room(seen("A", { e: "2", u: "3" }, { id: "1" }));
  t.room(seen("Loft", { d: "1" }, { id: "3" }));
  assert.deepEqual(xyz(m, 3), [0, 0, 1]);
});

test("exits-only rooms are placed by the typed direction and re-found on the way back", () => {
  const { m, t } = rig();
  const a = t.room(seen("Square", { n: null, e: null }));
  t.sent("north");
  const b = t.room(seen("North Road", { s: null, e: null }));
  t.sent("e");
  const c = t.room(seen("Orchard", { w: null }));
  assert.deepEqual(xyz(m, b.id), [0, 1, 0]);
  assert.deepEqual(xyz(m, c.id), [1, 1, 0]);
  t.sent("w");
  assert.equal(t.room(seen("North Road", { s: null, e: null })).id, b.id);
  t.sent("s");
  assert.equal(t.room(seen("Square", { n: null, e: null })).id, a.id);
  assert.equal(m.size, 3);
  assert.equal(m.get(a.id).exits.n.to, b.id);
});

test("a command that is not a direction becomes a special exit", () => {
  const { m, t } = rig();
  t.room(seen("Cave", { crack: "9" }, { id: "8" }));
  t.sent("crack");
  t.room(seen("Grotto", {}, { id: "9" }));
  assert.equal(m.get(8).exits.crack.special, true);
  assert.notEqual(m.get(9).x, null);
});

test("collision: the blocking room is pushed along the walked direction", () => {
  const m = new MapData();
  m.add({ id: "a", area: "T", x: 0, y: 0, z: 0, pos: "walked" });
  m.add({ id: "b", area: "T", x: 1, y: 0, z: 0, pos: "walked" });
  assert.deepEqual(findCell(m, "T", m.get("a"), "e"), { x: 1, y: 0, z: 0 });
  assert.equal(m.get("b").x, 2);
});

test("collision: a pinned blocker stays and the link is lengthened", () => {
  const m = new MapData();
  m.add({ id: "a", area: "T", x: 0, y: 0, z: 0, pos: "walked" });
  m.add({ id: "b", area: "T", x: 1, y: 0, z: 0, pos: "user" });
  assert.deepEqual(findCell(m, "T", m.get("a"), "e"), { x: 2, y: 0, z: 0 });
  assert.equal(m.get("b").x, 1);
});

test("collision: a full row falls back to the nearest free cell", () => {
  const m = new MapData();
  m.add({ id: "a", area: "T", x: 0, y: 0, z: 0, pos: "walked" });
  for (let i = 1; i <= 7; i++) m.add({ id: `b${i}`, area: "T", x: i, y: 0, z: 0, pos: "user" });
  const c = findCell(m, "T", m.get("a"), "e");
  assert.equal(m.at("T", c.x, c.y, 0), null);
});

test("automapping is not an undo step", () => {
  const { m, t } = rig();
  t.room(seen("A", {}, { id: "1" }));
  m.edit("note", () => m.update("1", { note: "x" }));
  t.room(seen("B", {}, { id: "2" }));
  assert.equal(m.undo(), "note");
  assert.equal(m.size, 2);
});

test("relayout re-derives walked rooms from their exits, and undo puts them back", () => {
  const m = new MapData();
  m.add({ id: "a", area: "T", x: 0, y: 0, z: 0, pos: "walked" });
  m.add({ id: "b", area: "T", x: 9, y: 9, z: 0, pos: "walked" });
  m.add({ id: "c", area: "T", x: -4, y: 3, z: 0, pos: "walked" });
  m.setExit("a", "e", { to: "b" }); m.setExit("b", "w", { to: "a" });
  m.setExit("b", "u", { to: "c" });
  assert.equal(m.edit("relayout", () => relayout(m, "a")), 2);
  assert.deepEqual(xyz(m, "b"), [1, 0, 0]);
  assert.deepEqual(xyz(m, "c"), [1, 0, 1]);
  m.undo();
  assert.deepEqual(xyz(m, "b"), [9, 9, 0]);
});

test("a random exits-only walk never puts two rooms on one cell", () => {
  const { m, t } = rig();
  let seed = 7;
  const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  t.room(seen("r0", {}, { id: "0" }));
  for (let i = 1; i < 600; i++) {
    const d = ["n", "e", "s", "w"][rnd(4)];
    t.sent(d);
    t.room(seen(`r${i}`, {}, { id: String(i) }));
    if (rnd(3) === 0) t.setHere(String(rnd(i)));
  }
  const cells = new Set([...m.rooms.values()].map((r) => `${r.x},${r.y},${r.z}`));
  assert.equal(cells.size, m.size);
});
