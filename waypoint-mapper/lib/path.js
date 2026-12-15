// SPDX-License-Identifier: GPL-3.0-or-later
// Shortest routes: Dijkstra with a binary heap over exits and special exits. A step costs the
// exit's weight, else the destination room's weight; locked exits and locked rooms are not used.

export function route(map, fromId, toId) {
  const start = map.get(fromId), goal = map.get(toId);
  if (!start || !goal) return null;
  if (start.id === goal.id) return [];
  const dist = new Map([[start.id, 0]]);
  const prev = new Map();
  const hid = [start.id], hd = [0];
  const push = (id, d) => {
    let i = hid.length;
    hid.push(id); hd.push(d);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hd[p] <= d) break;
      hid[i] = hid[p]; hd[i] = hd[p]; i = p;
    }
    hid[i] = id; hd[i] = d;
  };
  const pop = () => {
    const id = hid[0];
    const lid = hid.pop(), ld = hd.pop();
    const n = hid.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && hd[c + 1] < hd[c]) c++;
        if (hd[c] >= ld) break;
        hid[i] = hid[c]; hd[i] = hd[c]; i = c;
      }
      hid[i] = lid; hd[i] = ld;
    }
    return id;
  };
  while (hid.length) {
    const d = hd[0];
    const id = pop();
    if (d > dist.get(id)) continue;
    if (id === goal.id) break;
    const exits = map.get(id).exits;
    for (const key in exits) {
      const x = exits[key];
      if (x.to === null || x.locked || x.door === 3) continue;
      const o = map.get(x.to);
      if (!o || o.locked) continue;
      const cost = (x.weight ?? o.weight ?? 1) + (x.door === 2 ? 2 : 0);
      const nd = d + Math.max(cost, 0.001);
      const old = dist.get(o.id);
      if (old === undefined || nd < old) {
        dist.set(o.id, nd);
        prev.set(o.id, { from: id, key, door: x.door });
        push(o.id, nd);
      }
    }
  }
  if (!prev.has(goal.id)) return null;
  const steps = [];
  for (let at = goal.id; at !== start.id;) {
    const p = prev.get(at);
    steps.push({ from: p.from, to: at, command: p.key, door: p.door });
    at = p.from;
  }
  return steps.reverse();
}
