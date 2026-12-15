// SPDX-License-Identifier: GPL-3.0-or-later
// The mapview scene of one area, derived from the map. Every view mode draws from the same
// entries: Nodes uses rooms and links; Plain and Tiles use material and sides; all of them get
// exits and doors. Map y grows north; the scene's y grows down.

import { OFFSETS } from "./dirs.js";
import { fillFor, kitFor, materialFor } from "./terrain.js";

export const MODES = ["nodes", "plain", "tiles", "rpg"];
const CARDINAL = ["n", "e", "s", "w"];

/** 2 bits per side, n e s w from the low bits: 0 wall, 1 open, 2 closed door, 3 locked door. */
export function sidesOf(map, r) {
  let sides = 0;
  CARDINAL.forEach((d, i) => {
    const x = r.exits[d];
    if (!x) return;
    let door = x.locked ? 3 : x.door;
    const o = x.to === null ? null : map.get(x.to);
    const back = o?.exits[{ n: "s", e: "w", s: "n", w: "e" }[d]];
    if (back && back.to === r.id) door = Math.max(door, back.locked ? 3 : back.door);
    sides |= (door >= 2 ? door : 1) << (2 * i);
  });
  return sides;
}

export function roomEntry(map, r, opts = {}) {
  const material = materialFor(r.terrain);
  const exits = {}, doors = {}, states = [];
  let locked = r.locked;
  for (const [k, x] of Object.entries(r.exits)) {
    exits[k] = x.to ?? "";
    const door = x.locked ? 3 : x.door;
    if (door) doors[k] = ["", "open", "closed", "locked"][door];
    if (door === 3) locked = true;
  }
  if (locked) states.push("locked");
  if (!r.visited) states.push("unseen");
  if (r.note) states.push("note");
  const e = {
    id: r.id, x: r.x, y: -r.y, z: r.z, name: r.name, terrain: material, material,
    sides: sidesOf(map, r), exits, doors, states, slots: { fill: r.color || fillFor(material) },
  };
  if (opts.art) {
    const kind = kitFor(material);
    e.symbol = `room.${kind}`;
    if (r.color) e.slots[`terrain_${kind}`] = r.color;
  }
  if (r.symbol) e.label = r.symbol;
  else if (opts.art) { /* a glyph over the art's drawing is hard to read */ }
  else if (r.exits.u && r.exits.d) e.label = "↕";
  else if (r.exits.u) e.label = "▲";
  else if (r.exits.d) e.label = "▼";
  return e;
}

const linkId = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The links of a room to placed rooms of its own area and floor. */
export function linksOf(map, r) {
  const out = [];
  for (const [k, x] of Object.entries(r.exits)) {
    if (x.to === null || k === "u" || k === "d") continue;
    const o = map.get(x.to);
    if (!o || o.x === null || o.area !== r.area || o.z !== r.z || o.id === r.id) continue;
    const door = x.locked ? 3 : x.door;
    out.push({ id: linkId(r.id, o.id), from: r.id, to: o.id, dir: k,
      slots: door === 3 ? { door: "locked", stroke: "#c0503f" } : door === 2 ? { door: "closed", stroke: "#d8a13a" } : { stroke: "#5d8296" },
      ...(OFFSETS[k] ? {} : { special: true }) });
  }
  return out;
}

/** An area with more rooms than this is sent to the mapview a window at a time. */
export const PAGE_ABOVE = 2500;
export const PAGE_RADIUS = 24;

export function areaScene(map, area, opts = {}) {
  const rooms = [], links = new Map();
  const near = opts.near;
  for (const id of map.areas.get(area) ?? []) {
    const r = map.get(id);
    if (r.x === null) continue;
    if (near && (Math.abs(r.x - near.x) > PAGE_RADIUS || Math.abs(r.y - near.y) > PAGE_RADIUS)) continue;
    rooms.push(roomEntry(map, r, opts));
    for (const l of linksOf(map, r)) if (!links.has(l.id)) links.set(l.id, l);
  }
  return { cell: 34, rooms, links: [...links.values()] };
}

/** The change to a loaded area scene for the rooms in `ids` (changed or removed). */
export function areaPatch(map, area, ids, shown, opts = {}) {
  const set = new Map(), remove = [], links = new Map();
  const touch = (r) => {
    set.set(r.id, roomEntry(map, r, opts));
    for (const l of linksOf(map, r)) links.set(l.id, l);
  };
  for (const id of ids) {
    const r = map.get(id);
    if (r && r.area === area && r.x !== null) {
      touch(r);
      // a neighbour's walls can change with this room's doors
      for (const x of Object.values(r.exits)) {
        const o = x.to === null ? null : map.get(x.to);
        if (o && o.area === area && o.x !== null && !set.has(o.id)) touch(o);
      }
    } else if (shown.has(id)) remove.push(id);
  }
  return { rooms: { set: [...set.values()], remove }, links: { set: [...links.values()], remove: [] } };
}

// Markers are drawn by the mapview from their kind: the player, the party with its health, and
// whoever else the game says is in the room, each with a name plate.
export function markersFor(map, hereId, model) {
  const out = [];
  if (hereId === null || !map.get(hereId)) return out;
  const lower = (s) => String(s ?? "").toLowerCase();
  const me = lower(model?.status?.name);
  const members = model?.group?.members ?? [];
  const health = (p) => (p && p.maxhp > 0 && Number.isFinite(p.hp) ? { hp: p.hp / p.maxhp } : {});
  out.push({ id: "you", room: hereId, kind: "you", color: "accent", count: 1, name: "You", ...health(members.find((p) => me && lower(p.name) === me)) });
  const party = members.filter((p) => p.here !== false && lower(p.name) !== me);
  for (const p of party.slice(0, 6)) out.push({ id: `group:${p.name}`, room: hereId, kind: "party", count: 1, name: String(p.name ?? ""), ...health(p) });
  const taken = new Set([me, ...party.map((p) => lower(p.name))]);
  const others = (model?.players ?? []).filter((p) => !taken.has(lower(p.name)));
  for (const p of others.slice(0, 6)) out.push({ id: `player:${p.name}`, room: hereId, kind: "npc", count: 1, name: String(p.name ?? "") });
  return out;
}
