// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { cairnHost, type CairnLike } from "../src/cairnhost.ts";
import { createStore } from "../src/store.ts";

function fakeCairn(has: string[]) {
  const calls: unknown[][] = [];
  const subs = new Map<number, { name: string; fn: (...a: unknown[]) => void }>();
  let n = 0;
  const c: CairnLike = {
    client: { can: (a) => has.includes(a) },
    gmcp: { on: (name, fn) => { subs.set(++n, { name, fn }); return n; }, get: () => undefined, tree: () => ({}) },
    msdp: { on: () => ++n, off: () => {}, get: () => ({}) },
    events: { on: (name, fn) => { subs.set(++n, { name, fn }); return n; }, off: (h) => { subs.delete(h); } },
    timer: { every: () => ++n, cancel: () => {} },
    store: { get: async () => undefined, set: async () => undefined },
    worlds: { gplus: () => ({ active: false }) },
    log: (level, text) => { calls.push(["log", level, text]); },
  };
  return { c, calls, subs };
}

test("cairnHost leaves out what the client lacks", () => {
  const h = cairnHost(fakeCairn(["gmcp"]).c);
  assert.ok(h.gmcp && h.timer && h.log);
  assert.equal(h.msdp, undefined);
  assert.equal(h.events, undefined);
  assert.equal(h.store, undefined);
  assert.equal(h.world, undefined);
});

test("a store built on cairnHost listens through cairn.gmcp", () => {
  const f = fakeCairn(["gmcp", "events", "msdp"]);
  const s = createStore({ host: cairnHost(f.c) });
  s.start();
  assert.ok([...f.subs.values()].some((x) => x.name.startsWith("Room") || x.name.toLowerCase().startsWith("room")), "subscribed to Room through cairn");
  s.stop();
});

test("cairnHost.log.warn writes through cairn.log", () => {
  const f = fakeCairn([]);
  cairnHost(f.c).log!.warn!("careful");
  assert.deepEqual(f.calls, [["log", "warn", "careful"]]);
});
