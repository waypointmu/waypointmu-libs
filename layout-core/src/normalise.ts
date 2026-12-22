// SPDX-License-Identifier: GPL-3.0-or-later
// Pure functions from incoming GMCP messages and MSDP variables to the Model. Nothing here touches
// the host: reduce() returns a new model (sharing what did not change) and the roles that changed.

import type { Channel, ChatMessage, Dialect, Exit, Extra, Item, Member, Model, Player, Role, Room, Status, Vitals } from "./model.ts";
import { emptyStatus, emptyVitals } from "./model.ts";
import { detectGmcp } from "./dialects.ts";
import { bool, direction, id, isObj, lower, num, pick, str, type Obj } from "./util.ts";

export interface Options {
  chatLimit?: number; // messages kept in model.chat.messages (default 500)
}

export interface Result {
  model: Model;
  changed: Role[];
  chat: ChatMessage[]; // the messages this input added
}

type Handler = (m: Model, data: unknown, o: Options) => Result | null;

const done = (model: Model, ...changed: Role[]): Result => ({ model, changed, chat: [] });

function extras(o: Obj, used: readonly string[]): Extra {
  const out: Extra = {};
  for (const k of Object.keys(o)) {
    if (used.includes(k)) continue;
    const n = num(o[k]);
    out[k] = n === null ? o[k] : n;
  }
  return out;
}

// ---------------------------------------------------------------- room

function exitFrom(v: unknown): Exit {
  if (!isObj(v)) return { to: id(v), door: false, locked: false, closed: false };
  const o = lower(v);
  const flags = Array.isArray(o.flags) ? o.flags.map((f) => String(f).toLowerCase()) : [];
  const name = str(o.name);
  const locked = bool(o.locked) ?? flags.includes("locked");
  const closed = locked || (bool(o.closed) ?? flags.includes("closed"));
  const e: Exit = {
    to: id(pick(o, ["to", "id", "num", "vnum"])),
    door: (bool(o.door) ?? false) || name !== null || closed || flags.includes("door"),
    locked, closed,
  };
  if (name !== null) e.name = name;
  if (flags.length) e.flags = flags;
  const length = num(o.length);
  if (length !== null && length >= 1) e.length = Math.round(length);
  const dir = str(o.dir);
  if (dir) e.dir = direction(dir);
  return e;
}

export function exitsFrom(v: unknown): Record<string, Exit> {
  const out: Record<string, Exit> = {};
  if (Array.isArray(v)) {
    for (const d of v) if (typeof d === "string" && d) out[direction(d)] = exitFrom(null);
  } else if (isObj(v)) {
    for (const k of Object.keys(v)) {
      if (k === "__proto__") continue;
      out[direction(k)] = exitFrom(v[k]);
    }
  }
  return out;
}

function detailsFrom(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x)).filter((x) => x !== "");
  if (typeof v === "string") return v.split(",").map((x) => x.trim()).filter((x) => x !== "");
  return [];
}

export function roomFrom(data: unknown): Room {
  const o = lower(data);
  let x: number | null = null, y: number | null = null, z: number | null = null;
  const extra = extras(o, ["num", "id", "identifier", "vnum", "name", "short", "area", "zone", "x", "y", "z",
    "coords", "coord", "terrain", "environment", "exits", "doors", "details"]);
  let area = str(pick(o, ["area", "zone"]));

  if (typeof o.coords === "string") {
    // "area,x,y,z" with an optional fifth number (building)
    const p = o.coords.split(",").map(num);
    if (p.length >= 3) {
      if (p[0] !== null) extra.coordArea = p[0];
      x = p[1]; y = p[2]; z = p.length >= 4 ? p[3] : null;
      if (p.length >= 5 && p[4] !== null) extra.building = p[4];
    }
  }
  if (isObj(o.coord)) {
    const c = lower(o.coord);
    const cid = num(c.id);
    if (cid !== null && cid !== -1) extra.coordArea = cid;
    const cont = num(c.cont);
    if (cont !== null) extra.continent = cont === 1;
    if (cont === 0) {
      // not a continent room: x,y place the area on the continent map, they are not this room's
      if (num(c.x) !== -1) { extra.areaX = num(c.x); extra.areaY = num(c.y); }
    } else if (cid !== -1) {
      x = num(c.x) ?? x; y = num(c.y) ?? y; z = num(c.z) ?? z;
    }
  }
  x = num(o.x) ?? x; y = num(o.y) ?? y; z = num(o.z) ?? z;

  const exits = exitsFrom(o.exits);
  if (isObj(o.doors)) {
    for (const k of Object.keys(o.doors)) {
      const d = direction(k), dv = o.doors[k];
      const info = exitFrom(isObj(dv) ? dv : { name: str(dv) });
      const old = exits[d] ?? exitFrom(null);
      exits[d] = { ...old, door: true, locked: info.locked, closed: info.closed, ...(info.name ? { name: info.name } : {}) };
    }
  }
  return {
    id: id(pick(o, ["num", "id", "identifier", "vnum"])),
    name: str(pick(o, ["name", "short"])) ?? "",
    area: area ?? "",
    x, y, z,
    terrain: str(o.terrain) ?? "",
    environment: str(o.environment) ?? "",
    exits,
    details: detailsFrom(o.details),
    extra,
  };
}

const roomInfo: Handler = (m, data) => {
  if (!isObj(data)) return null;
  const room = roomFrom(data);
  // text maps arrive as their own messages; keep them for the same room only
  if (m.room && (m.room.id === room.id || m.room.id === null)) {
    for (const k of ["map", "writtenmap"]) if (m.room.extra[k] !== undefined && room.extra[k] === undefined) room.extra[k] = m.room.extra[k];
  }
  return done({ ...m, room }, "room");
};

const roomUpdateExits: Handler = (m, data) => {
  if (!m.room || !isObj(data)) return null;
  const exits = { ...m.room.exits };
  for (const k of Object.keys(data)) {
    const d = direction(k);
    if (data[k] === null || data[k] === false) { delete exits[d]; continue; }
    const e = exitFrom(data[k]);
    exits[d] = { ...e, to: e.to ?? exits[d]?.to ?? null };
  }
  return done({ ...m, room: { ...m.room, exits } }, "room");
};

const roomText = (key: string): Handler => (m, data) => {
  const room = m.room ?? roomFrom({});
  return done({ ...m, room: { ...room, extra: { ...room.extra, [key]: data } } }, "room");
};

// ---------------------------------------------------------------- vitals

const VITAL_KEYS: Record<keyof Omit<Vitals, "extra">, readonly string[]> = {
  hp: ["hp", "health"],
  maxHp: ["maxhp", "max_hp", "hpmax", "maxhealth"],
  mp: ["mp", "mana", "sp", "gp"],
  maxMp: ["maxmp", "maxmana", "max_mp", "max_mana", "mpmax", "maxsp", "maxgp"],
  mv: ["mv", "moves", "movement", "ep", "move"],
  maxMv: ["maxmv", "maxmoves", "max_mv", "maxmovement", "maxep", "maxmove"],
};

/** Merges the vitals found in o into prev; keys that are not one of the six go to extra. */
function mergeVitals<T extends Vitals | Member>(prev: T, o: Obj, skip: readonly string[] = []): T {
  const next = { ...prev, extra: { ...prev.extra } };
  const used: string[] = [...skip];
  for (const f of Object.keys(VITAL_KEYS) as (keyof typeof VITAL_KEYS)[]) {
    for (const k of VITAL_KEYS[f]) {
      const n = num(o[k]);
      if (n !== null) { next[f] = n; used.push(k); break; }
    }
  }
  Object.assign(next.extra, extras(o, used));
  return next;
}

const charVitals: Handler = (m, data) => {
  if (!isObj(data)) return null;
  return done({ ...m, vitals: mergeVitals(m.vitals, lower(data)) }, "vitals");
};

const charMaxStats: Handler = (m, data) => {
  if (!isObj(data)) return null;
  const o = lower(data);
  const vitals = { ...m.vitals };
  const stats: Obj = {};
  for (const k of Object.keys(o)) {
    if (k === "maxhp") vitals.maxHp = num(o[k]);
    else if (k === "maxmana") vitals.maxMp = num(o[k]);
    else if (k === "maxmoves") vitals.maxMv = num(o[k]);
    else stats[k] = o[k];
  }
  return done({ ...m, vitals, status: { ...m.status, extra: { ...m.status.extra, ...extras(stats, []) } } }, "vitals", "status");
};

// ---------------------------------------------------------------- status

const STATUS_USED = ["name", "level", "class", "race", "pos", "position", "enemy", "enemypct", "target"];

function mergeStatus(prev: Status, o: Obj): Status {
  const s: Status = { ...prev, extra: { ...prev.extra, ...extras(o, STATUS_USED) } };
  if ("name" in o) s.name = str(o.name);
  if ("level" in o) {
    // some games send "58 (34%)"
    const lv = num(o.level) ?? num(String(o.level).match(/^\s*(\d+)/)?.[1]);
    s.level = lv;
    if (num(o.level) === null && o.level !== null) s.extra.levelText = o.level;
  }
  if ("class" in o) s.class = str(o.class);
  if ("race" in o) s.race = str(o.race);
  if ("pos" in o || "position" in o) s.position = str(pick(o, ["pos", "position"]));
  if ("enemy" in o) { s.enemy = str(o.enemy); if (s.enemy === null) s.enemyPct = null; }
  else if ("target" in o) { s.enemy = o.target === "None" ? null : str(o.target); }
  if ("enemypct" in o) s.enemyPct = s.enemy === null ? null : num(o.enemypct);
  return s;
}

const charStatus: Handler = (m, data) => {
  if (!isObj(data)) return null;
  return done({ ...m, status: mergeStatus(m.status, lower(data)) }, "status");
};

// ---------------------------------------------------------------- items

function itemFrom(v: unknown): Item | null {
  if (!isObj(v)) return null;
  const o = lower(v);
  const name = str(o.name);
  const i = str(o.id) ?? name;
  if (i === null) return null;
  return { id: i, name: name ?? i, icon: str(o.icon), attrib: str(o.attrib) ?? "" };
}

function withItems(m: Model, location: unknown, f: (l: Item[]) => Item[]): Result | null {
  // a game that sends no location (CobraMUSH's Char.Items.List) is listing what you carry
  const loc = str(location) ?? "inv";
  const items = { ...m.items };
  if (loc === "inv" || loc === "room") items[loc] = f(items[loc]);
  else {
    const key = loc.replace(/^rep/i, "");
    items.containers = { ...items.containers, [key]: f(items.containers[key] ?? []) };
  }
  return done({ ...m, items }, "items");
}

const itemsList: Handler = (m, data) => {
  const o = lower(data);
  if (!Array.isArray(o.items)) return null;
  const list = o.items.map(itemFrom).filter((i): i is Item => i !== null);
  return withItems(m, o.location, () => list);
};

const itemsAdd: Handler = (m, data) => {
  const o = lower(data), it = itemFrom(o.item);
  if (!it) return null;
  return withItems(m, o.location, (l) => [...l.filter((x) => x.id !== it.id), it]);
};

const itemsRemove: Handler = (m, data) => {
  const o = lower(data);
  const gone = isObj(o.item) ? itemFrom(o.item)?.id : str(o.item);
  if (!gone) return null;
  return withItems(m, o.location, (l) => l.filter((x) => x.id !== gone));
};

const itemsUpdate: Handler = (m, data) => {
  const o = lower(data), it = itemFrom(o.item);
  if (!it || !isObj(o.item)) return null;
  const sent = lower(o.item);
  return withItems(m, o.location, (l) => l.map((x) => x.id !== it.id ? x : {
    id: x.id,
    name: "name" in sent ? it.name : x.name,
    icon: "icon" in sent ? it.icon : x.icon,
    attrib: "attrib" in sent ? it.attrib : x.attrib,
  }));
};

// ---------------------------------------------------------------- players in the room

function playerFrom(v: unknown): Player | null {
  if (typeof v === "string") return v ? { name: v, fullname: v } : null;
  if (!isObj(v)) return null;
  const o = lower(v), name = str(o.name);
  return name === null ? null : { name, fullname: str(o.fullname) ?? name };
}

const playersList: Handler = (m, data) => {
  if (!Array.isArray(data)) return null;
  const players = data.map(playerFrom).filter((p): p is Player => p !== null);
  return done({ ...m, players }, "players");
};

const playersAdd: Handler = (m, data) => {
  const p = playerFrom(data);
  if (!p) return null;
  return done({ ...m, players: [...m.players.filter((x) => x.name !== p.name), p] }, "players");
};

const playersRemove: Handler = (m, data) => {
  const p = playerFrom(data);
  if (!p) return null;
  return done({ ...m, players: m.players.filter((x) => x.name !== p.name) }, "players");
};

// ---------------------------------------------------------------- group

function memberFrom(v: unknown): Member | null {
  if (!isObj(v)) return null;
  const outer = lower(v);
  const o: Obj = { ...outer, ...lower(outer.info) };
  delete o.info;
  const name = str(o.name);
  if (name === null) return null;
  // short keys of the nested form: mhp, mn, mmn, mmv
  for (const [short, long] of [["mhp", "maxhp"], ["mn", "mp"], ["mmn", "maxmp"], ["mmv", "maxmv"], ["lvl", "level"]]) {
    if (o[short] !== undefined && o[long] === undefined) { o[long] = o[short]; delete o[short]; }
  }
  const base: Member = { name, hp: null, maxHp: null, mp: null, maxMp: null, mv: null, maxMv: null,
    level: num(o.level), here: bool(o.here), extra: {} };
  return mergeVitals(base, o, ["name", "level", "here"]);
}

const groupInfo: Handler = (m, data) => {
  if (Array.isArray(data)) data = { members: data };
  if (!isObj(data)) return null;
  const o = lower(data);
  const members = (Array.isArray(o.members) ? o.members : []).map(memberFrom).filter((x): x is Member => x !== null);
  return done({ ...m, group: { name: str(pick(o, ["groupname", "name"])), leader: str(o.leader), members } }, "group");
};

// ---------------------------------------------------------------- chat

function channelFrom(v: unknown): Channel | null {
  if (typeof v === "string") return v ? { name: v, caption: v, command: null } : null;
  if (!isObj(v)) return null;
  const o = lower(v), name = str(o.name);
  return name === null ? null : { name, caption: str(o.caption) ?? name, command: str(o.command) };
}

const channelList: Handler = (m, data) => {
  if (!Array.isArray(data)) return null;
  const channels = data.map(channelFrom).filter((c): c is Channel => c !== null);
  // channels already heard on but not listed stay known
  for (const c of m.chat.channels) if (!channels.some((x) => x.name === c.name)) channels.push(c);
  return done({ ...m, chat: { ...m.chat, channels } }, "chat");
};

const channelText: Handler = (m, data, opts) => {
  if (!isObj(data)) return null;
  const o = lower(data);
  const text = pick(o, ["text", "msg", "message"]);
  if (typeof text !== "string") return null;
  let channel = str(pick(o, ["channel", "chan"])) ?? "unknown";
  // "tell Jeremy" names the other party; the channel is "tell"
  const tell = channel.match(/^tell\s+\S/i);
  if (tell) channel = "tell";
  const msg: ChatMessage = { seq: m.chat.seq + 1, channel, from: str(pick(o, ["talker", "player", "sender", "from"])), text };
  const limit = opts.chatLimit ?? 500;
  const messages = [...m.chat.messages, msg];
  if (messages.length > limit) messages.splice(0, messages.length - limit);
  const channels = m.chat.channels.some((c) => c.name === channel)
    ? m.chat.channels : [...m.chat.channels, { name: channel, caption: channel, command: null }];
  return { model: { ...m, chat: { channels, messages, seq: msg.seq } }, changed: ["chat"], chat: [msg] };
};

// ---------------------------------------------------------------- dispatch

/** Lowercased GMCP message name to handler. */
const HANDLERS: Record<string, Handler> = {
  "room.info": roomInfo,
  "room.updateexits": roomUpdateExits,
  "room.map": roomText("map"),
  "room.writtenmap": roomText("writtenmap"),
  "room.players": playersList,
  "room.addplayer": playersAdd,
  "room.removeplayer": playersRemove,
  "char.vitals": charVitals,
  "char.maxstats": charMaxStats,
  "char.status": charStatus,
  "char.base": charStatus,
  "char.name": charStatus,
  "char.info": charStatus,
  "char.stats": charStatus,
  "char.worth": charStatus,
  "char.items.list": itemsList,
  "char.items.add": itemsAdd,
  "char.items.remove": itemsRemove,
  "char.items.update": itemsUpdate,
  "group": groupInfo,
  "char.group": groupInfo,
  "char.group.list": groupInfo,
  "group.info": groupInfo,
  "party.info": groupInfo,
  "comm.channel": channelText,
  "comm.channel.text": channelText,
  "comm.channel.list": channelList,
};

/** The message names the normaliser reads, lowercased, in the order a snapshot should be replayed. */
export const MESSAGES: readonly string[] = Object.keys(HANDLERS);

/** Applies one GMCP message. `name` is matched without regard to case; unknown names change nothing. */
export function reduce(model: Model, name: string, data: unknown, opts: Options = {}): Result {
  const key = String(name).toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(HANDLERS, key)) return { model, changed: [], chat: [] };
  const r = HANDLERS[key](model, data, opts);
  if (!r) return { model, changed: [], chat: [] };
  if (r.model.dialect === "generic") {
    const d: Dialect | null = detectGmcp(key, data);
    if (d) r.model = { ...r.model, dialect: d };
  }
  return r;
}

// ---------------------------------------------------------------- MSDP

/**
 * Applies a set of MSDP variables (one update may carry any subset). Tables arrive as objects,
 * values usually as strings.
 */
export function reduceMsdp(model: Model, vars: unknown): Result {
  if (!isObj(vars)) return { model, changed: [], chat: [] };
  const v = lower(vars);
  let m = model;
  const changed = new Set<Role>();

  const vit: Obj = {};
  const vmap: Record<string, string> = { health: "hp", health_max: "maxhp", mana: "mp", mana_max: "maxmp", movement: "mv", movement_max: "maxmv" };
  for (const [from, to] of Object.entries(vmap)) if (v[from] !== undefined) vit[to] = v[from];
  if (Object.keys(vit).length) { m = { ...m, vitals: mergeVitals(m.vitals, vit) }; changed.add("vitals"); }

  const st: Obj = {};
  const smap: Record<string, string> = { character_name: "name", level: "level", class: "class", race: "race", position: "position",
    experience: "experience", experience_max: "experience_max", experience_tnl: "experience_tnl", experience_tnl_max: "experience_tnl_max",
    alignment: "alignment", money: "money", affects: "affects", opponent_level: "opponent_level", opponent_health: "opponent_health",
    opponent_health_max: "opponent_health_max", opponent_strength: "opponent_strength" };
  for (const [from, to] of Object.entries(smap)) if (v[from] !== undefined) st[to] = v[from];
  if (v.opponent_name !== undefined) st.enemy = v.opponent_name;
  if (Object.keys(st).length) {
    let s = mergeStatus(m.status, st);
    if ("enemy" in st || "opponent_health" in st || "opponent_health_max" in st) {
      const h = num(s.extra.opponent_health), max = num(s.extra.opponent_health_max);
      s = { ...s, enemyPct: s.enemy !== null && h !== null && max ? Math.round((h / max) * 100) : null };
    }
    m = { ...m, status: s }; changed.add("status");
  }

  if (isObj(v.room)) {
    const r = lower(v.room);
    const c = lower(r.coords);
    const room = roomFrom({ ...r, coords: undefined, x: c.x, y: c.y, z: c.z });
    delete room.extra.coords;
    m = { ...m, room }; changed.add("room");
  } else {
    // flat variables some servers report instead of the ROOM table
    const flat: Obj = {};
    if (v.room_vnum !== undefined) flat.vnum = v.room_vnum;
    if (v.room_name !== undefined) flat.name = v.room_name;
    if (v.area_name !== undefined) flat.area = v.area_name;
    if (v.room_terrain !== undefined) flat.terrain = v.room_terrain;
    if (v.room_exits !== undefined) flat.exits = v.room_exits;
    if (Object.keys(flat).length) {
      const fresh = roomFrom(flat);
      const prev = m.room && (fresh.id === null || fresh.id === m.room.id) ? m.room : null;
      const room: Room = prev ? {
        ...prev, name: "name" in flat ? fresh.name : prev.name, area: "area" in flat ? fresh.area : prev.area,
        terrain: "terrain" in flat ? fresh.terrain : prev.terrain, exits: "exits" in flat ? fresh.exits : prev.exits,
      } : fresh;
      m = { ...m, room }; changed.add("room");
    }
  }

  if (changed.size && m.dialect === "generic") m = { ...m, dialect: "msdp" };
  return { model: m, changed: [...changed], chat: [] };
}

/** Clears what belongs to a connection (everything but the chat history). */
export function resetSession(model: Model): Model {
  return {
    dialect: "generic", room: null, vitals: emptyVitals(), status: emptyStatus(),
    items: { inv: [], room: [], containers: {} }, players: [], group: { name: null, leader: null, members: [] },
    chat: model.chat,
  };
}
