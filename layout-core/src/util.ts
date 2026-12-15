// SPDX-License-Identifier: GPL-3.0-or-later
// Small tolerant readers for wire values.

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** A copy of an object with its keys lowercased (GMCP games disagree about case). */
export function lower(v: unknown): Obj {
  const out: Obj = {};
  if (isObj(v)) for (const k of Object.keys(v)) {
    if (k.toLowerCase() === "__proto__") continue;
    out[k.toLowerCase()] = v[k];
  }
  return out;
}

/** A finite number from a number or a numeric string ("4500", "93%"), else null. */
export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/%$/, "").trim();
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  return Number(s);
}

/** A string from a string or number; null for anything else and for "". */
export function str(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return typeof v === "string" && v !== "" ? v : null;
}

/** An id: like str, with the "no such room" value -1 read as null. */
export function id(v: unknown): string | null {
  const s = str(v);
  return s === null || s === "-1" ? null : s;
}

export function bool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (["1", "true", "yes", "y"].includes(s)) return true;
    if (["0", "false", "no", "n", ""].includes(s)) return false;
  }
  return null;
}

/** The first of keys present in o. */
export function pick(o: Obj, keys: readonly string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
}

const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]/g;
/** Removes ANSI CSI sequences (colour codes) from a string. */
export const stripAnsi = (s: string): string => s.replace(ANSI, "");

const DIRS: Record<string, string> = {
  north: "n", south: "s", east: "e", west: "w",
  northeast: "ne", northwest: "nw", southeast: "se", southwest: "sw",
  "north-east": "ne", "north-west": "nw", "south-east": "se", "south-west": "sw",
  up: "u", down: "d", i: "in", o: "out", enter: "in", inside: "in", outside: "out",
  n: "n", s: "s", e: "e", w: "w", ne: "ne", nw: "nw", se: "se", sw: "sw", u: "u", d: "d", in: "in", out: "out",
};
/** Short form of a compass, vertical or in/out direction; any other exit name unchanged. */
export function direction(name: string): string {
  const k = name.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(DIRS, k) ? DIRS[k] : name.trim();
}
