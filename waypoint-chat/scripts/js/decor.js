// SPDX-License-Identifier: GPL-3.0-or-later
// How a game decorates its channel lines, learned from the lines themselves and never from what the decoration looks like.
// "(Directors) [Cmdr] Nveid says, "test"" on the channel "Director": everything before the speaker (the OOB `talker`) is the
// decoration plus the speaker's chantitle; the decoration repeats across messages and is learned, the title varies per speaker
// and is kept. Lines with no speaker (emits, joins) are matched by the learned decoration, or by the longest common prefix of the
// channel's recent lines. Low confidence shows the whole line. No host calls.
import { plain as stripCodes } from "./knowledge.js";

export const MAX_CHANNELS = 80, MAX_TITLES = 200, WINDOW = 8;
const OPEN = "<[(«‹【《「『{", CLOSE = ">])»›】》」』}";
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The raw text up to the point where `plainLen` visible characters have gone by (escape sequences around it are kept). */
export function rawUpTo(raw, plainLen) {
  const s = String(raw);
  let i = 0, seen = 0;
  while (i < s.length && seen < plainLen) {
    const m = /^\x1b\[[0-9;?]*[ -/]*[@-~]/.exec(s.slice(i));
    if (m) { i += m[0].length; continue; }
    i++; seen++;
  }
  const tail = /^(?:\x1b\[[0-9;?]*[ -/]*[@-~])*/.exec(s.slice(i));
  return s.slice(0, i + (tail ? tail[0].length : 0));
}

/** Bracketed groups at the start of `s`, one after the other: [{start,end,text,inner}]. Any bracket pair; nesting is not followed. */
export function groups(s) {
  const out = [];
  let i = 0;
  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++;
    const k = OPEN.indexOf(s[i]);
    if (k < 0 || i >= s.length) break;
    const close = CLOSE[k];
    const j = s.indexOf(close, i + 1);
    if (j < 0 || j - i > 62) break;
    out.push({ start: i, end: j + 1, text: s.slice(i, j + 1), inner: s.slice(i + 1, j).replace(/^[~\s*=-]+|[~\s*=-]+$/g, "") });
    i = j + 1;
  }
  return out;
}

/** The leading tokens that every line shares ("longest common prefix", token by token), as the text of the first line. */
export function commonPrefix(lines) {
  if (lines.length < 2) return "";
  const split = lines.map((l) => l.split(/(\s+)/));
  const first = split[0];
  let n = 0;
  while (n < first.length && split.every((t) => t[n] === first[n])) n++;
  return first.slice(0, n).join("").replace(/\s+$/, "");
}

/** A decoration as a mask: digit runs (counters, clocks) vary, so they become "#". */
const mask = (s) => s.replace(/\d+/g, "#");
const maskRe = (m) => new RegExp("^\\s*" + m.split("#").map(esc).join("\\d+") + "\\s*");

/** Where the speaker's name starts: the first place it stands outside any bracket (a title may contain the name: "[Sir Bob]"). */
function talkerAt(x, talker) {
  const name = String(talker || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (!name) return -1;
  for (let i = x.indexOf(name); i >= 0; i = x.indexOf(name, i + 1)) {
    let depth = 0;
    for (const ch of x.slice(0, i)) { if (OPEN.includes(ch)) depth++; else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1); }
    if (depth === 0 && (i === 0 || /[\s>\])»›】》」』}]/.test(x[i - 1]))) return i;
  }
  return x.indexOf(name);
}

export function createDecor(saved) {
  const chan = new Map();      // channel -> { win: [masked decorations], ansi: raw form, noTalker: [lines], custom? }
  const titles = new Map();    // "channel\ttalker" -> title
  const override = new Map();  // channel -> { mode: auto|all|custom, prefix }
  const st = (c) => { let s = chan.get(c); if (!s) { s = { win: [], ansi: "", noTalker: [], shared: new Map() }; chan.set(c, s); if (chan.size > MAX_CHANNELS) chan.delete(chan.keys().next().value); } return s; };

  if (saved && saved.v === 2) {   // 1 baked a title into the decoration of a one-speaker channel: relearned
    for (const [c, d] of (Array.isArray(saved.channels) ? saved.channels : []).slice(0, MAX_CHANNELS)) {
      if (typeof c === "string" && d && Array.isArray(d.win)) chan.set(c, { win: d.win.filter((w) => typeof w === "string" && w.length <= 80).slice(-WINDOW), ansi: typeof d.ansi === "string" ? d.ansi.slice(0, 240) : "", noTalker: [], shared: new Map() });
    }
    for (const [k, t] of (Array.isArray(saved.titles) ? saved.titles : []).slice(-MAX_TITLES)) if (typeof k === "string" && typeof t === "string" && t.length <= 60) titles.set(k, t);
    for (const [c, o] of Array.isArray(saved.override) ? saved.override : []) if (typeof c === "string" && o && ["auto", "all", "custom"].includes(o.mode)) override.set(c, { mode: o.mode, prefix: String(o.prefix || "").slice(0, 80) });
  }

  /** The learned decoration of a channel: the most frequent in the recent window, newest on a tie; with how sure that is. */
  function learned(c) {
    const o = override.get(c);
    if (o && o.mode === "custom" && o.prefix) return { text: mask(o.prefix), confidence: 1, custom: true };
    const s = chan.get(c);
    if (!s || !s.win.length) return null;
    const n = new Map();
    s.win.forEach((w, i) => n.set(w, { c: (n.get(w) || { c: 0 }).c + 1, last: i }));
    const best = [...n].sort((a, b) => b[1].c - a[1].c || b[1].last - a[1].last)[0];
    return { text: best[0], confidence: best[1].c / s.win.length, support: best[1].c };
  }
  const matchLen = (l, s) => { if (!l) return -1; const m = maskRe(l.text).exec(s); return m ? m[0].length : -1; };

  return {
    learned,
    title: (channel, talker) => titles.get(channel + "\t" + talker) || "",
    ansi: (channel) => (chan.get(channel) || {}).ansi || "",
    override: (channel) => override.get(channel) || { mode: "auto", prefix: "" },
    setOverride(channel, mode, prefix = "") { if (!["auto", "all", "custom"].includes(mode)) return false; override.set(channel, { mode, prefix: String(prefix).slice(0, 80) }); return true; },
    /**
     * Reads one channel message. `x` is its plain text, `raw` the text with colour codes (to keep the decoration's colours).
     * Returns { dp, tl, ti, un }: the decoration's length (with the space after it), the title's length from there to the
     * speaker, the title, and whether nothing could be told (the row then shows the whole line).
     */
    read(channel, talker, x, raw = x, now = 0) {
      const o = override.get(channel);
      if (o && o.mode === "all") return { dp: 0, tl: 0, ti: "", un: false };
      const s = st(channel);
      const at = talkerAt(x, talker);
      if (at >= 0) {
        const pre = x.slice(0, at);
        const l = learned(channel);
        let dl = 0, ti = "", tl = 0, deco = "";
        const m = matchLen(l, pre);
        if (m >= 0) {
          dl = m; deco = pre.slice(0, m).trim(); tl = pre.length - m;
          const rest = pre.slice(m), g1 = groups(rest);
          ti = g1.length === 1 && g1[0].end === rest.trimEnd().length ? g1[0].inner : rest.trim();
          if (g1.length === 1 && ti) {
            const key = mask(g1[0].text), who = s.shared.get(key) || new Set();
            who.add(String(talker)); s.shared.set(key, who);
            if (who.size >= 3) { deco = pre.trim(); dl = pre.length; ti = ""; tl = 0; }
          }
        }
        else {
          const g = groups(pre);
          if (g.length >= 2) {
            const last = g[g.length - 1];
            // a group that every speaker has is part of the decoration; only one that differs by speaker is a title
            const key = mask(last.text), who = s.shared.get(key) || new Set();
            who.add(String(talker)); s.shared.set(key, who);
            if (who.size >= 3) { deco = pre.trim(); dl = pre.length; }
            else { deco = pre.slice(0, last.start).trim(); dl = last.start; ti = last.inner; tl = pre.length - last.start; }
          }
          else if (g.length === 1 && g[0].end < pre.trimEnd().length) {
            // one bracket group, then more words before the name: the group is the decoration, the words are the speaker's title
            deco = g[0].text; dl = g[0].end; ti = pre.slice(g[0].end).trim(); tl = pre.length - g[0].end;
          } else if (pre.trim()) { deco = pre.trim(); dl = pre.length; }
        }
        if (ti) titles.set(channel + "\t" + talker, ti);
        else if (talker && titles.has(channel + "\t" + talker) && m >= 0) titles.delete(channel + "\t" + talker);   // the title was taken off
        if (titles.size > MAX_TITLES) titles.delete(titles.keys().next().value);
        if (deco && !(o && o.mode === "custom")) {
          s.win.push(mask(deco));
          if (s.win.length > WINDOW) s.win.shift();
          if (!s.ansi || mask(deco) !== (s.last || "")) s.ansi = rawUpTo(raw, deco.length + (pre.length - pre.trimStart().length)).replace(/^\s+/, "").slice(0, 240);
          s.last = mask(deco);
        }
        return { dp: dl, tl, ti, un: false };
      }
      // no speaker in the text (an emit, a join, a system line): the learned decoration, else what recent lines share
      const l = learned(channel);
      const m = matchLen(l, x);
      if (m >= 0) return { dp: m, tl: 0, ti: "", un: false };
      s.noTalker.push(x);
      if (s.noTalker.length > WINDOW) s.noTalker.shift();
      const common = commonPrefix(s.noTalker);
      if (common && common.length <= 60 && /\S/.test(common) && groups(common).length) {
        const mm = maskRe(mask(common)).exec(x);
        if (mm) { s.win.push(mask(common)); if (s.win.length > WINDOW) s.win.shift(); return { dp: mm[0].length, tl: 0, ti: "", un: false }; }
      }
      return { dp: 0, tl: 0, ti: "", un: true };
    },
    /** A plain line that starts with this channel's learned decoration: { channel, rest } for the first channel it fits. */
    match(line) {
      const t = stripCodes(String(line));
      for (const c of chan.keys()) {
        const l = learned(c);
        const m = l && l.confidence >= 0.5 ? matchLen(l, t) : -1;
        if (m > 0) return { channel: c, rest: t.slice(m) };
      }
      return null;
    },
    /** A regex source for this channel's decoration at the start of a plain line. */
    pattern(channel) { const l = learned(channel); return l ? maskRe(l.text).source : ""; },
    save: () => ({ v: 2, channels: [...chan].map(([c, s]) => [c, { win: s.win, ansi: s.ansi }]), titles: [...titles], override: [...override] }),
    /** Forgets what was learned for these channels (their decoration, titles, override). */
    forget(names) {
      for (const n of names) { chan.delete(n); override.delete(n); for (const k of [...titles.keys()]) if (k.startsWith(n + "\t")) titles.delete(k); }
    },
    size: () => chan.size,
  };
}
