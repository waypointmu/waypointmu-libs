// SPDX-License-Identifier: GPL-3.0-or-later
// Automapping: turns "we are now in this room" into rooms, exits and grid positions.
//
// One room is one cell of its area and floor. Game coordinates are used when the game sends them.
// Otherwise a new room goes one cell from the room left, in the direction walked; if that cell is
// taken the blocking rooms are pushed along, or the link is lengthened, or the nearest free cell
// is used. Rooms the player placed (pos "user") are never moved.

import { OFFSETS, OPPOSITE, exitKey } from "./dirs.js";

const PUSH_LIMIT = 40;
const REACH = 6;

/** Rooms that shift with `block` when it is pushed: those joined to it beyond the cut, or null. */
function pushSet(map, block, off, from) {
  const [dx, dy] = off;
  const cut = block.x * dx + block.y * dy;
  const set = new Map([[block.id, block]]);
  const todo = [block];
  while (todo.length) {
    const r = todo.pop();
    if (r.pos === "user" || r.pos === "game" || set.size > PUSH_LIMIT) return null;
    if (from && r.id === from.id) return null;
    for (const x of Object.values(r.exits)) {
      const o = x.to === null ? null : map.get(x.to);
      if (!o || set.has(o.id) || o.area !== block.area || o.z !== block.z || o.x === null) continue;
      if (o.x * dx + o.y * dy < cut) continue;
      set.set(o.id, o);
      todo.push(o);
    }
  }
  // the shifted rooms must not land on a room that stays
  for (const r of set.values()) {
    const hit = map.at(r.area, r.x + dx, r.y + dy, r.z);
    if (hit && !set.has(hit.id)) return null;
  }
  return [...set.values()];
}

function nearestFree(map, area, x, y, z) {
  if (!map.at(area, x, y, z)) return [x, y];
  for (let ring = 1; ; ring++) {
    let best = null;
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring || map.at(area, x + dx, y + dy, z)) continue;
        const d = dx * dx + dy * dy;
        if (!best || d < best[2]) best = [x + dx, y + dy, d];
      }
    }
    if (best) return [best[0], best[1]];
  }
}

/** A cell for a new room of `area` reached from `from` by `dir`. May move other rooms (in map). */
export function findCell(map, area, from, dir) {
  if (!from || from.x === null || from.area !== area) {
    // a new area starts at its origin; an unexplained jump starts a new piece to the right
    const ids = map.areas.get(area);
    let right = null;
    for (const id of ids ?? []) {
      const r = map.get(id);
      if (r.x !== null && (right === null || r.x > right)) right = r.x;
    }
    return { x: right === null ? 0 : right + 3, y: 0, z: 0 };
  }
  const off = OFFSETS[dir];
  if (!off) {
    const [x, y] = nearestFree(map, area, from.x + 1, from.y - 1, from.z);
    return { x, y, z: from.z };
  }
  const z = from.z + off[2];
  const x = from.x + off[0], y = from.y + off[1];
  const block = map.at(area, x, y, z);
  if (!block) return { x, y, z };
  if (off[2] !== 0) {
    const [fx, fy] = nearestFree(map, area, x, y, z);
    return { x: fx, y: fy, z };
  }
  const set = pushSet(map, block, off, from);
  if (set) {
    // far side first, so that no room lands on one that has not moved yet
    set.sort((a, b) => (b.x * off[0] + b.y * off[1]) - (a.x * off[0] + a.y * off[1]));
    for (const r of set) map.update(r.id, { x: r.x + off[0], y: r.y + off[1] });
    if (!map.at(area, x, y, z)) return { x, y, z };
  }
  for (let k = 2; k <= REACH; k++) {
    if (!map.at(area, from.x + k * off[0], from.y + k * off[1], z)) return { x: from.x + k * off[0], y: from.y + k * off[1], z };
  }
  const [fx, fy] = nearestFree(map, area, x, y, z);
  return { x: fx, y: fy, z };
}

const doorState = (x) => (x.locked ? 3 : x.closed ? 2 : x.door ? 1 : 0);

/** Does a room seen without an id look like this stored room? */
function looksLike(r, seen) {
  if (!r || r.name !== seen.name) return false;
  const known = Object.keys(r.exits);
  return Object.keys(seen.exits).every((d) => known.includes(exitKey(d)));
}

/**
 * The tracker: feed it each room the game reports (layout-core's room model) and the commands the
 * player sends; it keeps `map` up to date and says which room the player is in.
 */
export function createTracker(getMap) {
  let here = null;
  let moves = []; // exit keys or commands sent and not yet explained by a room change

  function resolve(map, seen, from, dir) {
    if (seen.id !== null && seen.id !== undefined && seen.id !== "") return String(seen.id);
    if (from && dir) {
      const t = from.exits[dir]?.to;
      if (t && map.get(t)?.name === seen.name) return t;
      const off = OFFSETS[dir];
      if (off && from.x !== null) {
        const r = map.at(from.area, from.x + off[0], from.y + off[1], from.z + off[2]);
        if (looksLike(r, seen)) return r.id;
      }
    }
    if (from && !dir && looksLike(from, seen)) return from.id;
    if (!from) {
      const same = map.find(seen.name, 500).filter((r) => looksLike(r, seen));
      if (same.length === 1) return same[0].id;
    }
    return map.nextId();
  }

  return {
    here: () => here,
    setHere(id) { here = id === null ? null : String(id); moves = []; },
    /** A command on its way to the game. */
    sent(command) {
      const t = String(command).trim();
      if (!t) return;
      moves.push(exitKey(t));
      if (moves.length > 32) moves.shift();
    },
    moveFailed() { moves.shift(); },
    reset() { here = null; moves = []; },
    /** Returns { id, created, moved }, or null for a room that cannot be mapped. */
    room(seen) {
      if (!seen || (!seen.name && !seen.id)) return null;
      const map = getMap();
      let from = here === null ? null : map.get(here) ?? null;
      const id0 = seen.id ? String(seen.id) : null;
      let dir = null;
      if (from && id0 !== from.id) {
        // the exit the game says leads here, else the oldest typed move the room left explains
        if (id0) dir = Object.keys(from.exits).find((k) => from.exits[k].to === id0) ?? null;
        const i = moves.findIndex((m) => (dir ? m === dir : from.exits[m] || OFFSETS[m]));
        if (i >= 0) { dir = dir ?? moves[i]; moves.splice(0, i + 1); }
      }
      if (!id0 && from && !dir && !looksLike(from, seen)) from = null;
      // automapping is not an undo step: undo is for what the player did
      return (() => {
        const id = resolve(map, seen, from, dir);
        const old = map.get(id);
        const area = seen.area || old?.area || from?.area || "";
        const coords = seen.x !== null && seen.x !== undefined && seen.y !== null && seen.y !== undefined;
        const patch = {
          visited: true,
          name: seen.name || old?.name || "",
          area,
          terrain: seen.terrain || seen.environment || old?.terrain || "",
        };
        if (old?.pos === "user") { /* the player's placement stands */ }
        else if (coords) Object.assign(patch, { x: seen.x, y: seen.y, z: seen.z ?? 0, pos: "game" });
        else if (!old || old.x === null) Object.assign(patch, findCell(map, area, from, dir), { pos: "walked" });
        if (old) {
          const differs = Object.keys(patch).some((k) => old[k] !== patch[k]);
          if (differs) map.update(id, patch);
        } else map.add({ id, ...patch });
        const room = map.get(id);
        for (const [k, x] of Object.entries(seen.exits ?? {})) {
          const key = exitKey(k);
          const cur = room.exits[key];
          const next = {
            to: x.to ?? cur?.to ?? null,
            door: x.door || x.locked || x.closed ? doorState(x) : cur?.door ?? 0,
            ...(key.length > 3 || !(key in OPPOSITE) ? { special: true } : {}),
          };
          if (!cur || cur.to !== (next.to === null ? null : String(next.to)) || cur.door !== next.door) map.setExit(id, key, next);
        }
        if (from && dir && from.id !== id) {
          if (from.exits[dir]?.to !== id) map.setExit(from.id, dir, { to: id, ...(OPPOSITE[dir] ? {} : { special: true }) });
          // the way back is assumed only when the new room lists it without saying where it goes
          const back = OPPOSITE[dir];
          const b = back && map.get(id).exits[back];
          if (b && b.to === null) map.setExit(id, back, { to: from.id });
        }
        const moved = here !== id;
        here = id;
        return { id, created: !old, moved };
      })();
    },
  };
}
