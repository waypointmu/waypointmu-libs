// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Chat: the game's channels in one window, from base GMCP Comm.Channel messages.
import * as cairn from "cairn";
import { createStore, shouldYield, onYieldChange, stripAnsi, supportsFor } from "layout-core";
import { ALL, clock, createChat, createGate, parts } from "./history.js";
import { palette, css, mix } from "./look.js";

const KEY = "chat";
const CAP = 1000;

export function start(api) {
  const store = createStore();
  const chat = createChat(CAP);
  const gate = createGate();
  const pops = new Map();   // channel -> { win, out }
  let win = null, ui = null, live = false, dismissed = false;
  let saver = null, trigger = null, loaded = false, dirty = false;
  let c = palette();

  const hue = (s) => {
    let h = 0;
    for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return c.hues[h % c.hues.length];
  };
  const channelHue = (name) => {
    if (name === ALL) return c.accent;
    const i = chat.channels().findIndex((ch) => ch.name === name);
    return c.hues[Math.max(0, i) % c.hues.length];
  };

  // One message: the time dim, the channel in its colour (in All), the speaker in theirs, then the text.
  function row(tab, it) {
    const runs = [{ t: clock(it.t) + "  ", fg: c.dim, size: 9 }];
    if (tab === ALL) runs.push({ t: "[" + chat.caption(it.c) + "] ", fg: channelHue(it.c), b: true, size: 9 });
    const [before, who, after] = parts(it);
    if (before) runs.push({ t: before, fg: c.text });
    if (who) runs.push({ t: who, fg: hue(it.f), b: true });
    if (after) runs.push({ t: after, fg: c.text });
    return runs;
  }
  const rows = (tab) => chat.items(tab).map((it) => row(tab, it));

  const consoleStyle = (name) => ({ "font.mono": "system-ui", css: {
    flex: "1 1 46vh", "min-height": "120px", "font-size": "13px", "scrollbar-width": "thin", "scrollbar-color": `${mix(c.dim, 45)} transparent`,
    "line-height": "1.6", "border-radius": "12px", background: c.card, color: c.text,
    padding: "10px 12px 10px 56px", "text-indent": "-42px",
    "box-shadow": `inset 0 0 0 1px ${mix(c.border, 65)}, inset 3px 0 0 ${channelHue(name)}`,
  } });

  function save() {
    dirty = true;
    if (!loaded || saver !== null) return; // nothing is written over history that is still loading
    saver = wpmu.timer.after(800, () => {
      saver = null; dirty = false;
      Promise.resolve(wpmu.store.kv.set(KEY, chat.save())).catch((e) => api.log("warn", "history not saved: " + e));
    });
  }

  function fill() {
    if (ui) ui.out.set({ lines: rows(chat.selected), style: consoleStyle(chat.selected) });
    for (const [name, p] of pops) p.out.set({ lines: rows(name), style: consoleStyle(name) });
  }

  function makeTab(name) {
    const dot = cairn.Stack({ style: css({ flex: "none", width: "8px", height: "8px", "border-radius": "999px", background: channelHue(name) }) });
    const b = cairn.Button({ id: "tab:" + name, text: "" });
    const badge = cairn.Label({ id: "unread:" + name, text: "", align: "center" });
    const pill = cairn.Stack({ dir: "row", gap: "6px", min: { w: "24px" } }, dot, b, badge); // a minimum width is what lets the row of tabs wrap
    b.on("click", () => select(name));
    ui.tabs.add(pill);
    ui.buttons.set(name, { b, pill, badge });
  }

  function paintTabs() {
    if (!ui) return;
    const names = [ALL, ...chat.channels().map((ch) => ch.name)];
    const key = names.join("\n");
    if (key !== ui.tabKey) {
      ui.tabKey = key;
      ui.tabs.clear();
      ui.buttons = new Map();
      for (const name of names) makeTab(name);
    }
    for (const [name, t] of ui.buttons) {
      const on = name === chat.selected, col = channelHue(name), n = chat.muted(name) ? 0 : chat.unread(name);
      t.pill.set({ style: css({ flex: "none", "align-items": "center", padding: "0 " + (n ? "5px" : "11px") + " 0 11px", height: "28px", "border-radius": "999px",
        background: on ? mix(col, 16) : c.card, "box-shadow": `inset 0 0 0 1px ${on ? mix(col, 70) : mix(c.border, 55)}`,
        opacity: chat.muted(name) ? "0.55" : "1", transition: "background 0.2s, box-shadow 0.2s" }) });
      t.b.set({ text: chat.caption(name) + (chat.muted(name) ? " (muted)" : ""), state: on ? "down" : "up",
        style: css({ background: "transparent", border: "0", padding: "0", "box-shadow": "none", filter: "none", "border-radius": "999px",
          "font-family": "system-ui, -apple-system, sans-serif", "font-size": "12.5px", "font-weight": on ? "650" : "500", color: on ? c.text : c.dim, height: "28px" }) });
      t.badge.set({ text: n ? (n > 99 ? "99+" : String(n)) : "", style: css(n ? { flex: "none", "min-width": "20px", height: "20px", "box-sizing": "border-box", padding: "0 5px",
        "border-radius": "999px", background: c.accent, color: c.accentText, "font-size": "12px", "font-weight": "700", "line-height": "20px", "font-variant-numeric": "tabular-nums" } : { display: "none" }) });
    }
    const one = chat.selected !== ALL;
    const act = (b, t) => b.set({ text: t, enabled: one, style: css({ background: "transparent", border: "0", padding: "4px 8px", "border-radius": "8px",
      "font-family": "system-ui, -apple-system, sans-serif", "font-size": "12px", color: c.dim, "box-shadow": `inset 0 0 0 1px ${mix(c.border, 55)}` }) });
    act(ui.mute, one && chat.muted(chat.selected) ? "Unmute" : "Mute");
    act(ui.pop, one && pops.has(chat.selected) ? "Close its window" : "Own window");
    act(ui.hide, one && chat.hidden(chat.selected) ? "Show in main text" : "Hide from main text");
    ui.foot.set({ visible: one });
  }

  function select(name) {
    chat.select(name);
    paintTabs();
    fill();
  }

  function popOut(name) {
    const had = pops.get(name);
    if (had) { pops.delete(name); had.win.close(); paintTabs(); return; }
    const out = cairn.Console({ id: "pop:" + name, max: 300 });
    out.set({ lines: rows(name), style: consoleStyle(name) });
    const w = cairn.wm.window({ id: "waypoint-chat.pop." + name.replace(/[^\w-]+/g, "-"), title: chat.caption(name), role: "chat",
      surface: "float", size: { w: "32%", h: "35%" } }, out);
    w.on("close", () => { if (pops.get(name)?.win === w) { pops.delete(name); paintTabs(); } });
    pops.set(name, { win: w, out });
    chat.seen(name);
    paintTabs();
  }

  // The line trigger exists only while some channel is hidden and our windows are showing.
  function syncGag() {
    const want = chat.anyHidden() && !!win;
    if (want && trigger === null) {
      try {
        trigger = wpmu.triggers.add({ pattern: "\\S", style: "regex", fn: () => {
          if (gate.take(stripAnsi(wpmu.line.text()), Date.now())) wpmu.line.gag();
        } });
      } catch (e) { api.log("warn", "channels cannot be hidden from the main text: " + e); }
    } else if (!want && trigger !== null) {
      wpmu.triggers.remove(trigger);
      trigger = null;
      gate.clear();
    }
  }

  function open() {
    ui = { tabKey: "", buttons: new Map() };
    c = palette();
    ui.tabs = cairn.Stack({ id: "tabs", dir: "row", gap: "6px", style: css({ flex: "none", "flex-flow": "row wrap" }) });
    ui.out = cairn.Console({ id: "messages", max: 300, grow: 1 });
    ui.mute = cairn.Button({ id: "mute", text: "Mute" });
    ui.pop = cairn.Button({ id: "popout", text: "Own window" });
    ui.hide = cairn.Button({ id: "hide", text: "Hide from main text" });
    ui.mute.on("click", () => { if (chat.selected === ALL) return; chat.toggleMute(chat.selected); save(); paintTabs(); fill(); });
    ui.pop.on("click", () => { if (chat.selected !== ALL) popOut(chat.selected); });
    ui.hide.on("click", () => { if (chat.selected === ALL) return; chat.toggleHidden(chat.selected); save(); paintTabs(); syncGag(); });
    ui.foot = cairn.Stack({ id: "actions", dir: "row", gap: "6px", style: css({ flex: "none", "flex-flow": "row wrap" }) }, ui.mute, ui.pop, ui.hide);
    win = cairn.wm.window({ id: "waypoint-chat", title: "Chat", role: "chat", surface: "dock", dock: "right", size: { w: "30%", h: "45%" } },
      cairn.Stack({ id: "body", gap: "8px", style: css({ padding: "10px 2px 4px", flex: "1 1 auto", "min-height": "0" }) }, ui.tabs, ui.out, ui.foot));
    // the window's own root takes the window's height, so the messages can fill it
    win.set({ style: css({ flex: "1 1 auto", "min-height": "0" }) });
    const mine = win;
    win.on("close", () => { if (win === mine) { win = null; ui = null; dismissed = true; syncGag(); } });
    paintTabs();
    fill();
    syncGag();
  }

  function hide() {
    const w = win, open = [...pops.values()];
    win = null; ui = null; pops.clear();
    for (const p of open) p.win.close();
    if (w) w.close();
    syncGag();
  }

  function render() {
    if (!live || dismissed || shouldYield("chat")) { if (win || pops.size) hide(); return; }
    if (!win) open(); else paintTabs();
  }

  store.on("chat", (c) => {
    let changed = false;
    for (const ch of c.channels) changed = chat.channel(ch.name, ch.caption === ch.name ? "" : ch.caption) || changed;
    if (c.channels.length || c.messages.length) live = true;
    if (changed) save();
    render();
  });

  store.onMessage((m) => {
    const text = stripAnsi(String(m.text ?? "")).replace(/[\r\n]+$/, "");
    if (!text || !m.channel) return;
    const item = { t: Date.now(), c: m.channel, f: m.from || "", x: text };
    if (!chat.add(item, pops.has(m.channel))) return;
    if (chat.hidden(m.channel) && trigger !== null) gate.expect(text, item.t);
    live = true;
    render();
    if (ui && chat.shows(chat.selected, m.channel)) fill();
    else if (pops.has(m.channel)) fill();
    paintTabs();
    save();
  });

  onYieldChange("chat", render);
  // a change of client theme draws it again in the new colours
  try {
    wpmu.ui._raw.wm.on((e) => { if (e.kind === "theme") { c = palette(); paintTabs(); fill(); } });
  } catch (e) { /* a host without a window manager */ }
  api.on("connect", () => {
    dismissed = false;
    for (const entry of supportsFor()) {
      try { wpmu.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
    render();
  });

  Promise.resolve(wpmu.store.kv.get(KEY)).then((saved) => {
    chat.restore(saved, Date.now());
    loaded = true;
    if (dirty) save();
    paintTabs(); fill(); syncGag();
  }, (e) => api.log("warn", "history not available: " + e));

  store.start();
}
