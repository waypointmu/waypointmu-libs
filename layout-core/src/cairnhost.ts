// SPDX-License-Identifier: GPL-3.0-or-later
// The host layout-core reads, built from the cairn library instead of the wpmu global, so that a change of the
// engine's ABI needs a change in cairn only. A package passes it to createStore: createStore({ host: cairnHost(cairn) }).
import type { Host } from "./host.ts";

/** The part of the cairn library (`import * as cairn from "cairn"`) this adapter calls. */
export interface CairnLike {
  client: { can(ability: string): boolean };
  gmcp: { on(name: string, fn: (...args: unknown[]) => void): number; get(path: string): unknown; tree(): unknown };
  msdp: { on(fn: (...args: unknown[]) => void): number; off(handle: number): void; get(name?: string): unknown };
  events: { on(name: string, fn: (...args: unknown[]) => void): number; off(handle: number): void };
  timer: { every(ms: number, fn: () => void): number; cancel(handle: number): void };
  store: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> };
  worlds: { gplus(world?: string): unknown };
  log(level: string, text: string): void;
}

/**
 * A Host for createStore that calls cairn. A group the client lacks is left out (as when the wpmu global lacks it),
 * and the store checks for each member before it uses it.
 */
export function cairnHost(cairn: CairnLike): Host {
  const can = (a: string): boolean => cairn.client.can(a);
  const host: Host = {
    timer: { every: (ms, fn) => cairn.timer.every(ms, fn), cancel: (h) => cairn.timer.cancel(h) },
    log: { warn: (text) => cairn.log("warn", text) },
  };
  if (can("gmcp")) host.gmcp = { on: (n, fn) => cairn.gmcp.on(n, fn), get: (p) => cairn.gmcp.get(p), tree: () => cairn.gmcp.tree() };
  if (can("msdp")) host.msdp = { on: (fn) => cairn.msdp.on(fn), off: (h) => cairn.msdp.off(h), get: () => cairn.msdp.get() };
  if (can("events")) host.events = { on: (n, fn) => cairn.events.on(n, fn), off: (h) => cairn.events.off(h) };
  if (can("store")) host.store = { kv: { get: (k) => cairn.store.get(k), set: (k, v) => cairn.store.set(k, v) } };
  if (can("worlds")) host.world = { gplus: () => cairn.worlds.gplus() };
  return host;
}
