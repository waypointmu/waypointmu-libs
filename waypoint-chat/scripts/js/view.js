// SPDX-License-Identifier: GPL-3.0-or-later
// What the chat layout's `{@Chat:...}` bindings read, worked out from the chat state. No host calls.
// Colours are not chosen here: a channel or a speaker gets a hue number, and the client's painter
// draws that hue in the player's theme.
import { ALL, clock, parts, runsFrom } from "./history.js";
import { MAX_PATTERNS, lastPager } from "./pages.js";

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

export function row(chat, tab, it) {
  const [before, who, after] = parts(it);
  const out = { time: clock(it.t), before, who, text: after };
  if (it.r) {
    // the colours are of the message text; with no speaker split off, the whole text carries them
    const from = who ? before.length + (it.x.indexOf(it.f) >= 0 ? it.f.length : 0) : 0;
    const runs = who ? runsFrom(it.r, from) : it.r;
    if (!who) { out.before = ""; out.text = it.x; }
    if (runs) out.runs = runs;
  }
  if (who) out.whoHue = speakerHue(it.f);
  if (tab === ALL) { out.tag = chat.caption(it.c); out.tagHue = hueOf(chat, it.c); }
  return out;
}

/** The document the layout binds to, for the tab (or the channel's own window) `tab`. */
export function bindings(chat, tab, { tabbed = false, popped = false, problem = "", editing = false, pages = null, to = "" } = {}) {
  const command = tab === ALL ? "" : chat.command(tab);
  const why = tab === ALL ? "Pick a channel to talk"
    : !command || editing ? "How do you talk on " + chat.caption(tab) + "?"
    : problem;
  const one = tabbed && tab !== ALL;
  return {
    tabbed, one,
    rows: chat.items(tab).map((it) => row(chat, tab, it)),
    mute: one && chat.muted(tab) ? "Unmute" : "Mute",
    popout: one && popped ? "Close its window" : "Own window",
    hide: one && chat.hidden(tab) ? "Show in main text" : "Hide from main text",
    say: { show: tab !== ALL, hint: tab !== ALL ? "Say on " + chat.caption(tab) : "", why, note: !!why },
    pages: pageBindings(chat, tab, pages, to),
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
    capture: "Capture pages from text: " + (pages.on() === null ? "auto" : pages.on() ? "on" : "off"),
    hint: "Pattern: in|out <regex with (?<from>) (?<text>)>, remove <n>, list",
    tohint: "To: " + (who || "(nobody has paged you yet)") + " (type a name to change)",
    count: pages.patterns().length + "/" + MAX_PATTERNS,
  };
}
