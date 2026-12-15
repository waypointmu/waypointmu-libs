// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store.ts";
import { supportsFor } from "../src/dialects.ts";
import type { Host } from "../src/host.ts";

function fake() {
  const tree: any = {};
  const subs = new Map<number, { name: string; fn: (...a: unknown[]) => void }>();
  const timers = new Map<number, () => void>();
  let n = 0;
  const on = (name: string, fn: any) => { subs.set(++n, { name, fn }); return n; };
  const host: Host = {
    gmcp: {
      on: (p, fn) => on("gmcp." + p, fn),
      get: (path) => path.split(".").reduce((o: any, k) => o?.[k], tree),
      tree: () => structuredClone(tree),
    },
    events: { on, off: (h) => { subs.delete(h); } },
    timer: { every: (_ms, fn) => { timers.set(++n, fn); return n; }, cancel: (h) => { timers.delete(h); } },
  };
  const set = (name: string, data: unknown) => {
    const p = name.split(".");
    let o = tree;
    for (const k of p.slice(0, -1)) o = o[k] ??= {};
    o[p[p.length - 1]] = data;
  };
  const raise = (name: string, ...args: unknown[]) => { for (const s of [...subs.values()]) if (s.name === name) s.fn(...args); };
  const message = (name: string, data: unknown) => {
    set(name, data);
    let ev = "gmcp";
    for (const p of name.split(".")) { ev += "." + p; raise(ev, "gmcp." + name); }
  };
  return { host, subs, timers, set, raise, message, tick: () => { for (const f of [...timers.values()]) f(); } };
}

test("events reach role subscribers, once per message, in any spelling", () => {
  const f = fake();
  const s = createStore({ host: f.host });
  s.start();
  const hp: (number | null)[] = [];
  s.on("vitals", (v) => hp.push(v.hp));
  f.message("Char.Vitals", { hp: "10" });
  f.message("char.vitals", { hp: 20 });
  f.message("CHAR.VITALS", { hp: 30 });
  assert.deepEqual(hp, [null, 10, 20, 30]);
  const texts: string[] = [];
  s.onMessage((m) => texts.push(m.text));
  f.message("Comm.Channel.Text", { channel: "c", text: "same" });
  f.message("Comm.Channel.Text", { channel: "c", text: "same" });
  assert.deepEqual(texts, ["same", "same"]);
});

test("a role's subscribers hear nothing about other roles; unsubscribe works", () => {
  const f = fake();
  const s = createStore({ host: f.host });
  s.start();
  let rooms = 0;
  const off = s.on("room", () => { rooms++; });
  f.message("Char.Vitals", { hp: 1 });
  assert.equal(rooms, 1);
  f.message("Room.Info", { num: 1 });
  assert.equal(rooms, 2);
  off();
  f.message("Room.Info", { num: 2 });
  assert.equal(rooms, 2);
});

test("what arrived before start is read from the tree", () => {
  const f = fake();
  f.set("room.info", { num: 9, name: "Early" });
  const s = createStore({ host: f.host });
  s.start();
  assert.equal(s.get("room")?.name, "Early");
});

test("without events the tree is polled; the first event stops the poll", () => {
  const f = fake();
  const s = createStore({ host: f.host });
  s.start();
  f.set("Char.Vitals", { hp: 5 });
  f.tick();
  assert.equal(s.get("vitals").hp, 5);
  assert.equal(f.timers.size, 1);
  f.message("Char.Vitals", { hp: 6 });
  assert.equal(f.timers.size, 0);
  assert.equal(s.get("vitals").hp, 6);
});

test("connect resets the session state and keeps chat; stop unsubscribes", () => {
  const f = fake();
  const s = createStore({ host: f.host });
  s.start();
  f.message("Char.Vitals", { hp: 5 });
  f.message("Comm.Channel.Text", { channel: "c", text: "kept" });
  f.raise("connect");
  assert.equal(s.get("vitals").hp, null);
  assert.equal(s.get("chat").messages.length, 1);
  s.stop();
  assert.equal(f.subs.size, 0);
  assert.equal(f.timers.size, 0);
});

test("a listener that throws does not stop the others", () => {
  const s = createStore({ host: {} });
  let got = 0;
  s.on("vitals", () => { throw new Error("boom"); });
  s.on("vitals", () => { got++; });
  s.feed("Char.Vitals", { hp: 1 });
  assert.equal(got, 2);
});

test("an msdp API is used when the host has one", () => {
  let push: (v: unknown) => void = () => {};
  const s = createStore({ host: { msdp: { on: (fn) => { push = fn; return 1; } } } });
  s.start();
  push({ HEALTH: "44" });
  assert.equal(s.get("vitals").hp, 44);
  assert.equal(s.model().dialect, "msdp");
});

test("supportsFor", () => {
  assert.ok(supportsFor("aardwolf").includes("group 1"));
  const all = supportsFor();
  assert.equal(new Set(all.map((x) => x.toLowerCase())).size, all.length);
});
