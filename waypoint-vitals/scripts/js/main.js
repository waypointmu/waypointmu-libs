// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Vitals. What it looks like is widgets/vitals.layout.xml; this file only loads that layout,
// feeds its bindings (the local data package "Vitals") from layout-core and eases the bars.
import * as cairn from "cairn";
import { cairnHost, createStore, shouldYield, onYieldChange, supportsFor } from "layout-core";
import { view, bindings, gauges, ease } from "./view.js";

const FRAME_MS = 40;

export function start(api) {
  const store = createStore({ host: cairnHost(cairn) });
  let win = null;          // the open window, null while hidden
  let dismissed = false;
  let timer = null;
  let v = null;            // what the game says now
  const shown = new Map(); // gauge key -> the value on screen

  const publish = () => cairn.layout.publish("Vitals", bindings(v, shown));

  function open() {
    // published before the layout loads, so cairn knows "Vitals" is local data and not GMCP
    publish();
    const layout = cairn.layout.loadSource({ xml: api.read("widgets/vitals.layout.xml") });
    const mine = cairn.wm.window({ id: "waypoint-vitals", title: "Vitals", role: "vitals", surface: "dock", dock: "right", size: { w: "26%", h: "40%" } }, layout.root);
    mine.on("close", () => { if (win && win.mine === mine) { win.layout.destroy(); win = null; dismissed = true; } });
    win = { mine, layout };
    layout.refresh();
  }

  function stop() {
    if (timer !== null) { cairn.timer.cancel(timer); timer = null; }
  }

  function hide() {
    stop();
    const w = win;
    win = null;
    // the layout goes first, while its window is still there: one that is left keeps following its data
    // and patches a tree that has gone (a front end need not send the window's "close")
    if (w) { w.layout.destroy(); w.mine.close(); }
  }

  function frame() {
    let moving = false;
    for (const [key, goal] of Object.entries(gauges(v))) {
      const s = shown.get(key);
      if (s === goal) continue;
      const n = ease(s, goal);
      shown.set(key, n);
      if (n !== goal) moving = true;
    }
    if (win) publish();
    if (!moving) stop();
  }

  function render() {
    v = view(store.model());
    if (!v || dismissed || shouldYield("vitals")) { if (win) hide(); if (!v) shown.clear(); return; }
    let moving = false;
    for (const [key, goal] of Object.entries(gauges(v))) {
      if (!shown.has(key)) shown.set(key, goal);
      else if (shown.get(key) !== goal) moving = true;
    }
    if (!win) open(); else publish();
    if (moving && timer === null) timer = cairn.timer.every(FRAME_MS, frame);
  }

  for (const role of ["vitals", "status", "group"]) store.on(role, render);
  onYieldChange("vitals", render);
  api.on("connect", () => {
    dismissed = false;
    for (const entry of supportsFor()) {
      try { cairn.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
  });
  store.start();
  render();
}
