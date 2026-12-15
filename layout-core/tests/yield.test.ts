// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { createYielder } from "../src/yield.ts";
import type { Host } from "../src/host.ts";

function host(state: unknown, saved: Record<string, unknown> = {}) {
  let fire = () => {};
  const box = { state };
  const h: Host = {
    world: { gplus: () => box.state },
    events: { on: (name, fn) => { if (name === "gplus.changed") fire = () => fn(); return 1; }, off: () => { fire = () => {}; } },
    store: { kv: { get: async (k) => saved[k], set: async (k, v) => { saved[k] = v; } } },
  };
  return { h, saved, set: (s: unknown) => { box.state = s; fire(); } };
}

test("no API: nothing yields", () => {
  for (const h of [{}, { world: {} }, { world: { gplus: () => { throw new Error("denied"); } } }] as Host[]) {
    assert.equal(createYielder(h).shouldYield("vitals"), false);
  }
});

test("yields per role for presented views, for every role with an assigned layout", () => {
  const t = host({ active: true, layout: null, views: [{ id: "a", role: "map" }] });
  const y = createYielder(t.h);
  assert.equal(y.shouldYield("map"), true);
  assert.equal(y.shouldYield("vitals"), false);
  t.set({ active: true, layout: "bridge", views: [] });
  assert.equal(y.shouldYield("vitals"), true);
  t.set({ active: false, layout: "bridge", views: [{ id: "a", role: "map" }] });
  assert.equal(y.shouldYield("map"), false);
});

test("onYieldChange fires only when that role's answer changes", () => {
  const t = host({ active: false });
  const y = createYielder(t.h);
  const got: boolean[] = [];
  const off = y.onYieldChange("chat", (v) => got.push(v));
  t.set({ active: true, views: [{ id: "v", role: "vitals" }] });
  t.set({ active: true, views: [{ id: "c", role: "chat" }] });
  t.set({ active: true, views: [{ id: "c", role: "chat" }, { id: "m", role: "map" }] });
  t.set({ active: false });
  assert.deepEqual(got, [true, false]);
  off();
  t.set({ active: true, layout: "x" });
  assert.deepEqual(got, [true, false]);
});

test("the override is per world storage, read back, and notifies", async () => {
  const t = host({ active: true, layout: "x" });
  const y = createYielder(t.h);
  await y.ready;
  const got: boolean[] = [];
  y.onYieldChange("room", (v) => got.push(v));
  await y.setOverride(true);
  assert.equal(y.shouldYield("room"), false);
  assert.deepEqual(got, [false]);
  const again = createYielder(t.h);
  await again.ready;
  assert.equal(again.override(), true);
  assert.equal(again.shouldYield("room"), false);
});

test("an async gplus() is accepted", async () => {
  const y = createYielder({ world: { gplus: () => Promise.resolve({ active: true, views: [{ id: "a", role: "room" }] }) } });
  assert.equal(y.shouldYield("room"), false);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(y.shouldYield("room"), true);
});
