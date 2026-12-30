// SPDX-License-Identifier: GPL-3.0-or-later
// The chat window's state, without the host: history with a cap, unread counts, mutes, what each
// tab shows, and the matcher that decides whether a line of game text may be hidden. Tested with node.

export const ALL = "*";

export function clock(ms) {
  const d = new Date(ms), p = (n) => (n < 10 ? "0" : "") + n;
  return p(d.getHours()) + ":" + p(d.getMinutes());
}

export function createChat(cap = 1000) {
  let items = [];               // {t, c, f, x}: time, channel, from, text (no ANSI)
  const channels = new Map();   // name -> caption
  const origins = new Map();    // name -> "o" (the game's OOB data made or confirmed it) or "t" (only plain text guessed it)
  const commands = new Map();   // name -> the command that speaks on it, when the game has said one
  const aliases = new Map();    // name -> an alias learned from what the player typed (a suggestion until the player accepts it)
  let chanDefault = "";
  const own = new Map();        // name -> the command the player gave for it; it beats the game's
  const unread = new Map();
  const muted = new Set();
  const hidden = new Set();     // hidden from the main output
  let selected = ALL;
  let known = false;            // the game's type has said which (else only the text can)
  let dm = "";                  // the family's way to send a direct message
  let page = false;             // a "mush" game: its tell channel is shown as "page"
  // After a reload the host still holds each message type's last body, which arrives again as new.
  let replay = new Map(), replayUntil = 0;

  function channel(name, caption, from = "t") {
    if (!name) return false;
    if (from === "o") origins.set(name, "o"); else if (!origins.has(name)) origins.set(name, "t");
    const had = channels.get(name);
    if (had !== undefined && (!caption || had === caption)) return false;
    channels.set(name, caption || had || name);
    return true;
  }

  return {
    get selected() { return selected; },
    select(name) {
      selected = name;
      if (name === ALL) unread.clear(); else unread.delete(name);
    },
    channel,
    /** The player's own command for the channel, else the game's, else "": there is no guessing. */
    command(name) {
      if (name === "tell") return own.get(name) || commands.get(name) || (page ? "page" : dm);
      return own.get(name) || commands.get(name) || aliases.get(name) || (page && chanDefault && name && name !== ALL ? chanDefault.split("<channel>").join(name) : "");
    },
    /** Where the command comes from: own (the player said), game (the OOB list), learned (an alias seen typed), default (the family's), or "". */
    commandSource(name) {
      if (own.get(name)) return "own"; if (commands.get(name)) return "game"; if (aliases.get(name)) return "learned";
      return this.command(name) ? "default" : "";
    },
    /** The family's way to speak on any channel when nothing else is known ("@chat <channel>="); only on MUSH-family games. */
    setChannelDefault(tpl) { chanDefault = String(tpl || ""); },
    /** An alias the player typed to speak on the channel ("+pub"); true when it changes. */
    setAlias(name, alias) { const a = String(alias || "").trim(); if (!name || !a || aliases.get(name) === a) return false; aliases.set(name, a); return true; },
    alias: (name) => aliases.get(name) || "",
    own: (name) => own.get(name) || "",
    /** The kept messages, oldest first (not a copy). */
    all: () => items,
    /** The player's answer to "How do you talk on ...?"; an empty one goes back to the game's. */
    setOwn(name, command) {
      const c = String(command).trim();
      if (c) own.set(name, c); else own.delete(name);
    },
    /** True when this changes it. The game lists commands only on connect, so they are saved. */
    setCommand(name, command) {
      if (!name || !command || commands.get(name) === command) return false;
      commands.set(name, command);
      return true;
    },
    channels: () => [...channels].map(([name, caption]) => ({ name, caption })),
    caption: (name) => (name === ALL ? "All" : name === "tell" ? (page ? "Pages" : tellName(channels.get(name))) : channels.get(name) || name),
    /**
     * Labels the direct-message channel "Pages" (true: a MUSH-family game) or "Tell" (false); its id stays
     * "tell" so what was saved for it survives. `sure` marks the game's own type, which text evidence never overrides.
     */
    setPage(on, sure = true) {
      if (sure) known = true; else if (known) return false;
      const was = page; page = !!on; return was !== page;
    },
    /** The text of a direct message says what the game calls it: "X pages: ..." or "X tells you ...". True when the label changed. */
    evidence(text) {
      if (known) return false;
      const t = String(text);
      if (/^\S.{0,40} pages?(?: [^:]{1,40})?: |^You paged |^Long distance to /.test(t)) return this.setPage(true, false);
      if (/^\S.{0,40} tells you[:,] |^You tell /.test(t)) return this.setPage(false, false);
      return false;
    },
    page: () => page,
    /** How many messages each channel has, for the first set of tabs. */
    counts() { const m = new Map(); for (const it of items) m.set(it.c, (m.get(it.c) || 0) + 1); return m; },
    unread: (name) => unread.get(name) || 0,
    seen: (name) => unread.delete(name),
    muted: (name) => muted.has(name),
    hidden: (name) => hidden.has(name),
    anyHidden: () => hidden.size > 0,
    toggleMute(name) {
      if (!muted.delete(name)) { muted.add(name); unread.delete(name); }
      return muted.has(name);
    },
    toggleHidden(name) {
      if (!hidden.delete(name)) hidden.add(name);
      return hidden.has(name);
    },
    /** False when the item is only the last saved message, repeated by the host after a reload. */
    add(item, watching) {
      if (item.t < replayUntil && replay.get(item.c) === item.x) { replay.delete(item.c); return false; }
      channel(item.c, "", item.s === "t" ? "t" : "o");   // a line recognised from text (s "t") is only a guess; OOB lines carry no s
      items.push(item);
      if (items.length > cap) items = items.slice(-cap);
      if (!muted.has(item.c) && selected !== ALL && selected !== item.c && !watching) {
        unread.set(item.c, (unread.get(item.c) || 0) + 1);
      }
      return true;
    },
    /** The newest message of each channel may be handed over once more (a history batch was just taken in). */
    expectAgain(now, window = 1500) {
      replay = new Map(items.map((it) => [it.c, it.x]));
      replayUntil = now + window;
    },
    /** The game's OOB copy of a message that was first recognised from plain text: it replaces it (OOB is exact). */
    upgrade(item) {
      for (let i = items.length - 1; i >= 0 && i >= items.length - 40; i--) {
        const old = items[i];
        if (old.s === "t" && (old.x === item.x || old.x.includes(item.x) || item.x.includes(old.x))) { items[i] = { ...item, t: old.t }; channel(item.c, "", "o"); return true; }
      }
      return false;
    },
    /** Where the channel came from: "o" (OOB), "t" (text guess only) or "" (unknown). */
    origin: (name) => origins.get(name) || "",
    /**
     * The game turned out to send chat OOB: throw away what plain-text guessing produced. `all` drops every line
     * recognised from text; otherwise (a load migration) only text lines of the direct messages and of channels that
     * nothing confirms. A channel is confirmed by OOB origin, by `confirm` (names the game just declared) or by a
     * setting the player made (own command, mute, hidden). Returns the removed channel names.
     */
    purgeText({ all = false, confirm = [], only = false, pages = false } = {}) {
      const sure = new Set(confirm);
      // only: the names in `confirm` are the authority (a learned channel list), whatever origin the others had; pages: text pages stay
      const ok = (n) => n === "tell" || (!only && origins.get(n) === "o") || sure.has(n) || own.has(n) || muted.has(n) || hidden.has(n);
      const gone = [...channels.keys()].filter((n) => !ok(n));
      const dead = new Set(gone);
      items = items.filter((it) => !(it.s === "t" && (all || (it.c === "tell" && !pages) || dead.has(it.c))) && !dead.has(it.c));
      for (const n of gone) {
        channels.delete(n); origins.delete(n); commands.delete(n); aliases.delete(n); unread.delete(n);
        if (selected === n) selected = ALL;
      }
      for (const n of sure) if (channels.has(n)) origins.set(n, "o");
      return gone;
    },
    /** The command that talks on the direct-message channel when nothing else says (the family's: "page", "tell <name>"). */
    setDm(command) { dm = String(command || ""); },
    /** Is a new message of this channel a new line of the tab `tab`? */
    shows: (tab, c) => (tab === ALL ? !muted.has(c) : tab === c),
    lines(tab, max = 300) {
      const out = [];
      for (let i = items.length - 1; i >= 0 && out.length < max; i--) {
        const it = items[i];
        if (tab === ALL ? !muted.has(it.c) : tab === it.c) out.push(this.format(tab, it));
      }
      return out.reverse();
    },
    format(tab, it) {
      return clock(it.t) + "  " + (tab === ALL ? "[" + this.caption(it.c) + "] " : "") + (it.f && !it.x.includes(it.f) ? it.f + ": " : "") + it.x;
    },
    /** The messages a tab shows, oldest first, for drawing as rows. */
    items(tab, max = 300) {
      const out = [];
      for (let i = items.length - 1; i >= 0 && out.length < max; i--) {
        const it = items[i];
        if (tab === ALL ? !muted.has(it.c) : tab === it.c) out.push(it);
      }
      return out.reverse();
    },
    size: () => items.length,
    /**
     * The world was closed: its history goes (lines, channels learned from them, unread counts, what text guessed).
     * What the player set (own commands, mutes, hidden channels) stays; it is theirs, not the session's.
     */
    forget() {
      items = []; channels.clear(); origins.clear(); commands.clear(); aliases.clear(); unread.clear();
      replay = new Map(); replayUntil = 0; selected = ALL;
    },
    save: () => ({ v: 1, items, channels: [...channels], origins: [...origins], commands: [...commands], own: [...own], muted: [...muted], hidden: [...hidden], aliases: [...aliases] }),
    /** Puts saved history before what has arrived since the start. */
    restore(saved, now = 0, window = 1500) {
      if (!saved || saved.v !== 1) return;
      const old = (Array.isArray(saved.items) ? saved.items : [])
        .filter((it) => it && typeof it.x === "string" && typeof it.c === "string" && typeof it.t === "number")
        .map((it) => { if (it.r !== undefined && !sameText(it.r, it.x)) { const { r, ...rest } = it; return rest; } return it; });
      replay = new Map(old.map((it) => [it.c, it.x]));
      replayUntil = now + window;
      items = old.concat(items.filter((it) => {
        if (replay.get(it.c) !== it.x) return true;
        replay.delete(it.c);
        return false;
      })).slice(-cap);
      for (const [n, c] of saved.channels || []) if (!channels.has(n)) channels.set(n, c);
      for (const [n, o] of saved.origins || []) if ((o === "o" || o === "t") && !origins.has(n)) origins.set(n, o);
      // data saved before origins were kept: a channel is OOB's when any of its lines did not come from text, else a guess
      for (const n of channels.keys()) if (!origins.has(n)) origins.set(n, items.some((it) => it.c === n && it.s !== "t") ? "o" : "t");
      for (const [n, c] of saved.commands || []) if (!commands.has(n) && typeof c === "string" && c) commands.set(n, c);
      for (const [n, c] of saved.own || []) if (!own.has(n) && typeof c === "string" && c) own.set(n, c);
      for (const n of saved.muted || []) muted.add(n);
      for (const n of saved.hidden || []) hidden.add(n);
      for (const [n, a] of saved.aliases || []) if (!aliases.has(n) && typeof a === "string" && a) aliases.set(n, a);
    },
  };
}

// the game's own name for the channel when it is not just the id; otherwise "Tell"
const tellName = (n) => (!n || n === "tell" ? "Tell" : n);

const MAX_RUNS = 32, MAX_TEXT = 600;

const sameText = (runs, text) => Array.isArray(runs) && runs.length > 0 && runs.length <= MAX_RUNS
  && runs.every((r) => r && typeof r.text === "string") && runs.map((r) => r.text).join("") === text;

/**
 * The styled pieces of a message to keep with it: the runs cut to `text` (a trailing newline of the raw
 * message is gone from it), or undefined when there are none, they are too many, or they do not add up.
 */
export function fitRuns(runs, text) {
  if (!Array.isArray(runs) || !runs.length || text.length > MAX_TEXT) return undefined;
  const out = [];
  let left = text.length;
  for (const r of runs) {
    if (left <= 0) break;
    if (!r || typeof r.text !== "string") return undefined;
    out.push(r.text.length > left ? { ...r, text: r.text.slice(0, left) } : r);
    left -= r.text.length;
  }
  return sameText(out, text) ? out : undefined;
}

/** The runs of a message's tail from `from` (a character offset into its text), for the row's own text. */
export function runsFrom(runs, from) {
  if (!runs) return undefined;
  const out = [];
  let at = 0;
  for (const r of runs) {
    const end = at + r.text.length;
    if (end > from) out.push(at >= from ? r : { ...r, text: r.text.slice(from - at) });
    at = end;
  }
  return out.length ? out : undefined;
}

/** A message as [before, speaker, after], so the speaker can be drawn in a colour of its own. */
export function parts(it) {
  if (!it.f) return ["", "", it.x];
  const i = it.x.indexOf(it.f);
  if (i < 0) return ["", it.f + ": ", it.x];
  return [it.x.slice(0, i), it.f, it.x.slice(i + it.f.length)];
}

/** The line that says `text` with a channel's command: "+public hi", but "@chat Two Words=hi". */
export function speak(command, text) {
  return command + (command.endsWith("=") ? "" : " ") + text;
}

const norm = (s) => String(s).replace(/\s+/g, " ").trim();

/**
 * Decides whether a line may be hidden from the main output. Only a line that is exactly the text of a
 * channel message received in the last `ttl` ms is hidden, once per message; anything else is shown.
 */
export function createGate(ttl = 2000, minLength = 8) {
  let waiting = [];
  return {
    expect(text, now) {
      for (const part of String(text).split(/\r?\n/)) {
        const line = norm(part);
        if (line.length >= minLength) waiting.push({ line, until: now + ttl });
      }
      if (waiting.length > 200) waiting = waiting.slice(-200);
    },
    take(text, now) {
      waiting = waiting.filter((w) => w.until >= now);
      if (!waiting.length) return false;
      const line = norm(text), i = waiting.findIndex((w) => w.line === line);
      if (i < 0) return false;
      waiting.splice(i, 1);
      return true;
    },
    clear() { waiting = []; },
  };
}
