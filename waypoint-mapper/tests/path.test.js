import { test } from "node:test";
import assert from "node:assert/strict";
import { MapData } from "../lib/mapdata.js";
import { route } from "../lib/path.js";
import { createWalker } from "../lib/walker.js";
import { parseSpeedwalk } from "../lib/speedwalk.js";
import { materialFor } from "../lib/terrain.js";
import { areaScene, sidesOf } from "../lib/scene.js";

function town() {
  const m = new MapData();
  for (const [id, x, y] of [["a", 0, 0], ["b", 1, 0], ["c", 2, 0], ["d", 1, 1]]) m.add({ id, area: "T", x, y, z: 0 });
  m.setExit("a", "e", { to: "b" }); m.setExit("b", "w", { to: "a" });
  m.setExit("b", "e", { to: "c" }); m.setExit("c", "w", { to: "b" });
  m.setExit("a", "ne", { to: "d" }); m.setExit("d", "se", { to: "c" });
  return m;
}
const cmds = (s) => s && s.map((x) => x.command);

test("shortest route, weights and locks", () => {
  const m = town();
  assert.deepEqual(cmds(route(m, "a", "c")), ["e", "e"]);
  m.update("b", { weight: 10 });
  assert.deepEqual(cmds(route(m, "a", "c")), ["ne", "se"]);
  m.update("b", { weight: 1 });
  m.setExit("b", "e", { door: 3 });
  assert.deepEqual(cmds(route(m, "a", "c")), ["ne", "se"]);
  m.update("d", { locked: true });
  assert.equal(route(m, "a", "c"), null);
  m.setExit("a", "enter portal", { to: "c", special: true });
  assert.deepEqual(cmds(route(m, "a", "c")), ["enter portal"]);
});

function walkRig(m) {
  const sent = [], said = [], timers = new Map();
  let n = 0;
  const timer = { after: (ms, fn) => { timers.set(++n, { ms, fn }); return n; }, cancel: (h) => timers.delete(h) };
  const fire = () => { const [h, t] = [...timers][0]; timers.delete(h); t.fn(); };
  const w = createWalker({ getMap: () => m, here: () => "a", send: (c) => sent.push(c), timer, say: (t) => said.push(t) });
  return { w, sent, said, fire };
}

test("the walker waits for each room before the next step", () => {
  const { w, sent, said, fire } = walkRig(town());
  assert.ok(w.start("c"));
  assert.deepEqual(sent, ["e"]);
  w.arrived("a");
  assert.deepEqual(sent, ["e"]);
  w.arrived("b");
  fire();
  assert.deepEqual(sent, ["e", "e"]);
  w.arrived("c");
  assert.equal(w.walking(), false);
  assert.equal(said.at(-1), "Arrived.");
});

test("the walker stops on a timeout, a refused move and a second wrong room", () => {
  let r = walkRig(town());
  r.w.start("c"); r.fire();
  assert.match(r.said.at(-1), /no new room/);
  r = walkRig(town());
  r.w.start("c"); r.w.failed("you cannot go that way.");
  assert.equal(r.w.walking(), false);
  r = walkRig(town());
  r.w.start("c"); r.w.arrived("d");
  assert.deepEqual(r.sent, ["e", "se"]);
  r.w.arrived("a");
  assert.match(r.said.at(-1), /expected room/);
});

test("a closed door is opened first", () => {
  const m = town();
  m.setExit("a", "e", { door: 2 });
  m.remove("d");
  const { w, sent } = walkRig(m);
  w.start("c");
  assert.deepEqual(sent, ["open e", "e"]);
});

test("speedwalk parser", () => {
  assert.deepEqual(parseSpeedwalk("3n2e s").steps, ["n", "n", "n", "e", "e", "s"]);
  assert.deepEqual(parseSpeedwalk("2ne (open gate) u").steps, ["ne", "ne", "open gate", "u"]);
  assert.ok(parseSpeedwalk("3n2x").error);
  assert.ok(parseSpeedwalk("(open").error);
  assert.ok(parseSpeedwalk("5000n").error);
});

test("terrain head noun", () => {
  assert.equal(materialFor("Deep Forest"), "forest");
  assert.equal(materialFor("Seaside Cliffs"), "rock");
  assert.equal(materialFor("City Sewers"), "sewer");
  assert.equal(materialFor("SECT_WATER_SWIM"), "water");
  assert.equal(materialFor("42"), "floor");
});

test("scene: walls where there is no exit, the more shut door wins, y points down", () => {
  const m = town();
  m.setExit("b", "w", { door: 2 });
  assert.equal(sidesOf(m, m.get("a")), 2 << 2);
  const s = areaScene(m, "T");
  assert.equal(s.rooms.find((r) => r.id === "d").y, -1);
  assert.deepEqual(s.links.map((l) => l.id).sort(), ["a|b", "a|d", "b|c", "c|d"]);
});

test("50k rooms: build, index and route corner to corner", () => {
  const n = 224, m = new MapData();
  let t0 = performance.now();
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const exits = {};
    const e = (k, dx, dy) => { exits[k] = { to: String((y + dy) * n + x + dx), door: 0, weight: null, locked: false }; };
    if (x > 0) e("w", -1, 0);
    if (x < n - 1) e("e", 1, 0);
    if (y > 0) e("s", 0, -1);
    if (y < n - 1) e("n", 0, 1);
    m.add({ id: String(y * n + x), name: `Room ${x},${y}`, area: "Big", x, y, z: 0, exits, visited: true });
  }
  const build = performance.now() - t0;
  t0 = performance.now();
  const steps = route(m, "0", String(n * n - 1));
  const path = performance.now() - t0;
  t0 = performance.now();
  const scene = areaScene(m, "Big");
  const draw = performance.now() - t0;
  assert.equal(m.size, 50176);
  assert.equal(steps.length, 2 * (n - 1));
  assert.equal(scene.links.length, 2 * n * (n - 1));
  console.log(`# 50176 rooms: build ${build.toFixed(0)} ms, route of ${steps.length} steps ${path.toFixed(0)} ms, scene ${draw.toFixed(0)} ms`);
});
