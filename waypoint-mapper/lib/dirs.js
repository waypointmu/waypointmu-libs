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
