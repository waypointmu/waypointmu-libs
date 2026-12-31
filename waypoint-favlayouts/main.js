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
// How long the arrangement must stay still before the menu, the window and a following layout take notice.
const FOLLOW_MS = 600;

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
  const out = { input: "text", cells: [], floats: [], inputBox: null };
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
    out.input = inputModeOf(a) === "pinned" ? "full" : inputModeOf(a);
    if (out.input === "float") out.inputBox = unitBox(w.inputBox);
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


/**
 * How the input bar sits in an arrangement: "pinned" (the whole window's bottom; the shell's default and
 * what the arrangement calls 'full'), "text" (under the game text only) or "float" (its own box).
 * An arrangement that does not say is pinned.
 */
export function inputModeOf(a) {
  let w = isMap(a) ? a.widgets : null;
  if (typeof w === "string") {
    try { w = JSON.parse(w); } catch (e) { w = null; }
  }
  const m = isMap(w) ? w.input : undefined;
  return m === "text" ? "text" : m === "float" ? "float" : "pinned";
}

const unitBox = (b) => {
  if (!isMap(b)) return null;
  const u = (v, d) => (typeof v === "number" && isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
  const w = Math.max(0.1, u(b.w, 0.5)), h = Math.max(0.04, u(b.h, 0.08));
  return { x: Math.min(u(b.x, 0.2), 1 - w), y: Math.min(u(b.y, 0.85), 1 - h), w, h };
};

/** The widget container of an arrangement (the shell keeps it as an object, or as JSON text), or null. */
function widgetsOf(a) {
  let w = isMap(a) ? a.widgets : null;
  if (typeof w === "string") {
    try { w = JSON.parse(w); } catch (e) { w = null; }
  }
  return isMap(w) ? w : null;
}

/** Every widget id an arrangement mentions: tabs of its regions, floats, closed and folded ones. */
export function widgetIds(a) {
  const w = widgetsOf(a);
  const out = new Set();
  if (!w) return [];
  const walk = (n, depth) => {
    if (!isMap(n) || depth > 12) return;
    if (n.kind === "region") for (const t of Array.isArray(n.tabs) ? n.tabs : []) if (typeof t === "string") out.add(t);
    if (Array.isArray(n.kids)) for (const k of n.kids) walk(k, depth + 1);
  };
  walk(w.root, 0);
  for (const id of Object.keys(isMap(w.floats) ? w.floats : {})) out.add(id);
  for (const k of ["closed", "collapsed"]) for (const id of Array.isArray(w[k]) ? w[k] : []) if (typeof id === "string") out.add(id);
  return [...out].sort();
}

/** The regions of an arrangement by id ("left", "top", "right-top", "right-middle", "right-bottom", or the player's own) with their tabs. */
export function regionsOf(a) {
  const w = widgetsOf(a);
  const out = {};
  const walk = (n, depth) => {
    if (!isMap(n) || depth > 12) return;
    if (n.kind === "region") out[typeof n.id === "string" ? n.id : "region " + Object.keys(out).length] = (Array.isArray(n.tabs) ? n.tabs : []).filter((t) => typeof t === "string");
    if (Array.isArray(n.kids)) for (const k of n.kids) walk(k, depth + 1);
  };
  if (w) walk(w.root, 0);
  return out;
}

/** "win:waypoint-chat" -> "waypoint-chat" (a package window); "" for any other widget id. */
export const windowOf = (id) => (typeof id === "string" && id.startsWith("win:") ? id.slice(4) : "");

/**
 * What the player's widget list (wpmu.widgets.list: [{id, name, package, installed, on, ...}]) says about each
 * package window a layout places. A window is matched to a widget by its id, or by its package's last
 * name (win:waypoint-chat <-> c/waypointmu/waypoint-chat). A window nothing in the list matches is not judged
 * (the list may name it differently): only a match that is not installed or not on is reported.
 * Returns [{id, label, why: "not installed" | "off"}]. Such a window is still kept in its region: the shell holds
 * the tabs of windows it is not offering, so it comes back there when the package appears.
 */
export function unavailableWindows(arrangement, widgets) {
  const list = Array.isArray(widgets) ? widgets.filter(isMap) : [];
  const out = [];
  for (const id of widgetIds(arrangement)) {
    const win = windowOf(id);
    if (!win) continue;
    const hit = list.find((x) => x.id === win || x.id === id || String(x.package || "").split("/").pop() === win);
    if (!hit) continue;
    if (hit.installed === false) out.push({ id, label: hit.name || widgetLabel(id), why: "not installed" });
    else if (hit.on === false) out.push({ id, label: hit.name || widgetLabel(id), why: "off" });
  }
  return out;
}

/** The widgets that are on in a widget list: what a layout records as its widget set. */
export function widgetSetOf(widgets) {
  return (Array.isArray(widgets) ? widgets : [])
    .filter((x) => isMap(x) && typeof x.id === "string" && x.on === true && x.installed !== false)
    .map((x) => ({ id: x.id, name: String(x.name || widgetLabel(x.id)).slice(0, 64), package: String(x.package || "") }));
}

/**
 * What putting a saved widget set on a world would do, by the world's widget list: turnOn (installed, off),
 * missing (not installed: nothing is installed for the player), on (already). Nothing is switched here: the
 * player is asked first.
 */
export function widgetPlan(saved, widgets) {
  const list = (Array.isArray(widgets) ? widgets : []).filter(isMap);
  const plan = { turnOn: [], missing: [], on: [] };
  for (const w of Array.isArray(saved) ? saved : []) {
    if (!isMap(w) || typeof w.id !== "string") continue;
    const hit = list.find((x) => x.id === w.id) || list.find((x) => w.package && x.package === w.package) || list.find((x) => String(x.package || "").split("/").pop() === w.id);
    const item = { id: hit ? hit.id : w.id, name: String((hit && hit.name) || w.name || widgetLabel(w.id)) };
    if (!hit || hit.installed === false) plan.missing.push(item);
    else if (hit.on === true) plan.on.push(item);
    else plan.turnOn.push(item);
  }
  return plan;
}


// ---- game types
// The kinds the engine tells apart (session/gametype.go GameKinds) and their families. A game type's rule is
// {layout: a layout name, "" for none, widgets: package names to offer}. A rule for a kind wins over the one
// for its family, and a player's rule over the built-in suggestion. The widgets are only ever offered.
export const GAME_KINDS = [
  ["pennmush", "mush"], ["cobramush", "mush"], ["tinymux", "mush"], ["tinymush", "mush"], ["rhostmush", "mush"], ["tinymuse", "mush"], ["mush", "mush"],
  ["circlemud", "diku"], ["rom", "diku"], ["smaug", "diku"], ["diku", "diku"], ["lpmud", "lp"], ["lambdamoo", "moo"], ["evennia", "evennia"],
  ["muck", "muck"], ["coldmud", "cold"], ["coffeemud", "coffeemud"], ["ironrealms", "ironrealms"], ["custom", "custom"],
];
export const GAME_FAMILIES = [...new Set(GAME_KINDS.map((k) => k[1]))];
export const kindFamily = (kind) => (GAME_KINDS.find((k) => k[0] === kind) || [])[1] || (GAME_FAMILIES.includes(kind) ? kind : "");
/** Built-in suggestions: chat and room for the games that talk in channels and rooms, map and vitals for the rest. */
export const BUILTIN_TYPES = {
  mush: { layout: "", widgets: ["waypoint-chat", "waypoint-room"] },
  moo: { layout: "", widgets: ["waypoint-chat", "waypoint-room"] },
  evennia: { layout: "", widgets: ["waypoint-chat", "waypoint-room"] },
  muck: { layout: "", widgets: ["waypoint-chat", "waypoint-room"] },
  diku: { layout: "", widgets: ["waypoint-mapper", "waypoint-vitals"] },
  lp: { layout: "", widgets: ["waypoint-mapper", "waypoint-vitals"] },
  cold: { layout: "", widgets: ["waypoint-mapper", "waypoint-vitals"] },
  coffeemud: { layout: "", widgets: ["waypoint-mapper", "waypoint-vitals"] },
  ironrealms: { layout: "", widgets: ["waypoint-mapper", "waypoint-vitals"] },
  custom: { layout: "", widgets: [] },
};
/** The rule for a game kind (or family): the player's for the kind, for its family, else the built-in one; null for none. */
export function typeRule(kind, rules) {
  const own = isMap(rules) ? rules : {};
  const fam = kindFamily(kind);
  const pick = (k) => (isMap(own[k]) ? { layout: typeof own[k].layout === "string" ? own[k].layout : "", widgets: (Array.isArray(own[k].widgets) ? own[k].widgets : []).filter((x) => typeof x === "string").slice(0, 16) } : null);
  const r = (kind && pick(kind)) || (fam && pick(fam));
  if (r) return { ...r, key: own[kind] ? kind : fam, builtin: false };
  const b = fam && BUILTIN_TYPES[fam];
  return b ? { layout: b.layout, widgets: [...b.widgets], key: fam, builtin: true } : null;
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
  if (mini.input === "float") parts.push("floating input bar");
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
  if (n.kind === "region") return { kind: "region", id: typeof n.id === "string" ? n.id : "", tabs: (Array.isArray(n.tabs) ? n.tabs.filter((t) => typeof t === "string") : []).sort() };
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
    const input = inputModeOf(a);
    out.widgets = { root: widgetNode(w.root), floats, closed: (Array.isArray(w.closed) ? w.closed : []).filter((c) => typeof c === "string").sort(), input };
    if (input === "float") out.widgets.inputBox = nums(unitBox(w.inputBox) || {}, ["x", "y", "w", "h"]);
    if (!out.widgets.root && !Object.keys(floats).length && !out.widgets.closed.length && input === "pinned") out.widgets = null;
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

export function sectionSpec({ world, names, usage, applied, apply, open, custom = false, update = null, offer = 0, doOffer = null }) {
  const footer = [];
  if (world && applied && custom && update) footer.push({ id: "update", label: "Update \"" + [...displayName(applied)].slice(0, 40).join("") + "\" to what is on screen", run: update });
  if (world && offer > 0 && doOffer) footer.push({ id: "widgets", label: "Turn on widgets for this layout (" + offer + ")...", run: doOffer });
  footer.push(
    { id: "save", label: "Save Layout...", run: () => open("save") },
    { id: "load", label: "Load Layout...", run: () => open("load") },
    { id: "manage", label: "Manage Layouts...", run: () => open("manage") },
  );
  // the brand launcher draws this section under the "Layouts" heading, after the built-in RECENT block
  // (order 20), with the layout icon; the Window menu and Quick access draw the same entries
  return {
    id: "recent",
    title: "Layouts",
    order: 20,
    group: "Layouts",
    heading: "Layouts", // the one label its block gets: a package block has none by default
    icon: "layout",
    items: (world ? rank(names, usage) : []).map((n, i) => ({
      id: "layout-" + i,
      label: displayName(n),
      checked: n === applied,
      hint: world.slice(0, 80),
      run: () => apply(world, n),
    })),
    footer,
  };
}

const CAPS = [
  // [permission, what it is for, needed to work at all]
  ["ui:worlds", "keep layouts per world and add a Layout setting to each world", true],
  ["ui:arrangement", "save how a world's windows and widgets are arranged, and put them back", true],
  ["ui:client", "show your layouts in the WaypointMU menu, the Window menu and Quick access", false],
  ["ui:screen", "show the window where you name, load and manage layouts", false],
  ["ui:widgets", "remember which widgets are on in a layout, and switch them on when you ask", false],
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
        ? "It is only for extensions signed by WaypointMU: install this one from the official repository. "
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
  let kept = { worlds: {}, general: {}, games: {}, imported: {}, assigned: {}, types: {}, kinds: {} };
  let keeps = true;
  try {
    const saved = await cairn.store.get("layouts");
    if (saved && typeof saved === "object" && saved.worlds) kept = { worlds: saved.worlds, general: saved.general || {}, games: saved.games || {}, imported: saved.imported || {}, assigned: saved.assigned || {}, types: saved.types || {}, kinds: saved.kinds || {} };
  } catch (e) {
    keeps = false;
    cairn.log("error", "saved layouts cannot be read: " + e);
  }
  // The last write of the layouts: settles with null, or with the error when the store refused it (the window is told).
  let lastKeep = null;
  const keep = () => {
    if (!keeps) throw new Error("Layouts cannot be saved here.");
    lastKeep = Promise.resolve()
      .then(() => cairn.store.set("layouts", kept))
      .then(() => null, (e) => { cairn.log("error", "layouts were not saved: " + e); return e || new Error("the store refused it"); });
  };
  const isRelay = (r) => !!r && String(r.group || "").startsWith("@");
  // A world by its name (the tab, for a relay world) or, for a relay world, by its canonical key.
  const worldRef = (world) => cairn.worlds.list().find((x) => x.name === world) || cairn.worlds.list().find((x) => isRelay(x) && x.id === world) || null;
  /** A relay tab that is not in the client's list (yet, or any more): its layouts cannot be kept under a key that lasts. */
  const unknownRelay = (world) => typeof world === "string" && /^@[^/]+\/./.test(world) && !worldRef(world);
  const keyOf = (world) => (worldRef(world) || {}).id || world;
  /** The game's identity ("host:port") of a world, "" when it has no host. */
  const gameOf = (world) => (worldRef(world) || {}).game || "";
  /** The game type of a world: what its open session says, else what the player told for this game ("" when unknown). */
  const kindOf = (world) => {
    const r = worldRef(world) || {};
    return (typeof r.gameType === "string" && r.gameType) || kept.kinds[gameOf(world)] || "";
  };
  /**
   * Layouts, a layout assignment and a game's source an earlier build kept under a relay tab's own name
   * ("@<session>/<tab>", new with every reconnect) move to the canonical key, where they survive a reconnect.
   */
  const adopt = (ref) => {
    if (!isRelay(ref) || !ref.id || ref.id === ref.name) return;
    const old = ref.name, key = ref.id;
    let changed = false;
    if (kept.worlds[old]) {
      const own = (kept.worlds[key] ||= {});
      for (const [n, v] of Object.entries(kept.worlds[old])) if (!own[n]) own[n] = v;
      delete kept.worlds[old];
      changed = true;
    }
    if (kept.assigned[old] !== undefined) {
      if (!kept.assigned[key]) kept.assigned[key] = kept.assigned[old];
      delete kept.assigned[old];
      changed = true;
    }
    if (kept.imported[old] !== undefined) { kept.imported[key] = true; delete kept.imported[old]; changed = true; }
    for (const g of Object.values(kept.games)) if (g.owner === old) { g.owner = key; changed = true; }
    if (state.follow && state.follow[old]) { state.follow[key] = true; delete state.follow[old]; persist(); }
    if (changed && keeps) keep();
  };
  const privateOf = (world) => {
    const ref = worldRef(world);
    if (isRelay(ref)) adopt(ref);
    else if (unknownRelay(world)) return {}; // reads see nothing; what writes must not lose is checked by needKnown
    const key = keyOf(world);
    const own = (kept.worlds[key] ||= {});
    // a relay world has no earlier-build file to import
    if (isRelay(ref) && !kept.imported[key]) kept.imported[key] = true;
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
  /** Writing for a relay tab the client does not list would keep layouts under a tab id that is gone with the tab. */
  const needKnown = (world) => {
    if (unknownRelay(world)) throw new Error("This relay world is not in the client's list of worlds (it may have been closed): open it again and try once more.");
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

  // A world the player saved has the Layout setting in its record. A world a relay holds has no record: its
  // layout is kept here, under its canonical key ("host:port @relay"), which a reconnect does not change.
  const hasRecord = (world) => {
    const r = worldRef(world);
    return !r || !String(r.group || "").startsWith("@");
  };
  const field = (world) => {
    if (!hasRecord(world)) return kept.assigned[keyOf(world)] || "";
    try { return cairn.worlds.getField(world, "layout") || ""; } catch (e) { return ""; }
  };
  const setLayoutField = (world, name) => {
    if (!hasRecord(world)) {
      if (name) kept.assigned[keyOf(world)] = name;
      else delete kept.assigned[keyOf(world)];
      return void keep();
    }
    try { cairn.worlds.setField(world, "layout", name || null); } catch (e) { cairn.log("warn", "the layout of " + world + " was not set: " + e); }
  };
  const anywayOf = (world) => {
    if (!hasRecord(world)) return false;
    try { return cairn.worlds.getField(world, "anyway") === true; } catch (e) { return false; }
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

  // ---- widgets, through the general widget API (wpmu.widgets). cairn has no wrapper for it yet, so it is read from
  // the wpmu global; without ui:widgets, or in a client without it, a layout simply has no widget set.
  const widgetsApi = () => {
    if (!got["ui:widgets"]) return null;
    try {
      const w = cairn.widgets && cairn.widgets.list ? cairn.widgets : globalThis.wpmu && globalThis.wpmu.widgets;
      return w && typeof w.list === "function" && typeof w.set === "function" ? w : null;
    } catch (e) {
      return null;
    }
  };
  const widgetList = (world) => {
    const api = widgetsApi();
    if (!api) return null;
    try {
      const l = api.list({ world });
      return Array.isArray(l) ? l : null;
    } catch (e) {
      cairn.log("warn", "widgets of " + world + " cannot be listed: " + e);
      return null;
    }
  };

  /** What is on screen as a saved layout: the arrangement, and the extras kept (the widget set) brought up to date or as asked. */
  function snapshot(world, prev, want = {}) {
    const out = { ...(prev || {}), gui: cairn.arrangement.get({ world }) };
    const ex = { ...((prev && prev.extras) || {}) };
    if (want.widgets === true) {
      const l = widgetList(world);
      if (!l) throw new Error("The widgets cannot be read here (ui:widgets was not allowed, or this client has no widget API).");
      ex.widgets = { on: widgetSetOf(l) };
    } else if (want.widgets === false) {
      delete ex.widgets;
    } else if (ex.widgets) {
      const l = widgetList(world);
      if (l) ex.widgets = { on: widgetSetOf(l) };
    }
    if (Object.keys(ex).length) out.extras = ex;
    else delete out.extras;
    return out;
  }

  // What putting a layout on a world left undone: widgets the layout wants on (asked about, never switched
  // on by itself), and the notes about windows of packages that are not installed or not on.
  const offers = {};
  const notes = {};
  function report(world, name, fronts) {
    delete offers[world];
    notes[world] = [];
    const list = widgetList(world);
    if (!list) return;
    const gui = fronts && fronts.gui;
    if (gui) for (const u of unavailableWindows(gui, list)) notes[world].push(u.label + " is " + u.why + ": its place in the layout is kept for when it is on.");
    const set = fronts && fronts.extras && fronts.extras.widgets;
    if (set) {
      const plan = widgetPlan(set.on, list);
      for (const m of plan.missing) notes[world].push(m.name + " is not installed: not turned on.");
      if (plan.turnOn.length) offers[world] = { layout: name, turnOn: plan.turnOn, missing: plan.missing };
    }
    for (const n of notes[world]) cairn.log("info", world + ": " + n);
  }

  /** Switches on the widgets the player agreed to (only ones the world's layout is offering). */
  function turnOn(world, ids) {
    const offer = offers[world];
    const api = widgetsApi();
    if (!offer || !api) throw new Error("There are no widgets to turn on.");
    const done = [];
    for (const id of ids) {
      if (!offer.turnOn.some((x) => x.id === id)) continue;
      api.set(world, id, true);
      done.push(id);
    }
    offer.turnOn = offer.turnOn.filter((x) => !done.includes(x.id));
    if (!offer.turnOn.length) delete offers[world];
    return done.length;
  }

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
      const live = !!world && !!ws.applied && !presetOf(ws.applied);
      cairn.menu.section.set(sectionSpec({
        world, names, usage: ws.usage, applied: ws.applied, apply: runApply, open,
        custom: live && isCustom(world, ws.applied), update: live ? () => runUpdate(world, ws.applied) : null,
        offer: world && offers[world] ? offers[world].turnOn.length : 0, doOffer: () => open("manage", world),
      }));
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

  const selfSet = {}; // when this extension last set a world's arrangement (its own change is not a drag)
  // Loading a layout while on a world makes it that world's layout (assign), as its Layout setting is.
  function put(world, name, want, { assign, fronts = null }) {
    selfSet[world] = Date.now();
    cairn.arrangement.set(want, { world });
    count(world, name, true);
    report(world, name, fronts || { gui: want });
    if (assign) setLayoutField(world, name);
    refresh();
  }

  function apply(world, name, opts = { assign: true }) {
    const preset = presetOf(name) || (PRESETS.includes(name) ? name : null);
    let want, fronts = null;
    if (preset) {
      name = presetLayout(preset);
      want = presetProfile(preset, preset === "Default" ? {} : cairn.arrangement.get({ world }));
    } else {
      const hit = find(world, name);
      want = hit && hit.fronts.gui;
      fronts = hit && hit.fronts;
      if (!want) throw new Error('no saved layout "' + name + '"');
    }
    put(world, name, want, { ...opts, fronts });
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

  function save(world, name, scope = "world", want = {}) {
    const bad = nameProblem(name);
    if (bad) throw new Error(bad);
    needKnown(world);
    const own = privateOf(world);
    if (scope === "general") {
      if (own[name]) throw new Error('This world already has a layout called "' + name + '".');
      if (!kept.general[name] && generalList().length >= MAX_LAYOUTS) throw new Error("There can be up to " + MAX_LAYOUTS + " general layouts.");
      detachGeneral(name, world);
      kept.general[name] = snapshot(world, kept.general[name], want);
    } else {
      if (kept.general[name]) throw new Error('A general layout is already called "' + name + '".');
      if (!own[name] && Object.keys(own).length >= MAX_LAYOUTS) throw new Error("A world keeps up to " + MAX_LAYOUTS + " layouts.");
      own[name] = snapshot(world, own[name], want);
    }
    if (!find(world, name)) throw new Error('"' + name + '" was not kept: it cannot be found again for ' + world + ".");
    keep();
    count(world, name, false);
    setLayoutField(world, name); // what is on screen is saved as this world's layout
    refresh();
  }

  /** Makes the saved layout `name` what is on screen now (a panel dragged, a tab moved): the Update flow. */
  function update(world, name, want = {}) {
    if (presetOf(name)) throw new Error("A preset is not changed. Save the layout under a name of your own.");
    const hit = find(world, name);
    if (!hit) throw new Error('no saved layout "' + name + '"');
    if (hit.scope === "general") {
      detachGeneral(name, world); // the worlds that use it keep their own copy of the old one
      kept.general[name] = snapshot(world, kept.general[name], want);
    } else {
      const own = privateOf(world);
      own[name] = snapshot(world, own[name], want);
    }
    for (const g of Object.values(kept.games)) if (g.name === name && (g.owner ? g.owner === keyOf(world) : hit.scope === "general")) g.copy = JSON.parse(JSON.stringify(find(world, name).fronts));
    keep();
    count(world, name, false);
    refresh();
  }
  function runUpdate(world, name) {
    try { update(world, name); } catch (e) { cairn.log("error", "update " + name + ": " + e); }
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
    needKnown(world);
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

  /** Tells which kind of game this game is, when the client does not know (every world of the game follows). */
  function setKind(world, kind) {
    const id = gameOf(world);
    if (!id) throw new Error("This world has no address to tell its game by.");
    if (kind && !GAME_KINDS.some((k) => k[0] === kind)) throw new Error('"' + kind + '" is not a game type. The types: ' + GAME_KINDS.map((k) => k[0]).join(", ") + ".");
    if (kind) kept.kinds[id] = kind;
    else delete kept.kinds[id];
    keep();
  }

  /** A game type's rule: a layout and the widgets to offer; null puts back the built-in suggestion. */
  function setTypeRule(key, layout, widgets) {
    if (!GAME_FAMILIES.includes(key) && !GAME_KINDS.some((k) => k[0] === key)) throw new Error('"' + key + '" is not a game type or family.');
    if (layout === null || layout === undefined && widgets === undefined) delete kept.types[key];
    else {
      const names = new Set([...generalList(), ...PRESETS.map(presetLayout)]);
      if (typeof layout === "string" && layout && !names.has(layout)) throw new Error('A game type can use a general layout or a preset; "' + layout + '" is neither.');
      kept.types[key] = { layout: typeof layout === "string" ? layout : "", widgets: (Array.isArray(widgets) ? widgets : []).filter((x) => typeof x === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(x)).slice(0, 16) };
    }
    keep();
  }

  /** The world's own layout follows what the player moves: after a quiet moment it is updated (its own layouts only). */
  function setFollow(world, on) {
    state.follow = state.follow || {};
    if (on) state.follow[keyOf(world)] = true;
    else delete state.follow[keyOf(world)];
    persist();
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

  /** What the world selector shows for a world: a saved world's name; a relay world's game and relay, not its tab id. */
  const labelOf = (r) => {
    if (!isRelay(r)) return r.name;
    const at = String(r.id || "").lastIndexOf(" @");
    const game = r.game || (at > 0 ? String(r.id).slice(0, at) : "");
    const relay = String(r.group || "").slice(1) || (at > 0 ? String(r.id).slice(at + 2) : "");
    return (game || r.name) + (relay ? " @" + relay : "");
  };
  /** The worlds the selector lists: every saved world, the relay worlds that are open, and the one being shown. */
  const selectable = (world) => cairn.worlds.list().filter((r) => !isRelay(r) || r.connected !== false || r.name === world);

  function view(world) {
    const listed = selectable(world);
    const worlds = listed.map((w) => w.name);
    const worldLabels = {};
    for (const r of listed) worldLabels[r.name] = labelOf(r);
    const ws = world ? of(world) : { applied: "", usage: {} };
    let now = null;
    if (world) {
      try { now = miniature(cairn.arrangement.get({ world })); } catch (e) { now = miniature(null); }
    }
    const game = world ? gameOf(world) : "";
    const gl = world ? gameLayout(world) : null;
    const api = !!widgetsApi();
    const offer = world && offers[world] ? offers[world] : null;
    const kind = world ? kindOf(world) : "";
    const rule = kind ? typeRule(kind, kept.types) : null;
    return {
      type: "state", mode, world, worlds, worldLabels,
      canWidgets: api,
      notes: world ? notes[world] || [] : [],
      offer: offer ? { layout: displayName(offer.layout), turnOn: offer.turnOn, missing: offer.missing } : null,
      following: !!world && !!state.follow && !!state.follow[keyOf(world)],
      kind, kindFamily: kindFamily(kind), kindIsTold: !!world && !!kept.kinds[gameOf(world)],
      kinds: GAME_KINDS.map((k) => k[0]),
      rule: rule ? { key: rule.key, layout: rule.layout, widgets: rule.widgets, builtin: rule.builtin } : null,
      rules: GAME_FAMILIES.concat(GAME_KINDS.map((k) => k[0]).filter((k) => kept.types[k])).map((key) => {
        const r = typeRule(key, kept.types);
        return { key, layout: r ? r.layout : "", widgets: r ? r.widgets : [], builtin: !kept.types[key] };
      }),
      layoutNames: world ? list(world).filter((n) => !presetOf(n)) : [],
      view: state.view === "list" ? "list" : "grid",
      applied: ws.applied,
      custom: !!world && isCustom(world, ws.applied),
      game, gameLayout: gl ? gl.name : "",
      current: now,
      presets: PRESETS.map((p) => ({ name: presetLayout(p), label: p, desc: PRESET_LOOKS[p][0], mini: PRESET_LOOKS[p][1] })),
      layouts: world ? list(world).filter((n) => !presetOf(n)).map((n) => {
        const hit = find(world, n);
        const mini = miniature(hit.fronts.gui);
        const set = hit.fronts.extras && hit.fronts.extras.widgets;
        return { name: n, label: n, scope: hit.scope, count: (ws.usage[n] || {}).count || 0, desc: describe(mini) + (hit.scope === "general" ? " \u00b7 General" : "") + (set ? " \u00b7 " + set.on.length + " widgets" : ""), mini, widgets: set ? set.on.length : -1 };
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
    const before = lastKeep;
    try {
      switch (m.op) {
        case "ready": break;
        case "view": state.view = m.view === "list" ? "list" : "grid"; persist(); break;
        case "duplicate": extra.done = 'Made "' + duplicate(world, m.name) + '".'; break;
        case "save": save(world, m.name, m.scope === "general" ? "general" : "world", { widgets: m.widgets === true ? true : undefined }); extra.done = 'Saved "' + m.name + '".'; break;
        case "update": update(world, m.name, { widgets: m.widgets === true ? true : m.widgets === false ? false : undefined }); extra.done = 'Updated "' + m.name + '" to what is on screen.'; break;
        case "widgets-on": extra.done = turnOn(world, Array.isArray(m.ids) ? m.ids.filter((x) => typeof x === "string") : []) + " widgets turned on."; break;
        case "follow": setFollow(world, m.on === true); extra.done = m.on === true ? "This world's layout now follows what you move." : "The layout stays as saved until you update it."; break;
        case "kind": setKind(world, String(m.kind || "")); extra.done = m.kind ? "This game is " + m.kind + "." : "This game's type is left to detection."; break;
        case "type-rule": setTypeRule(String(m.key || ""), m.layout, m.widgets); extra.done = "Saved the rule for " + m.key + "."; break;
        case "type-reset": setTypeRule(String(m.key || ""), null); extra.done = "Back to the built-in suggestion for " + m.key + "."; break;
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
      cairn.log("warn", "layouts " + (m.op || "?") + " for " + world + ": " + extra.error);
    }
    try {
      push(world, frame, extra);
    } catch (e) {
      // the change may be made but the window could not be told: say so there, and in the log
      const why = String((e && e.message) || e);
      cairn.log("error", "layouts window could not be updated for " + world + " after " + (m.op || "?") + ": " + why);
      try {
        cairn.screens.post("layouts", {
          type: "state", mode, world, worlds: [world], worldLabels: {}, canWidgets: false, notes: [], offer: null, following: false, kind: "", kindFamily: "", kindIsTold: false,
          kinds: [], rule: null, rules: [], layoutNames: [], view: state.view === "list" ? "list" : "grid", applied: "", custom: false, game: "", gameLayout: "",
          current: miniature(null), presets: [], layouts: [], error: "The layouts window could not be updated: " + why,
        }, frame);
      } catch (e2) {
        cairn.log("error", "layouts window cannot be told: " + e2);
      }
      return;
    }
    // a change the store refused is on screen but would be lost at the next start: say so
    if (lastKeep !== before) {
      const k = lastKeep;
      if (k) k.then((err) => { if (err) { try { push(world, frame, { error: "Not stored (it will be lost when the client restarts): " + String((err && err.message) || err) }); } catch (e) { /* the window is gone */ } } });
    }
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
      if (verb === "update") return void update(w, name || of(w).applied);
      if (verb === "type") return void setKind(w, name === "none" ? "" : name);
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
  /** What a game type's rule offers on a world: its widgets that are installed and off (never switched on by itself). */
  function typeOffer(world, rule) {
    if (!rule || !rule.widgets.length) return;
    const list = widgetList(world);
    if (!list) return;
    const plan = widgetPlan(rule.widgets.map((id) => ({ id })), list);
    if (!plan.turnOn.length) return;
    const have = offers[world] || { layout: "this game type", turnOn: [], missing: [] };
    for (const x of plan.turnOn) if (!have.turnOn.some((y) => y.id === x.id)) have.turnOn.push(x);
    offers[world] = have;
    refresh();
  }
  function onConnected(world) {
    focus(world);
    refresh();
    // the player's layout for this world, then the one for this game, then the game type's rule, then the
    // client's normal placement. The type is read when the wait is over: detection may have named it by then.
    const kindNow = kindOf(world);
    const rulesExist = Object.keys(kept.types).length > 0 || !!kindNow;
    if (!field(world) && !gameLayout(world) && !(rulesExist && typeRule(kindNow, kept.types))) return;
    const anyway = anywayOf(world);
    const go = () => {
      let gp = null;
      try { gp = cairn.worlds.gplus(world); } catch (e) { /* no GMCP+ in this client */ }
      const own = field(world);
      const game = own ? null : gameLayout(world);
      const rule = own || game ? null : typeRule(kindOf(world), kept.types);
      const typed = rule && rule.layout ? rule.layout : "";
      const name = own || (game && game.name) || typed;
      if (yields(gp, anyway) && name) { cairn.log("info", world + " shows its own screens; layout " + displayName(name) + " not applied"); return; }
      try {
        if (own) apply(world, own, { assign: false });
        else if (game) {
          // the game's layout is not assigned to the world: the world keeps following the game
          const want = game.preset ? presetProfile(game.preset, game.preset === "Default" ? {} : cairn.arrangement.get({ world })) : game.fronts.gui;
          if (!want) throw new Error("it has no arrangement");
          put(world, game.preset ? presetLayout(game.preset) : game.name, want, { assign: false, fronts: game.fronts || null });
        } else if (typed) apply(world, typed, { assign: false });
        if (rule) typeOffer(world, rule);
      } catch (e) {
        cairn.log("error", "layout " + displayName(name) + ": " + e);
      }
    };
    if (connects[world]) cairn.timer.cancel(connects[world]);
    if (anyway) return go();
    connects[world] = cairn.timer.after(GPLUS_WAIT_MS, () => { delete connects[world]; go(); });
  }

  // A panel or tab moved: the menu shows whether the layout in use is now Custom (and offers to update it), the
  // window is told, and a world that follows its layout has it updated after a quiet moment.
  const moved = {};
  function onArrangementChanged(world) {
    if (!world) return;
    if (moved[world]) cairn.timer.cancel(moved[world]);
    moved[world] = cairn.timer.after(FOLLOW_MS, () => {
      delete moved[world];
      const own = of(world).applied;
      if (own && !presetOf(own) && state.follow && state.follow[keyOf(world)] && !(selfSet[world] && Date.now() - selfSet[world] < FOLLOW_MS * 2)) {
        const hit = find(world, own);
        if (hit && hit.scope === "world" && isCustom(world, own)) runUpdate(world, own);
      }
      if (world === state.world) refresh();
      if (screen) { try { push(world, world); } catch (e) { /* the window is not open */ } }
    });
  }
  cairn.events.on("arrangement.changed", (e) => onArrangementChanged(e && (e.world || e.name)));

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
