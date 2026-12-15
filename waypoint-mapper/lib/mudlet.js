// SPDX-License-Identifier: GPL-3.0-or-later
// Import and export of Mudlet's JSON map format (saveJsonMap / loadJsonMap).

import { LONG, direction } from "./dirs.js";

const DOORS = ["", "open", "closed", "locked"];

function colourOf(env, table) {
  const c = table.get(env);
  return c ? "#" + c.slice(0, 3).map((v) => Number(v).toString(16).padStart(2, "0")).join("") : "";
}

/** Adds the rooms of a Mudlet JSON document to `map` as one undoable step. */
export function importMudlet(map, doc) {
  if (!doc || !Array.isArray(doc.areas)) throw new Error("not a Mudlet JSON map: it has no areas");
  const colours = new Map();
  for (const c of doc.customEnvColors ?? []) colours.set(c.id, c.color24RGB ?? c.color32RGBA ?? []);
  const out = { rooms: 0, areas: 0, skipped: 0 };
  map.edit("import", () => {
    for (const a of doc.areas) {
      const area = a.name || (a.id !== undefined && a.id !== -1 ? `Area ${a.id}` : "");
      if ((a.rooms ?? []).length) out.areas++;
      for (const r of a.rooms ?? []) {
        const c = r.coordinates;
        if (!Number.isFinite(Number(r.id)) || !Array.isArray(c)) { out.skipped++; continue; }
        const data = { ...(r.userData ?? {}) };
        if (r.environment !== undefined) data.mudletEnvironment = String(r.environment);
        const exits = {};
        for (const x of r.exits ?? []) {
          if (x.exitId === undefined || !x.name) continue;
          const d = direction(x.name);
          exits[d ?? x.name] = {
            to: String(x.exitId), door: Math.max(0, DOORS.indexOf(x.door ?? "")),
            weight: x.weight ?? null, locked: !!x.locked, ...(d ? {} : { special: true }),
          };
        }
        map.add({
          id: String(r.id), name: r.name ?? "", area, x: c[0], y: c[1], z: c[2] ?? 0, pos: "import",
          terrain: data.terrain ?? "", exits, weight: r.weight ?? 1, locked: !!r.locked,
          note: data.note ?? "", color: colourOf(r.environment, colours),
          symbol: r.symbol?.text ?? (typeof r.symbol === "string" ? r.symbol : ""), data, visited: true,
        });
        out.rooms++;
      }
    }
  });
  return out;
}

export function exportMudlet(map) {
  const ids = new Map();
  let top = 0;
  for (const id of map.rooms.keys()) if (/^[1-9]\d*$/.test(id)) { ids.set(id, Number(id)); top = Math.max(top, Number(id)); }
  for (const id of map.rooms.keys()) if (!ids.has(id)) ids.set(id, ++top);
  const envs = new Map();
  const envOf = (hex) => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return -1;
    if (!envs.has(hex)) envs.set(hex, 300 + envs.size);
    return envs.get(hex);
  };
  const areas = [];
  let areaId = 0;
  for (const [name, members] of map.areas) {
    const rooms = [];
    for (const id of members) {
      const r = map.get(id);
      const userData = {};
      for (const [k, v] of Object.entries(r.data)) if (k !== "mudletEnvironment") userData[k] = String(v);
      if (r.terrain) userData.terrain = r.terrain;
      if (r.note) userData.note = r.note;
      if (String(ids.get(id)) !== id) userData.waypointId = id;
      const exits = [];
      for (const [k, x] of Object.entries(r.exits)) {
        if (x.to === null || !ids.has(x.to)) continue;
        exits.push({
          exitId: ids.get(x.to), name: LONG[k] ?? k,
          ...(x.door ? { door: DOORS[x.door] } : {}),
          ...(x.weight !== null && x.weight !== undefined ? { weight: x.weight } : {}),
          ...(x.locked ? { locked: true } : {}),
        });
      }
      const env = envOf(r.color);
      rooms.push({
        id: ids.get(id), name: r.name, coordinates: [r.x ?? 0, r.y ?? 0, r.z ?? 0],
        environment: env !== -1 ? env : Number(r.data.mudletEnvironment ?? -1),
        ...(r.weight !== 1 ? { weight: r.weight } : {}),
        ...(r.locked ? { locked: true } : {}),
        ...(r.symbol ? { symbol: { text: r.symbol } } : {}),
        ...(Object.keys(userData).length ? { userData } : {}),
        exits,
      });
    }
    areas.push({ id: ++areaId, name: name || "Unnamed", roomCount: rooms.length, rooms });
  }
  return {
    formatVersion: 1, areaCount: areas.length, roomCount: map.size, labelCount: 0, areas,
    customEnvColors: [...envs].map(([hex, id]) => ({ id, color24RGB: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) })),
  };
}
