// SPDX-License-Identifier: GPL-3.0-or-later
// Directions: short names, long names, grid offsets (x east, y north, z up) and opposites.

export const OFFSETS = {
  n: [0, 1, 0], ne: [1, 1, 0], e: [1, 0, 0], se: [1, -1, 0],
  s: [0, -1, 0], sw: [-1, -1, 0], w: [-1, 0, 0], nw: [-1, 1, 0],
  u: [0, 0, 1], d: [0, 0, -1],
};

export const LONG = {
  n: "north", ne: "northeast", e: "east", se: "southeast", s: "south", sw: "southwest",
  w: "west", nw: "northwest", u: "up", d: "down", in: "in", out: "out",
};

export const OPPOSITE = {
  n: "s", s: "n", e: "w", w: "e", ne: "sw", sw: "ne", nw: "se", se: "nw", u: "d", d: "u", in: "out", out: "in",
};

const SHORT = {};
for (const [k, v] of Object.entries(LONG)) { SHORT[k] = k; SHORT[v] = k; }

/** The short name of a direction, or null when the text is not one. */
export function direction(text) {
  const t = String(text ?? "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SHORT, t) ? SHORT[t] : null;
}

/** An exit key: the short direction, or the game's own command for a special exit. */
export function exitKey(text) {
  return direction(text) ?? String(text);
}

// A ship's own directions, for placement and drawing. The exit keeps its own name (walking sends it); only the
// cell it leads to comes from here. Fore is north and starboard is east.
const SHIP = {
  fore: "n", forward: "n", f: "n", aft: "s", a: "s", port: "w", p: "w", starboard: "e", sb: "e",
  foreport: "nw", fp: "nw", forestarboard: "ne", fsb: "ne", aftport: "sw", ap: "sw", aftstarboard: "se", asb: "se",
  forwardport: "nw", forwardstarboard: "ne",
};

/** The compass or vertical direction a name stands for (ship directions included), or null. */
export function compass(text) {
  const d = direction(text);
  if (d !== null) return OFFSETS[d] ? d : null;
  const t = String(text ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  return Object.prototype.hasOwnProperty.call(SHIP, t) ? SHIP[t] : null;
}

/**
 * Which way an exit leads, or null when nobody has said. The game's own `dir` wins. An exit stored as special
 * (the player recorded it, or it was saved before ship directions were known) keeps having no direction.
 */
export function headingOf(key, exit) {
  if (exit?.dir) { const d = compass(exit.dir); if (d) return d; }
  if (exit?.special) return null;
  return compass(key);
}

/** How many cells an exit spans: 1 unless the game said otherwise. */
export const MAX_LENGTH = 12;
export function lengthOf(exit) {
  const n = Math.round(Number(exit?.length));
  return n >= 1 ? Math.min(n, MAX_LENGTH) : 1;
}
