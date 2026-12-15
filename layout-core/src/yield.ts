// SPDX-License-Identifier: GPL-3.0-or-later
// Should a default package stand aside? On a GMCP+ world that presents its own view for a role, or
// has assigned a layout, yes, unless the player chose "use my layout anyway" for this world.
// Reads wpmu.world.gplus() -> {active, layout, views:[{id, role}]} and the event gplus.changed;
// where the host has neither, nothing yields.

import { globalHost, safely, type Host } from "./host.ts";
import { bool, isObj, str } from "./util.ts";

export interface Yielder {
  /** True when the world presents this role itself and the player has not overridden that. */
  shouldYield(role: string): boolean;
  /** Calls fn(yields) each time shouldYield(role) changes value. Returns unsubscribe. */
  onYieldChange(role: string, fn: (yields: boolean) => void): () => void;
  /** The player's "use my layout anyway" choice for this world. */
  override(): boolean;
  setOverride(on: boolean): Promise<void>;
  /** Resolves when the saved override has been read. */
  ready: Promise<void>;
  stop(): void;
}

const KEY = "layout-core:use-my-layout";

interface State { active: boolean; layout: boolean; roles: Set<string> }
const NONE: State = { active: false, layout: false, roles: new Set() };

function parse(v: unknown): State {
  if (!isObj(v) || bool(v.active) !== true) return NONE;
  const roles = new Set<string>();
  if (Array.isArray(v.views)) for (const view of v.views) {
    const r = isObj(view) ? str(view.role) : null;
    if (r) roles.add(r.toLowerCase());
  }
  const l = v.layout;
  return { active: true, layout: l !== undefined && l !== null && l !== false && l !== "", roles };
}

export function createYielder(host: Host = globalHost()): Yielder {
  let state = NONE;
  let override = false;
  let touched = false;
  let handle: number | null = null;
  let generation = 0;
  const watchers = new Set<{ role: string; last: boolean; fn: (y: boolean) => void }>();

  const value = (role: string): boolean =>
    !override && state.active && (state.layout || state.roles.has(role.toLowerCase()));

  function notify(): void {
    for (const w of [...watchers]) {
      const v = value(w.role);
      if (v === w.last) continue;
      w.last = v;
      safely(host, "yield listener", () => w.fn(v));
    }
  }

  function refresh(): void {
    const gen = ++generation;
    let v: unknown = null;
    try { v = host.world?.gplus?.(); } catch { v = null; }
    if (isObj(v) && typeof v.then === "function") {
      (v as unknown as Promise<unknown>).then(
        (x) => { if (gen === generation) { state = parse(x); notify(); } },
        () => { if (gen === generation) { state = NONE; notify(); } });
      return;
    }
    state = parse(v);
    notify();
  }

  refresh();
  if (host.events?.on) handle = host.events.on("gplus.changed", refresh);

  const kv = host.store?.kv;
  const ready: Promise<void> = kv
    ? Promise.resolve().then(() => kv.get(KEY)).then((v) => {
        if (!touched) { override = v === true; notify(); }
      }, () => { /* no storage for this realm: the override stays off */ })
    : Promise.resolve();

  return {
    shouldYield: value,
    onYieldChange(role, fn) {
      const w = { role, last: value(role), fn };
      watchers.add(w);
      return () => { watchers.delete(w); };
    },
    override: () => override,
    async setOverride(on) {
      touched = true;
      override = on;
      notify();
      if (kv) await kv.set(KEY, on);
    },
    ready,
    stop() {
      if (handle !== null) { host.events?.off?.(handle); handle = null; }
      watchers.clear();
    },
  };
}

let shared: Yielder | null = null;
/** The realm's own yielder, made on first use. */
export function defaultYielder(): Yielder {
  return (shared ??= createYielder());
}
export const shouldYield = (role: string): boolean => defaultYielder().shouldYield(role);
export const onYieldChange = (role: string, fn: (yields: boolean) => void): (() => void) =>
  defaultYielder().onYieldChange(role, fn);
