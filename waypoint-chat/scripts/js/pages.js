// SPDX-License-Identifier: GPL-3.0-or-later
// Pages and whispers that a MUSH-family game sends as ordinary text lines, not GMCP. The patterns are data
// the player can edit; this file checks them, matches lines and removes doubles. No host calls.

export const MAX_PATTERNS = 12, MAX_RE = 200, MAX_LINE = 1000, MAX_PER_SECOND = 40;

// dir: "in" is a page or whisper to the player, "out" one the player sent. Named parts: from, to, text.
// Sources: CobraMUSH src/speech.c (do_page, do_whisper) and src/bsd.c (@pemit/port page); Penn-style variants.
const NAME = String.raw`[^\s",:()]+(?: [^\s",:()]+){0,2}`;
export const DEFAULT_PATTERNS = [
  // "Jamie (j) pages: text", "Jamie pages A, B: text"
  { dir: "in", re: String.raw`^(?<from>${NAME})(?: \([^)]{1,16}\))? pages(?: (?<to>[^:"]+))?: (?<text>.*)$` },
  // "From afar, Jamie waves." and "From afar (to A, B), Jamie waves." (a pose page)
  { dir: "in", re: String.raw`^From afar(?: \(to (?<to>[^)]+)\))?, (?<from>[^\s(']+)(?: \([^)]{1,16}\))?(?<gap> ?)(?<text>.*)$` },
  // "Jamie whispers: text", "Jamie whispers to A and B: text"
  { dir: "in", re: String.raw`^(?<from>${NAME}) whispers(?: to (?<to>[^:"]+))?: (?<text>.*)$` },
  // Penn style: Jamie whispers, "text"
  { dir: "in", re: String.raw`^(?<from>${NAME}) whispers, "(?<text>.*)"(?: to (?<to>.+?))?\.?$` },
  // "You paged Jamie with 'text'" (with a closing '.' on some paths)
  { dir: "out", re: String.raw`^You paged (?:\(blind\) )?(?<to>.+?) with '(?<text>.*)'\.?$` },
  // "Long distance to Jamie: Me waves."
  { dir: "out", re: String.raw`^Long distance to (?:\(blind\) )?(?<to>[^:]+): (?<text>.*)$` },
  // You whisper, "text" to Jamie.
  { dir: "out", re: String.raw`^You whisper, "(?<text>.*)"(?: to (?<to>.+?))?\.$` },
];

// Only lines that carry one of these words are tried against the patterns (a plain, cheap test).
export const PREFILTER = /pages|whisper|From afar|Long distance|You paged/;

/** "" when the pattern is acceptable, else why not. */
export function checkPattern(p) {
  if (!p || (p.dir !== "in" && p.dir !== "out")) return "Say in or out first";
  const re = p.re;
  if (typeof re !== "string" || !re) return "The pattern is empty";
  if (re.length > MAX_RE) return "At most " + MAX_RE + " characters";
  if (!/\(\?<text>/.test(re)) return "It needs a (?<text>...) part";
  if (/\\[1-9k]/.test(re)) return "No back references";
  if (/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/.test(re)) return "A repeated group that repeats inside is too costly";
  try { new RegExp(re); } catch (e) { return "Not a valid pattern: " + (e && e.message ? e.message : e); }
  return "";
}

const clean = (list) => (Array.isArray(list) ? list : []).filter((p) => p && checkPattern(p) === "").slice(0, MAX_PATTERNS).map((p) => ({ dir: p.dir, re: p.re }));

/** The pattern set and the matcher over it. `saved` is what save() gave (null: the defaults). */
export function createPages(saved) {
  let on = saved && typeof saved.on === "boolean" ? saved.on : null;   // null: follow the game's kind
  let list = saved && Array.isArray(saved.patterns) ? clean(saved.patterns) : DEFAULT_PATTERNS.map((p) => ({ ...p }));
  let compiled = null, windowAt = 0, count = 0;
  const comp = () => (compiled ??= list.map((p) => ({ dir: p.dir, re: new RegExp(p.re) })));
  return {
    on: () => on,
    setOn(v) { on = v === null ? null : !!v; },
    /** Is capture on, given whether the game is a MUSH-family one? */
    enabled: (mush) => (on === null ? !!mush : on),
    patterns: () => list.map((p) => ({ ...p })),
    add(dir, re) {
      const p = { dir, re: String(re).trim() }, why = checkPattern(p);
      if (why) return why;
      if (list.length >= MAX_PATTERNS) return "At most " + MAX_PATTERNS + " patterns; remove one first";
      list = list.concat([p]); compiled = null;
      return "";
    },
    remove(i) { if (!(i >= 0 && i < list.length)) return false; list = list.filter((_, j) => j !== i); compiled = null; return true; },
    reset() { list = DEFAULT_PATTERNS.map((p) => ({ ...p })); compiled = null; },
    save: () => ({ v: 1, on, patterns: list }),
    /** { dir, from, to, text } for a plain line, or null. Rate capped. */
    match(line, now) {
      if (typeof line !== "string" || line.length > MAX_LINE || !PREFILTER.test(line)) return null;
      if (now - windowAt >= 1000) { windowAt = now; count = 0; }
      if (++count > MAX_PER_SECOND) return null;
      for (const p of comp()) {
        const m = p.re.exec(line);
        if (m) {
          const g = m.groups || {};
          return { dir: p.dir, from: (g.from || "").trim(), to: (g.to || "").trim(), text: g.text || "" };
        }
      }
      return null;
    },
  };
}

const norm = (s) => String(s).replace(/\s+/g, " ").trim();

/** Remembers a page's body for `ttl` ms by where it came from, so the other source's copy is a double. */
export function createDedupe(ttl = 2000) {
  let seen = [];
  return {
    /** True when the same body came from the other source lately (and that note is used up). */
    double(source, body, now) {
      seen = seen.filter((s) => s.until >= now);
      const b = norm(body), i = seen.findIndex((s) => s.body === b && s.source !== source);
      if (i >= 0) { seen.splice(i, 1); return true; }
      seen.push({ source, body: b, until: now + ttl });
      if (seen.length > 100) seen = seen.slice(-100);
      return false;
    },
  };
}

/** The line that sends `text` to `to` with the page command: "page Jamie=hi"; "<name>" in the command is replaced. */
export function pageLine(command, to, text) {
  return command.includes("<name>") ? command.split("<name>").join(to) + (command.endsWith("=") ? "" : " ") + text
    : command + " " + to + "=" + text;
}

/** The last person who paged the player, from the saved items (newest last). */
export function lastPager(items) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.c === "tell" && it.d !== "out" && (it.n || it.f)) return it.n || it.f;
  }
  return "";
}
