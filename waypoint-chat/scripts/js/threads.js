// SPDX-License-Identifier: GPL-3.0-or-later
// The Pages (or Tell) tab organised by person: one thread per conversation partner, and one per group
// (keyed by who is in it). "Nveid (Nv)" and "Nv" are one person once the alias has been seen. No host calls.
import { ALL } from "./history.js";

export const MAX_THREADS = 120;

const lc = (s) => String(s).toLowerCase();
const clean = (s) => String(s).replace(/\s+/g, " ").replace(/^[\s,]+|[\s,.]+$/g, "");

export function createThreads() {
  const aliases = new Map();     // lower-case alias -> the name it stands for
  const unread = new Map();      // thread key -> messages not looked at
  const titles = new Map();      // thread key -> how it is shown
  let selected = ALL;            // ALL is "all pages"

  /** One person: an alias becomes the name it was seen with; "Name (Nv)" teaches it. */
  function person(raw) {
    let s = clean(raw);
    const m = /^(.+?) ?\(([^()]{1,20})\)$/.exec(s);
    if (m) { aliases.set(lc(m[2]), clean(m[1])); s = clean(m[1]); }
    return aliases.get(lc(s)) || s;
  }
  const learnAlias = (name, alias) => { if (name && alias) aliases.set(lc(alias), clean(name)); };

  /** The people of a page: the counterpart, and whoever else the page named ("you and Ann", "A, B", "A and B"). */
  function people(it) {
    const out = [];
    const add = (raw) => {
      for (const part of String(raw || "").split(/\s*(?:,|\band\b|&)\s*/i)) {
        const p = person(part);
        if (p && lc(p) !== "you" && lc(p) !== "me" && !out.some((o) => lc(o) === lc(p))) out.push(p);
      }
    };
    add(it.n || (it.d === "out" ? "" : it.f));
    add(it.g);
    return out;
  }
  const keyOf = (names) => names.map(lc).sort().join("|");
  const itemKey = (it) => { const n = people(it); return n.length ? keyOf(n) : ""; };

  return {
    person, learnAlias, people, itemKey, keyOf,
    get selected() { return selected; },
    aliases: () => [...aliases],
    /** Thread of a message item; remembers its title. "" for a page with nobody named. */
    note(it) {
      const names = people(it), key = names.length ? keyOf(names) : "";
      if (key && !titles.has(key)) titles.set(key, names.join(", "));
      return key;
    },
    title: (key) => (key === ALL ? "All pages" : titles.get(key) || key),
    /** The people of a thread, for addressing a reply: "Bob" or "Ann, Bob". */
    to: (key) => (key === ALL ? "" : titles.get(key) || ""),
    select(key) { selected = key; if (key === ALL) unread.clear(); else unread.delete(key); },
    /** A page came in: counts as unread unless that thread (or All pages) is showing. */
    arrived(key, incoming) {
      if (!key || !incoming) return;
      if (selected !== key) unread.set(key, (unread.get(key) || 0) + 1);
    },
    unread: (key) => unread.get(key) || 0,
    totalUnread: () => [...unread.values()].reduce((a, n) => a + n, 0),
    /** Threads of the saved items: newest first, with their last time and size. Archive: only the newest MAX_THREADS. */
    list(items) {
      const by = new Map();
      for (const it of items) {
        if (it.c !== "tell") continue;
        const key = this.note(it);
        if (!key) continue;
        const t = by.get(key) || { key, title: titles.get(key), last: 0, count: 0 };
        t.last = Math.max(t.last, it.t); t.count++;
        by.set(key, t);
      }
      return [...by.values()].sort((a, b) => b.last - a.last || (a.title < b.title ? -1 : 1)).slice(0, MAX_THREADS)
        .map((t) => ({ ...t, unread: unread.get(t.key) || 0 }));
    },
    names: (items) => this.list(items).map((t) => t.key),
    /** Forgets the people and titles guessed from text (they are rebuilt from the lines that remain). */
    reset() { aliases.clear(); titles.clear(); unread.clear(); selected = ALL; },
    save: () => ({ v: 1, aliases: [...aliases], titles: [...titles].slice(-MAX_THREADS * 2) }),
    restore(s) {
      if (!s || s.v !== 1) return;
      for (const [a, n] of Array.isArray(s.aliases) ? s.aliases : []) if (typeof a === "string" && typeof n === "string") aliases.set(a, n);
      for (const [k, t] of Array.isArray(s.titles) ? s.titles : []) if (typeof k === "string" && typeof t === "string") titles.set(k, t);
    },
  };
}
