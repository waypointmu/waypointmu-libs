// The demo tour through layout-core's normaliser and the tracker, without the engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MapData } from "../lib/mapdata.js";
import { createTracker } from "../lib/place.js";
import { route } from "../lib/path.js";
import { importMudlet, exportMudlet } from "../lib/mudlet.js";
import { createModel, reduce } from "../../layout-core/files/lib/layout-core.js";

function replay(file) {
  const m = new MapData();
  const t = createTracker(() => m);
  let model = createModel();
  for (const msg of JSON.parse(readFileSync(new URL(`../sim/${file}`, import.meta.url))).messages) {
    const r = reduce(model, msg.gmcp, msg.data);
    model = r.model;
    if (r.changed.includes("room")) t.room(model.room);
  }
  return m;
}
const oneRoomPerCell = (m) =>
  new Set([...m.rooms.values()].map((r) => `${r.area}|${r.x},${r.y},${r.z}`)).size === m.size;

test("with coordinates: 30 rooms, 3 areas, floors -2 to 2, as the game placed them", () => {
  const m = replay("evennia-tour.gmcp.json");
  assert.equal(m.size, 30);
  assert.equal(m.areas.size, 3);
  const zs = [...m.rooms.values()].map((r) => r.z);
  assert.deepEqual([Math.min(...zs), Math.max(...zs)], [-2, 2]);
  assert.ok([...m.rooms.values()].every((r) => r.pos === "game"));
  const locked = [...m.rooms.values()].find((r) => r.name === "Tavern Cellar");
  assert.equal(route(m, "1", locked.id), null, "the locked trapdoor closes the only way down");
  assert.ok(oneRoomPerCell(m));
});

test("without coordinates: the same rooms, placed by their numbered exits", () => {
  const m = replay("evennia-tour-no-coordinates.gmcp.json");
  assert.equal(m.size, 30);
  assert.ok(oneRoomPerCell(m));
  assert.ok([...m.rooms.values()].every((r) => r.pos === "walked"));
});

test("Mudlet JSON: export and import again keeps rooms, exits, doors, weights and notes", () => {
  const m = replay("evennia-tour.gmcp.json");
  m.update("1", { note: "start", weight: 3, symbol: "*", color: "#aa3300" });
  const doc = exportMudlet(m);
  assert.equal(doc.roomCount, 30);
  const back = new MapData();
  assert.equal(importMudlet(back, doc).rooms, 30);
  for (const r of m.rooms.values()) {
    const b = back.get(r.id);
    assert.deepEqual([b.name, b.area, b.x, b.y, b.z], [r.name, r.area, r.x, r.y, r.z]);
    assert.deepEqual(Object.keys(b.exits).sort(), Object.keys(r.exits).sort());
    for (const k in r.exits) assert.equal(b.exits[k].door, r.exits[k].door);
  }
  const one = back.get("1");
  assert.deepEqual([one.note, one.weight, one.symbol, one.color], ["start", 3, "*", "#aa3300"]);
  back.undo();
  assert.equal(back.size, 0);
});

test("a 200,000-room Mudlet JSON map imports", () => {
  const rooms = [];
  for (let i = 1; i <= 200000; i++) {
    rooms.push({ id: i, name: `Room ${i}`, coordinates: [i % 450, Math.floor(i / 450), 0],
      exits: i < 200000 ? [{ exitId: i + 1, name: "east" }] : [] });
  }
  const m = new MapData();
  const t0 = performance.now();
  const r = importMudlet(m, { areas: [{ id: 1, name: "Huge", rooms }] });
  const ms = performance.now() - t0;
  assert.equal(r.rooms, 200000);
  assert.equal(route(m, "1", "500").length, 499);
  console.log(`# 200000-room import: ${ms.toFixed(0)} ms`);
});
