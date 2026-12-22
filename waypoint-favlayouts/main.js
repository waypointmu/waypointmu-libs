// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Layouts: named window layouts per world. The client keeps one arrangement per world
// (cairn.arrangement); the names, the saved copies and everything done with them are this
// package's, in its own storage. Also on cairn.worlds, cairn.menu.section and cairn.screens. The
// pure helpers are exported for the unit tests; everything that touches the client is in start().

// The cairn library, loaded when the extension starts: the unit tests load this file for its pure helpers without it.
let cairn = null;

export const PRESETS = ["Default", "Compact", "Minimal"];
const SUFFIX = " (preset)";
export const presetLayout = (p) => p + SUFFIX;
export const presetOf = (name) => PRESETS.find((p) => presetLayout(p) === name) || null;
export const displayName = (name) => presetOf(name) || name;

const COMPACT_DEPTH = 0.18;
const MAX_RECENT = 5;
const MAX_ITEMS = 8;
// How long after a connection a world gets to say it draws its own GMCP+ screens.
const GPLUS_WAIT_MS = 1500;

/** Why name cannot be a layout of the player's, or "" when it can (the client's rules and ours). */
export function nameProblem(name) {
  if (typeof name !== "string" || !name.trim()) return "Type a name for the layout.";
  if (name !== name.trim()) return "A name cannot start or end with a space.";
  if ([...name].length > 64) return "A name can have up to 64 characters.";
  if (/[\/\\\u0000-\u001f\u007f-\u009f]/.test(name) || name.includes("..")) return 'A name cannot contain slashes, ".." or control characters.';
  if (name.toLowerCase() === "default" || PRESETS.some((p) => p.toLowerCase() === name.toLowerCase()) || presetOf(name)) return "That name belongs to a preset.";
  return "";
}

/** The most recently applied layouts first (up to MAX_RECENT), then the most used, then by name. */
export function rank(names, usage) {
  const u = (n) => usage[n] || { count: 0, last: 0 };
  const byName = (a, b) => displayName(a).localeCompare(displayName(b));
  const recent = names.filter((n) => u(n).last > 0).sort((a, b) => u(b).last - u(a).last || byName(a, b)).slice(0, MAX_RECENT);
  const rest = names.filter((n) => !recent.includes(n)).sort((a, b) => u(b).count - u(a).count || byName(a, b));
  return recent.concat(rest).slice(0, MAX_ITEMS);
}

/** A preset's placement, made from the placement the world has now (one front's profile). */
export function presetProfile(preset, current) {
  const p = JSON.parse(JSON.stringify(current || {}));
  if (preset === "Default") return {};
  if (preset === "Compact") {
    for (const e of Object.values(p.edges || {})) {
      const f = e.depth && e.depth.frac;
      e.depth = { frac: f > 0 ? Math.min(f, COMPACT_DEPTH) : COMPACT_DEPTH };
    }
    return p;
  }
  if (preset === "Minimal") {
    const keys = new Set(Object.keys(p.panels || {}));
    for (const e of Object.values(p.edges || {})) for (const s of e.slots || []) for (const k of s.tabs || []) keys.add(k);
    for (const f of p.floats || []) keys.add(f.key);
    p.panels = p.panels || {};
    for (const k of keys) p.panels[k] = { ...(p.panels[k] || {}), hidden: true, hiddenByUser: true };
    return p;
  }
  throw new Error("no preset " + preset);
}

/** A copy of an exported one-layout document under another name. */
export function renameDoc(doc, from, to) {
  const fronts = doc && doc.profiles && doc.profiles[from];
  if (!fronts) throw new Error("no layout " + from);
  return { version: doc.version, profiles: { [to]: JSON.parse(JSON.stringify(fronts)) } };
}

/** "Combat" -> "Combat copy", then "Combat copy 2"...: a free name among taken, within the length rule. */
export function copyName(name, taken) {
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const tail = n === 1 ? " copy" : " copy " + n;
    const out = [...name].slice(0, 64 - tail.length).join("").trimEnd() + tail;
    if (!used.has(out)) return out;
  }
}

/** A widget id as a short name: "win:chat" -> "Chat", "gp:ship/status" -> "Status". */
export function widgetLabel(id) {
  const last = String(id).split(/[:/]/).filter(Boolean).pop() || "";
  const words = last.replace(/[-_.]+/g, " ").trim().slice(0, 32);
  return words ? words[0].toUpperCase() + words.slice(1) : "Widget";
}

/**
 * What a miniature of an arrangement draws: the game text and each region that holds a widget, as
 * boxes in fractions of the window, and the floating widgets. A region with nothing to show takes
 * no room, as in the client. Anything unknown or empty is the game text alone.
 */
export function miniature(arrangement) {
  const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  const out = { input: "text", cells: [], floats: [] };
  const a = isMap(arrangement) ? arrangement : {};
  let w = a.widgets;
  if (typeof w === "string") {
    try { w = JSON.parse(w); } catch (e) { w = null; }
  }
  const prefs = isMap(a.panels) ? a.panels : {};
  const closed = new Set(isMap(w) && Array.isArray(w.closed) ? w.closed : []);
  const shown = (tabs) => (Array.isArray(tabs) ? tabs : [])
    .filter((k) => typeof k === "string" && !closed.has(k) && !(prefs[k] && prefs[k].hidden));
  let root = null;
  if (isMap(w) && isMap(w.root)) {
    root = w.root;
    if (w.input === "full") out.input = "full";
  } else if (isMap(a.edges)) {
    // an arrangement of panels only: docked edges round the text
    root = { kind: "text" };
    for (const side of ["top", "bottom", "left", "right"]) {
      const e = a.edges[side];
      if (!isMap(e) || !Array.isArray(e.slots) || !e.slots.length) continue;
      const slots = e.slots.filter(isMap);
      const along = side === "left" || side === "right" ? "col" : "row";
      const dock = { kind: "split", dir: along, sizes: slots.map((x) => x.fr || 1), kids: slots.map((x) => ({ kind: "region", tabs: x.tabs, active: x.shown })) };
      const f = e.depth && e.depth.frac > 0 ? Math.min(0.6, e.depth.frac) : 0.24;
      const first = side === "left" || side === "top";
      root = { kind: "split", dir: along === "col" ? "row" : "col", sizes: first ? [f, 1 - f] : [1 - f, f], kids: first ? [dock, root] : [root, dock] };
    }
  }
  const weight = (n, depth) => {
    if (!isMap(n) || depth > 12) return false;
    if (n.kind === "text") return true;
    if (n.kind === "region") return shown(n.tabs).length > 0;
    return n.kind === "split" && Array.isArray(n.kids) && n.kids.some((k) => weight(k, depth + 1));
  };
  const walk = (n, x, y, ww, h, depth) => {
    if (out.cells.length >= 24) return;
    if (n.kind === "text") return void out.cells.push({ text: true, x, y, w: ww, h, names: [] });
    if (n.kind === "region") {
      const tabs = shown(n.tabs);
      if (tabs.includes(n.active)) tabs.unshift(...tabs.splice(tabs.indexOf(n.active), 1));
      return void out.cells.push({ text: false, x, y, w: ww, h, names: tabs.slice(0, 6).map(widgetLabel) });
    }
    const kids = [];
    n.kids.forEach((k, i) => {
      if (weight(k, depth + 1)) kids.push([k, n.sizes && n.sizes[i] > 0 ? n.sizes[i] : 1 / n.kids.length]);
    });
    const total = kids.reduce((t, k) => t + k[1], 0);
    let at = 0;
    for (const [k, size] of kids) {
      const f = size / total;
      if (n.dir === "col") walk(k, x, y + at * h, ww, f * h, depth + 1);
      else walk(k, x + at * ww, y, f * ww, h, depth + 1);
      at += f;
    }
  };
  if (root && weight(root, 0)) walk(root, 0, 0, 1, 1, 0);
  if (!out.cells.some((c) => c.text)) out.cells = [{ text: true, x: 0, y: 0, w: 1, h: 1, names: [] }];
  if (isMap(w) && isMap(w.floats)) {
    const unit = (v, d) => (typeof v === "number" && isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
    for (const [id, b] of Object.entries(w.floats)) {
      if (!isMap(b) || !shown([id]).length || out.floats.length >= 8) continue;
      const fw = Math.max(0.08, unit(b.w, 0.3)), fh = Math.max(0.08, unit(b.h, 0.3));
      out.floats.push({ x: Math.min(unit(b.x, 0.1), 1 - fw), y: Math.min(unit(b.y, 0.1), 1 - fh), w: fw, h: fh, names: [widgetLabel(id)] });
    }
  }
  return out;
}

/** A miniature in words: "Map, Vitals right \u00b7 Chat bottom". */
export function describe(mini) {
  const t = mini.cells.find((c) => c.text);
  const e = 1e-6;
  const where = {};
  for (const c of mini.cells) {
    if (c.text || !c.names.length) continue;
    const side = c.x >= t.x + t.w - e ? "right" : c.x + c.w <= t.x + e ? "left" : c.y + c.h <= t.y + e ? "top" : "bottom";
    (where[side] ||= []).push(...c.names);
  }
  for (const f of mini.floats) (where.floating ||= []).push(...f.names);
  const parts = ["left", "top", "right", "bottom", "floating"].filter((s) => where[s]).map((s) => where[s].join(", ") + " " + s);
  return parts.length ? parts.join(" \u00b7 ") : "Just the game text";
}

const PRESET_LOOKS = {
  Default: ["Everything back where it starts", { input: "text", cells: [{ text: true, x: 0, y: 0, w: 0.72, h: 1, names: [] }, { text: false, x: 0.72, y: 0, w: 0.28, h: 1, names: [] }], floats: [] }],
  Compact: ["Slim edges, more room for text", { input: "text", cells: [{ text: true, x: 0, y: 0, w: 0.84, h: 1, names: [] }, { text: false, x: 0.84, y: 0, w: 0.16, h: 1, names: [] }], floats: [] }],
  Minimal: ["Panels hidden", { input: "text", cells: [{ text: true, x: 0, y: 0, w: 1, h: 1, names: [] }], floats: [] }],
};

const MAX_LAYOUTS = 64;
const MAX_IMPORT = 1 << 20;

/** The layouts of an exported document (or its JSON text): {name: {front: arrangement}}. Throws on anything else. */
export function readDoc(doc) {
  if (typeof doc === "string") {
    if (doc.length > MAX_IMPORT) throw new Error("That is too large to be a layouts file.");
    try { doc = JSON.parse(doc); } catch (e) { throw new Error("That is not JSON."); }
  }
  const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  if (!isMap(doc) || doc.version !== 1 || !isMap(doc.profiles) || !Object.keys(doc.profiles).length) throw new Error("That is not a layouts file.");
  for (const [name, fronts] of Object.entries(doc.profiles)) {
    if (!presetOf(name)) {
      const bad = nameProblem(name);
      if (bad) throw new Error(name + ": " + bad);
    }
    if (!isMap(fronts) || !Object.values(fronts).every(isMap)) throw new Error(name + ": that is not a layout.");
  }
  return JSON.parse(JSON.stringify(doc.profiles));
}

/**
 * "/favlayouts save Combat" -> {verb: "save", name: "Combat"}; "/favlayouts save -g Combat" keeps
 * it in the general layouts (general: true); no arguments opens the window.
 */
export function parseCommand(arg) {
  const m = /^\s*(\S*)\s*(.*?)\s*$/s.exec(arg || "");
  const verb = m[1].toLowerCase();
  if (!verb) return { verb: "manage", name: "" };
  let name = m[2];
  const g = /^(?:-g|--general)\s+(.*)$/s.exec(name);
  if (g) return { verb, name: g[1], general: true };
  return { verb, name };
}

/** Whether a world's own GMCP+ presentation wins over the player's chosen layout. */
export function yields(gplus, anyway) {
  return !anyway && !!gplus && (!!gplus.layout || (gplus.views || []).length > 0);
}

// ---- when is a world's arrangement "Custom" ----
// A world shows `Layout: <name>`, or `Layout: <name> (Custom)` once what is on screen has moved away
// from the saved layout. The test compares only where things are, not what happens to be selected:
// the docked panels per side (their depth and which panels share a slot), floating panels (x, y, w,
// h), hidden panels, and in the widget container the tree of splits (sizes as shares), which widgets
// sit in which region, floating widgets and closed widgets. Which tab of a region is on top, folds,
// locks and the snap/free mode do not count. Numbers match within 3% (of the larger, at least 1), so
// a one pixel drag, or a window resized a little, does not flip it.
export const TOLERANCE = 0.03;

const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const nums = (o, keys) => Object.fromEntries(keys.filter((k) => typeof o[k] === "number").map((k) => [k, o[k]]));

function widgetNode(n, depth = 0) {
  if (!isMap(n) || depth > 12) return null;
  if (n.kind === "region") return { kind: "region", tabs: (Array.isArray(n.tabs) ? n.tabs.filter((t) => typeof t === "string") : []).sort() };
  if (n.kind === "split" && Array.isArray(n.kids)) {
    const kids = n.kids.map((k) => widgetNode(k, depth + 1));
    const sizes = n.kids.map((_, i) => (n.sizes && n.sizes[i] > 0 ? n.sizes[i] : 1));
    const total = sizes.reduce((t, s) => t + s, 0) || 1;
    return { kind: "split", dir: n.dir === "col" ? "col" : "row", sizes: sizes.map((s) => s / total), kids };
  }
  return { kind: "text" };
}

/** What an arrangement says about where things are, in a form two of them can be compared in. */
export function placement(a) {
  const out = { edges: {}, floats: {}, hidden: [], widgets: null };
  a = isMap(a) ? a : {};
  for (const [side, e] of Object.entries(isMap(a.edges) ? a.edges : {})) {
    const slots = (isMap(e) && Array.isArray(e.slots) ? e.slots : []).filter(isMap)
      .map((s) => ({ fr: typeof s.fr === "number" && s.fr > 0 ? s.fr : 1, tabs: (Array.isArray(s.tabs) ? s.tabs : []).filter((t) => typeof t === "string").sort() }));
    if (!slots.length) continue;
    const total = slots.reduce((t, s) => t + s.fr, 0);
    const d = isMap(e.depth) ? Object.values(e.depth).find((v) => typeof v === "number") : undefined;
    out.edges[side] = { depth: d === undefined ? -1 : d, slots: slots.map((s) => ({ fr: s.fr / total, tabs: s.tabs })) };
  }
  for (const f of Array.isArray(a.floats) ? a.floats : []) if (isMap(f) && typeof f.key === "string") out.floats[f.key] = nums(f, ["x", "y", "w", "h"]);
  out.hidden = Object.entries(isMap(a.panels) ? a.panels : {}).filter(([, p]) => isMap(p) && (p.hidden || p.hiddenByUser)).map(([k]) => k).sort();
  let w = a.widgets;
  if (typeof w === "string") {
    try { w = JSON.parse(w); } catch (e) { w = null; }
  }
  if (isMap(w)) {
    const floats = {};
    for (const [id, b] of Object.entries(isMap(w.floats) ? w.floats : {})) if (isMap(b)) floats[id] = nums(b, ["x", "y", "w", "h"]);
    out.widgets = { root: widgetNode(w.root), floats, closed: (Array.isArray(w.closed) ? w.closed : []).filter((c) => typeof c === "string").sort(), input: w.input === "full" ? "full" : "text" };
    if (!out.widgets.root && !Object.keys(floats).length && !out.widgets.closed.length && out.widgets.input === "text") out.widgets = null;
  }
  return out;
}

function close(a, b, tol) {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => close(v, b[i], tol));
  if (isMap(a) && isMap(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((k) => close(a[k], b[k], tol));
  }
  return a === b;
}

/** Whether the arrangement `now` has moved away from the saved `base`. */
export function deviates(base, now, tol = TOLERANCE) {
  return !close(placement(base), placement(now), tol);
}

export function sectionSpec({ world, names, usage, applied, apply, open }) {
  return {
    id: "recent",
    title: "Layouts",
    items: (world ? rank(names, usage) : []).map((n, i) => ({
      id: "layout-" + i,
      label: displayName(n),
      checked: n === applied,
      hint: world.slice(0, 80),
      run: () => apply(world, n),
    })),
    footer: [
      { id: "save", label: "Save Layout...", run: () => open("save") },
      { id: "load", label: "Load Layout...", run: () => open("load") },
      { id: "manage", label: "Manage Layouts...", run: () => open("manage") },
    ],
  };
}

const CAPS = [
  // [permission, what it is for, needed to work at all]
  ["ui:worlds", "keep layouts per world and add a Layout setting to each world", true],
  ["ui:arrangement", "save how a world's windows and widgets are arranged, and put them back", true],
  ["ui:client", "show your layouts in the WaypointMU menu, the Window menu and Quick access", false],
  ["ui:screen", "show the window where you name, load and manage layouts", false],
];

/** Asks for what the extension needs, once each (what is already allowed is not asked again). */
async function allowed() {
  const got = {};
  for (const [cap, why] of CAPS) {
    let ok = false;
    try {
      ok = (cairn.client.can("perm") && cairn.perm.has(cap) === true) || (await cairn.perm.request(cap, why)) === true;
    } catch (e) {
      cairn.log("warn", "permission " + cap + ": " + e);
    }
    got[cap] = ok;
  }
  return got;
}

/** Hands the extension a cairn library to use (the unit tests do; the engine's extension loads it by name in start). */
export function useCairn(lib) {
  cairn = lib;
}

export async function start() {
  if (!cairn) cairn = await import("cairn");
  const got = await allowed();
  for (const [cap, , needed] of CAPS) {
    if (needed && !got[cap]) {
      cairn.log("warn", "Waypoint Layouts is off: " + cap + " was not allowed. " + (cap === "ui:worlds"
        ? "It is only for the client's own extensions: use the copy that comes with the client. "
        : "") + "Allow it in Preferences > Security, or restart the client to be asked again.");
      return;
    }
  }
  const canMenu = got["ui:client"];
  if (!canMenu) cairn.log("warn", "Waypoint Layouts: ui:client was not allowed, so the layouts are not in the WaypointMU or Window menu. Allow it in Preferences > Security, or restart to be asked again.");

  // {world: the world last worked in, worlds: {name: {applied, usage: {layout: {count, last}}}}}
  let state = { world: "", worlds: {} };
  try {
    const saved = await cairn.store.get("state");
    if (saved && typeof saved === "object" && saved.worlds) state = saved;
  } catch (e) {
    cairn.log("warn", "layout history is not remembered here: " + e);
  }
  const persist = () => {
    Promise.resolve()
      .then(() => cairn.store.set("state", state))
      .catch((e) => cairn.log("warn", "layout history was not saved: " + e));
  };
  const of = (world) => (state.worlds[world] ||= { applied: "", usage: {} });

  // The saved layouts: {worlds: {<world id>: {name: {front: arrangement}}}, general: {name: {front: arrangement}},
  // games: {<game id>: {name, owner, copy?}}, imported: {<world id>: true}}. A world is kept under its id, so
  // renaming it loses nothing; "general" layouts belong to every world; a game's layout names a layout of
  // the general ones (owner "") or of one world (owner = its id), and keeps a copy when that goes away.
  let kept = { worlds: {}, general: {}, games: {}, imported: {} };
  let keeps = true;
  try {
    const saved = await cairn.store.get("layouts");
    if (saved && typeof saved === "object" && saved.worlds) kept = { worlds: saved.worlds, general: saved.general || {}, games: saved.games || {}, imported: saved.imported || {} };
  } catch (e) {
    keeps = false;
    cairn.log("error", "saved layouts cannot be read: " + e);
  }
  const keep = () => {
    if (!keeps) throw new Error("Layouts cannot be saved here.");
    Promise.resolve()
      .then(() => cairn.store.set("layouts", kept))
      .catch((e) => cairn.log("error", "layouts were not saved: " + e));
  };
  const worldRef = (world) => cairn.worlds.list().find((x) => x.name === world) || null;
  const keyOf = (world) => (worldRef(world) || {}).id || world;
  /** The game's identity ("host:port") of a world, "" when it has no host. */
  const gameOf = (world) => (worldRef(world) || {}).game || "";
  const privateOf = (world) => {
    const key = keyOf(world);
    const own = (kept.worlds[key] ||= {});
    if (!kept.imported[key] && keeps) {
      // once per world: the layouts an earlier build kept in the client's own file
      try {
        for (const [name, fronts] of Object.entries(cairn.arrangement.legacy({ world }) || {})) if (!own[name]) own[name] = fronts;
        kept.imported[key] = true;
        keep();
      } catch (e) {
        cairn.log("warn", "earlier layouts of " + world + " were not imported: " + e);
      }
    }
    return own;
  };
  /** A world's layout by name: its own first, then the general ones. */
  const find = (world, name) => {
    const own = privateOf(world);
    if (own[name]) return { fronts: own[name], scope: "world" };
    if (kept.general[name]) return { fronts: kept.general[name], scope: "general" };
    return null;
  };
  const list = (world) => [...new Set([...Object.keys(privateOf(world)), ...Object.keys(kept.general)])].sort();
  const generalList = () => Object.keys(kept.general).sort();
  for (const w of cairn.worlds.list()) privateOf(w.name);

  const field = (world) => {
    try { return cairn.worlds.getField(world, "layout") || ""; } catch (e) { return ""; }
  };
  const setLayoutField = (world, name) => {
    try { cairn.worlds.setField(world, "layout", name || null); } catch (e) { cairn.log("warn", "the layout of " + world + " was not set: " + e); }
  };

  /** The layout a game has, as {name, fronts?, preset?}: its source's, else the copy kept; null for none. */
  const gameLayout = (world) => {
    const g = kept.games[gameOf(world)];
    if (!g) return null;
    if (presetOf(g.name)) return { name: g.name, preset: presetOf(g.name) };
    const src = g.owner ? (kept.worlds[g.owner] || {})[g.name] : kept.general[g.name];
    const fronts = src || g.copy;
    return fronts ? { name: g.name, fronts } : null;
  };

  /** Whether the world's arrangement has moved away from the saved layout `name`. */
  const isCustom = (world, name) => {
    if (!name) return false;
    try {
      const now = cairn.arrangement.get({ world });
      const preset = presetOf(name);
      if (preset) return deviates(presetProfile(preset, preset === "Default" ? {} : now), now);
      const hit = find(world, name);
      const g = !hit && gameLayout(world);
      const base = hit ? hit.fronts : g && g.name === name ? g.fronts : null;
      return !!base && !!base.gui && deviates(base.gui, now);
    } catch (e) {
      return false;
    }
  };

  let sectionWarned = false;
  const refresh = () => {
    let names = [];
    const world = state.world;
    if (world) {
      try { names = list(world); } catch (e) { cairn.log("warn", String(e)); }
    }
    const ws = world ? of(world) : { applied: "", usage: {} };
    if (!canMenu) return;
    try {
      cairn.menu.section.set(sectionSpec({ world, names, usage: ws.usage, applied: ws.applied, apply: runApply, open }));
      sectionWarned = false;
    } catch (e) {
      if (!sectionWarned) cairn.log("warn", "the layouts menu is not shown: " + e);
      sectionWarned = true;
    }
  };

  const focus = (world) => {
    if (world && world !== state.world) {
      state.world = world;
      persist();
    }
  };

  const count = (world, name, used) => {
    const ws = of(world);
    ws.applied = name;
    const u = (ws.usage[name] ||= { count: 0, last: 0 });
    if (used) u.count++;
    u.last = Date.now();
    state.world = world;
    persist();
  };

  // Loading a layout while on a world makes it that world's layout (assign), as its Layout setting is.
  function put(world, name, want, { assign }) {
    cairn.arrangement.set(want, { world });
    count(world, name, true);
    if (assign) setLayoutField(world, name);
    refresh();
  }

  function apply(world, name, opts = { assign: true }) {
    const preset = presetOf(name) || (PRESETS.includes(name) ? name : null);
    let want;
    if (preset) {
      name = presetLayout(preset);
      want = presetProfile(preset, preset === "Default" ? {} : cairn.arrangement.get({ world }));
    } else {
      const hit = find(world, name);
      want = hit && hit.fronts.gui;
      if (!want) throw new Error('no saved layout "' + name + '"');
    }
    put(world, name, want, opts);
  }

  function runApply(world, name) {
    try { apply(world, name); } catch (e) { cairn.log("error", "layout " + displayName(name) + ": " + e); }
  }

  /** The general layout `name` is about to change or go: every world that uses it keeps a private copy. */
  function detachGeneral(name, except = "") {
    const old = kept.general[name];
    if (!old) return;
    for (const w of cairn.worlds.list()) {
      if (w.name === except || field(w.name) !== name) continue;
      const own = privateOf(w.name);
      if (!own[name]) own[name] = JSON.parse(JSON.stringify(old));
    }
    for (const g of Object.values(kept.games)) if (!g.owner && g.name === name) g.copy = JSON.parse(JSON.stringify(old));
  }

  function save(world, name, scope = "world") {
    const bad = nameProblem(name);
    if (bad) throw new Error(bad);
    const own = privateOf(world);
    if (scope === "general") {
      if (own[name]) throw new Error('This world already has a layout called "' + name + '".');
      if (!kept.general[name] && generalList().length >= MAX_LAYOUTS) throw new Error("There can be up to " + MAX_LAYOUTS + " general layouts.");
      detachGeneral(name);
      kept.general[name] = { ...kept.general[name], gui: cairn.arrangement.get({ world }) };
    } else {
      if (kept.general[name]) throw new Error('A general layout is already called "' + name + '".');
      if (!own[name] && Object.keys(own).length >= MAX_LAYOUTS) throw new Error("A world keeps up to " + MAX_LAYOUTS + " layouts.");
      own[name] = { ...own[name], gui: cairn.arrangement.get({ world }) };
    }
    keep();
    count(world, name, false);
    setLayoutField(world, name); // what is on screen is saved as this world's layout
    refresh();
  }

  function remove(world, name) {
    const hit = find(world, name);
    if (!hit) throw new Error('no saved layout "' + name + '"');
    if (hit.scope === "general") {
      detachGeneral(name, world);
      delete kept.general[name];
    } else {
      delete privateOf(world)[name];
    }
    keep();
    const ws = of(world);
    delete ws.usage[name];
    if (ws.applied === name) ws.applied = "";
    if (field(world) === name) setLayoutField(world, null);
    persist();
    refresh();
  }

  function rename(world, from, to) {
    const bad = nameProblem(to);
    if (bad) throw new Error(bad);
    if (list(world).includes(to)) throw new Error('There is already a layout called "' + to + '".');
    const hit = find(world, from);
    if (!hit) throw new Error('no saved layout "' + from + '"');
    const fronts = hit.fronts;
    if (hit.scope === "general") {
      delete kept.general[from];
      kept.general[to] = fronts;
      for (const w of cairn.worlds.list()) if (field(w.name) === from && !privateOf(w.name)[from]) setLayoutField(w.name, to);
      for (const g of Object.values(kept.games)) if (!g.owner && g.name === from) g.name = to;
    } else {
      const own = privateOf(world);
      delete own[from];
      own[to] = fronts;
      for (const g of Object.values(kept.games)) if (g.owner === keyOf(world) && g.name === from) g.name = to;
    }
    keep();
    const ws = of(world);
    if (ws.usage[from]) { ws.usage[to] = ws.usage[from]; delete ws.usage[from]; }
    if (ws.applied === from) ws.applied = to;
    if (field(world) === from) setLayoutField(world, to);
    persist();
    refresh();
  }

  function duplicate(world, name) {
    const hit = find(world, name);
    if (!hit) throw new Error('no saved layout "' + name + '"');
    const into = hit.scope === "general" ? kept.general : privateOf(world);
    if (Object.keys(into).length >= MAX_LAYOUTS) throw new Error("There can be up to " + MAX_LAYOUTS + " layouts here.");
    const to = copyName(name, list(world));
    into[to] = JSON.parse(JSON.stringify(hit.fronts));
    keep();
    refresh();
    return to;
  }

  function exportDoc(world, name) {
    const hit = find(world, name);
    if (!hit) throw new Error('no saved layout "' + name + '"');
    return { version: 1, profiles: { [name]: hit.fronts } };
  }

  function importDoc(world, doc, scope = "world") {
    const incoming = readDoc(doc);
    const own = scope === "general" ? kept.general : privateOf(world);
    const names = Object.keys(incoming).sort();
    if (Object.keys({ ...own, ...incoming }).length > MAX_LAYOUTS) throw new Error("There can be up to " + MAX_LAYOUTS + " layouts here.");
    for (const n of names) {
      if (scope === "general") detachGeneral(n);
      own[n] = { ...own[n], ...incoming[n] };
    }
    keep();
    refresh();
    return names;
  }

  /** The layout for every world of this world's game ("" for none). */
  function setGame(world, name) {
    const id = gameOf(world);
    if (!id) throw new Error("This world has no address to tell its game by.");
    if (!name) delete kept.games[id];
    else if (presetOf(name) || PRESETS.includes(name)) kept.games[id] = { name: presetLayout(presetOf(name) || name), owner: "" };
    else {
      const hit = find(world, name);
      if (!hit) throw new Error('no saved layout "' + name + '"');
      kept.games[id] = { name, owner: hit.scope === "general" ? "" : keyOf(world), copy: JSON.parse(JSON.stringify(hit.fronts)) };
    }
    keep();
  }

  // ---- the window: naming, loading, managing ----
  let mode = "manage";
  let screen = false;

  function open(what, world = state.world) {
    mode = what;
    if (!screen) { cairn.log("warn", "this client cannot show the layouts window; use /favlayouts save <name>"); return; }
    cairn.screens.show("layouts", world).then(
      () => { try { push(world, world); } catch (e) { /* the page asks when it is ready */ } },
      (e) => cairn.log("warn", "layouts window: " + e),
    );
  }

  function view(world) {
    const worlds = cairn.worlds.list().map((w) => w.name);
    const ws = world ? of(world) : { applied: "", usage: {} };
    let now = null;
    if (world) {
      try { now = miniature(cairn.arrangement.get({ world })); } catch (e) { now = miniature(null); }
    }
    const game = world ? gameOf(world) : "";
    const gl = world ? gameLayout(world) : null;
    return {
      type: "state", mode, world, worlds,
      view: state.view === "list" ? "list" : "grid",
      applied: ws.applied,
      custom: !!world && isCustom(world, ws.applied),
      game, gameLayout: gl ? gl.name : "",
      current: now,
      presets: PRESETS.map((p) => ({ name: presetLayout(p), label: p, desc: PRESET_LOOKS[p][0], mini: PRESET_LOOKS[p][1] })),
      layouts: world ? list(world).filter((n) => !presetOf(n)).map((n) => {
        const hit = find(world, n);
        const mini = miniature(hit.fronts.gui);
        return { name: n, label: n, scope: hit.scope, count: (ws.usage[n] || {}).count || 0, desc: describe(mini) + (hit.scope === "general" ? " \u00b7 General" : ""), mini };
      }) : [],
    };
  }

  function push(world, frame, extra = {}) {
    cairn.screens.post("layouts", { ...view(world), ...extra }, frame);
  }

  function onMessage(m, frame) {
    if (!m || typeof m !== "object") return;
    const world = typeof m.world === "string" && m.world ? m.world : frame || state.world;
    const extra = {};
    try {
      switch (m.op) {
        case "ready": break;
        case "view": state.view = m.view === "list" ? "list" : "grid"; persist(); break;
        case "duplicate": extra.done = 'Made "' + duplicate(world, m.name) + '".'; break;
        case "save": save(world, m.name, m.scope === "general" ? "general" : "world"); extra.done = 'Saved "' + m.name + '".'; break;
        case "load": apply(world, m.name); extra.close = true; break; // a pick closes the dialog
        case "remove": remove(world, m.name); extra.done = 'Deleted "' + m.name + '".'; break;
        case "rename": rename(world, m.name, m.to); extra.done = 'Renamed to "' + m.to + '".'; break;
        case "game": setGame(world, m.name || ""); extra.done = m.name ? "Every world of this game uses " + displayName(m.name) + "." : "This game has no layout of its own."; break;
        case "export": extra.doc = JSON.stringify(exportDoc(world, m.name), null, 2); break;
        case "import": {
          extra.done = "Imported " + importDoc(world, String(m.doc), m.scope === "general" ? "general" : "world").join(", ") + ".";
          break;
        }
        default: return;
      }
    } catch (e) {
      extra.error = String((e && e.message) || e);
    }
    push(world, frame, extra);
  }

  function onOpen(arg, world) {
    focus(world);
    refresh();
    const { verb, name, general } = parseCommand(arg);
    const w = world || state.world;
    try {
      if (verb === "save" && name) return void save(w, name, general ? "general" : "world");
      if (verb === "load" && name) return void apply(w, name);
      if ((verb === "rm" || verb === "delete") && name) return void remove(w, name);
      if (verb === "game") return void setGame(w, name === "none" ? "" : name);
    } catch (e) {
      cairn.log("error", "/favlayouts " + verb + ": " + e);
      return;
    }
    open(["save", "load"].includes(verb) ? verb : "manage", w);
  }

  if (cairn.screens.available() && got["ui:screen"]) {
    try {
      cairn.screens.register({
        id: "layouts", title: "Layouts", page: "layouts.html", command: "favlayouts", present: "dialog",
        menu: { path: "Tools", label: "Layouts..." },
        open: onOpen, message: onMessage,
      });
      screen = true;
    } catch (e) {
      cairn.log("warn", "layouts window: " + e);
    }
  }

  // ---- the world's connection settings ----
  // In the World Manager the player picks from the general layouts only; a layout private to this
  // world is listed for the world that has it chosen, so the setting reads true. The chosen one says
  // "(Custom)" once the world's arrangement has moved away from it.
  cairn.worlds.fields.register({
    id: "layout", label: "Layout", type: "select",
    help: "Applied each time this world connects. Loading a layout on the world sets it; (Custom) means the windows have moved since.",
    options: (editing) => {
      const known = !!editing && cairn.worlds.list().some((x) => x.name === editing);
      const cur = known ? field(editing) : "";
      const tag = (value, label) => ({ value, label: value && value === cur && known && isCustom(editing, value) ? label + " (Custom)" : label });
      const gl = known ? gameLayout(editing) : null;
      const out = [{ value: "", label: gl ? "Same as the game (" + displayName(gl.name) + ")" : "Keep the last one" }];
      const names = new Set(generalList());
      const mine = known && cur && privateOf(editing)[cur] ? cur : "";
      for (const n of [...names].sort()) out.push(tag(n, n));
      if (mine) out.push(tag(mine, mine + " (this world)"));
      for (const p of PRESETS) out.push(tag(presetLayout(p), p + " (preset)"));
      return out;
    },
  });
  cairn.worlds.fields.register({
    id: "anyway", label: "Use my layout anyway", type: "toggle",
    help: "Apply the layout even when the game shows its own GMCP+ screens.",
  });

  const connects = {};
  function onConnected(world) {
    focus(world);
    refresh();
    // the player's layout for this world, then the one for this game; the game types come later (TODO:
    // a third layer once wpmu.widgets exists: "Game types" tab, docs favlayouts-game-layouts plan), then
    // the client's normal placement
    const own = field(world);
    const game = own ? null : gameLayout(world);
    if (!own && !game) return;
    const anyway = cairn.worlds.getField(world, "anyway") === true;
    const go = () => {
      let gp = null;
      try { gp = cairn.worlds.gplus(world); } catch (e) { /* no GMCP+ in this client */ }
      const name = own || game.name;
      if (yields(gp, anyway)) { cairn.log("info", world + " shows its own screens; layout " + displayName(name) + " not applied"); return; }
      try {
        if (own) return void apply(world, own, { assign: false });
        // the game's layout is not assigned to the world: the world keeps following the game
        const want = game.preset ? presetProfile(game.preset, game.preset === "Default" ? {} : cairn.arrangement.get({ world })) : game.fronts.gui;
        if (!want) throw new Error("it has no arrangement");
        put(world, game.preset ? presetLayout(game.preset) : game.name, want, { assign: false });
      } catch (e) {
        cairn.log("error", "layout " + displayName(name) + ": " + e);
      }
    };
    if (connects[world]) cairn.timer.cancel(connects[world]);
    if (anyway) return go();
    connects[world] = cairn.timer.after(GPLUS_WAIT_MS, () => { delete connects[world]; go(); });
  }

  cairn.events.on("world.opened", (e) => { focus(e.name); refresh(); });
  cairn.events.on("world.connected", (e) => onConnected(e.name));
  // switched on while worlds are already open (at a normal start the client holds connections
  // until this has run): the menu starts on one of them
  if (!state.world) {
    const up = cairn.worlds.list().find((w) => w.connected);
    if (up) state.world = up.name;
  }

  refresh();
}
