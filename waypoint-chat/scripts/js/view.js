// SPDX-License-Identifier: GPL-3.0-or-later
// What the chat layout's `{@Chat:...}` bindings read, worked out from the chat state. No host calls.
// Colours are not chosen here: a channel or a speaker gets a hue number, and the client's painter
// draws that hue in the player's theme.
import { ALL, clock, parts, runsFrom } from "./history.js";
import { MAX_PATTERNS, lastPager } from "./pages.js";
import { hint as recipientHint } from "./recipients.js";

const HUES = 6;

export function hueOf(chat, name) {
  if (name === ALL) return 0;
  return Math.max(0, chat.channels().findIndex((ch) => ch.name === name)) % HUES;
}

function speakerHue(s) {
  let h = 0;
  for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % HUES;
}

/**
 * The badge already names the channel: the raw "<Name>", "[Name]" or "(Name)" in front of the message is left out of the
 * row (the stored message keeps it). Plural and singular match ("Directors" for "Director").
 */
export function dropPrefix(out, it, names) {
  const re = /^(\s*)[<\[(]([^<>\[\]()]{1,40})[>\])]\s*/;
  const same = (inner) => names.some((n) => {
    const a = String(n).toLowerCase(), b = inner.trim().toLowerCase();
    return a && b && (a === b || a + "s" === b || b + "s" === a);
  });
  const m = re.exec(out.before || "") ;
  if (m && same(m[2])) { out.before = out.before.slice(m[0].length); return; }
  if (!out.who) {
    const t = re.exec(out.text);
    if (t && same(t[2])) {
      out.text = out.text.slice(t[0].length);
      if (out.runs) { const r = runsFrom(out.runs, t[0].length); if (r) out.runs = r; else delete out.runs; }
    }
  }
}

export function row(chat, tab, it, showAll = false) {
  const [before, who, after] = parts(it);
  const out = { time: clock(it.t), before, who, text: after };
  if (it.un) out.unparsed = true;
  if (it.sy) out.system = true;   // a small system note of the game (a join, a refusal), not speech
  if (it.r) {
    // the colours are of the message text; with no speaker split off, the whole text carries them
    const from = who ? before.length + (it.x.indexOf(it.f) >= 0 ? it.f.length : 0) : 0;
    const runs = who ? runsFrom(it.r, from) : it.r;
    if (!who) { out.before = ""; out.text = it.x; }
    if (runs) out.runs = runs;
  }
  if (who) out.whoHue = speakerHue(it.f);
  if (tab === ALL) { out.tag = chat.caption(it.c); out.tagHue = hueOf(chat, it.c); }
  // the decoration is the channel's name in the game's dress: hidden wherever the channel is already named (the badge in All, the
  // tab itself in a channel's tab); the speaker's title stays as its own part. "Prefix: show everything" shows the line as sent.
  if (!showAll && (tab === ALL || chat.items(tab).length >= 0)) {
    if (it.dp !== undefined && !it.un) {
      // the learned decoration and the speaker's title were measured when the line came: the badge is the decoration, the title is its own part
      const start = it.dp + (it.tl || 0), from = it.f && it.x.startsWith(it.f, start) ? start + it.f.length : start;
      out.before = ""; out.who = it.f && from > start ? it.f : ""; out.text = it.x.slice(from);
      if (it.ti) out.title = it.ti;
      if (it.r) { const r = runsFrom(it.r, from); if (r) out.runs = r; else delete out.runs; } else delete out.runs;
      if (!out.who) { out.text = it.x.slice(it.dp); if (it.r) { const r = runsFrom(it.r, it.dp); if (r) out.runs = r; } }
    } else if (!it.un) dropPrefix(out, it, [chat.caption(it.c), it.c]);
  }
  return out;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function dayOf(ms) { const d = new Date(ms); return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()]; }

/** The rows of a tab; with no messages yet, one line that says so and what to do. */
function rowsOf(chat, tab, command, only, showAll) {
  const items = only ? chat.items(tab).filter(only) : chat.items(tab);
  if (items.length) {
    // a line that says the day when it changes, so a long history reads as days
    const out = [];
    let day = "";
    for (const it of items) {
      const d = dayOf(it.t);
      if (day && d !== day) out.push({ time: "", before: "", who: "", text: "—— " + d + " ——" });
      day = d;
      out.push(row(chat, tab, it, showAll));
    }
    return out;
  }
  const hint = tab === ALL ? "Messages from every channel show here." : command ? "Say hello below." : "";
  return [{ time: "", before: "", who: "", text: ("No messages yet. " + hint).trim() }];
}

/** The document the layout binds to, for the tab (or the channel's own window) `tab`. */
export function bindings(chat, tab, { tabbed = false, popped = false, problem = "", editing = false, pages = null, to = "", menu = false, picker = false, sayOn = "", sayOpen = false, sayChoices = 0, addMode = false, colourMode = "keep", display = "auto", strip = null, thread = "", threadTo = "", recipients = null, canReply = false, sugShow = false, threadsShow = false, matchOpen = true, only = null } = {}) {
  const command = tab === ALL ? "" : chat.command(tab);
  const why = tab === ALL ? (sayOn ? problem : "Pick a channel to talk")
    : !command || editing ? "How do you talk on " + chat.caption(tab) + "?"
    : problem;
  const one = tabbed && tab !== ALL;
  const dm = tab === "tell", who = to || threadTo || lastPager(chat.all());
  return {
    tabbed, one,
    head: { show: tabbed && tab !== ALL, name: tab === ALL ? "All channels" : chat.caption(tab) + (thread && threadTo ? " · " + threadTo : "") },
    to: { show: tabbed && tab === "tell" && (!thread || thread === ALL || addMode), addbtn: tabbed && tab === "tell" && !!thread && thread !== ALL && !addMode, hint: recipients && recipients.length ? "Add another name" : "To: name(s), comma separated", canreply: canReply, sugshow: sugShow },
    sayon: { show: tabbed && tab === ALL && !!sayOn, open: tabbed && tab === ALL && sayOpen, text: sayOn ? chat.caption(sayOn) + (sayChoices > 1 ? " ▾" : "") : "" },
    threads: { show: tabbed && tab === "tell" && threadsShow },
    matching: pages && pages.mode ? "Text matching: " + pages.mode() + " (change)" : "",
    menu: { open: one && menu },
    talk: { show: one && !editing && tab !== "tell" && !!command && !["game", "own"].includes(chat.commandSource(tab)), text: "Talk with: " + command + (chat.commandSource(tab) === "learned" ? " (learned)" : "") },
    colours: "Colours: " + colourMode + " (change)",
    display: tab === ALL ? "" : "Prefix: " + display + " (change)",
    picker: { open: tabbed && picker, closed: !(tabbed && picker), none: false },
    fav: strip && strip.isFav(tab) ? "Remove from favourites" : "Make a favourite",
    tabsize: strip ? "Tabs shown: " + strip.size + " (change)" : "",
    rows: rowsOf(chat, tab, command, only, display === "all"),
    mute: one && chat.muted(tab) ? "Unmute" : "Mute",
    popout: one && popped ? "Close its window" : "Own window",
    hide: one && chat.hidden(tab) ? "Show in main text" : "Hide from main text",
    say: { show: tab !== ALL || (tabbed && !!sayOn), hint: tab === ALL ? (sayOn ? "Say on " + chat.caption(sayOn) : "") : dm ? (recipients ? recipientHint(recipients, chat.page()) : (chat.page() ? "Page " : "Tell ") + (who || "someone (type a name in To:)")) : "Say on " + chat.caption(tab), why, note: !!why },
    pages: pageBindings(chat, tab, tabbed && !matchOpen ? null : pages, to),
    how: { show: tab !== ALL && (!command || editing), hint: command ? "Now: " + command : "The command, like +public" },
  };
}

// The page channel's extra controls: the capture switch, the pattern box and the To: box.
function pageBindings(chat, tab, pages, to) {
  const show = tab === "tell" && !!pages;
  if (!show) return { show: false, capture: "", hint: "", tohint: "", count: "" };
  const who = to || lastPager(chat.all());
  return {
    show,
    capture: "Text matching: " + (pages.mode ? pages.mode() : pages.on() === null ? "auto" : pages.on() ? "on" : "off"),
    hint: "Patterns: channel|in|out <template like <{channel}> {sender} says, \"{text}\">, test <line>, learn <line|n>, unsorted, list, remove|on|off|up|down <n>, export, import <json>, mode <auto|standard|both|mine|off>",
    tohint: "To: " + (who || "(nobody has paged you yet)") + " (type a name to change)",
    count: pages.patterns().length + "/" + MAX_PATTERNS,
  };
}
