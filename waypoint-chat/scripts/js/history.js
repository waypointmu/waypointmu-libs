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
  const commands = new Map();   // name -> the command that speaks on it, when the game has said one
  const own = new Map();        // name -> the command the player gave for it; it beats the game's
  const unread = new Map();
  const muted = new Set();
  const hidden = new Set();     // hidden from the main output
  let selected = ALL;
  // After a reload the host still holds each message type's last body, which arrives again as new.
  let replay = new Map(), replayUntil = 0;

  function channel(name, caption) {
    if (!name) return false;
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
    command: (name) => own.get(name) || commands.get(name) || "",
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
    caption: (name) => (name === ALL ? "All" : channels.get(name) || name),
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
      channel(item.c);
      items.push(item);
      if (items.length > cap) items = items.slice(-cap);
      if (!muted.has(item.c) && selected !== ALL && selected !== item.c && !watching) {
        unread.set(item.c, (unread.get(item.c) || 0) + 1);
      }
      return true;
    },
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
    save: () => ({ v: 1, items, channels: [...channels], commands: [...commands], own: [...own], muted: [...muted], hidden: [...hidden] }),
    /** Puts saved history before what has arrived since the start. */
    restore(saved, now = 0, window = 1500) {
      if (!saved || saved.v !== 1) return;
      const old = (Array.isArray(saved.items) ? saved.items : [])
        .filter((it) => it && typeof it.x === "string" && typeof it.c === "string" && typeof it.t === "number");
      replay = new Map(old.map((it) => [it.c, it.x]));
      replayUntil = now + window;
      items = old.concat(items.filter((it) => {
        if (replay.get(it.c) !== it.x) return true;
        replay.delete(it.c);
        return false;
      })).slice(-cap);
      for (const [n, c] of saved.channels || []) if (!channels.has(n)) channels.set(n, c);
      for (const [n, c] of saved.commands || []) if (!commands.has(n) && typeof c === "string" && c) commands.set(n, c);
      for (const [n, c] of saved.own || []) if (!own.has(n) && typeof c === "string" && c) own.set(n, c);
      for (const n of saved.muted || []) muted.add(n);
      for (const n of saved.hidden || []) hidden.add(n);
    },
  };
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
