// SPDX-License-Identifier: GPL-3.0-or-later
// Which channels are tabs. A few primary tabs (All, the favourites, the ones talked on or that spoke most
// recently) sit in a strip; every other channel is behind "More". A channel that gets new activity and is
// not primary takes the least recently used slot for a while. No host calls: tested with node.
import { ALL } from "./history.js";

export const DM = "tell";          // the direct-message channel's stable id, whatever it is labelled
export const MIN_TABS = 3, MAX_TABS = 8, DEFAULT_TABS = 5;

export function createStrip({ max = DEFAULT_TABS, favs: startFavs = [DM], keep = DM } = {}) {
  let size = Math.min(MAX_TABS, Math.max(MIN_TABS, Math.trunc(max) || DEFAULT_TABS));
  let favs = startFavs.slice();                 // ordered; the direct messages are a favourite from the start
  let slots = [];                  // the primary channels after "All", in the order drawn (stable: no jumping)
  const used = new Map();          // name -> when it was last chosen or spoke
  const fresh = new Set();         // promoted by activity and not yet looked at
  const cap = () => size - 1;

  function evict(name, selected, unreadOf, force) {
    const ok = (s) => s !== selected && s !== name && !(s === keep && unreadOf(s) > 0) && (force || !favs.includes(s));
    let best = -1;
    slots.forEach((s, i) => { if (ok(s) && (best < 0 || (used.get(s) || 0) < (used.get(slots[best]) || 0))) best = i; });
    return best;
  }

  /** Puts `name` in the strip when there is room or a slot that may go; returns whether it is there. */
  function place(name, { selected = ALL, unreadOf = () => 0, force = false } = {}) {
    if (name === ALL) return true;
    if (slots.includes(name)) return true;
    if (slots.length < cap()) { slots.push(name); return true; }
    const at = evict(name, selected, unreadOf, force);
    if (at < 0) return false;
    fresh.delete(slots[at]);
    slots[at] = name;                // in its place: the others do not move
    return true;
  }

  return {
    get size() { return size; },
    setSize(n) {
      const was = size;
      size = Math.min(MAX_TABS, Math.max(MIN_TABS, Math.trunc(n) || DEFAULT_TABS));
      while (slots.length > cap()) {
        const at = evict("", "", () => 0, false);
        slots.splice(at < 0 ? slots.length - 1 : at, 1);
      }
      return size !== was;
    },
    favourites: () => favs.slice(),
    isFav: (n) => favs.includes(n),
    toggleFav(n, ctx) {
      if (n === ALL) return false;
      if (favs.includes(n)) favs = favs.filter((f) => f !== n);
      else { favs.push(n); place(n, ctx); }
      return favs.includes(n);
    },
    isFresh: (n) => fresh.has(n),
    lastUsed: (n) => used.get(n) || 0,
    /** The channel list changed: favourites and newcomers fill the free slots, in that order. */
    fill(names) {
      const known = new Set(names);
      slots = slots.filter((s) => known.has(s));
      for (const f of favs) if (known.has(f) && slots.length < cap() && !slots.includes(f)) slots.push(f);
      for (const n of names) if (slots.length < cap() && !slots.includes(n)) slots.push(n);
    },
    /** The player chose a channel: it is a tab now and was used just now. */
    choose(name, now, ctx) {
      if (name === ALL) return;
      used.set(name, now);
      fresh.delete(name);
      place(name, { ...ctx, selected: name });
    },
    /** A message arrived on `name`. True when the strip changes (a channel came forward). */
    activity(name, now, ctx = {}) {
      if (name === ALL) return false;
      used.set(name, now);
      if (slots.includes(name)) return false;
      if (ctx.muted) return false;
      const force = name === keep && (ctx.unreadOf ? ctx.unreadOf(name) : 1) > 0;
      if (!place(name, { ...ctx, force })) return false;
      fresh.add(name);
      return true;
    },
    /** The tabs after "All". */
    tabs: () => slots.slice(),
    /** Everything else, most recently active first. */
    more(names) {
      return names.filter((n) => !slots.includes(n)).sort((a, b) => (used.get(b) || 0) - (used.get(a) || 0) || (a < b ? -1 : 1));
    },
    /** First run with history: the most active channels, the direct messages first. */
    seed(counts) {
      const names = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || (a < b ? -1 : 1));
      slots = [];
      for (const f of favs) if (counts.has(f) && slots.length < cap()) slots.push(f);
      for (const n of names) if (slots.length < cap() && !slots.includes(n)) slots.push(n);
    },
    /** These channels are gone: no tab, favourite or use time for them. */
    forget(names) {
      const gone = new Set(names);
      slots = slots.filter((n) => !gone.has(n)); favs = favs.filter((n) => !gone.has(n));
      for (const n of gone) { used.delete(n); fresh.delete(n); }
    },
    hasState: () => slots.length > 0,
    save: () => ({ v: 1, size, favs, slots, used: [...used] }),
    restore(s) {
      if (!s || s.v !== 1) return;
      const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === "string" && x && x !== ALL) : []);
      size = Math.min(MAX_TABS, Math.max(MIN_TABS, Math.trunc(s.size) || DEFAULT_TABS));
      favs = strs(s.favs);
      slots = strs(s.slots).slice(0, cap());
      used.clear();
      for (const e of Array.isArray(s.used) ? s.used : []) if (Array.isArray(e) && typeof e[0] === "string" && Number.isFinite(e[1])) used.set(e[0], e[1]);
    },
  };
}

/** "now", "3m", "2h", "5d": how long ago, for the picker. */
export function ago(t, now) {
  if (!t) return "";
  const s = Math.max(0, Math.floor((now - t) / 1000));
  if (s < 45) return "now";
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + "m";
  if (s < 86400) return Math.round(s / 3600) + "h";
  return Math.round(s / 86400) + "d";
}

/** The picker's matches: every channel whose caption or id has all the typed words. */
export function pick(chat, strip, find, now) {
  const words = String(find || "").toLowerCase().split(/\s+/).filter(Boolean);
  const rows = chat.channels().map((ch) => ({ name: ch.name, caption: chat.caption(ch.name) }))
    .filter((r) => words.every((w) => r.caption.toLowerCase().includes(w) || r.name.toLowerCase().includes(w)));
  const key = (r) => (strip.isFav(r.name) ? 2 : 0) + (chat.unread(r.name) ? 1 : 0);
  return rows.sort((a, b) => key(b) - key(a) || strip.lastUsed(b.name) - strip.lastUsed(a.name) || (a.caption < b.caption ? -1 : 1))
    .map((r) => ({ ...r, fav: strip.isFav(r.name), unread: chat.muted(r.name) ? 0 : chat.unread(r.name), muted: chat.muted(r.name),
      ago: ago(lastTime(chat, r.name), now), primary: strip.tabs().includes(r.name) }));
}

function lastTime(chat, name) {
  const all = chat.all();
  for (let i = all.length - 1; i >= 0; i--) if (all[i].c === name) return all[i].t;
  return 0;
}

/** The channels the All view's composer can talk on: real channels only (not All, not the direct-message tab). */
export const sayChoices = (tabs) => tabs.filter((n) => n !== DM && n !== ALL);

/** The channel it talks on: the last real channel spoken on, else the first real channel tab, else "". */
export function sayDefault(last, known, tabs) {
  if (last && last !== DM && last !== ALL && known.includes(last)) return last;
  return sayChoices(tabs)[0] || "";
}
