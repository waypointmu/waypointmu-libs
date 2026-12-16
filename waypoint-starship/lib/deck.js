// SPDX-License-Identifier: GPL-3.0-or-later
// The mapview scene and markers of the rooms mapped so far. Pure: no host calls.

const SIDES = ["n", "e", "s", "w"];
// the mapview material each terrain is drawn with: the tile pack's pictures hang on these, and a terminal colours by them
const MATERIAL = {
  plating: "cave", corridor: "catacomb", quarters: "ruins", sickbay: "snow", grating: "sewer", shuttlebay: "sand",
  turbolift: "rock", jefferies: "swamp", "warp-floor": "lava", command: "deep", viewscreen: "sky",
};
const BACK = { n: "s", e: "w", s: "n", w: "e" };

export const deckLabel = (d) => `Deck ${d.deck}${d.name ? ` ${d.name}` : ""}`;
export const sealKey = (a, b) => (String(a) < String(b) ? `${a}|${b}` : `${b}|${a}`);

function stateOf(rooms, sealed, r, d) {
  const x = r.exits[d];
  if (!x) return 0;
  if (x.to !== null && sealed.has(sealKey(r.id, x.to))) return 3;
  const back = x.to === null ? null : rooms.get(String(x.to))?.exits[BACK[d]];
  if (x.locked || back?.locked) return 3;
  // a door a crew member can walk through slides open: it is drawn as an opening with jambs
  if (x.closed || back?.closed) return 2;
  return 1;
}

export function sceneOf(rooms, sealed) {
  const out = [], links = [];
  for (const r of rooms.values()) {
    let sides = 0;
    const exits = {}, doors = {};
    SIDES.forEach((d, i) => {
      const s = stateOf(rooms, sealed, r, d);
      sides |= s << (2 * i);
      if (!r.exits[d]) return;
      exits[d] = r.exits[d].to ?? "";
      if (s === 3) doors[d] = "locked";
      else if (s === 2) doors[d] = "closed";
      else if (r.exits[d].door) doors[d] = "open";
      const o = r.exits[d].to === null ? null : rooms.get(String(r.exits[d].to));
      if (o && o.z === r.z && r.id < o.id) links.push({ id: `${r.id}|${o.id}`, from: r.id, to: o.id, dir: d });
    });
    out.push({ id: r.id, x: r.x, y: -r.y, z: r.z, name: r.name, terrain: r.terrain, material: MATERIAL[r.terrain] ?? "floor", sides, exits, doors, states: [], slots: {} });
  }
  return { cell: 34, rooms: out, links };
}

// Fixtures big enough to stand beside; the others make way for the crew while somebody is in the room.
const LANDMARKS = new Set(["warp-core"]);

const lower = (s) => String(s ?? "").toLowerCase();

export function markersOf(rooms, here, model, alert) {
  const out = [];
  const me = lower(model?.status?.name);
  const members = model?.group?.members ?? [];
  const health = (p) => (p && p.maxHp > 0 && Number.isFinite(p.hp) ? { hp: p.hp / p.maxHp } : {});
  if (here !== null && rooms.has(here)) {
    const self = members.find((p) => me && lower(p.name) === me);
    out.push({ id: "you", room: here, kind: "you", token: "you", color: "accent", count: 1, name: self?.name ?? "You", ...health(self) });
    for (const p of members.filter((p) => p.here !== false && lower(p.name) !== me).slice(0, 4)) {
      const division = lower(p.extra?.division);
      out.push({ id: `crew:${p.name}`, room: here, kind: "party", token: division ? `crew-${division}` : "party", count: 1, name: String(p.name), ...health(p) });
    }
    const taken = new Set(members.map((p) => lower(p.name)));
    for (const p of (model?.players ?? []).filter((p) => lower(p.name) !== me && !taken.has(lower(p.name))).slice(0, 4))
      out.push({ id: `npc:${p.name}`, room: here, kind: "npc", token: "npc", count: 1, name: String(p.name) });
  }
  let i = 0;
  for (const r of rooms.values()) {
    for (const f of r.fixtures) if (r.id !== here || LANDMARKS.has(f)) out.push({ id: `fix:${r.id}:${f}`, room: r.id, kind: "prop", token: f, count: 1, name: "" });
    if (alert && r.terrain === "corridor" && r.id !== here && i++ % 3 === 0) out.push({ id: `beacon:${r.id}`, room: r.id, kind: "hostile", token: "beacon", count: 1, name: "" });
  }
  return out;
}
