// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Vitals: one window with health, mana, moves, status, target and group, from base GMCP.
import * as cairn from "cairn";
import { createStore, shouldYield, onYieldChange, supportsFor } from "layout-core";
import { view, barText, ease, termRows } from "./view.js";
import { palette, css, mix, blend, icon } from "./look.js";

const FRAME_MS = 40;
const FLASH_MS = 420;

export function start(api) {
  const store = createStore();
  let win = null;      // the open window, null while hidden
  let ui = null;       // the elements of the open window
  let shape = "";      // what rows exist; a new shape rebuilds the body
  let dismissed = false;
  let timer = null;
  let c = null;        // the colours of the client theme (look.js)
  const shown = new Map(); // gauge key -> the value on screen (eases towards the game's)
  const last = new Map();  // gauge key -> the last value the game sent, to notice damage

  const text = (id, t, style) => cairn.Label({ id, text: t, style: css(style) });
  // the gap is the node's layout (the client sets gap from it); the rest of the look is its style
  const box = (dir, gap, { gap: g, ...style }, kids) => cairn.Stack({ dir, gap: g || gap, style: css(style) }, ...kids);
  const row = (style, ...kids) => box("row", "10px", { "align-items": "center", ...style }, kids);
  const col = (style, ...kids) => box("col", "0px", style, kids);

  const DIM = { "font-size": "12px", "line-height": "16px" };
  const NUMS = { "font-variant-numeric": "tabular-nums", "white-space": "nowrap" };

  function bar(key, color, height) {
    const g = cairn.Gauge({ id: "bar." + key, value: 0, max: 1, text: "", front: css({ "border-radius": "999px", transition: "width 0.12s linear" }),
      ...(c.themed ? { fill: { from: blend(color, 70, c.bg), to: color, angle: 90 } } : {}),
      style: css({ height: height + "px", "min-height": height + "px", flex: "none", "border-radius": "999px", "font-size": "0",
        "background": c.track, "box-shadow": `inset 0 1px 2px ${mix(c.shadow, 22)}, inset 0 0 0 1px ${mix(c.border, 60)}` }) });
    return g;
  }

  function statColor(key) {
    return key === "hp" ? c.hp : key === "mp" ? c.mp : key === "mv" ? c.mv : c.accent;
  }

  // One of the big bars: icon tile, then label and value over a thick gauge.
  function statRow(b) {
    const color = statColor(b.key);
    const value = text(`bar.${b.key}.value`, "", { ...NUMS, "font-size": "13px", "font-weight": "600", "line-height": "16px", color: c.text });
    const label = text(`bar.${b.key}.label`, b.label, { ...DIM, "font-weight": "600", "letter-spacing": "0.04em", color: c.dim, flex: "1" });
    const g = bar(b.key, color, 12);
    const tile = cairn.Stack({ id: `bar.${b.key}.tile`, style: css(tileStyle(color)) },
      cairn.Stack({ style: css(icon(b.key, color, 18)) }));
    const box = row({ padding: "6px 8px", margin: "0 -8px", "border-radius": "12px", transition: "background 0.35s, box-shadow 0.35s" },
      tile, col({ flex: "1", "min-width": "0", gap: "5px" }, row({ gap: "6px" }, label, value), g));
    ui.gauges.set(b.key, { g, value, box, tile, label: b.label, goal: 0, max: null, color, hurt: null, main: true });
    return box;
  }

  const tileStyle = (color) => ({ flex: "none", width: "32px", height: "32px", "border-radius": "10px", display: "flex",
    "align-items": "center", "justify-content": "center", "background": mix(color, 15),
    "box-shadow": `inset 0 0 0 1px ${mix(color, 32)}` });

  const avatar = (letter, size, color) => cairn.Label({ text: letter, align: "center", style: css({
    flex: "none", width: size + "px", height: size + "px", "border-radius": "999px",
    "text-align": "center", "line-height": size + "px", "font-size": Math.round(size * 0.44) + "px", "font-weight": "700",
    color, background: `linear-gradient(160deg, ${mix(color, 24)}, ${mix(color, 9)})`,
    "box-shadow": `inset 0 0 0 1.5px ${mix(color, 55)}`,
  }) });

  function header(v) {
    const w = v.who;
    ui.name = text("name", "", { "font-size": "17px", "font-weight": "650", "line-height": "22px", color: c.text,
      "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis" });
    ui.sub = text("sub", "", { ...DIM, "font-size": "12.5px", color: c.dim });
    ui.chips = text("chips", "", { ...DIM, ...NUMS, color: c.dim, "white-space": "normal" });
    ui.face = avatar("", 46, c.accent);
    ui.level = text("level", "", { ...NUMS, flex: "none", "font-size": "12px", "font-weight": "700", "letter-spacing": "0.06em",
      padding: "5px 9px", "border-radius": "999px", color: c.accentText, "background": c.accent });
    const words = col({ flex: "1", "min-width": "0", gap: "1px" }, ui.name);
    if (w.sub) words.add(ui.sub);
    if (w.chips.length) words.add(ui.chips);
    const head = row({ gap: "12px", padding: "12px", "border-radius": "14px", "background": c.card,
      "box-shadow": `inset 0 0 0 1px ${mix(c.border, 70)}` });
    if (w.name) head.add(ui.face);
    head.add(words);
    if (w.level) head.add(ui.level);
    ui.body.add(head);
  }

  function xpRow(v) {
    const label = text("xp.label", "Experience", { ...DIM, "font-weight": "600", "letter-spacing": "0.04em", color: c.dim, flex: "1" });
    ui.xp = text("xp.value", "", { ...DIM, ...NUMS, color: c.text });
    const box = col({ gap: "5px", padding: "0 2px" }, row({ gap: "6px" }, label, ui.xp));
    if (v.xp.max !== null) {
      const g = bar("xp", c.xp, 7);
      box.add(g);
      ui.gauges.set("xp", { g, label: "XP", goal: 0, max: null, color: c.xp });
    }
    ui.body.add(box);
  }

  function targetCard(v) {
    ui.enemy = text("target.name", "", { "font-size": "14px", "font-weight": "600", "line-height": "18px", color: c.text,
      "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis", flex: "1", "min-width": "0" });
    const tag = text("target.tag", "FIGHTING", { "font-size": "12px", "font-weight": "700", "letter-spacing": "0.1em", "line-height": "16px", color: c.danger });
    const pct = text("target.value", "", { ...NUMS, flex: "none", "font-size": "13px", "font-weight": "600", color: c.danger });
    const box = col({ gap: "7px", padding: "10px 12px", "border-radius": "14px", "background": mix(c.danger, 9),
      "box-shadow": `inset 0 0 0 1px ${mix(c.danger, 38)}` }, tag, row({ gap: "8px" }, ui.enemy, pct));
    if (v.target.pct !== null) {
      const g = bar("target", c.danger, 10);
      box.add(g);
      ui.gauges.set("target", { g, value: pct, label: "Target", goal: 0, max: null, color: c.danger, percent: true });
    }
    ui.body.add(box);
  }

  function memberCard(m, i) {
    const title = text(`member.${i}.name`, "", { "font-size": "13px", "font-weight": "600", "line-height": "17px", color: c.text, flex: "1", "min-width": "0",
      "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis" });
    const detail = text(`member.${i}.detail`, "", { ...DIM, color: c.dim, flex: "none" });
    const words = col({ flex: "1", "min-width": "0", gap: "5px" }, row({ gap: "6px" }, title, detail));
    for (const b of m.bars) {
      const key = `member.${i}.${b.key}`;
      const hp = b.key === "hp";
      const g = bar(key, statColor(b.key), hp ? 7 : 5);
      g.set({ style: { ...g.style, css: { ...g.style.css, flex: "1" } } });
      const value = text(`bar.${key}.value`, "", { ...DIM, ...NUMS, color: c.dim, width: "58px", "text-align": "right", "line-height": "12px", visibility: hp ? "visible" : "hidden" });
      if (b.key !== "mv") words.add(row({ gap: "8px" }, g, value));
      ui.gauges.set(key, { g, value: hp ? value : null, label: b.label, goal: 0, max: null, color: statColor(b.key) });
    }
    ui.cards.push({ title, detail });
    return row({ padding: "9px 10px", "border-radius": "12px", "background": c.card, opacity: m.away ? "0.62" : "1",
      "box-shadow": `inset 0 0 0 1px ${mix(c.border, 55)}` }, avatar(m.name.slice(0, 1).toUpperCase(), 32, c.ok), words);
  }

  // In a terminal the styled cards give way to one row of cells per thing (view.js termRows). Hidden
  // until the engine draws for a terminal head, so the graphical client never sees it.
  function paintTerm(v) {
    const rows = termRows(v);
    const kind = rows.map((r) => (r.max === undefined ? "l" : "g")).join("");
    if (kind !== ui.termKind) {
      ui.termKind = kind;
      ui.term.clear();
      ui.rows = rows.map((r, i) => {
        const size = { id: "term." + i, size: { h: "1c" }, min: { h: "1c" } };
        const el = r.max === undefined ? cairn.Label({ ...size, text: "" }) : cairn.Gauge({ ...size, value: 0, max: 1, text: "" });
        ui.term.add(el);
        return el;
      });
    }
    rows.forEach((r, i) => ui.rows[i].set(r.max === undefined ? { text: r.text, tone: r.tone || "" } : { text: r.text, value: r.value, max: r.max, tone: r.tone }));
  }

  function build(v) {
    c = palette();
    ui.gauges = new Map();
    ui.cards = [];
    ui.body.clear();
    if (v.who) header(v);
    if (v.bars.length) {
      const bars = col({ gap: "2px", padding: "0 8px" });
      for (const b of v.bars) bars.add(statRow(b));
      ui.body.add(bars);
    }
    if (v.xp) xpRow(v);
    if (v.target) targetCard(v);
    if (v.group.length) {
      const list = col({ gap: "6px" }, text("group.title", "GROUP", { "font-size": "12px", "font-weight": "700", "letter-spacing": "0.1em", "line-height": "16px", color: c.dim, padding: "2px 2px 0" }));
      v.group.forEach((m, i) => list.add(memberCard(m, i)));
      ui.body.add(list);
    }
  }

  function paint(key, x) {
    const s = Math.round(shown.get(key));
    const max = x.max === null ? Math.max(x.goal, 1) : x.max;
    // the text is for heads that draw it; {value} and {max} keep it from being printed twice
    x.g.set({ value: s, max, text: x.label + (x.percent ? "  {pct}%" : x.max === null ? "  {value}" : "  {value} / {max}"), tone: x.tone });
    if (x.value) x.value.set({ text: x.percent ? s + "%" : x.main ? barText(s, x.max) : x.max === null ? barText(s, null) : barText(s, x.max).replace(/ /g, "") });
  }

  function look(x, low) {
    const hot = x.hurt !== null;
    const style = { ...x.box.style, css: { ...x.box.style.css,
      "background": hot ? mix(c.danger, 20) : low ? mix(c.danger, 9) : "transparent",
      "box-shadow": hot ? `inset 0 0 0 1px ${mix(c.danger, 70)}, 0 0 14px ${mix(c.danger, 35)}` : low ? `inset 0 0 0 1px ${mix(c.danger, 40)}` : "inset 0 0 0 1px transparent" } };
    x.box.set({ style });
  }

  function aim(key, value, max, tone) {
    const x = ui.gauges.get(key);
    if (!x) return;
    x.goal = value; x.max = max; x.tone = tone;
    if (x.main && key === "hp") {
      const low = tone === "alert";
      const before = last.get(key);
      if (before !== undefined && value < before) {
        if (x.hurt !== null) wpmu.timer.cancel(x.hurt);
        x.hurt = wpmu.timer.after(FLASH_MS, () => {
          x.hurt = null;
          if (ui && ui.gauges.get(key) === x) look(x, x.tone === "alert");
        });
      }
      look(x, low);
      x.value.set({ style: { ...x.value.style, css: { ...x.value.style.css, color: low ? c.danger : c.text } } });
    }
    last.set(key, value);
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
    if (!v || dismissed || shouldYield("vitals")) { if (win) hide(); if (!v) { shown.clear(); last.clear(); } return; }
    if (!win) {
      ui = { body: cairn.Stack({ id: "body", gap: "12px", variants: { tui: { visible: false } }, style: css({ padding: "10px 2px", "font-family": "system-ui, -apple-system, sans-serif" }) }),
        term: cairn.Stack({ id: "term", visible: false, variants: { tui: { visible: true } } }), termKind: null, rows: [] };
      build(v);
      win = cairn.wm.window({ id: "waypoint-vitals", title: "Vitals", role: "vitals", surface: "dock", dock: "right", size: { w: "26%", h: "40%" } }, ui.body, ui.term);
      const mine = win;
      win.on("close", () => { if (win === mine) { win = null; ui = null; shape = ""; dismissed = true; } });
      shape = shapeOf(v);
    } else if (shapeOf(v) !== shape) {
      shape = shapeOf(v);
      build(v);
    }
    paintTerm(v);
    if (v.who) {
      ui.name.set({ text: v.who.name });
      ui.face.set({ text: v.who.name.slice(0, 1).toUpperCase() });
      ui.sub.set({ text: v.who.sub });
      ui.chips.set({ text: v.who.chips.join("  ·  ") });
      ui.level.set({ text: "LV " + v.who.level });
    }
    for (const b of v.bars) aim(b.key, b.value, b.max, b.tone);
    if (v.xp) {
      ui.xp.set({ text: v.xp.text });
      if (v.xp.max !== null) aim("xp", v.xp.value, v.xp.max);
    }
    if (v.target) {
      ui.enemy.set({ text: v.target.name });
      if (v.target.pct !== null) aim("target", v.target.pct, 100, "alert");
    }
    v.group.forEach((m, i) => {
      ui.cards[i].title.set({ text: m.name });
      ui.cards[i].detail.set({ text: m.detail });
      for (const b of m.bars) aim(`member.${i}.${b.key}`, b.value, b.max, b.tone);
    });
  }

  const shapeOf = (v) => JSON.stringify([v.who && [!!v.who.name, !!v.who.sub, !!v.who.level, !!v.who.chips.length], v.xp && v.xp.max !== null ? 2 : v.xp ? 1 : 0, v.bars.map((b) => b.key),
    v.target ? (v.target.pct === null ? 1 : 2) : 0, v.group.map((m) => [m.name.slice(0, 1), m.away, m.bars.map((b) => b.key)])]);

  for (const role of ["vitals", "status", "group"]) store.on(role, render);
  onYieldChange("vitals", render);
  // a change of client theme draws it again in the new colours
  try {
    wpmu.ui._raw.wm.on((e) => { if (e.kind === "theme" && win && ui) { shape = ""; render(); } });
  } catch (e) { /* a host without a window manager */ }
  api.on("connect", () => {
    dismissed = false;
    for (const entry of supportsFor()) {
      try { wpmu.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
  });
  store.start();
  render();
}
