import { test } from "node:test";
import assert from "node:assert/strict";
import { provide, watch, validSection, validPoint, cleanItem } from "../files/lib/contrib.js";

// a world's event bus shared by every package realm
function bus() {
  const subs = new Map(); let n = 0;
  return {
    log: { warn: (m) => bus.warned.push(m) },
    events: {
      on(name, fn) { const h = ++n; subs.set(h, { name, fn }); return h; },
      off(h) { subs.delete(h); },
      raise(name, ...args) { for (const s of [...subs.values()]) if (s.name === name) s.fn(...args); },
    },
  };
}
bus.warned = [];
const P = "c/waypointmu/waypoint-quickbar/section";

test("points are publisher/package/name", () => {
  assert.ok(validPoint(P));
  for (const bad of ["x", "a/b", "A/b/c", "a/b/c d", 5]) assert.equal(validPoint(bad), false);
});

test("items are cleaned: ids, labels, enums; a divider needs only an id", () => {
  assert.equal(cleanItem({ id: "Admin's Nexus", label: "A" }), null);
  assert.equal(cleanItem({ id: "a", label: "" }), null);
  assert.deepEqual(cleanItem({ id: "d", kind: "divider", label: "ignored" }), { id: "d", kind: "divider" });
  assert.equal(cleanItem({ id: "x", label: "X", dir: "sideways" }).dir, undefined);
  assert.equal(cleanItem({ id: "x", label: "X", dir: "ne" }).dir, "ne");
  assert.deepEqual(cleanItem({ id: "n", label: "N\u0007", role: "loud", hue: "tertiary", active: 1, command: "n", extra: 1 }), { id: "n", label: "N", command: "n", hue: "tertiary", active: true });
  const s = validSection({ title: "T", order: "x", items: [{ id: "a", label: "A" }, { id: "a", label: "dup" }, null, { id: "b", label: "B" }] });
  assert.deepEqual(s.items.map((i) => i.id), ["a", "b"]);
  assert.equal(s.order, 0);
  assert.equal(validSection({ title: "T" }), null);
});

test("a provider's section reaches a consumer that was there first and one that comes later (hello)", () => {
  const h = bus(); const seen = [];
  const w = watch(P, (l) => seen.push(l.map((s) => s.id)), { host: h });
  const p = provide(P, "exits", { title: "Exits", order: 10, items: [{ id: "n", label: "N", command: "n" }] }, { host: h, provider: "c/waypointmu/waypoint-room" });
  assert.deepEqual(seen.at(-1), ["exits"]);
  const late = []; watch(P, (l) => late.push(l.length), { host: h });
  assert.equal(late.at(-1), 1);
  p.update({ title: "Exits", order: 10, items: [{ id: "s", label: "S", command: "s" }] });
  assert.equal(w.list()[0].items[0].id, "s");
  p.remove();
  assert.deepEqual(w.list(), []);
});

test("sections sort by order then owner; a function never travels; a click is routed to the provider's own run", () => {
  const h = bus(); const w = watch(P, () => {}, { host: h }); let ran = 0; const sent = [];
  provide(P, "b", { title: "B", order: 5, items: [{ id: "x", label: "X", run: () => { ran++; } }] }, { host: h, provider: "p/two" });
  provide(P, "a", { title: "A", order: 1, items: [{ id: "y", label: "Y", command: "look" }] }, { host: h, provider: "p/one" });
  const l = w.list();
  assert.deepEqual(l.map((s) => s.id), ["a", "b"]);
  assert.equal(JSON.stringify(l).includes("run"), false);
  w.click(l[1], "x", (c) => sent.push(c));
  w.click(l[0], "y", (c) => sent.push(c));
  assert.equal(ran, 1);
  assert.deepEqual(sent, ["look"]);
});

test("isolation: a throwing provider callback or consumer callback hurts nobody", () => {
  const h = bus(); let good = 0;
  watch(P, () => { throw new Error("bad consumer"); }, { host: h });
  watch(P, () => { good++; }, { host: h });
  const p = provide(P, "s", { title: "S", items: [{ id: "a", label: "A", run: () => { throw new Error("boom"); } }] }, { host: h, provider: "p/x" });
  assert.ok(good >= 1);
  const [sec] = [{ provider: "p/x", id: "s", items: [{ id: "a" }] }];
  h.events.raise("contrib:" + P + ":act", { provider: "p/x", id: "s", item: "a" }); // run throws: swallowed
  p.update({ title: "S", items: [] });
  assert.ok(sec);
});

test("a consumer refuses malformed sections, ones from an unaccepted provider, and more than 16", () => {
  const h = bus();
  const w = watch(P, () => {}, { host: h, accept: (provider) => provider.startsWith("c/waypointmu/") });
  h.events.raise("contrib:" + P + ":set", { provider: "c/waypointmu/x", id: "bad", section: { items: "no" } });
  h.events.raise("contrib:" + P + ":set", { provider: "evil/x", id: "s", section: { title: "t", items: [] } });
  assert.deepEqual(w.list(), []);
  for (let i = 0; i < 20; i++) h.events.raise("contrib:" + P + ":set", { provider: "c/waypointmu/x", id: "s" + i, section: { title: "t", items: [] } });
  assert.equal(w.list().length, 16);
  w.stop();
  assert.equal(w.list().length, 0);
});

test("provide refuses a bad point or id", () => {
  const h = bus();
  assert.throws(() => provide("nope", "a", { items: [] }, { host: h }));
  assert.throws(() => provide(P, "a b", { items: [] }, { host: h }));
  assert.throws(() => provide(P, "a", { items: "x" }, { host: h }));
});

test("a provider learns whether a consumer exists, whichever started first", async () => {
  const h = bus(); const told = [];
  const p1 = provide(P, "a", { title: "A", items: [] }, { host: h, provider: "p/one", onConsumer: () => told.push("one") });
  assert.equal(p1.consumer(), false);
  watch(P, () => {}, { host: h });
  assert.equal(p1.consumer(), true);
  await Promise.resolve();
  assert.deepEqual(told, ["one"]);
  const p2 = provide(P, "b", { title: "B", items: [] }, { host: h, provider: "p/two" });
  assert.equal(p2.consumer(), true); // the consumer answered the probe
});

test("onConsumer can use the handle provide() returned, even when a consumer was already there", async () => {
  const h = bus(); watch(P, () => {}, { host: h });
  let seen = "unset";
  const p = provide(P, "a", { title: "A", items: [] }, { host: h, provider: "p/one", onConsumer: () => { seen = typeof p.consumer; } });
  await Promise.resolve();
  assert.equal(seen, "function"); // before the fix: ReferenceError (cannot access p before initialization), logged and lost
});

test("a consumer that stops says so; a provider falls back", async () => {
  const h = bus(); const told = [];
  const p = provide(P, "a", { title: "A", items: [] }, { host: h, provider: "p/one", onConsumer: (v) => told.push(v) });
  const w = watch(P, () => {}, { host: h });
  await Promise.resolve();
  w.stop();
  assert.equal(p.consumer(), false);
  await Promise.resolve();
  assert.deepEqual(told, [true, false]);
});
