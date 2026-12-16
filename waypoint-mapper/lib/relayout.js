// SPDX-License-Identifier: GPL-3.0-or-later
// Re-derives the positions of one area from its exits, outwards from an anchor room: two-way
// exits first, then one-way ones. Rooms placed by the game or by the player stay where they are.

import { OPPOSITE, headingOf } from "./dirs.js";
import { findCell } from "./place.js";

/** Returns how many rooms moved. Call inside map.edit() to make it undoable. */
export function relayout(map, anchorId) {
  const anchor = map.get(anchorId);
  if (!anchor) return 0;
  const area = anchor.area;
  const before = new Map();
  const loose = new Set();
  for (const id of map.areas.get(area) ?? []) {
    const r = map.get(id);
    before.set(id, `${r.x},${r.y},${r.z}`);
    if (r.pos !== "game" && r.pos !== "user" && id !== anchor.id) loose.add(id);
  }
  for (const id of loose) map.update(id, { x: null, y: null, z: null });
  if (anchor.x === null) map.update(anchor.id, { x: 0, y: 0, z: 0 });
  const queue = [...before.keys()].filter((id) => !loose.has(id));
  queue.sort((a, b) => (b === anchor.id) - (a === anchor.id));
  const spread = (twoWay, named = false) => {
    for (let i = 0; i < queue.length; i++) {
      const from = map.get(queue[i]);
      for (const [k, x] of Object.entries(from.exits)) {
        const h = headingOf(k, x);
        if ((!h && !named) || x.to === null || !loose.has(x.to)) continue;
        if (twoWay && !Object.entries(map.get(x.to).exits).some(([bk, b]) => b.to === from.id && headingOf(bk, b) === OPPOSITE[h])) continue;
        loose.delete(x.to);
        map.update(x.to, { ...findCell(map, area, map.get(from.id), k, map.get(x.to).exits), pos: "walked" });
        queue.push(x.to);
      }
    }
  };
  spread(true);
  spread(false);
  spread(false, true);
  while (loose.size) {
    const id = loose.values().next().value;
    loose.delete(id);
    map.update(id, { ...findCell(map, area, null, null), pos: "walked" });
    queue.push(id);
    spread(false);
    spread(false, true);
  }
  let moved = 0;
  for (const [id, was] of before) {
    const r = map.get(id);
    if (`${r.x},${r.y},${r.z}` !== was) moved++;
  }
  return moved;
}
