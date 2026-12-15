// SPDX-License-Identifier: GPL-3.0-or-later
// Dialect profiles. The normaliser reads every shape it knows whatever the dialect; a profile says
// how a game family is recognised, which GMCP modules to ask it for, and where its shapes are
// documented. A model starts "generic" and takes the first specific dialect a message identifies.

import type { Dialect } from "./model.ts";
import { isObj, lower } from "./util.ts";

export interface Profile {
  id: Dialect;
  title: string;
  /** Core.Supports entries that make this family send what the model reads. */
  supports: readonly string[];
  /** True when this message (lowercased name) can only, or nearly only, come from this family. */
  detect(name: string, data: unknown): boolean;
}

export const PROFILES: readonly Profile[] = [
  {
    id: "aardwolf",
    title: "Aardwolf",
    supports: ["Char 1", "Room 1", "Comm 1", "group 1"],
    detect(name, data) {
      const o = lower(data);
      switch (name) {
        case "room.info": return isObj(o.coord) && "cont" in lower(o.coord);
        case "char.maxstats": return "maxmoves" in o;
        case "char.vitals": return "mana" in o && "moves" in o;
        case "comm.channel": return "chan" in o && "msg" in o;
        case "group": return Array.isArray(o.members) && o.members.some((x) => isObj(lower(x).info));
        default: return false;
      }
    },
  },
  {
    id: "discworld",
    title: "Discworld",
    supports: ["char.login 1", "char.info 1", "char.vitals 1", "room.info 1", "room.map 1", "room.writtenmap 1"],
    detect(name, data) {
      const o = lower(data);
      if (name === "room.writtenmap") return true;
      if (name === "char.vitals") return "gp" in o || "burden" in o;
      if (name === "room.info") return "identifier" in o;
      return false;
    },
  },
  {
    id: "ire",
    title: "Iron Realms family",
    supports: ["Char 1", "Char.Items 1", "Room 1", "Comm.Channel 1"],
    detect(name, data) {
      const o = lower(data);
      if (name === "room.info") return typeof o.coords === "string" && !("coord" in o) && !("doors" in o);
      if (name === "char.vitals") return typeof o.hp === "string" && ("ep" in o || "wp" in o);
      return false;
    },
  },
];

export const GENERIC_SUPPORTS: readonly string[] = ["Char 1", "Char.Items 1", "Char.Group 1", "Room 1", "Comm.Channel 1", "Group 1"];

export function detectGmcp(name: string, data: unknown): Dialect | null {
  for (const p of PROFILES) if (p.detect(name, data)) return p.id;
  return null;
}

/** Every Core.Supports entry any profile wants, without duplicates (module names compare without case). */
export function supportsFor(dialect?: Dialect): string[] {
  const p = PROFILES.find((x) => x.id === dialect);
  if (p) return [...p.supports];
  const seen = new Map<string, string>();
  for (const s of [...GENERIC_SUPPORTS, ...PROFILES.flatMap((x) => [...x.supports])]) {
    if (!seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s);
  }
  return [...seen.values()];
}
