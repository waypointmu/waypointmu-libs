// SPDX-License-Identifier: GPL-3.0-or-later
// layout-core for WaypointMU (built from src/ by tools/build.sh; do not edit).

// src/model.ts
var ROLES = ["room", "vitals", "status", "items", "players", "group", "chat"];
var emptyVitals = () => ({ hp: null, maxHp: null, mp: null, maxMp: null, mv: null, maxMv: null, extra: {} });
var emptyStatus = () => ({ name: null, level: null, class: null, race: null, position: null, enemy: null, enemyPct: null, extra: {} });
function createModel() {
  return {
    dialect: "generic",
    room: null,
    vitals: emptyVitals(),
    status: emptyStatus(),
    items: { inv: [], room: [], containers: {} },
    players: [],
    group: { name: null, leader: null, members: [] },
    chat: { channels: [], messages: [], seq: 0 }
  };
}
// src/util.ts
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function lower(v) {
  const out = {};
  if (isObj(v))
    for (const k of Object.keys(v)) {
      if (k.toLowerCase() === "__proto__")
        continue;
      out[k.toLowerCase()] = v[k];
    }
  return out;
}
function num(v) {
  if (typeof v === "number")
    return Number.isFinite(v) ? v : null;
  if (typeof v !== "string")
    return null;
  const s = v.trim().replace(/%$/, "").trim();
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s))
    return null;
  return Number(s);
}
function str(v) {
  if (typeof v === "number" && Number.isFinite(v))
    return String(v);
  return typeof v === "string" && v !== "" ? v : null;
}
function id(v) {
  const s = str(v);
  return s === null || s === "-1" ? null : s;
}
function bool(v) {
  if (typeof v === "boolean")
    return v;
  if (typeof v === "number")
    return v !== 0;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (["1", "true", "yes", "y"].includes(s))
      return true;
    if (["0", "false", "no", "n", ""].includes(s))
      return false;
  }
  return null;
}
function pick(o, keys) {
  for (const k of keys)
    if (o[k] !== undefined && o[k] !== null)
      return o[k];
  return;
}
var DIRS = {
  north: "n",
  south: "s",
  east: "e",
  west: "w",
  northeast: "ne",
  northwest: "nw",
  southeast: "se",
  southwest: "sw",
  "north-east": "ne",
  "north-west": "nw",
  "south-east": "se",
  "south-west": "sw",
  up: "u",
  down: "d",
  i: "in",
  o: "out",
  enter: "in",
  inside: "in",
  outside: "out",
  n: "n",
  s: "s",
  e: "e",
  w: "w",
  ne: "ne",
  nw: "nw",
  se: "se",
  sw: "sw",
  u: "u",
  d: "d",
  in: "in",
  out: "out"
};
function direction(name) {
  const k = name.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(DIRS, k) ? DIRS[k] : name.trim();
}

// src/dialects.ts
var PROFILES = [
  {
    id: "aardwolf",
    title: "Aardwolf",
    supports: ["Char 1", "Room 1", "Comm 1", "group 1"],
    detect(name, data) {
      const o = lower(data);
      switch (name) {
        case "room.info":
          return isObj(o.coord) && "cont" in lower(o.coord);
        case "char.maxstats":
          return "maxmoves" in o;
        case "char.vitals":
          return "mana" in o && "moves" in o;
        case "comm.channel":
          return "chan" in o && "msg" in o;
        case "group":
          return Array.isArray(o.members) && o.members.some((x) => isObj(lower(x).info));
        default:
          return false;
      }
    }
  },
  {
    id: "discworld",
    title: "Discworld",
    supports: ["char.login 1", "char.info 1", "char.vitals 1", "room.info 1", "room.map 1", "room.writtenmap 1"],
    detect(name, data) {
      const o = lower(data);
      if (name === "room.writtenmap")
        return true;
      if (name === "char.vitals")
        return "gp" in o || "burden" in o;
      if (name === "room.info")
        return "identifier" in o;
      return false;
    }
  },
  {
    id: "ire",
    title: "Iron Realms family",
    supports: ["Char 1", "Char.Items 1", "Room 1", "Comm.Channel 1"],
    detect(name, data) {
      const o = lower(data);
      if (name === "room.info")
        return typeof o.coords === "string" && !("coord" in o) && !("doors" in o);
      if (name === "char.vitals")
        return typeof o.hp === "string" && (("ep" in o) || ("wp" in o));
      return false;
    }
  }
];
var GENERIC_SUPPORTS = ["Char 1", "Char.Items 1", "Char.Group 1", "Room 1", "Comm.Channel 1", "Group 1"];
function detectGmcp(name, data) {
  for (const p of PROFILES)
    if (p.detect(name, data))
      return p.id;
  return null;
}
function supportsFor(dialect) {
  const p = PROFILES.find((x) => x.id === dialect);
  if (p)
    return [...p.supports];
  const seen = new Map;
  for (const s of [...GENERIC_SUPPORTS, ...PROFILES.flatMap((x) => [...x.supports])]) {
    if (!seen.has(s.toLowerCase()))
      seen.set(s.toLowerCase(), s);
  }
  return [...seen.values()];
}

// src/normalise.ts
var done = (model, ...changed) => ({ model, changed, chat: [] });
function extras(o, used) {
  const out = {};
  for (const k of Object.keys(o)) {
    if (used.includes(k))
      continue;
    const n = num(o[k]);
    out[k] = n === null ? o[k] : n;
  }
  return out;
}
function exitFrom(v) {
  if (!isObj(v))
    return { to: id(v), door: false, locked: false, closed: false };
  const o = lower(v);
  const flags = Array.isArray(o.flags) ? o.flags.map((f) => String(f).toLowerCase()) : [];
  const name = str(o.name);
  const locked = bool(o.locked) ?? flags.includes("locked");
  const closed = locked || (bool(o.closed) ?? flags.includes("closed"));
  const e = {
    to: id(pick(o, ["to", "id", "num", "vnum"])),
    door: (bool(o.door) ?? false) || name !== null || closed || flags.includes("door"),
    locked,
    closed
  };
  if (name !== null)
    e.name = name;
  if (flags.length)
    e.flags = flags;
  const length = num(o.length);
  if (length !== null && length >= 1)
    e.length = Math.round(length);
  const dir = str(o.dir);
  if (dir)
    e.dir = direction(dir);
  return e;
}
function exitsFrom(v) {
  const out = {};
  if (Array.isArray(v)) {
    for (const d of v)
      if (typeof d === "string" && d)
        out[direction(d)] = exitFrom(null);
  } else if (isObj(v)) {
    for (const k of Object.keys(v)) {
      if (k === "__proto__")
        continue;
      out[direction(k)] = exitFrom(v[k]);
    }
  }
  return out;
}
function detailsFrom(v) {
  if (Array.isArray(v))
    return v.map((x) => String(x)).filter((x) => x !== "");
  if (typeof v === "string")
    return v.split(",").map((x) => x.trim()).filter((x) => x !== "");
  return [];
}
function roomFrom(data) {
  const o = lower(data);
  let x = null, y = null, z = null;
  const extra = extras(o, [
    "num",
    "id",
    "identifier",
    "vnum",
    "name",
    "short",
    "area",
    "zone",
    "x",
    "y",
    "z",
    "coords",
    "coord",
    "terrain",
    "environment",
    "exits",
    "doors",
    "details"
  ]);
  let area = str(pick(o, ["area", "zone"]));
  if (typeof o.coords === "string") {
    const p = o.coords.split(",").map(num);
    if (p.length >= 3) {
      if (p[0] !== null)
        extra.coordArea = p[0];
      x = p[1];
      y = p[2];
      z = p.length >= 4 ? p[3] : null;
      if (p.length >= 5 && p[4] !== null)
        extra.building = p[4];
    }
  }
  if (isObj(o.coord)) {
    const c = lower(o.coord);
    const cid = num(c.id);
    if (cid !== null && cid !== -1)
      extra.coordArea = cid;
    const cont = num(c.cont);
    if (cont !== null)
      extra.continent = cont === 1;
    if (cont === 0) {
      if (num(c.x) !== -1) {
        extra.areaX = num(c.x);
        extra.areaY = num(c.y);
      }
    } else if (cid !== -1) {
      x = num(c.x) ?? x;
      y = num(c.y) ?? y;
      z = num(c.z) ?? z;
    }
  }
  x = num(o.x) ?? x;
  y = num(o.y) ?? y;
  z = num(o.z) ?? z;
  const exits = exitsFrom(o.exits);
  if (isObj(o.doors)) {
    for (const k of Object.keys(o.doors)) {
      const d = direction(k), dv = o.doors[k];
      const info = exitFrom(isObj(dv) ? dv : { name: str(dv) });
      const old = exits[d] ?? exitFrom(null);
      exits[d] = { ...old, door: true, locked: info.locked, closed: info.closed, ...info.name ? { name: info.name } : {} };
    }
  }
  return {
    id: id(pick(o, ["num", "id", "identifier", "vnum"])),
    name: str(pick(o, ["name", "short"])) ?? "",
    area: area ?? "",
    x,
    y,
    z,
    terrain: str(o.terrain) ?? "",
    environment: str(o.environment) ?? "",
    exits,
    details: detailsFrom(o.details),
    extra
  };
}
var roomInfo = (m, data) => {
  if (!isObj(data))
    return null;
  const room = roomFrom(data);
  if (m.room && (m.room.id === room.id || m.room.id === null)) {
    for (const k of ["map", "writtenmap"])
      if (m.room.extra[k] !== undefined && room.extra[k] === undefined)
        room.extra[k] = m.room.extra[k];
  }
  return done({ ...m, room }, "room");
};
var roomUpdateExits = (m, data) => {
  if (!m.room || !isObj(data))
    return null;
  const exits = { ...m.room.exits };
  for (const k of Object.keys(data)) {
    const d = direction(k);
    if (data[k] === null || data[k] === false) {
      delete exits[d];
      continue;
    }
    const e = exitFrom(data[k]);
    exits[d] = { ...e, to: e.to ?? exits[d]?.to ?? null };
  }
  return done({ ...m, room: { ...m.room, exits } }, "room");
};
var roomText = (key) => (m, data) => {
  const room = m.room ?? roomFrom({});
  return done({ ...m, room: { ...room, extra: { ...room.extra, [key]: data } } }, "room");
};
var VITAL_KEYS = {
  hp: ["hp", "health"],
  maxHp: ["maxhp", "max_hp", "hpmax", "maxhealth"],
  mp: ["mp", "mana", "sp", "gp"],
  maxMp: ["maxmp", "maxmana", "max_mp", "max_mana", "mpmax", "maxsp", "maxgp"],
  mv: ["mv", "moves", "movement", "ep", "move"],
  maxMv: ["maxmv", "maxmoves", "max_mv", "maxmovement", "maxep", "maxmove"]
};
function mergeVitals(prev, o, skip = []) {
  const next = { ...prev, extra: { ...prev.extra } };
  const used = [...skip];
  for (const f of Object.keys(VITAL_KEYS)) {
    for (const k of VITAL_KEYS[f]) {
      const n = num(o[k]);
      if (n !== null) {
        next[f] = n;
        used.push(k);
        break;
      }
    }
  }
  Object.assign(next.extra, extras(o, used));
  return next;
}
var charVitals = (m, data) => {
  if (!isObj(data))
    return null;
  return done({ ...m, vitals: mergeVitals(m.vitals, lower(data)) }, "vitals");
};
var charMaxStats = (m, data) => {
  if (!isObj(data))
    return null;
  const o = lower(data);
  const vitals = { ...m.vitals };
  const stats = {};
  for (const k of Object.keys(o)) {
    if (k === "maxhp")
      vitals.maxHp = num(o[k]);
    else if (k === "maxmana")
      vitals.maxMp = num(o[k]);
    else if (k === "maxmoves")
      vitals.maxMv = num(o[k]);
    else
      stats[k] = o[k];
  }
  return done({ ...m, vitals, status: { ...m.status, extra: { ...m.status.extra, ...extras(stats, []) } } }, "vitals", "status");
};
var STATUS_USED = ["name", "level", "class", "race", "pos", "position", "enemy", "enemypct", "target"];
function mergeStatus(prev, o) {
  const s = { ...prev, extra: { ...prev.extra, ...extras(o, STATUS_USED) } };
  if ("name" in o)
    s.name = str(o.name);
  if ("level" in o) {
    const lv = num(o.level) ?? num(String(o.level).match(/^\s*(\d+)/)?.[1]);
    s.level = lv;
    if (num(o.level) === null && o.level !== null)
      s.extra.levelText = o.level;
  }
  if ("class" in o)
    s.class = str(o.class);
  if ("race" in o)
    s.race = str(o.race);
  if ("pos" in o || "position" in o)
    s.position = str(pick(o, ["pos", "position"]));
  if ("enemy" in o) {
    s.enemy = str(o.enemy);
    if (s.enemy === null)
      s.enemyPct = null;
  } else if ("target" in o) {
    s.enemy = o.target === "None" ? null : str(o.target);
  }
  if ("enemypct" in o)
    s.enemyPct = s.enemy === null ? null : num(o.enemypct);
  return s;
}
var charStatus = (m, data) => {
  if (!isObj(data))
    return null;
  return done({ ...m, status: mergeStatus(m.status, lower(data)) }, "status");
};
function itemFrom(v) {
  if (!isObj(v))
    return null;
  const o = lower(v);
  const name = str(o.name);
  const i = str(o.id) ?? name;
  if (i === null)
    return null;
  return { id: i, name: name ?? i, icon: str(o.icon), attrib: str(o.attrib) ?? "" };
}
function withItems(m, location, f) {
  const loc = str(location) ?? "inv";
  const items = { ...m.items };
  if (loc === "inv" || loc === "room")
    items[loc] = f(items[loc]);
  else {
    const key = loc.replace(/^rep/i, "");
    items.containers = { ...items.containers, [key]: f(items.containers[key] ?? []) };
  }
  return done({ ...m, items }, "items");
}
var itemsList = (m, data) => {
  const o = lower(data);
  if (!Array.isArray(o.items))
    return null;
  const list = o.items.map(itemFrom).filter((i) => i !== null);
  return withItems(m, o.location, () => list);
};
var itemsAdd = (m, data) => {
  const o = lower(data), it = itemFrom(o.item);
  if (!it)
    return null;
  return withItems(m, o.location, (l) => [...l.filter((x) => x.id !== it.id), it]);
};
var itemsRemove = (m, data) => {
  const o = lower(data);
  const gone = isObj(o.item) ? itemFrom(o.item)?.id : str(o.item);
  if (!gone)
    return null;
  return withItems(m, o.location, (l) => l.filter((x) => x.id !== gone));
};
var itemsUpdate = (m, data) => {
  const o = lower(data), it = itemFrom(o.item);
  if (!it || !isObj(o.item))
    return null;
  const sent = lower(o.item);
  return withItems(m, o.location, (l) => l.map((x) => x.id !== it.id ? x : {
    id: x.id,
    name: "name" in sent ? it.name : x.name,
    icon: "icon" in sent ? it.icon : x.icon,
    attrib: "attrib" in sent ? it.attrib : x.attrib
  }));
};
function playerFrom(v) {
  if (typeof v === "string")
    return v ? { name: v, fullname: v } : null;
  if (!isObj(v))
    return null;
  const o = lower(v), name = str(o.name);
  return name === null ? null : { name, fullname: str(o.fullname) ?? name };
}
var playersList = (m, data) => {
  if (!Array.isArray(data))
    return null;
  const players = data.map(playerFrom).filter((p) => p !== null);
  return done({ ...m, players }, "players");
};
var playersAdd = (m, data) => {
  const p = playerFrom(data);
  if (!p)
    return null;
  return done({ ...m, players: [...m.players.filter((x) => x.name !== p.name), p] }, "players");
};
var playersRemove = (m, data) => {
  const p = playerFrom(data);
  if (!p)
    return null;
  return done({ ...m, players: m.players.filter((x) => x.name !== p.name) }, "players");
};
function memberFrom(v) {
  if (!isObj(v))
    return null;
  const outer = lower(v);
  const o = { ...outer, ...lower(outer.info) };
  delete o.info;
  const name = str(o.name);
  if (name === null)
    return null;
  for (const [short, long] of [["mhp", "maxhp"], ["mn", "mp"], ["mmn", "maxmp"], ["mmv", "maxmv"], ["lvl", "level"]]) {
    if (o[short] !== undefined && o[long] === undefined) {
      o[long] = o[short];
      delete o[short];
    }
  }
  const base = {
    name,
    hp: null,
    maxHp: null,
    mp: null,
    maxMp: null,
    mv: null,
    maxMv: null,
    level: num(o.level),
    here: bool(o.here),
    extra: {}
  };
  return mergeVitals(base, o, ["name", "level", "here"]);
}
var groupInfo = (m, data) => {
  if (Array.isArray(data))
    data = { members: data };
  if (!isObj(data))
    return null;
  const o = lower(data);
  const members = (Array.isArray(o.members) ? o.members : []).map(memberFrom).filter((x) => x !== null);
  return done({ ...m, group: { name: str(pick(o, ["groupname", "name"])), leader: str(o.leader), members } }, "group");
};
function channelFrom(v) {
  if (typeof v === "string")
    return v ? { name: v, caption: v, command: null } : null;
  if (!isObj(v))
    return null;
  const o = lower(v), name = str(o.name);
  return name === null ? null : { name, caption: str(o.caption) ?? name, command: str(o.command) };
}
var channelList = (m, data) => {
  if (!Array.isArray(data))
    return null;
  const channels = data.map(channelFrom).filter((c) => c !== null);
  for (const c of m.chat.channels)
    if (!channels.some((x) => x.name === c.name))
      channels.push(c);
  return done({ ...m, chat: { ...m.chat, channels } }, "chat");
};
var channelText = (m, data, opts) => {
  if (!isObj(data))
    return null;
  const o = lower(data);
  const text = pick(o, ["text", "msg", "message"]);
  if (typeof text !== "string")
    return null;
  let channel = str(pick(o, ["channel", "chan"])) ?? "unknown";
  const tell = channel.match(/^tell\s+\S/i);
  if (tell)
    channel = "tell";
  const msg = { seq: m.chat.seq + 1, channel, from: str(pick(o, ["talker", "player", "sender", "from"])), text };
  const limit = opts.chatLimit ?? 500;
  const messages = [...m.chat.messages, msg];
  if (messages.length > limit)
    messages.splice(0, messages.length - limit);
  const channels = m.chat.channels.some((c) => c.name === channel) ? m.chat.channels : [...m.chat.channels, { name: channel, caption: channel, command: null }];
  return { model: { ...m, chat: { channels, messages, seq: msg.seq } }, changed: ["chat"], chat: [msg] };
};
var HANDLERS = {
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
  group: groupInfo,
  "char.group": groupInfo,
  "char.group.list": groupInfo,
  "group.info": groupInfo,
  "party.info": groupInfo,
  "comm.channel": channelText,
  "comm.channel.text": channelText,
  "comm.channel.list": channelList
};
var MESSAGES = Object.keys(HANDLERS);
function reduce(model, name, data, opts = {}) {
  const key = String(name).toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(HANDLERS, key))
    return { model, changed: [], chat: [] };
  const r = HANDLERS[key](model, data, opts);
  if (!r)
    return { model, changed: [], chat: [] };
  if (r.model.dialect === "generic") {
    const d = detectGmcp(key, data);
    if (d)
      r.model = { ...r.model, dialect: d };
  }
  return r;
}
function reduceMsdp(model, vars) {
  if (!isObj(vars))
    return { model, changed: [], chat: [] };
  const v = lower(vars);
  let m = model;
  const changed = new Set;
  const vit = {};
  const vmap = { health: "hp", health_max: "maxhp", mana: "mp", mana_max: "maxmp", movement: "mv", movement_max: "maxmv" };
  for (const [from, to] of Object.entries(vmap))
    if (v[from] !== undefined)
      vit[to] = v[from];
  if (Object.keys(vit).length) {
    m = { ...m, vitals: mergeVitals(m.vitals, vit) };
    changed.add("vitals");
  }
  const st = {};
  const smap = {
    character_name: "name",
    level: "level",
    class: "class",
    race: "race",
    position: "position",
    experience: "experience",
    experience_max: "experience_max",
    experience_tnl: "experience_tnl",
    experience_tnl_max: "experience_tnl_max",
    alignment: "alignment",
    money: "money",
    affects: "affects",
    opponent_level: "opponent_level",
    opponent_health: "opponent_health",
    opponent_health_max: "opponent_health_max",
    opponent_strength: "opponent_strength"
  };
  for (const [from, to] of Object.entries(smap))
    if (v[from] !== undefined)
      st[to] = v[from];
  if (v.opponent_name !== undefined)
    st.enemy = v.opponent_name;
  if (Object.keys(st).length) {
    let s = mergeStatus(m.status, st);
    if ("enemy" in st || "opponent_health" in st || "opponent_health_max" in st) {
      const h = num(s.extra.opponent_health), max = num(s.extra.opponent_health_max);
      s = { ...s, enemyPct: s.enemy !== null && h !== null && max ? Math.round(h / max * 100) : null };
    }
    m = { ...m, status: s };
    changed.add("status");
  }
  if (isObj(v.room)) {
    const r = lower(v.room);
    const c = lower(r.coords);
    const room = roomFrom({ ...r, coords: undefined, x: c.x, y: c.y, z: c.z });
    delete room.extra.coords;
    m = { ...m, room };
    changed.add("room");
  } else {
    const flat = {};
    if (v.room_vnum !== undefined)
      flat.vnum = v.room_vnum;
    if (v.room_name !== undefined)
      flat.name = v.room_name;
    if (v.area_name !== undefined)
      flat.area = v.area_name;
    if (v.room_terrain !== undefined)
      flat.terrain = v.room_terrain;
    if (v.room_exits !== undefined)
      flat.exits = v.room_exits;
    if (Object.keys(flat).length) {
      const fresh = roomFrom(flat);
      const prev = m.room && (fresh.id === null || fresh.id === m.room.id) ? m.room : null;
      const room = prev ? {
        ...prev,
        name: "name" in flat ? fresh.name : prev.name,
        area: "area" in flat ? fresh.area : prev.area,
        terrain: "terrain" in flat ? fresh.terrain : prev.terrain,
        exits: "exits" in flat ? fresh.exits : prev.exits
      } : fresh;
      m = { ...m, room };
      changed.add("room");
    }
  }
  if (changed.size && m.dialect === "generic")
    m = { ...m, dialect: "msdp" };
  return { model: m, changed: [...changed], chat: [] };
}
function resetSession(model) {
  return {
    dialect: "generic",
    room: null,
    vitals: emptyVitals(),
    status: emptyStatus(),
    items: { inv: [], room: [], containers: {} },
    players: [],
    group: { name: null, leader: null, members: [] },
    chat: model.chat
  };
}
// src/ansi.ts
var TOKEN = new RegExp("(?:\\x1b\\[|\\u009b)([0-9;:?<=>]*)[ -\\/]*[@-~]" + "|(?:\\x1b\\]|\\u009d)[^\\x07\\x1b\\u009c]*(?:\\x07|\\x1b\\\\|\\u009c)" + "|(?:[\\u241b\\ufffd\\ufffc]|\\\\[uU]001[bB]|\\\\[xX]1[bB]|\\\\033|\\\\e|\\^\\[)\\[([0-9;:]*)([A-Za-z])" + "|\\x1b[ -\\/]*[0-~]", "g");
function walk(s, onText, onSgr) {
  let at = 0;
  TOKEN.lastIndex = 0;
  let m;
  while ((m = TOKEN.exec(s)) !== null) {
    const seq = m[0];
    if (m[3] !== undefined && m[2] === "" && m[3] !== "m") {
      TOKEN.lastIndex = m.index + 1;
      continue;
    }
    if (m.index > at)
      onText(s.slice(at, m.index));
    at = m.index + seq.length;
    if (m[3] !== undefined) {
      if (m[3] === "m")
        onSgr(m[2]);
    } else if (m[1] !== undefined && seq.endsWith("m") && !/[?<=>]/.test(m[1]))
      onSgr(m[1]);
  }
  if (at < s.length)
    onText(s.slice(at));
}
function stripAnsi(s) {
  if (s === "")
    return s;
  let out = "";
  walk(s, (t) => {
    out += t;
  }, () => {});
  return out;
}
var hex = (n) => (n < 16 ? "0" : "") + n.toString(16);
var byte = (v) => v === undefined || !(v >= 0) ? -1 : v > 255 ? -1 : v;
function applySgr(st, raw) {
  const p = raw === "" ? [0] : raw.split(/[;:]/).map((x) => x === "" ? 0 : Number(x));
  for (let i = 0;i < p.length; i++) {
    const c = p[i];
    if (!Number.isFinite(c))
      continue;
    if (c === 0) {
      for (const k of Object.keys(st))
        delete st[k];
    } else if (c === 1)
      st.bold = true;
    else if (c === 2)
      st.dim = true;
    else if (c === 3)
      st.italic = true;
    else if (c === 4)
      st.underline = true;
    else if (c === 7)
      st.inverse = true;
    else if (c === 22) {
      delete st.bold;
      delete st.dim;
    } else if (c === 23)
      delete st.italic;
    else if (c === 24)
      delete st.underline;
    else if (c === 27)
      delete st.inverse;
    else if (c >= 30 && c <= 37)
      st.fg = c - 30;
    else if (c >= 90 && c <= 97)
      st.fg = c - 90 + 8;
    else if (c >= 40 && c <= 47)
      st.bg = c - 40;
    else if (c >= 100 && c <= 107)
      st.bg = c - 100 + 8;
    else if (c === 39)
      delete st.fg;
    else if (c === 49)
      delete st.bg;
    else if (c === 38 || c === 48) {
      const key = c === 38 ? "fg" : "bg";
      if (p[i + 1] === 5) {
        const n = byte(p[i + 2]);
        if (n >= 0)
          st[key] = n;
        i += 2;
      } else if (p[i + 1] === 2) {
        const [r, g, b] = [byte(p[i + 2]), byte(p[i + 3]), byte(p[i + 4])];
        if (r >= 0 && g >= 0 && b >= 0)
          st[key] = "#" + hex(r) + hex(g) + hex(b);
        i += 4;
      } else
        i += 1;
    }
  }
}
function ansiRuns(text) {
  if (typeof text !== "string" || text === "")
    return [];
  const runs = [];
  let st = {}, styled = false, lastKey = "";
  walk(text, (t) => {
    const key = JSON.stringify(st), last = runs[runs.length - 1];
    if (last && key === lastKey) {
      last.text += t;
      return;
    }
    runs.push({ text: t, ...st });
    lastKey = key;
    if (key !== "{}")
      styled = true;
  }, (params) => applySgr(st, params));
  return styled ? runs : [];
}
// src/host.ts
function globalHost() {
  const w = globalThis.wpmu;
  return w ?? {};
}
function safely(host, what, fn) {
  try {
    fn();
  } catch (e) {
    try {
      host.log?.warn?.(`layout-core: ${what}: ${String(e)}`);
    } catch {}
  }
}

// src/store.ts
var ROOTS = ["Room", "Char", "Comm", "Group", "Party"];
var spellings = (r) => [...new Set([r, r.toLowerCase(), r.toUpperCase()])];
var STATE_ROLES = ["room", "vitals", "status", "items", "players", "group", "chat"];
function findPath(tree, name) {
  let cur = tree;
  for (const part of name.split(".")) {
    if (!isObj(cur))
      return;
    const key = Object.keys(cur).find((k) => k.toLowerCase() === part);
    if (key === undefined)
      return;
    cur = cur[key];
  }
  return cur;
}
function createStore(opts = {}) {
  const host = opts.host ?? globalHost();
  const pollMs = opts.pollMs ?? 250;
  const ropts = { chatLimit: opts.chatLimit ?? 500 };
  let m = createModel();
  const listeners = new Map;
  const messageListeners = new Set;
  const handles = [];
  let msdpHandle = null;
  let poll = null;
  let seen = new Map;
  let started = false;
  function publish(changed, chat) {
    for (const role of changed) {
      for (const fn of [...listeners.get(role) ?? []])
        safely(host, `${role} listener`, () => fn(m[role], m));
    }
    for (const msg of chat) {
      for (const fn of [...messageListeners])
        safely(host, "message listener", () => fn(msg, m));
    }
  }
  function take(r) {
    m = r.model;
    publish(r.changed, r.chat);
    return r.changed;
  }
  const feed = (name, data) => take(reduce(m, name, data, ropts));
  const feedMsdp = (vars) => take(reduceMsdp(m, vars));
  function stopPolling() {
    if (poll !== null) {
      host.timer?.cancel?.(poll);
      poll = null;
    }
  }
  function onEvent(...args) {
    const full = args.find((a) => typeof a === "string" && /^gmcp\./.test(a));
    if (!full)
      return;
    stopPolling();
    const path = full.slice(5);
    const own = args.find((a) => a !== null && typeof a === "object");
    const data = own !== undefined ? own : host.gmcp?.get?.(path);
    if (data === undefined || data === null)
      return;
    seen.set(path.toLowerCase(), JSON.stringify(data));
    feed(path, data);
  }
  function readTree() {
    const tree = host.gmcp?.tree?.();
    if (!isObj(tree))
      return;
    for (const name of MESSAGES) {
      const data = findPath(tree, name);
      if (data === undefined || data === null)
        continue;
      const json = JSON.stringify(data);
      if (seen.get(name) === json)
        continue;
      seen.set(name, json);
      feed(name, data);
    }
  }
  function reset() {
    m = resetSession(m);
    publish(STATE_ROLES, []);
  }
  return {
    model: () => m,
    get: (role) => m[role],
    on(role, fn) {
      let set = listeners.get(role);
      if (!set)
        listeners.set(role, set = new Set);
      const entry = (value, model) => fn(value, model);
      set.add(entry);
      safely(host, `${role} listener`, () => fn(m[role], m));
      return () => {
        set.delete(entry);
      };
    },
    onMessage(fn) {
      const entry = (msg, model) => fn(msg, model);
      messageListeners.add(entry);
      return () => {
        messageListeners.delete(entry);
      };
    },
    feed,
    feedMsdp,
    reset,
    start() {
      if (started)
        return;
      started = true;
      seen = new Map;
      if (host.gmcp?.on && host.events?.off) {
        for (const root of ROOTS)
          for (const s of spellings(root))
            handles.push(host.gmcp.on(s, onEvent));
      }
      if (host.events?.on)
        handles.push(host.events.on("connect", reset));
      readTree();
      if (pollMs > 0 && host.timer?.every && host.gmcp?.tree)
        poll = host.timer.every(pollMs, readTree);
      if (host.msdp?.on) {
        const now = host.msdp.get?.();
        if (now !== undefined && now !== null)
          feedMsdp(now);
        msdpHandle = host.msdp.on((vars) => {
          feedMsdp(vars);
        });
      }
    },
    stop() {
      if (!started)
        return;
      started = false;
      stopPolling();
      for (const h of handles.splice(0))
        host.events?.off?.(h);
      if (msdpHandle !== null) {
        host.msdp?.off?.(msdpHandle);
        msdpHandle = null;
      }
    }
  };
}
// src/yield.ts
var KEY = "layout-core:use-my-layout";
var NONE = { active: false, layout: false, roles: new Set };
function parse(v) {
  if (!isObj(v) || bool(v.active) !== true)
    return NONE;
  const roles = new Set;
  if (Array.isArray(v.views))
    for (const view of v.views) {
      const r = isObj(view) ? str(view.role) : null;
      if (r)
        roles.add(r.toLowerCase());
    }
  const l = v.layout;
  return { active: true, layout: l !== undefined && l !== null && l !== false && l !== "", roles };
}
function createYielder(host = globalHost()) {
  let state = NONE;
  let override = false;
  let touched = false;
  let handle = null;
  let generation = 0;
  const watchers = new Set;
  const value = (role) => !override && state.active && (state.layout || state.roles.has(role.toLowerCase()));
  function notify() {
    for (const w of [...watchers]) {
      const v = value(w.role);
      if (v === w.last)
        continue;
      w.last = v;
      safely(host, "yield listener", () => w.fn(v));
    }
  }
  function refresh() {
    const gen = ++generation;
    let v = null;
    try {
      v = host.world?.gplus?.();
    } catch {
      v = null;
    }
    if (isObj(v) && typeof v.then === "function") {
      v.then((x) => {
        if (gen === generation) {
          state = parse(x);
          notify();
        }
      }, () => {
        if (gen === generation) {
          state = NONE;
          notify();
        }
      });
      return;
    }
    state = parse(v);
    notify();
  }
  refresh();
  if (host.events?.on)
    handle = host.events.on("gplus.changed", refresh);
  const kv = host.store?.kv;
  const ready = kv ? Promise.resolve().then(() => kv.get(KEY)).then((v) => {
    if (!touched) {
      override = v === true;
      notify();
    }
  }, () => {}) : Promise.resolve();
  return {
    shouldYield: value,
    onYieldChange(role, fn) {
      const w = { role, last: value(role), fn };
      watchers.add(w);
      return () => {
        watchers.delete(w);
      };
    },
    override: () => override,
    async setOverride(on) {
      touched = true;
      override = on;
      notify();
      if (kv)
        await kv.set(KEY, on);
    },
    ready,
    stop() {
      if (handle !== null) {
        host.events?.off?.(handle);
        handle = null;
      }
      watchers.clear();
    }
  };
}
var shared = null;
function defaultYielder() {
  return shared ??= createYielder();
}
var shouldYield = (role) => defaultYielder().shouldYield(role);
var onYieldChange = (role, fn) => defaultYielder().onYieldChange(role, fn);
// src/cairnhost.ts
function cairnHost(cairn) {
  const can = (a) => cairn.client.can(a);
  const host = {
    timer: { every: (ms, fn) => cairn.timer.every(ms, fn), cancel: (h) => cairn.timer.cancel(h) },
    log: { warn: (text) => cairn.log("warn", text) }
  };
  if (can("gmcp"))
    host.gmcp = { on: (n, fn) => cairn.gmcp.on(n, fn), get: (p) => cairn.gmcp.get(p), tree: () => cairn.gmcp.tree() };
  if (can("msdp"))
    host.msdp = { on: (fn) => cairn.msdp.on(fn), off: (h) => cairn.msdp.off(h), get: () => cairn.msdp.get() };
  if (can("events"))
    host.events = { on: (n, fn) => cairn.events.on(n, fn), off: (h) => cairn.events.off(h) };
  if (can("store"))
    host.store = { kv: { get: (k) => cairn.store.get(k), set: (k, v) => cairn.store.set(k, v) } };
  if (can("worlds"))
    host.world = { gplus: () => cairn.worlds.gplus() };
  return host;
}
// src/widgets.ts
var WIDGET_KINDS = ["log", "text", "bars", "list", "buttons"];

class WidgetSpecError extends Error {
  code = "BAD_OPTION";
}
var SAFE = /^[A-Za-z0-9_-]+$/;
function safeId(id2) {
  return String(id2).replace(/[^A-Za-z0-9_-]/g, "_");
}
var layoutId = (id2) => "cw-" + safeId(id2);
var dataName = (id2) => "CW_" + safeId(id2);
var windowId = (id2) => "widget." + safeId(id2);
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function role(kind, s) {
  const r = s.role === undefined || s.role === "" ? kind : String(s.role);
  if (!/^[a-z][a-z0-9-]*$/.test(r))
    throw new WidgetSpecError(`role "${r}" is not a style role name (lower-case letters, digits, -)`);
  return r;
}
function checkColour(c) {
  if (c !== undefined && c !== "" && !/^[a-z][a-z0-9 -]*$/.test(c)) {
    throw new WidgetSpecError(`colour "${c}" must be the name of a style role such as "mana" or "danger", not a colour value`);
  }
}
function widgetXml(kind, s) {
  if (!WIDGET_KINDS.includes(kind))
    throw new WidgetSpecError(`unknown widget kind ${kind}`);
  const lid = layoutId(s.id);
  const dn = dataName(s.id);
  const title = s.title === undefined || s.title === "" ? s.id : s.title;
  const r = role(kind, s);
  const lines = [];
  const open = (extra) => `    <vbox id="body" weight="1" gap="6px" style="widget ${r}${extra}" label="${esc(title)}">`;
  switch (kind) {
    case "log":
      lines.push(open(""), `      <log id="lines" weight="1" style="messages" label="${esc(title)}" rows="{@${dn}:rows}"/>`, "    </vbox>");
      break;
    case "text":
      lines.push(open(""), `      <label id="text" weight="1" label="${esc(title)}" text="{@${dn}:text}"/>`, "    </vbox>");
      break;
    case "bars": {
      lines.push(open(""), '      <vbox id="bars" gap="4px" style="meters">');
      const seen = new Set;
      for (const b of s.bars ?? []) {
        if (typeof b.id !== "string" || !SAFE.test(b.id))
          throw new WidgetSpecError(`bar id "${b.id}" must be letters, digits, _ or -`);
        if (seen.has(b.id))
          throw new WidgetSpecError(`bar id "${b.id}" is used twice`);
        seen.add(b.id);
        checkColour(b.colour);
        const style = b.colour ? ` style="${esc(b.colour)}"` : "";
        lines.push(`        <gauge id="bar-${b.id}" text="${esc(b.label ?? b.id)}"${style} value="{@${dn}:bars.${b.id}.value}" max="{@${dn}:bars.${b.id}.max}"/>`);
      }
      lines.push("      </vbox>", "    </vbox>");
      break;
    }
    case "list": {
      lines.push(open(""));
      const cols = s.columns ?? [];
      if (cols.length === 0) {
        lines.push(`      <list id="rows" weight="1" style="members" label="${esc(title)}" rows="{@${dn}:rows}"/>`);
      } else {
        lines.push(`      <table id="rows" weight="1" style="members" label="${esc(title)}" rows="{@${dn}:rows}" selectable="true">`);
        for (const c of cols) {
          if (typeof c.key !== "string" || !SAFE.test(c.key))
            throw new WidgetSpecError(`column key "${c.key}" must be letters, digits, _ or -`);
          lines.push(`        <column key="${c.key}" title="${esc(c.title ?? c.key)}"/>`);
        }
        lines.push("      </table>");
      }
      lines.push("    </vbox>");
      break;
    }
    case "buttons": {
      lines.push(open(""));
      const box = s.dock === "top" || s.dock === "bottom" || s.dock === "float" || s.dock === undefined || s.dock === "" ? "hbox" : "vbox";
      lines.push(`      <${box} id="items" gap="4px" style="actions">`);
      (s.items ?? []).forEach((it, i) => {
        if (typeof it.label !== "string" || it.label === "")
          throw new WidgetSpecError(`button ${i + 1} needs a label`);
        const tip = it.tip ? ` tip="${esc(it.tip)}"` : "";
        lines.push(`        <button id="item-${i + 1}" text="${esc(it.label)}"${tip}/>`);
      });
      lines.push(`      </${box}>`, "    </vbox>");
      break;
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<layout xmlns="http://waypointmu.net/gmcp-plus/1" format="1" id="${lid}" version="1.0.0">
  <screen id="${lid}" title="${esc(title)}">
${lines.join(`
`)}
  </screen>
</layout>
`;
}
function widgetDoc(kind, s) {
  switch (kind) {
    case "log":
    case "list":
      return { rows: [] };
    case "text":
      return { text: s.text ?? "" };
    case "bars": {
      const bars = {};
      for (const b of s.bars ?? [])
        bars[b.id] = { value: 0, max: typeof b.max === "number" ? b.max : 100 };
      return { bars };
    }
    default:
      return {};
  }
}

// src/index.ts
var version = "0.1.0";
export {
  windowId,
  widgetXml,
  widgetDoc,
  version,
  supportsFor,
  stripAnsi,
  shouldYield,
  safeId,
  resetSession,
  reduceMsdp,
  reduce,
  onYieldChange,
  layoutId,
  direction,
  detectGmcp,
  defaultYielder,
  dataName,
  createYielder,
  createStore,
  createModel,
  cairnHost,
  ansiRuns,
  WidgetSpecError,
  WIDGET_KINDS,
  ROLES,
  PROFILES,
  MESSAGES
};
