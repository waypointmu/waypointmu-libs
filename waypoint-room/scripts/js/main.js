// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Room: an exits bar above the input line and a window with the room and your inventory, from
// base GMCP Room.Info, Room.Players and Char.Items.*. What the window looks like is widgets/room.layout.xml.
import * as cairn from "cairn";
import { cairnHost, createStore, shouldYield, onYieldChange, supportsFor } from "layout-core";
import { view, bindings, rowText, itemCommand, settingsFrom, SETTINGS_V } from "./view.js";
import { createBar } from "./bar.js";
import { provide } from "waypoint-contrib";
import { exitSection, POINT, PROVIDER } from "./contribute.js";

const KEY = "room.settings";

export function start(api) {
  const store = createStore({ host: cairnHost(cairn) });
  let settings = settingsFrom(null);
  let win = null;          // { mine, layout, ex, things, inv, keys }
  let dismissed = false;
  let tab = "room";
  let note = "";
  let v = null;

  const send = (line) => api.send(line);
  const bar = createBar({
    bar: () => (cairn.client.can("bar") ? cairn.bar : undefined),
    send,
    log: (level, text) => api.log(level, text),
  });

  function saveSettings() {
    Promise.resolve(cairn.store.set(KEY, { ...settings, v: SETTINGS_V })).catch((e) => api.log("warn", "settings not saved: " + e));
  }

  // the Quick Actions Bar (when it is installed) draws the exits: this package supplies them as a section and draws
  // its own simple bar only while nothing else does
  let contrib = null; // set below: a consumer that is already there answers before provide() has returned
  const owned = () => !!contrib && contrib.consumer();
  contrib = provide(POINT, "exits", exitSection([]), { provider: PROVIDER, onConsumer: () => { syncBar(); if (win) paint(); } });
  const publish = () => cairn.layout.publish("Room", bindings(v, tab, settings, note, owned()));

  // a row of buttons that is rebuilt only when its words change
  function fillButtons(slot, rows, key, make) {
    if (win.keys[slot] === key) return;
    win.keys[slot] = key;
    const box = win[slot];
    box.clear();
    rows.forEach((r, i) => box.add(make(r, i)));
  }

  function paint() {
    if (!win) return;
    const t = bindings(v, tab, settings, note, owned()).tab;
    publish();
    fillButtons("ex", v ? v.exits : [], JSON.stringify(v ? v.exits.map((x) => [x.id, x.label, x.hint, x.disabled]) : []), (x) => {
      const b = cairn.Button({ id: "exit:" + x.id, text: x.hint ? x.label + " (" + x.hint + ")" : x.label, role: "quiet", enabled: !x.disabled, tip: x.disabled ? x.label + " is " + (x.hint || "locked") : "Go " + x.label });
      b.on("click", () => { if (!x.disabled) tryRun(x.command); });
      return b;
    });
    // the two lists need their own id prefixes: a window's node ids are unique across it
    const itemRow = (pre) => (r, i) => {
      const b = cairn.Button({ id: pre + ":" + i, text: rowText(r), role: "quiet", tip: "Look at " + r.name });
      b.on("click", () => tryRun(itemCommand(settings, r.name)));
      return b;
    };
    const rows = (list) => JSON.stringify(list.map((r) => [r.name, r.count])) + "|" + settings.itemCmd;
    fillButtons("things", v ? v.things : [], rows(v ? v.things : []), itemRow("thing"));
    fillButtons("inv", v ? v.inv : [], rows(v ? v.inv : []), itemRow("inv"));
    for (const [id, name] of [["tabroom", "room"], ["tabinv", "inv"], ["settings", "settings"]]) {
      const b = win.layout.root.find("room:" + id);
      if (b) b.set({ state: t === name ? "down" : "up", role: id === "settings" ? "quiet" : "tab" + (t === name ? " on" : "") });
    }
  }

  function tryRun(line) {
    try { send(line); } catch (e) { api.log("warn", "not sent: " + ((e && e.message) || e)); }
  }

  function open() {
    cairn.layout.publish("Room", bindings(v, tab, settings, note, owned()));
    const layout = cairn.layout.loadSource({ xml: api.read("widgets/room.layout.xml") });
    const at = (id) => layout.root.find("room:" + id);
    win = { layout, ex: at("exits"), things: at("things"), inv: at("inv"), keys: {} };
    at("tabroom").on("click", () => { tab = "room"; paint(); });
    at("tabinv").on("click", () => { tab = "inv"; paint(); });
    at("settings").on("click", () => { tab = tab === "settings" ? "room" : "settings"; note = ""; paint(); });
    at("bar").set({ role: "quiet", tip: "Draw the old plain exits row above the input line (the Quick Actions Bar replaces it)" });
    at("settings").set({ tip: "Room widget settings" });
    at("bar").on("click", () => { settings = { ...settings, bar: !settings.bar }; saveSettings(); syncBar(); paint(); });
    const field = (e) => String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : "");
    at("prefix").on("submit", (e) => { settings = settingsFrom({ ...settings, prefix: field(e).replace(/^\s+/, "") }); saveSettings(); syncBar(); at("prefix").set({ value: "" }); note = "Exit prefix: \"" + settings.prefix + "\""; paint(); });
    at("itemcmd").on("submit", (e) => { settings = settingsFrom({ ...settings, itemCmd: field(e) }); saveSettings(); at("itemcmd").set({ value: "" }); note = "Item click sends: " + settings.itemCmd + " <item>"; paint(); });
    const mine = cairn.wm.window({ id: "waypoint-room", title: "Room", role: "room", surface: "dock", dock: "right", size: { w: "26%", h: "50%" } }, layout.root);
    mine.on("close", () => { if (win && win.mine === mine) { win.layout.destroy(); win = null; dismissed = true; } });
    win.mine = mine;
    paint();
  }

  function hide() {
    const w = win;
    win = null;
    // the layout goes first, while its window is still there: one that is left keeps following the room
    // and patches a tree that has gone (a front end need not send the window's "close")
    if (w) { w.layout.destroy(); w.mine.close(); }
  }

  function syncBar() {
    if (contrib) contrib.update(exitSection(v ? v.exits : []));
    // the plain row is opt-in; off (or the Quick Actions Bar running) removes one that is already drawn
    if (settings.bar && !owned()) bar.sync(v ? v.exits : [], true);
    else bar.clear();
  }

  function render() {
    const m = store.model();
    v = view(m, settings, (m.status && m.status.name) || "");
    syncBar();
    if (!v || dismissed || shouldYield("room")) { if (win) hide(); return; }
    if (!win) open(); else paint();
  }

  for (const role of ["room", "items", "players", "status"]) store.on(role, render);
  onYieldChange("room", render);
  api.on("connect", () => {
    dismissed = false;
    for (const entry of supportsFor()) {
      try { cairn.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
  });
  try {
    api.on("disconnect", () => { bar.clear(); store.reset(); v = null; if (win) hide(); });
  } catch (e) { /* no disconnect event: the bar is cleared when the room goes */ }
  Promise.resolve(cairn.store.get(KEY)).then((saved) => { settings = settingsFrom(saved); render(); }, () => {});
  store.start();
  render();
}
