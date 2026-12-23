// SPDX-License-Identifier: GPL-3.0-or-later
// What Waypoint Room shows, worked out from the layout-core model. No host calls: tested with node.

// The legacy plain exits row is opt-in: the Quick Actions Bar replaces it. SETTINGS_V marks settings saved since that
// change; a saved `bar` without it is the old default (or a switch from before) and is not honoured, so a world
// that never chose the row stops drawing it.
export const SETTINGS_V = 2;
export const DEFAULTS = { bar: false, prefix: "", itemCmd: "look" };

/** The saved settings with anything missing or wrong put back to the default. */
export function settingsFrom(saved) {
  const o = saved && typeof saved === "object" ? saved : {};
  return {
    bar: o.v === SETTINGS_V && typeof o.bar === "boolean" ? o.bar : DEFAULTS.bar,
    prefix: typeof o.prefix === "string" ? o.prefix.replace(/[\r\n]/g, "") : DEFAULTS.prefix,
    itemCmd: typeof o.itemCmd === "string" && o.itemCmd.trim() ? o.itemCmd.replace(/[\r\n]/g, "").trim() : DEFAULTS.itemCmd,
  };
}

const ORDER = ["n", "ne", "e", "se", "s", "sw", "w", "nw", "u", "d", "in", "out"];
const WORD = { n: "north", ne: "northeast", e: "east", se: "southeast", s: "south", sw: "southwest", w: "west", nw: "northwest", u: "up", d: "down", in: "in", out: "out" };
export const MAX_LABEL = 24;
export const MAX_ITEMS = 32;

const clip = (s, n = MAX_LABEL) => (s.length <= n ? s : s.slice(0, n - 1) + "\u2026");

/** The name before the first ';' as the label and the shortest alias as the command, for "Admin's Nexus;an;nexus". */
export function splitAliases(name) {
  const parts = String(name).split(";").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return { label: parts[0] || String(name).trim(), command: parts[0] || String(name).trim() };
  const short = parts.slice(1).reduce((a, b) => (b.length < a.length ? b : a));
  return { label: parts[0], command: short };
}

/** A button id the shell accepts (letters, digits . _ -, up to 64, distinct): an exit name like "Admin's Nexus" becomes "Admin-s-Nexus". */
function safeId(key, used) {
  const base = String(key).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "exit";
  let id = base, n = 2;
  while (used.has(id)) id = base + "-" + n++;
  used.add(id);
  return id;
}

/**
 * One entry per exit of the room, in the order n ne e se s sw w nw u d in out and then the rest by name:
 * { id, label, command, hint, disabled, dir }. `dir` is true for a standard direction.
 */
export function exits(room, settings = DEFAULTS) {
  if (!room || !room.exits) return [];
  const out = [];
  const used = new Set();
  for (const [key, e] of Object.entries(room.exits)) {
    if (!key || !e) continue;
    const dir = Object.prototype.hasOwnProperty.call(WORD, key);
    const named = dir ? { label: WORD[key], command: key } : splitAliases(key);
    const hint = e.locked ? "locked" : e.closed ? "closed" : e.door ? "door" : "";
    out.push({
      id: dir ? key : safeId(key, used), label: clip(named.label), command: dir ? key : (settings.prefix || "") + named.command,
      hint, disabled: !!e.locked, dir,
    });
  }
  const rank = (x) => (x.dir ? ORDER.indexOf(x.id) : ORDER.length);
  out.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
  return out;
}

/** Items of the same name become one row with a count; the first id stays as the row's id. */
export function group(list) {
  const rows = new Map();
  for (const it of list || []) {
    if (!it || !it.name) continue;
    const r = rows.get(it.name);
    if (r) r.count++; else rows.set(it.name, { id: it.id, name: it.name, count: 1 });
  }
  return [...rows.values()];
}

export const rowText = (r) => (r.count > 1 ? r.name + " (x" + r.count + ")" : r.name);

/** The line an item click sends: "look a badge". */
export function itemCommand(settings, name) {
  return (settings.itemCmd || DEFAULTS.itemCmd) + " " + name;
}

/** Everything the window draws, or null when the game has sent nothing worth a window. */
export function view(model, settings = DEFAULTS, self = "") {
  const room = model.room;
  const here = (model.players || []).filter((p) => p && p.name && p.name !== self);
  const things = group(model.items.room);
  const inv = group(model.items.inv);
  const ex = exits(room, settings);
  const hasRoom = !!(room && (room.name || room.area || ex.length || room.details.length)) || here.length > 0 || things.length > 0;
  const hasInv = inv.length > 0;
  if (!hasRoom && !hasInv) return null;
  return {
    hasRoom, hasInv,
    name: room ? room.name : "", area: room ? room.area : "",
    details: room ? room.details : [],
    exits: ex, players: here.map((p) => p.name), things, inv,
    invCount: (model.items.inv || []).length,
  };
}

/** The document the layout's `{@Room:...}` bindings read. Style roles only, no looks. */
export function bindings(v, tab, settings, note = "", barOwned = false) {
  const pane = !v ? "room" : tab === "settings" ? "settings" : tab === "inv" && v.hasInv ? "inv" : v.hasRoom ? "room" : "inv";
  return {
    tabbed: !!(v && v.hasRoom && v.hasInv),
    hasroom: !!(v && v.hasRoom), hasinv: !!(v && v.hasInv),
    inv: { tab: v && v.invCount ? "Inventory (" + v.invCount + ")" : "Inventory" },
    pane: { room: pane === "room", inv: pane === "inv", settings: pane === "settings" },
    room: {
      name: v ? v.name : "", area: v ? v.area : "",
      desc: v ? v.details.join("\n") : "", hasdesc: !!(v && v.details.length),
      hasexits: !!(v && v.exits.length),
      players: v && v.players.length ? "Here: " + v.players.join(", ") : "", hasplayers: !!(v && v.players.length),
      hasthings: !!(v && v.things.length),
    },
    inve: { empty: !(v && v.inv.length) },
    set: { bar: "Old plain exits row: " + (settings.bar ? "on" : "off"), own: !barOwned, moved: barOwned, note, prefix: settings.prefix, itemcmd: settings.itemCmd },
    tab: pane,
  };
}
