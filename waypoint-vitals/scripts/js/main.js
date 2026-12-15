// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Vitals: one window with health, mana, moves, status, target and group, from base GMCP.
import * as cairn from "cairn";
import { createStore, shouldYield, onYieldChange, supportsFor } from "layout-core";
import { view, barText, ease } from "./view.js";

const FRAME_MS = 40;
const ICONS = ["hp", "mp", "mv"];

export function start(api) {
  const store = createStore();
  let win = null;      // the open window, null while hidden
  let ui = null;       // the elements of the open window
  let shape = "";      // what rows exist; a new shape rebuilds the body
  let dismissed = false;
  let timer = null;
  const shown = new Map(); // gauge key -> the value on screen (eases towards the game's)

  function gaugeRow(key, b) {
    const g = cairn.Gauge({ id: "bar." + key, value: 0, max: 1, label: b.label });
    ui.gauges.set(key, { g, goal: 0, max: null, label: b.label });
    const art = icon(key);
    if (!art) return cairn.Stack({ gap: 0 }, g);
    g.set({ grow: 1 });
    return cairn.Stack({ dir: "row", gap: 1 }, art, g);
  }

  // The kit's drawing beside the three main bars, where the client draws compiled art.
  function icon(key) {
    if (!ICONS.includes(key)) return null;
    try {
      return cairn.mudart.load(`art/icon-${key}.mudart`, { size: { w: 2, h: 1 } });
    } catch (e) {
      return null;
    }
  }

  function build(v) {
    ui.gauges = new Map();
    ui.cards = [];
    ui.body.clear();
    ui.name = cairn.Label({ id: "name", text: "" });
    ui.line = cairn.Label({ id: "status", text: "", tone: "dim" });
    if (v.name) ui.body.add(ui.name);
    for (const b of v.bars) ui.body.add(gaugeRow(b.key, b));
    if (v.line) ui.body.add(ui.line);
    if (v.target) {
      ui.enemy = cairn.Label({ id: "target.name", text: "", tone: "alert" });
      const box = cairn.Stack({ gap: 0 }, ui.enemy);
      if (v.target.pct !== null) box.add(gaugeRow("target", { label: "Target" }));
      ui.body.add(box);
    }
    if (v.group.length) {
      ui.body.add(cairn.Label({ id: "group.title", text: "Group", tone: "accent" }));
      v.group.forEach((c, i) => {
        const title = cairn.Label({ id: `member.${i}.name`, text: "" });
        const card = cairn.Stack({ gap: 0, pad: 1 }, title);
        for (const b of c.bars) card.add(gaugeRow(`member.${i}.${b.key}`, b));
        ui.cards.push(title);
        ui.body.add(card);
      });
    }
  }

  function paint(key, x) {
    const s = shown.get(key);
    const max = x.max === null ? Math.max(x.goal, 1) : x.max;
    x.g.set({ value: Math.round(s), max, text: x.label + "  " + (x.text || barText(Math.round(s), x.max)), tone: x.tone });
  }

  function aim(key, value, max, tone, text) {
    const x = ui.gauges.get(key);
    if (!x) return;
    x.goal = value; x.max = max; x.tone = tone; x.text = text;
    if (!shown.has(key)) shown.set(key, value);
    paint(key, x);
    if (shown.get(key) !== value && timer === null) timer = wpmu.timer.every(FRAME_MS, frame);
  }

  function frame() {
    let moving = false;
    if (ui) {
      for (const [key, x] of ui.gauges) {
        const s = shown.get(key);
        if (s === x.goal) continue;
        const n = ease(s, x.goal);
        shown.set(key, n);
        paint(key, x);
        if (n !== x.goal) moving = true;
      }
    }
    if (!moving && timer !== null) { wpmu.timer.cancel(timer); timer = null; }
  }

  function hide() {
    if (timer !== null) { wpmu.timer.cancel(timer); timer = null; }
    const w = win;
    win = null; ui = null; shape = "";
    if (w) w.close();
  }

  function render() {
    const v = view(store.model());
    if (!v || dismissed || shouldYield("vitals")) { if (win) hide(); if (!v) shown.clear(); return; }
    if (!win) {
      ui = { body: cairn.Stack({ id: "body", gap: 1, pad: 1 }) };
      build(v);
      win = cairn.wm.window({ id: "waypoint-vitals", title: "Vitals", role: "vitals", surface: "dock", dock: "right", size: { w: "26%", h: "40%" } }, ui.body);
      const mine = win;
      win.on("close", () => { if (win === mine) { win = null; ui = null; shape = ""; dismissed = true; } });
      shape = shapeOf(v);
    } else if (shapeOf(v) !== shape) {
      shape = shapeOf(v);
      build(v);
    }
    if (v.name) ui.name.set({ text: v.name });
    if (v.line) ui.line.set({ text: v.line });
    for (const b of v.bars) aim(b.key, b.value, b.max, b.tone);
    if (v.target) {
      const pct = v.target.pct;
      ui.enemy.set({ text: "Fighting " + v.target.name });
      if (pct !== null) aim("target", pct, 100, "alert", Math.round(pct) + "%");
    }
    v.group.forEach((c, i) => {
      ui.cards[i].set({ text: c.detail ? c.name + "  ·  " + c.detail : c.name });
      for (const b of c.bars) aim(`member.${i}.${b.key}`, b.value, b.max, b.tone);
    });
  }

  const shapeOf = (v) => JSON.stringify([!!v.name, !!v.line, v.bars.map((b) => b.key),
    v.target ? (v.target.pct === null ? 1 : 2) : 0, v.group.map((c) => c.bars.map((b) => b.key))]);

  for (const role of ["vitals", "status", "group"]) store.on(role, render);
  onYieldChange("vitals", render);
  api.on("connect", () => {
    dismissed = false;
    for (const entry of supportsFor()) {
      try { wpmu.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
  });
  store.start();
  render();
}
