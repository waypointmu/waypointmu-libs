// SPDX-License-Identifier: GPL-3.0-or-later
// The per-world state store. A world package's realm belongs to one world, so one store per realm
// is one store per world. It listens through wpmu.gmcp, keeps the Model and tells consumers, by
// role, what changed.

import { globalHost, safely, type Host } from "./host.ts";
import { createModel, type ChatMessage, type Model, type Role } from "./model.ts";
import { MESSAGES, reduce, reduceMsdp, resetSession, type Result } from "./normalise.ts";
import { isObj } from "./util.ts";

export interface StoreOptions {
  host?: Host; // default: the global wpmu
  chatLimit?: number; // messages kept (default 500)
  /**
   * How often, in ms, to read the GMCP tree while no wpmu.gmcp.on event has arrived, for hosts
   * that keep the tree but raise no events. 0 turns it off. Default 250.
   */
  pollMs?: number;
}

export interface Store {
  model(): Model;
  get<R extends Role>(role: R): Model[R];
  /** Calls fn whenever the role changes, and at once with the current value. Returns unsubscribe. */
  on<R extends Role>(role: R, fn: (value: Model[R], model: Model) => void): () => void;
  /** Calls fn once per new channel message, in order. Returns unsubscribe. */
  onMessage(fn: (message: ChatMessage, model: Model) => void): () => void;
  feed(name: string, data: unknown): Role[];
  feedMsdp(vars: unknown): Role[];
  /** Forgets everything that belonged to the connection; the chat history stays. */
  reset(): void;
  start(): void;
  stop(): void;
}

// Events are named by the case the game used, and the bus matches names exactly, so each root
// module is listened for in the three spellings games use.
const ROOTS = ["Room", "Char", "Comm", "Group", "Party"];
const spellings = (r: string): string[] => [...new Set([r, r.toLowerCase(), r.toUpperCase()])];

const STATE_ROLES: Role[] = ["room", "vitals", "status", "items", "players", "group", "chat"];

function findPath(tree: unknown, name: string): unknown {
  let cur = tree;
  for (const part of name.split(".")) {
    if (!isObj(cur)) return undefined;
    const key = Object.keys(cur).find((k) => k.toLowerCase() === part);
    if (key === undefined) return undefined;
    cur = cur[key];
  }
  return cur;
}

export function createStore(opts: StoreOptions = {}): Store {
  const host = opts.host ?? globalHost();
  const pollMs = opts.pollMs ?? 250;
  const ropts = { chatLimit: opts.chatLimit ?? 500 };
  let m = createModel();
  const listeners = new Map<Role, Set<(value: any, model: Model) => void>>();
  const messageListeners = new Set<(message: ChatMessage, model: Model) => void>();
  const handles: number[] = [];
  let msdpHandle: number | null = null;
  let poll: number | null = null;
  let seen = new Map<string, string>();
  let started = false;

  function publish(changed: readonly Role[], chat: readonly ChatMessage[]): void {
    for (const role of changed) {
      for (const fn of [...(listeners.get(role) ?? [])]) safely(host, `${role} listener`, () => fn(m[role], m));
    }
    for (const msg of chat) {
      for (const fn of [...messageListeners]) safely(host, "message listener", () => fn(msg, m));
    }
  }

  function take(r: Result): Role[] {
    m = r.model;
    publish(r.changed, r.chat);
    return r.changed;
  }

  const feed = (name: string, data: unknown): Role[] => take(reduce(m, name, data, ropts));
  const feedMsdp = (vars: unknown): Role[] => take(reduceMsdp(m, vars));

  function stopPolling(): void {
    if (poll !== null) { host.timer?.cancel?.(poll); poll = null; }
  }

  function onEvent(...args: unknown[]): void {
    const full = args.find((a): a is string => typeof a === "string" && /^gmcp\./.test(a));
    if (!full) return;
    stopPolling();
    const path = full.slice(5);
    // the event carries the message's own body after its name; the tree may already hold a later one
    // (two messages of one name in one read), so the tree is read only when the event has no body
    const own = args.find((a) => a !== null && typeof a === "object");
    const data = own !== undefined ? own : host.gmcp?.get?.(path);
    if (data === undefined || data === null) return;
    seen.set(path.toLowerCase(), JSON.stringify(data));
    feed(path, data);
  }

  function readTree(): void {
    const tree = host.gmcp?.tree?.();
    if (!isObj(tree)) return;
    for (const name of MESSAGES) {
      const data = findPath(tree, name);
      if (data === undefined || data === null) continue;
      const json = JSON.stringify(data);
      if (seen.get(name) === json) continue;
      seen.set(name, json);
      feed(name, data);
    }
  }

  function reset(): void {
    // what the tree still holds from the old connection counts as seen
    m = resetSession(m);
    publish(STATE_ROLES, []);
  }

  return {
    model: () => m,
    get: (role) => m[role],
    on(role, fn) {
      let set = listeners.get(role);
      if (!set) listeners.set(role, (set = new Set()));
      const entry = (value: any, model: Model) => fn(value, model);
      set.add(entry);
      safely(host, `${role} listener`, () => fn(m[role], m));
      return () => { set!.delete(entry); };
    },
    onMessage(fn) {
      const entry = (msg: ChatMessage, model: Model) => fn(msg, model);
      messageListeners.add(entry);
      return () => { messageListeners.delete(entry); };
    },
    feed, feedMsdp, reset,
    start() {
      if (started) return;
      started = true;
      seen = new Map();
      if (host.gmcp?.on && host.events?.off) {
        for (const root of ROOTS) for (const s of spellings(root)) handles.push(host.gmcp.on(s, onEvent));
      }
      if (host.events?.on) handles.push(host.events.on("connect", reset));
      // a package that starts mid-session reads what has already arrived
      readTree();
      if (pollMs > 0 && host.timer?.every && host.gmcp?.tree) poll = host.timer.every(pollMs, readTree);
      if (host.msdp?.on) {
        const now = host.msdp.get?.();
        if (now !== undefined && now !== null) feedMsdp(now);
        msdpHandle = host.msdp.on((vars) => { feedMsdp(vars); });
      }
    },
    stop() {
      if (!started) return;
      started = false;
      stopPolling();
      for (const h of handles.splice(0)) host.events?.off?.(h);
      if (msdpHandle !== null) { host.msdp?.off?.(msdpHandle); msdpHandle = null; }
    },
  };
}
