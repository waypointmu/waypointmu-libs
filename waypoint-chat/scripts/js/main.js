// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Chat: the game's channels in one window, from base GMCP Comm.Channel messages.
import * as cairn from "cairn";
import { createStore, shouldYield, onYieldChange, stripAnsi, supportsFor } from "layout-core";
import { ALL, createChat, createGate } from "./history.js";

const KEY = "chat";
const CAP = 1000;

export function start(api) {
  const store = createStore();
  const chat = createChat(CAP);
  const gate = createGate();
  const pops = new Map();   // channel -> { win, out }
  let win = null, ui = null, live = false, dismissed = false;
  let saver = null, trigger = null, loaded = false, dirty = false;

  function save() {
    dirty = true;
    if (!loaded || saver !== null) return; // nothing is written over history that is still loading
    saver = wpmu.timer.after(800, () => {
      saver = null; dirty = false;
      Promise.resolve(wpmu.store.kv.set(KEY, chat.save())).catch((e) => api.log("warn", "history not saved: " + e));
    });
  }

  function fill() {
    if (ui) ui.out.set({ lines: chat.lines(chat.selected) });
    for (const [name, p] of pops) p.out.set({ lines: chat.lines(name) });
  }

  function tabText(name) {
    const n = chat.unread(name);
    return chat.caption(name) + (chat.muted(name) ? " (muted)" : n ? " (" + (n > 99 ? "99+" : n) + ")" : "");
  }

  function paintTabs() {
    if (!ui) return;
    const names = [ALL, ...chat.channels().map((c) => c.name)];
    const key = names.join("\n");
    if (key !== ui.tabKey) {
      ui.tabKey = key;
      ui.tabs.clear();
      ui.buttons = new Map();
      for (const name of names) {
        const b = cairn.Button({ id: "tab:" + name, text: "" });
        b.on("click", () => select(name));
        ui.tabs.add(b);
        ui.buttons.set(name, b);
      }
    }
    for (const [name, b] of ui.buttons) {
      b.set({ text: tabText(name), tone: name === chat.selected ? "accent" : "dim", state: name === chat.selected ? "down" : "up" });
    }
    const one = chat.selected !== ALL;
    ui.mute.set({ text: one && chat.muted(chat.selected) ? "Unmute" : "Mute", enabled: one });
    ui.hide.set({ text: one && chat.hidden(chat.selected) ? "Show in main text" : "Hide from main text", enabled: one });
    ui.pop.set({ text: one && pops.has(chat.selected) ? "Close its window" : "Own window", enabled: one });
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
    out.set({ lines: chat.lines(name) });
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
    ui.tabs = cairn.Stack({ id: "tabs", dir: "row", gap: 1, overflow: "wrap" });
    ui.out = cairn.Console({ id: "messages", max: 300, grow: 1 });
    ui.mute = cairn.Button({ id: "mute", text: "Mute" });
    ui.pop = cairn.Button({ id: "popout", text: "Own window" });
    ui.hide = cairn.Button({ id: "hide", text: "Hide from main text" });
    ui.mute.on("click", () => { if (chat.selected === ALL) return; chat.toggleMute(chat.selected); save(); paintTabs(); fill(); });
    ui.pop.on("click", () => { if (chat.selected !== ALL) popOut(chat.selected); });
    ui.hide.on("click", () => { if (chat.selected === ALL) return; chat.toggleHidden(chat.selected); save(); paintTabs(); syncGag(); });
    win = cairn.wm.window({ id: "waypoint-chat", title: "Chat", role: "chat", surface: "dock", dock: "right", size: { w: "30%", h: "45%" } },
      cairn.Stack({ id: "body", gap: 0, pad: 1 }, ui.tabs, ui.out, cairn.Stack({ dir: "row", gap: 1, overflow: "wrap" }, ui.mute, ui.pop, ui.hide)));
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
