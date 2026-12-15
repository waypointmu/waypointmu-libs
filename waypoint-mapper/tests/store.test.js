import { test } from "node:test";
import assert from "node:assert/strict";
import { MapData } from "../lib/mapdata.js";
import { createPersist } from "../lib/persist.js";

test("rooms, exits, areas and the cell index", () => {
  const m = new MapData();
  m.add({ id: 1, name: "Square", area: "Town", x: 0, y: 0, z: 0 });
  m.add({ id: 2, name: "Gate", area: "Town", x: 1, y: 0, z: 0 });
  m.setExit(1, "east", { to: 2, door: 2 });
  m.setExit(1, "enter mirror", { to: 2, special: true, weight: 5 });
  assert.equal(m.get(1).exits.e.to, "2");
  assert.equal(m.get(1).exits.e.door, 2);
  assert.equal(m.get(1).exits["enter mirror"].weight, 5);
  assert.equal(m.at("Town", 1, 0, 0).name, "Gate");
  m.update(2, { x: 3 });
  assert.equal(m.at("Town", 1, 0, 0), null);
  assert.deepEqual([...m.areas.keys()], ["Town"]);
});

test("delete clears exits into the room, undo restores exactly", () => {
  const m = new MapData();
  m.add({ id: 1, area: "A", x: 0, y: 0, z: 0 });
  m.add({ id: 2, area: "A", x: 1, y: 0, z: 0 });
  m.setExit(1, "e", { to: 2 });
  const before = JSON.stringify(m.toJSON());
  m.edit("delete", () => m.remove(2));
  assert.equal(m.get(1).exits.e.to, null);
  assert.equal(m.undo(), "delete");
  assert.deepEqual(m.toJSON().rooms.sort((a, b) => a.id - b.id), JSON.parse(before).rooms);
  assert.equal(m.at("A", 1, 0, 0).id, "2");
});

test("the map file reads back room by room, and a cut one is refused", () => {
  const m = new MapData();
  m.add({ id: 1, name: "One\nline", area: "A", x: 0, y: 0, z: 0 });
  m.add({ id: 2, name: "Two", area: "A", x: 1, y: 0, z: 0 });
  const text = m.toText();
  assert.deepEqual(MapData.fromText(text).toJSON(), m.toJSON());
  assert.deepEqual(MapData.fromText(new MapData().toText()).toJSON(), new MapData().toJSON());
  assert.deepEqual(MapData.fromText(JSON.stringify(m.toJSON())).toJSON(), m.toJSON());
  assert.throws(() => MapData.fromText(text.slice(0, -5)));
});

test("find by name and note", () => {
  const m = new MapData();
  m.add({ id: 1, name: "Market Row" });
  m.add({ id: 2, name: "Well", note: "bring the market key" });
  assert.equal(m.find("market").length, 2);
});

test("autosave writes once after a burst and loads back, with the previous save as fallback", async () => {
  const files = {};
  const timers = [];
  const host = {
    fs: {
      read: async (n) => { if (!(n in files)) throw new Error("no file"); return files[n]; },
      write: async (n, t) => { files[n] = t; },
    },
    timer: { after: (_ms, fn) => timers.push(fn), cancel: () => {} },
  };
  let m = new MapData();
  const p = createPersist(host, () => m);
  m.add({ id: 1, name: "One" }); p.touch();
  m.add({ id: 2, name: "Two" }); p.touch();
  assert.equal(timers.length, 1);
  await p.flush();
  assert.equal((await createPersist(host, () => m).load()).size, 2);
  m.add({ id: 3 });
  await p.flush();
  files["map.json"] = "{ broken";
  assert.equal((await createPersist(host, () => m).load()).size, 2);
});
