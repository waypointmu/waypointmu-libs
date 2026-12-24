// SPDX-License-Identifier: GPL-3.0-or-later
// How chat looks as plain text in worlds that send no OOB (GMCP) chat. The baked knowledge is the data
// file data/chat-families.json (families of regexes with named groups); the player's own patterns sit
// beside it. OOB data is exact and always wins: this file only classifies lines. No host calls.

export const MODES = ["auto", "standard", "both", "mine", "off"];
/** The words that name a game's codebase: its type, menu name, id, and what the engine's detection saw (the signal, e.g. "MSSP CODEBASE=PennMUSH 1.8.8p0", and the detected type under a choice). */
function kindWords(g) {
  return [g.type, g.name, g.game, g.id, g.detected, g.signal].map((x) => String(x || "").toLowerCase()).join(" ");
}
/** The MU* codebase the words name: "rhost", "mux", "penn" (PennMUSH, CobraMUSH: <Chan>), "mush" (TinyMUSH), or "". */
function codebaseOf(words) {
  return /\brhost/.test(words) ? "rhost" : /\b(?:tiny)?mux\b/.test(words) ? "mux" : /\bpenn(?:mush)?\b|cobra/.test(words) ? "penn" : /tinymush/.test(words) ? "mush" : "";
}
/**
 * What a connection's game type is for chat: { family, text }. family is "mush" (any MU*: pages, @chat), "mud" (a MUD of another
 * family: tell), or "". text is the codebase's way of showing channels: see textFamilyOf. A type with no family but a MU* codebase
 * named by its name, id or the detection's signal (a relay's partial answer) is a MU*, not a plain MUD; a family the type states wins.
 */
export function gameKindOf(g) {
  if (!g) return { family: "", text: "" };
  const own = codebaseOf(String(g.type || "").toLowerCase() + " " + String(g.name || g.game || g.id || "").toLowerCase());
  const seen = own || codebaseOf(kindWords(g));
  if (g.family === "mush" || (!g.family && seen)) {
    const text = own || seen;
    return { family: text === "rhost" ? "rhost" : text === "mux" ? "mux" : "mush", text };
  }
  if (!g.family) return { family: "", text: "" };
  return { family: "mud", text: "mud" };
}

/** How a connection's game type reads for text: "penn" (PennMUSH, CobraMUSH: <Chan>), "mush" (TinyMUSH), "mux", "rhost" (bracket forms), "mud", or "" when a MUSH type is not known. */
export function textFamilyOf(g) { return gameKindOf(g).text; }

/** CobraMUSH sends all its channel data as OOB (Comm.Channel.*): its type alone makes the world an OOB world. */
export const isCobra = (g) => !!g && g.family === "mush" && /cobra/.test(String(g.type || "").toLowerCase() + " " + String(g.name || "").toLowerCase());

export const MODE_NAMES = {
  auto: "automatic (standard for this game type, off once the game sends chat itself)",
  standard: "standard for this game type", both: "standard + my patterns", mine: "only my patterns", off: "off (OOB only)",
};
export const MAX_MINE = 24, MAX_RE = 240, MAX_LINE = 1000, MAX_PER_SECOND = 300;
export const KINDS = ["channel", "page-in", "page-out", "page-note"];

const ESC = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)|%[xc][a-z0-9]|%[nr]/gi;
const STAMP = /^\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s+/;

/** A line as the patterns see it: colour codes and a leading timestamp gone, trimmed. */
export function plain(line) {
  return String(line).replace(ESC, "").replace(/[\r\n]+$/, "").replace(STAMP, "").replace(/\s+$/, "");
}

/** The game's own announcement ("GAME: Guest-1 has connected ...", "GAME: Shutdown by ..."): never channel chat or a page. */
export function isGameNotice(line) { return /^GAME:(?:\s|$)/.test(plain(line)); }

/**
 * The bulletin board (CobraMUSH CNET, M*U*S*H's +bbread) lists "Name (#N): K unread (1, 2, 3)" and heads it with
 * "Unread Postings on the Global Bulletin Board": plain game output, never chat. Anchored at the start of the line and
 * the whole board shape is required (name, dbref in parentheses, colon, "K unread", an optional number list), so a
 * "<Chan> ..." or "[Chan] ..." line, or a player quoting a dbref, is never taken for it. Applies in every mode and family.
 */
export function isBoardLine(line) {
  const t = plain(line);
  // "Name (#N): K unread (1, 2, 3)": the whole board listing, any indent, with or without the space before the dbref
  return /^\s*[^\s<\[][^\r\n]{0,80}?\s?\(#\d+\):\s+\d+ unread\b(?:\s*\([\d,\s]*\))?\s*$/.test(t)
    // "Boardname(#34): text": a name with a dbref then a colon is a board or object listing, never "Name (Channel): text"
    || /^\s*[^\s<\[()#:][^\r\n():<>\[\]]{0,60}?\s?\(#\d+\):(?:\s|$)/.test(t)
    || /^[-=\s]*Unread Postings on the Global Bulletin Board[-=\s]*$/i.test(t);
}

// Template parts: {channel} {sender} {recipient} {text} {title} {alias}, and {*} for anything.
const PART = {
  channel: String.raw`(?<channel>[^<>\[\]]{1,40}?)`, sender: String.raw`(?<sender>[^\s",:()<>\[\]]+(?: [^\s",:()<>\[\]]+){0,2}?)`,
  recipient: String.raw`(?<recipient>.+?)`, text: String.raw`(?<text>.*)`, title: String.raw`(?<title>[^\]]{1,40})`,
  alias: String.raw`(?<alias>[^)]{1,20})`, "*": ".*?",
};

/** A template like '<{channel}> {sender} says, "{text}"' as a regex source, or {error}. */
export function compileTemplate(t) {
  const src = String(t);
  if (!src.trim()) return { error: "The template is empty" };
  if (src.length > MAX_RE) return { error: "At most " + MAX_RE + " characters" };
  let out = "^", seen = new Set();
  for (const piece of src.trim().split(/(\{[a-z*]+\})/)) {
    const m = /^\{([a-z*]+)\}$/.exec(piece);
    if (m) {
      if (!PART[m[1]]) return { error: "Unknown part {" + m[1] + "}; use channel, sender, recipient, text, title, alias or *" };
      if (m[1] !== "*" && seen.has(m[1])) return { error: "{" + m[1] + "} is used twice" };
      seen.add(m[1]);
      out += PART[m[1]];
    } else out += piece.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&").replace(/\s+/g, "\\s+");
  }
  if (!seen.has("text")) return { error: "It needs {text}" };
  return { re: out + "$" };
}

/** "" when a regex is acceptable: size, no back references, no repeated group that repeats inside, runs fast. */
export function checkRegex(re) {
  if (typeof re !== "string" || !re) return "The pattern is empty";
  if (re.length > MAX_RE) return "At most " + MAX_RE + " characters";
  if (!/\(\?<text>/.test(re)) return "It needs a (?<text>...) part";
  if (/\\[1-9k]/.test(re)) return "No back references";
  if (/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/.test(re)) return "A repeated group that repeats inside is too costly";
  let rx;
  try { rx = new RegExp(re); } catch (e) { return "Not a valid pattern: " + (e && e.message ? e.message : e); }
  const t0 = Date.now();
  for (const probe of ["a".repeat(MAX_LINE), "a ".repeat(MAX_LINE / 2), "<" + "a".repeat(MAX_LINE - 2) + "!"]) rx.test(probe);
  if (Date.now() - t0 > 40) return "The pattern is too slow on long lines";
  return "";
}

const ENTITY_KEYS = ["channel", "sender", "recipient", "others", "text", "title", "alias", "event", "state", "verb"];

function build(entry, vars, source) {
  let re = entry.re;
  for (const [k, v] of Object.entries(vars || {})) re = re.split("{{" + k + "}}").join(v);
  return { ...entry, re, rx: new RegExp(re), source };
}

/**
 * The matcher: `table` is the parsed data file, `saved` what save() gave. Modes: auto (the default: the
 * standard table of the game's family, off once the game sends its own chat), standard, both, mine, off.
 */
export function createKnowledge(table, saved) {
  const vars = (table && table.vars) || {};
  const fams = (table && table.families) || {};
  const std = {};
  for (const [name, f] of Object.entries(fams)) std[name] = (f.patterns || []).map((p) => build(p, vars, "standard"));
  // a family that dresses like another adds to its table; inheritPatterns "nonchannel" takes only its pages, whispers and notes
  // (PennMUSH/CobraMUSH use the angle channel form only, never the bracket one of the others)
  for (const [name, f] of Object.entries(fams)) if (f.inherits && std[f.inherits]) std[name] = std[name].concat(f.inheritPatterns === "nonchannel" ? std[f.inherits].filter((p) => p.kind !== "channel") : std[f.inherits]);
  let mode = saved && MODES.includes(saved.mode) ? saved.mode : "auto";
  let mine = [];
  let nextId = 1;
  const compile = (p) => {
    const re = p.template ? compileTemplate(p.template).re : p.re;
    return re ? { id: p.id, kind: p.kind, re, template: p.template, on: p.on !== false, note: p.note || "", source: "mine", rx: new RegExp(re) } : null;
  };
  const clean = (list) => (Array.isArray(list) ? list : []).filter((p) => p && KINDS.includes(p.kind) && !problem(p)).slice(0, MAX_MINE)
    .map((p) => ({ id: String(p.id || "m" + nextId++), kind: p.kind, template: p.template ? String(p.template) : undefined, re: p.template ? undefined : String(p.re), on: p.on !== false, note: String(p.note || "") }));
  function problem(p) {
    if (!p || !KINDS.includes(p.kind)) return "The kind is one of " + KINDS.join(", ");
    if (p.template) { const c = compileTemplate(p.template); return c.error || checkRegex(c.re); }
    return checkRegex(p.re);
  }
  if (saved && Array.isArray(saved.mine)) mine = clean(saved.mine);
  let compiled = null, windowAt = 0, count = 0;
  const comp = () => (compiled ??= mine.map(compile).filter(Boolean));
  const recent = [];   // lines that look like chat but matched nothing

  const looksLikeChat = (l) => /^[<\[][^<>\[\]]{1,40}[>\]] \S/.test(l) || /^[A-Za-z][\w -]{0,24}: \S/.test(l) || /\b(?:pages|tells you|says,|whispers)\b/.test(l);

  function active(eff, family) {
    const list = [];
    if (eff === "standard" || eff === "both" || eff === "auto") {
      if (std[family]) list.push(...std[family]);
      else {
        // unknown family: the angle form, and of the bracket forms only the full 'says ...' shape (no bare emits or poses);
        // the mud rules never run here ("Name (Channel): text" is not a MUSH channel form)
        list.push(...(std.penn || []));
        list.push(...(std.mush || []).filter((p) => p.kind === "channel" && !p.known && !p.form && !p.event));
      }
    }
    if (eff === "mine" || eff === "both" || eff === "auto") list.push(...comp().filter((p) => p.on));
    return list;
  }

  /** The mode that applies. `oob`: the game sends its chat OOB, which is exact, so no text matching of any kind (the player's own patterns included) decides anything. */
  const effective = (oob) => (oob ? "off" : mode === "auto" ? "standard" : mode);

  function run(line, { family = "", known = new Set(), oob = false, strict = false, now = 0 } = {}, trace = null, force = null) {
    const eff = force || effective(oob);
    if (eff === "off") return null;
    const text = plain(line);
    if (!text || text.length > MAX_LINE) return null;
    if (isBoardLine(text)) return null;    // the CNET bulletin board is game output, not chat
    if (isGameNotice(text)) return null;   // the game's announcement stays in the main text; "GAME" is not a channel
    if (!force) {
      if (now - windowAt >= 1000) { windowAt = now; count = 0; }
      if (++count > MAX_PER_SECOND) return null;
    }
    const knownLc = new Set([...known].map((k) => String(k).toLowerCase()));
    for (const p of active(eff, family)) {
      const m = p.rx.exec(text);
      if (trace) trace.push({ id: p.id, kind: p.kind, source: p.source, hit: !!m });
      if (!m) continue;
      const g = m.groups || {};
      // a world whose channel list was learned (probed) is just as strict about channels; its pages still come from text
      if (strict && !oob && !force && p.kind === "channel" && !knownLc.has(String(g.channel || "").trim().toLowerCase())) continue;
      if (p.known && !knownLc.has(String(g.channel || "").trim().toLowerCase())) {
        if (p.event) return null;   // a join, leave or connect line of a channel not known is nothing: it must not fall through to a pose that would make the channel
        continue;
      }
      const out = { kind: p.kind, by: p.id, source: p.source, line: text };
      for (const k of ENTITY_KEYS) if (g[k] !== undefined && g[k] !== "") out[k] = String(g[k]).trim();
      if (p.form) out.form = p.form;
      if (p.kind === "channel" && !out.sender && !p.event) out.form = out.form || "emit";
      if (out.text === undefined) out.text = "";
      return out;
    }
    if (!force && looksLikeChat(text)) { recent.push(text); if (recent.length > 20) recent.shift(); }
    return null;
  }

  return {
    mode: () => mode,
    setMode(m) { if (!MODES.includes(m)) return false; mode = m; return true; },
    effective,
    /** The dialogue the text-line trigger needs: should lines be looked at at all? */
    wants: (oob) => effective(oob) !== "off",
    classify: (line, ctx) => run(line, ctx),
    /** For the test box: what a pasted line is, in each mode the player could choose, and which patterns were tried. */
    explain(line, ctx = {}) {
      const trace = [], got = run(line, { ...ctx, now: 0 }, trace, ctx.oob ? "off" : (mode === "mine" ? "mine" : mode === "both" ? "both" : "standard"));
      return { result: got, tried: trace };
    },
    mine: () => mine.map((p) => ({ ...p })),
    add(kind, text) {
      const t = String(text).trim();
      const p = { id: "m" + nextId++, kind, on: true };
      if (/\{[a-z*]+\}/.test(t)) p.template = t; else p.re = t;
      const why = problem(p);
      if (why) return why;
      if (mine.length >= MAX_MINE) return "At most " + MAX_MINE + " patterns; remove one first";
      mine = mine.concat([clean([p])[0]]); compiled = null;
      return "";
    },
    remove(i) { if (!(i >= 0 && i < mine.length)) return false; mine = mine.filter((_, j) => j !== i); compiled = null; return true; },
    toggle(i) { if (!(i >= 0 && i < mine.length)) return false; mine = mine.map((p, j) => (j === i ? { ...p, on: !p.on } : p)); compiled = null; return true; },
    move(i, d) { const j = i + d; if (!(i >= 0 && i < mine.length && j >= 0 && j < mine.length)) return false; const c = mine.slice(); [c[i], c[j]] = [c[j], c[i]]; mine = c; compiled = null; return true; },
    clear() { mine = []; compiled = null; },
    exportJson: () => JSON.stringify({ v: 1, mine }, null, 1),
    /** Replaces the player's patterns from exported JSON; returns "" or why not. Bad patterns are named, none is half taken. */
    importJson(text) {
      let d;
      try { d = JSON.parse(text); } catch (e) { return "Not JSON: " + (e && e.message ? e.message : e); }
      if (!d || !Array.isArray(d.mine)) return "Expected {\"mine\": [ ... ]}";
      for (let i = 0; i < d.mine.length; i++) { const w = problem(d.mine[i]); if (w) return "Pattern " + (i + 1) + ": " + w; }
      if (d.mine.length > MAX_MINE) return "At most " + MAX_MINE + " patterns";
      mine = clean(d.mine); compiled = null;
      return "";
    },
    /** Lines that looked like chat and matched nothing, newest last. */
    unsorted: () => recent.slice(),
    forget: () => { recent.length = 0; },
    /** A template for a sample line, or null: "<Public> Bob says, \"hi\"" gives '<{channel}> {sender} says, "{text}"'. */
    learn(line) {
      const l = plain(line);
      let m;
      if ((m = /^([<\[])([^<>\[\]]{1,40})([>\]]) (\S+(?: \S+){0,2}?) (says|asks|exclaims),? "(.*)"$/.exec(l)))
        return { kind: "channel", template: m[1] + "{channel}" + m[3] + ' {sender} ' + m[5] + ', "{text}"' };
      if ((m = /^([<\[])([^<>\[\]]{1,40})([>\]]) (\S+) (.+)$/.exec(l))) return { kind: "channel", template: m[1] + "{channel}" + m[3] + " {sender} {text}" };
      if ((m = /^(\S+(?: \S+){0,2}?) pages: (.*)$/.exec(l))) return { kind: "page-in", template: "{sender} pages: {text}" };
      if ((m = /^(\S+(?: \S+){0,2}?) (tells|whispers to) you[:,] (.*)$/.exec(l))) return { kind: "page-in", template: "{sender} " + m[2] + " you: {text}" };
      if ((m = /^You (tell|paged|page) (\S+)(?: with)?[:,]? (.*)$/.exec(l))) return { kind: "page-out", template: "You " + m[1] + " {recipient}: {text}" };
      if ((m = /^(\S+(?: \S+){0,2}?): (.*)$/.exec(l))) return { kind: "channel", template: "{channel}: {text}" };
      return null;
    },
    save: () => ({ v: 1, mode, mine }),
  };
}

/** The channel names a table knows nothing of but a line reveals: used to learn channels from earlier traffic. */
export function learnChannel(got) { return got && got.kind === "channel" && got.channel && !got.known ? got.channel : ""; }
