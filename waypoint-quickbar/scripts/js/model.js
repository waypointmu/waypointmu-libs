// SPDX-License-Identifier: GPL-3.0-or-later
// What the Quick Actions Bar shows, worked out from data. No host calls: tested with node.
// The bar is an ordered list of SECTIONS (commands, compass, exits, and any a package contributes through
// waypoint-contrib); this file turns them and the player's settings into the item list the shell draws.

export const POINT = "c/waypointmu/waypoint-quickbar/section";
export const BAR_ID = "quickbar";
export const MAX_ITEMS = 64;
export const MAX_EXITS = 24;
export const MAX_COMMANDS = 12;
export const MAX_LABEL = 24; // the shell's limit for a button label; the full text stays in the hint

const clipHint = (s) => { const t = String(s == null ? "" : s); return t.length <= 120 ? t : t.slice(0, 119) + "\u2026"; };

/** A label of at most 24 characters (an ellipsis marks a cut). */
export const clipLabel = (s) => { const t = String(s == null ? "" : s).replace(/\s+/g, " ").trim() || "?"; return t.length <= MAX_LABEL ? t : t.slice(0, MAX_LABEL - 1) + "\u2026"; };

// ---- the common commands, per game family -----------------------------------------------------------------------

/** MUSH family (PennMUSH, CobraMUSH, TinyMUX ...): WHO is upper case there, inventory has the alias i. Other games: lower case. */
export const FAMILY_COMMANDS = {
  mush: [
    { id: "look", label: "Look", icon: "look", command: "look", hint: "look" },
    { id: "inventory", label: "Inventory", icon: "inventory", command: "inventory", hint: "inventory (i)" },
    { id: "who", label: "Who", icon: "who", command: "WHO", hint: "WHO" },
  ],
  mud: [
    { id: "look", label: "Look", icon: "look", command: "look", hint: "look" },
    { id: "inventory", label: "Inventory", icon: "inventory", command: "inventory", hint: "inventory" },
    { id: "who", label: "Who", icon: "who", command: "who", hint: "who" },
  ],
};

/** "mush" for a MUSH-family game, "mud" for anything else (also when the game type is not known yet). */
export const familyOf = (gameType) => (gameType && gameType.family === "mush" ? "mush" : "mud");

export const DEFAULTS = {
  commands: { show: true, items: null, hidden: [] },   // items null: the family's list; hidden: ids moved to the ... menu
  compass: { show: true },
  exits: { show: true, layout: "scroll" },             // scroll | wrap
  style: "",                                           // "" the theme's, blocks, pills
  height: { mode: "normal", px: 30 },                  // compact | normal | comfortable | touch | custom (px 22 to 60)
  prefix: "",                                          // typed before a named exit's command ("go ")
};

const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const line = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");

/** A command the player added or changed: label (1-24), command (1-200), icon (<=8, optional). null when it is not one. */
export function cleanCommand(c, used = new Set()) {
  if (!c || typeof c !== "object") return null;
  const label = line(c.label, 24), command = line(c.command, 200);
  if (!label || !command) return null;
  const icon = line(c.icon, 8);
  const id = safeId(c.id || label, used);
  return { id, label, command, hint: line(c.hint, 120) || command, ...(icon ? { icon } : {}) };
}

/** The saved settings with anything missing or wrong put back to the default. */
export function settingsFrom(saved) {
  const o = saved && typeof saved === "object" ? saved : {};
  const used = new Set();
  const items = Array.isArray(o.commands && o.commands.items)
    ? o.commands.items.map((c) => cleanCommand(c, used)).filter(Boolean).slice(0, MAX_COMMANDS)
    : null;
  const flag = (v, d) => (typeof v === "boolean" ? v : d);
  return {
    commands: {
      show: flag(o.commands && o.commands.show, true),
      items,
      hidden: Array.isArray(o.commands && o.commands.hidden) ? o.commands.hidden.filter((x) => typeof x === "string").slice(0, 32) : [],
    },
    compass: { show: flag(o.compass && o.compass.show, true) },
    exits: { show: flag(o.exits && o.exits.show, true), layout: oneOf(o.exits && o.exits.layout, ["scroll", "wrap"], "scroll") },
    style: oneOf(o.style, ["", "blocks", "pills"], ""),
    height: {
      mode: oneOf(o.height && o.height.mode, ["compact", "normal", "comfortable", "touch", "custom"], "normal"),
      px: Number.isInteger(o.height && o.height.px) ? Math.max(22, Math.min(60, o.height.px)) : 30,
    },
    prefix: typeof o.prefix === "string" ? o.prefix.replace(/[\r\n]/g, "") : "",
  };
}

export const COMMAND_SLOTS = 10;
/** The keys of the manifest's settings (the standard package settings; tests/model.test.mjs holds the manifest to this list). */
export const SETTING_KEYS = ["style", "exitsLayout", "rowHeight", "customHeight", "showCommands", "showCompass", "showExits", "exitPrefix", "hiddenCommands",
  ...Array.from({ length: COMMAND_SLOTS }, (_, i) => "command" + (i + 1))];

/** "Look | look | look" or "Score = score": label, command and optional icon (a name from the icon set, or a letter or emoji). */
export function parseCommandLine(line) {
  const t = String(line == null ? "" : line).trim();
  if (!t) return null;
  const parts = t.includes("|") ? t.split("|") : t.split("=");
  const [label, ...rest] = parts;
  return t.includes("|") ? { label, command: rest[0], icon: rest[1] } : { label, command: rest.join("=") };
}

/** The player's package settings ({key: value}, as wpmu.pkg.settings gives them) as the settings the bar works with. */
export function settingsFromFlat(f) {
  const o = f && typeof f === "object" ? f : {};
  const used = new Set();
  const list = [];
  for (let i = 1; i <= COMMAND_SLOTS; i++) {
    const c = cleanCommand(parseCommandLine(o["command" + i]), used);
    if (c) list.push(c);
  }
  return settingsFrom({
    commands: { show: o.showCommands, items: list.length ? list : null, hidden: String(o.hiddenCommands || "").split(/[,;\n]+/).map((x) => x.trim().toLowerCase()).filter(Boolean) },
    compass: { show: o.showCompass },
    exits: { show: o.showExits, layout: o.exitsLayout },
    style: o.style === "blocks" || o.style === "pills" ? o.style : "",
    height: { mode: o.rowHeight, px: typeof o.customHeight === "number" ? Math.round(o.customHeight) : 30 },
    prefix: o.exitPrefix,
  });
}

/** The commands of the bar now: the player's list, or the family's. */
export const commandList = (settings, family) => settings.commands.items || FAMILY_COMMANDS[family] || FAMILY_COMMANDS.mud;

/** Moves the command with `id` by `delta` places (-1 up, +1 down); the list stays as it was when it cannot move. */
export function moveCommand(list, id, delta) {
  const i = list.findIndex((c) => c.id === id), j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = list.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// ---- ids --------------------------------------------------------------------------------------------------------

/** An id the shell accepts ([A-Za-z0-9._-]{1,64}) that is not in `used`: "Admin's Nexus" becomes "Admin-s-Nexus". */
export function safeId(key, used = new Set(), max = 40) {
  const base = String(key).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max) || "x";
  let id = base, n = 2;
  while (used.has(id)) id = base + "-" + n++;
  used.add(id);
  return id;
}

// ---- compass ----------------------------------------------------------------------------------------------------

export const COMPASS = [
  { dir: "n", arrow: "arrow-n", word: "north", label: "N" },
  { dir: "ne", arrow: "arrow-ne", word: "northeast", label: "NE" },
  { dir: "e", arrow: "arrow-e", word: "east", label: "E" },
  { dir: "se", arrow: "arrow-se", word: "southeast", label: "SE" },
  { dir: "s", arrow: "arrow-s", word: "south", label: "S" },
  { dir: "sw", arrow: "arrow-sw", word: "southwest", label: "SW" },
  { dir: "w", arrow: "arrow-w", word: "west", label: "W" },
  { dir: "nw", arrow: "arrow-nw", word: "northwest", label: "NW" },
  { dir: "u", arrow: "arrow-up", word: "up", label: "Up" },
  { dir: "d", arrow: "arrow-down", word: "down", label: "Down" },
  { dir: "in", arrow: "arrow-in", word: "in", label: "In" },
  { dir: "out", arrow: "arrow-out", word: "out", label: "Out" },
];
const BY_DIR = new Map(COMPASS.map((c, i) => [c.dir, { ...c, rank: i }]));

/** Is `dir` one of the twelve standard directions? */
export const isDir = (dir) => BY_DIR.has(dir);

/**
 * Splits exit items (as a provider gives them: { id, label, command, hint?, disabled?, dir? }) into the compass arrows (the
 * standard directions that exist, in the order N NE E SE S SW W NW Up Down In Out) and the named exits (as given, by name).
 * An arrow shows the arrow glyph with the short word; the tooltip says which way and what is sent.
 */
export function splitExits(list) {
  const compass = [], named = [];
  for (const x of list || []) {
    if (!x || !x.id) continue;
    const d = x.dir && BY_DIR.get(x.dir);
    if (d) {
      compass.push({
        id: d.dir, label: d.label, icon: d.arrow, command: x.command || d.dir,
        hint: d.word + (x.hint ? " (" + x.hint + ")" : "") + " \u2192 " + (x.command || d.dir),
        disabled: !!x.disabled, rank: d.rank,
      });
    } else {
      named.push(x);
    }
  }
  compass.sort((a, b) => a.rank - b.rank);
  named.sort((a, b) => a.label.localeCompare(b.label));
  return { compass: compass.map(({ rank, ...rest }) => rest), named };
}

/**
 * The fallback exits when no package contributes them: the layout-core room's `exits` map (keys are the game's names;
 * directions are short forms). Same item shape as a provider's.
 */
export function exitsFromRoom(room, prefix = "") {
  if (!room || !room.exits) return [];
  const out = [], used = new Set();
  for (const [key, e] of Object.entries(room.exits)) {
    if (!key || !e) continue;
    const dir = BY_DIR.has(key);
    const parts = String(key).split(";").map((p) => p.trim()).filter(Boolean);
    const label = dir ? BY_DIR.get(key).word : parts[0] || key;
    const command = dir ? key : prefix + (parts.length > 1 ? parts.slice(1).reduce((a, b) => (b.length < a.length ? b : a)) : label);
    out.push({
      id: dir ? key : safeId(key, used), label: label.length > 24 ? label.slice(0, 23) + "\u2026" : label, command,
      hint: e.locked ? "locked" : e.closed ? "closed" : e.door ? "door" : "", disabled: !!e.locked, ...(dir ? { dir: key } : {}),
    });
  }
  return out;
}

// ---- sections ---------------------------------------------------------------------------------------------------

/** The built-in sections' order values; a contributed section takes its own (sections sort by order, then by name). */
export const ORDER = { commands: 0, compass: 10, exits: 20 };

/**
 * The sections of the bar now, sorted. `contributed` is what waypoint-contrib's watch lists; `fallbackExits` the exits
 * read from Room.Info when no contribution carries any.
 */
export function sectionsOf({ settings, family, contributed = [], fallbackExits = [] }) {
  const out = [];
  if (settings.commands.show) {
    const hidden = new Set(settings.commands.hidden.map((x) => String(x).toLowerCase()));
    out.push({ id: "commands", title: "Commands", order: ORDER.commands, group: "commands", hue: "accent", own: true,
      items: commandList(settings, family).map((c) => ({ ...c, menu: hidden.has(c.id.toLowerCase()) || hidden.has(c.label.toLowerCase()) })) });
  }
  let exitItems = [];
  const rest = [];
  for (const s of contributed) {
    // a contributed section whose items are directions or that is called "exits" feeds the compass and the exits
    if (s.id === "exits" || s.items.some((i) => i.dir)) exitItems = exitItems.concat(s.items);
    else rest.push(s);
  }
  if (!exitItems.length) exitItems = fallbackExits;
  const { compass, named } = splitExits(exitItems);
  if (settings.compass.show && compass.length) out.push({ id: "compass", title: "Directions", order: ORDER.compass, group: "compass", hue: "tertiary", own: true, items: compass });
  if (settings.exits.show && named.length) out.push({ id: "exits", title: "Exits", order: ORDER.exits, group: "exits", hue: "accent", own: true, fold: settings.exits.layout === "wrap", items: named.slice(0, MAX_EXITS) });
  for (const s of rest) out.push({ id: s.provider.replace(/[^A-Za-z0-9._-]+/g, "-") + "." + s.id, title: s.title, order: s.order, group: "x-" + safeId(s.provider + "." + s.id, new Set(), 30), hue: "", own: false, provider: s.provider, source: s, items: s.items });
  return out.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}

/**
 * The bar spec for the shell: sections as groups with a divider between each, then a spacer, then the items that live in the
 * ... menu (hidden commands and the settings entry). `act` maps an item id of the spec back to what a click does:
 * { command } to send, { contributed: {section, item} } for a provider's own action, { settings: true }.
 */
export function buildBar({ sections, settings }) {
  const items = [], act = new Map(), used = new Set();
  const add = (it, what) => {
    if (items.length >= MAX_ITEMS - 2) return null;
    const id = safeId(it.id, used, 60);
    items.push({ ...it, id });
    if (what) act.set(id, what);
    return id;
  };
  let first = true;
  for (const s of sections) {
    const shown = s.items.filter((i) => !i.menu && i.kind !== "divider");
    const menu = s.items.filter((i) => i.menu);
    if (shown.length) {
      if (!first) add({ id: "div." + s.id, kind: "divider" });
      first = false;
      for (const i of shown) {
        const it = {
          id: s.id + "." + i.id, label: clipLabel(i.label), group: s.group,
          ...(i.icon ? { icon: i.icon } : {}), hint: clipHint(i.hint || (i.label.length > MAX_LABEL ? i.label : i.command) || i.label),
          role: i.role || "secondary", ...(i.hue || s.hue ? { hue: i.hue || s.hue } : {}),
          ...(i.active ? { active: true } : {}), ...(i.disabled ? { disabled: true } : {}),
          ...(s.fold ? { fold: true } : {}),
        };
        if (i.disabled) it.hue = "warn";
        add(it, i.command ? { command: i.command } : s.source ? { contributed: { section: s.source, item: i.id } } : null);
      }
    }
    for (const i of menu) add({ id: s.id + "." + i.id, label: clipLabel(i.label), ...(i.icon ? { icon: i.icon } : {}), hint: clipHint(i.hint || i.command || i.label), group: "menu", menu: true }, i.command ? { command: i.command } : null);
  }
  add({ id: "gap", kind: "spacer" });
  add({ id: "settings", label: "Settings", icon: "settings", hint: "Quick Actions Bar settings", group: "menu", menu: true }, { settings: true });
  const spec = {
    title: "Quick actions", order: 0, items, fill: true, wrap: settings.exits.layout === "wrap",
    ...(settings.style ? { variant: settings.style } : {}),
    ...(settings.height.mode === "custom" ? { height: settings.height.px } : { density: settings.height.mode }),
  };
  return { spec, act };
}

