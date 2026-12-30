// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Mapper: an automap from GMCP and MSDP room data, drawn in a Map window.

import * as cairn from "cairn";
import { cairnHost, createStore, shouldYield } from "layout-core";
import { MapData, DOOR } from "./lib/mapdata.js";
import { createPersist } from "./lib/persist.js";
import { createTracker } from "./lib/place.js";
import { createWalker } from "./lib/walker.js";
import { parseSpeedwalk } from "./lib/speedwalk.js";
import { importMudlet, exportMudlet } from "./lib/mudlet.js";
import { createUI } from "./lib/ui.js";
import { relayout } from "./lib/relayout.js";
import { route } from "./lib/path.js";
import { compass, direction, exitKey, OFFSETS } from "./lib/dirs.js";

const ART = "art/map-symbols.mudart";

export function start(api) {
  let map = new MapData();
  const getMap = () => map;
  const persist = createPersist({ fs: cairn.fs, timer: cairn.timer, log: { warn: (text) => cairn.log("warn", text) } }, getMap);
  const tracker = createTracker(getMap);
  const store = createStore({ host: cairnHost(cairn) });
  const warn = (e) => api.log("warn", `waypoint-mapper: ${e && e.stack ? `${e}\n${e.stack}` : e}`);

  const send = (command) => {
    tracker.sent(command);
    api.send(command);
  };
  const say = (text) => {
    api.log("info", `mapper: ${text}`);
    try { ui.say(text); } catch (e) { warn(e); }
  };

  let art = null;
  try { if (typeof api.read(ART) === "string") art = ART; } catch { /* drawn without art */ }

  const walker = createWalker({
    getMap, here: () => tracker.here(), send, say, timer: cairn.timer,
    onChange: () => { try { ui.highlight(walker.route()); } catch (e) { warn(e); } },
  });

  let typed = null; // a running /mapper walk: { steps, i, clock }
  function stopTyped() {
    if (!typed) return false;
    cairn.timer.cancel(typed.clock);
    typed = null;
    ui.syncStop();
    return true;
  }
  function speedwalk(text) {
    const p = parseSpeedwalk(text);
    if (p.error) { say(`Nothing sent: ${p.error}.`); return; }
    stopTyped();
    walker.cancel(null);
    typed = { steps: p.steps, i: 0, clock: null };
    const next = () => {
      send(typed.steps[typed.i++]);
      if (typed.i >= typed.steps.length) { typed = null; ui.syncStop(); return; }
      typed.clock = cairn.timer.after(150, next);
    };
    say(`Speedwalk: ${p.steps.length} step${p.steps.length === 1 ? "" : "s"}.`);
    next();
  }

  function after(label) {
    redraw();
    persist.touch();
    if (label) say(label);
  }
  function redraw() {
    ui.show(tracker.here(), store.model(), map.takeChanged());
  }

  let recording = null; // /mapper exit <command>: { from, command, clock }

  const actions = {
    modeChanged(m) { cairn.store.set("mode", m).catch(warn); },
    walk(id) { stopTyped(); walker.start(id); },
    stop() {
      const a = stopTyped(), b = walker.cancel();
      say(a || b ? "Walk cancelled." : "Not walking.");
    },
    note(id, text) { map.edit("note", () => map.update(id, { note: text })); after(text ? "Note saved." : "Note removed."); },
    color(id, color) { map.edit("colour", () => map.update(id, { color })); after("Colour set."); },
    symbol(id, symbol) { map.edit("symbol", () => map.update(id, { symbol: [...symbol].slice(0, 3).join("") })); after("Symbol set."); },
    lockRoom(id) {
      const locked = !map.get(id)?.locked;
      map.edit("lock room", () => map.update(id, { locked }));
      after(locked ? "Room locked: routes will avoid it." : "Room unlocked.");
      ui.refreshMenu();
    },
    cycleDoor(id, key) {
      const x = map.get(id)?.exits[key];
      if (!x) return;
      const door = ((x.locked ? 3 : x.door) + 1) % 4;
      map.edit("door", () => map.setExit(id, key, { door, locked: false }));
      after(`Exit ${key}: ${Object.keys(DOOR)[door] === "none" ? "no door" : Object.keys(DOOR)[door]}.`);
      ui.refreshMenu();
    },
    move(id, d) {
      const r = map.get(id), o = OFFSETS[d];
      if (!r || !o || r.x === null) return;
      map.edit("move room", () => map.update(id, { x: r.x + o[0], y: r.y + o[1], z: r.z + o[2], pos: "user" }));
      after("Room moved.");
    },
    undo() { const what = map.undo(); after(what ? `Undone: ${what}.` : "Nothing to undo."); },
    preview(id) {
      if (walker.walking()) return;
      const from = tracker.here();
      const steps = id !== null && from !== null && map.size < 5000 ? route(map, from, id) : null;
      ui.highlight(steps ? steps.map((s) => s.to) : []);
    },
    remove(id) {
      map.edit("delete room", () => map.remove(id));
      if (tracker.here() === id) tracker.setHere(null);
      after("Room deleted. /mapper undo brings it back.");
    },
  };

  actions.walking = () => walker.walking() || typed !== null;
  const ui = createUI({ raw: cairn.raw(), getMap, actions, art, read: (p) => api.read(p) });

  function pick(text) {
    const t = text.trim();
    if (!t) return tracker.here();
    if (map.get(t)) return t;
    const hits = map.find(t, 10);
    if (hits.length === 1) return hits[0].id;
    say(hits.length ? `Several rooms match: ${hits.map((r) => `#${r.id} ${r.name}`).join(", ")}` : `No room matches "${t}".`);
    return null;
  }
  function room() {
    const id = tracker.here();
    if (id === null || !map.get(id)) { say("The mapper does not know which room you are in yet."); return null; }
    return id;
  }
  const safeName = (name, fallback) => {
    const n = (name || fallback).trim();
    return /^[\w][\w. -]*$/.test(n) ? n : null;
  };

  const commands = {
    async help() {
      say("/mapper walk 3n2e s | goto <room> | stop | find <text> | note <text> | colour <#hex> | symbol <text> | weight <n> [exit] | link <exit> > <room> | unlink <exit> | flag <name> | relayout | lock [exit] | unlock [exit] | door <exit> none|open|closed|locked | exit <command> | move <dir> | here <room> | delete [room] | undo | mode nodes|plain|tiles|rpg | zoom in|out | floor up|down | centre | show | save | export [mudlet] [file] | import <file>");
    },
    async show() { ui.open(); },
    async walk(rest) { speedwalk(rest); },
    async goto(rest) { const id = rest.trim() ? pick(rest) : null; if (id) actions.walk(id); },
    async stop() { actions.stop(); },
    async find(rest) {
      const hits = rest.trim() ? map.find(rest.trim(), 20) : [];
      ui.highlight(hits.map((r) => r.id));
      say(hits.length ? hits.map((r) => `#${r.id} ${r.name}${r.area ? ` (${r.area})` : ""}`).join("\n") : "No rooms found.");
    },
    async note(rest) { const id = room(); if (id) actions.note(id, rest.trim()); },
    async colour(rest) {
      const id = room(), c = rest.trim();
      if (!id) return;
      if (c && !/^#[0-9a-f]{6}$/i.test(c)) { say("A colour is #rrggbb, or nothing for the terrain's colour."); return; }
      actions.color(id, c);
    },
    async color(rest) { return commands.colour(rest); },
    async symbol(rest) { const id = room(); if (id) actions.symbol(id, rest.trim()); },
    async weight(rest) {
      const id = room(), m = /^(\S+)\s*(.*)$/.exec(rest.trim()), n = Number(m?.[1]);
      if (!id) return;
      if (!(n > 0)) { say("Use: /mapper weight <number above 0> [exit]"); return; }
      if (m[2]) {
        if (!map.get(id).exits[exitKey(m[2])]) { say(`This room has no exit "${m[2]}".`); return; }
        map.edit("weight", () => map.setExit(id, m[2], { weight: n }));
        after(`Exit ${m[2]} weight ${n}.`);
        return;
      }
      map.edit("weight", () => map.update(id, { weight: n }));
      after(`Room weight ${n}.`);
    },
    async lock(rest) { lockIt(rest, true); },
    async unlock(rest) { lockIt(rest, false); },
    async door(rest) {
      const id = room();
      const m = /^(.+)\s+(none|open|closed|locked)$/.exec(rest.trim());
      if (!id) return;
      if (!m || !map.get(id).exits[exitKey(m[1])]) { say("Use: /mapper door <exit> none|open|closed|locked"); return; }
      map.edit("door", () => map.setExit(id, m[1], { door: DOOR[m[2]] }));
      after(`Exit ${m[1]}: ${m[2]}.`);
    },
    async exit(rest) {
      const id = room(), command = rest.trim();
      if (!id) return;
      if (!command) { say("Use: /mapper exit <command>, for example /mapper exit enter portal"); return; }
      if (recording) cairn.timer.cancel(recording.clock);
      recording = { from: id, command, clock: cairn.timer.after(10000, () => { recording = null; say(`No new room after "${command}": nothing recorded.`); }) };
      api.send(command);
    },
    async move(rest) {
      const id = room(), d = direction(rest);
      if (!id) return;
      if (!d || !OFFSETS[d]) { say("Use: /mapper move n|ne|e|se|s|sw|w|nw|u|d"); return; }
      actions.move(id, d);
    },
    async link(rest) {
      const id = room();
      if (!id) return;
      const m = /^(.+?)\s*>\s*(.+)$/.exec(rest.trim());
      if (!m) { say("Use: /mapper link <exit or command> > <room number or name>"); return; }
      const to = pick(m[2]);
      if (!to) return;
      map.edit("link", () => map.setExit(id, m[1], { to, ...(direction(m[1]) || compass(m[1]) ? {} : { special: true }) }));
      after(`Exit ${m[1]} leads to #${to}.`);
    },
    async unlink(rest) {
      const id = room(), key = rest.trim();
      if (!id) return;
      if (!key || !map.get(id).exits[exitKey(key)]) { say(`This room has no exit "${key}".`); return; }
      map.edit("unlink", () => map.removeExit(id, key));
      after(`Exit ${key} removed.`);
    },
    async flag(rest) {
      const id = room(), f = rest.trim();
      if (!id) return;
      if (!f) { say(`Flags: ${map.get(id).flags.join(", ") || "none"}`); return; }
      const had = map.get(id).flags.includes(f);
      map.edit("flag", () => map.update(id, { flags: had ? map.get(id).flags.filter((x) => x !== f) : [...map.get(id).flags, f] }));
      after(`Flag ${f} ${had ? "removed" : "set"}.`);
    },
    async relayout() {
      const id = room();
      if (!id) return;
      const moved = map.edit("relayout", () => relayout(map, id));
      after(`${moved} room${moved === 1 ? "" : "s"} moved. /mapper undo puts them back.`);
    },
    async here(rest) {
      const id = pick(rest);
      if (!id) return;
      walker.cancel(null);
      tracker.setHere(id);
      after(`You are in #${id}.`);
    },
    async delete(rest) { const id = rest.trim() ? pick(rest) : room(); if (id) actions.remove(id); },
    async undo() { actions.undo(); },
    async mode(rest) { if (!ui.mode(rest.trim().toLowerCase())) say("Modes: nodes, plain, tiles, rpg."); },
    async zoom(rest) { ui.zoom(rest.trim() === "out" ? 1 / 1.25 : 1.25); },
    async floor(rest) { ui.floor(rest.trim() === "down" ? -1 : 1); },
    async centre() { ui.recentre(); },
    async center() { ui.recentre(); },
    async save() { await persist.flush(); say(`Map saved: ${map.size} rooms.`); },
    async export(rest) {
      const m = /^mudlet\b\s*(.*)$/i.exec(rest.trim());
      const name = safeName(m ? m[1] : rest, m ? "map-mudlet.json" : "map-export.json");
      if (!name) { say("Give a plain file name, for example /mapper export mudlet town.json"); return; }
      await cairn.fs.write(name, JSON.stringify(m ? exportMudlet(map) : map.toJSON()));
      say(`Exported ${map.size} rooms to ${name} in the mapper's folder for this world.`);
    },
    async import(rest) {
      const name = safeName(rest.trim(), "");
      if (!name) { say("Put the file in the mapper's folder for this world, then: /mapper import town.json"); return; }
      let doc;
      try { doc = JSON.parse(await cairn.fs.read(name)); } catch (e) { say(`Cannot read ${name}: ${e.message ?? e}`); return; }
      try {
        if (Array.isArray(doc.areas)) {
          const r = importMudlet(map, doc);
          after(`Imported ${r.rooms} rooms in ${r.areas} areas${r.skipped ? `, ${r.skipped} skipped` : ""}. /mapper undo takes them out.`);
        } else {
          const other = MapData.fromJSON(doc);
          map.edit("import", () => { for (const r of other.rooms.values()) map.add(r); });
          after(`Imported ${other.size} rooms. /mapper undo takes them out.`);
        }
      } catch (e) { say(`Not imported: ${e.message ?? e}`); }
    },
  };

  function lockIt(rest, locked) {
    const id = room();
    if (!id) return;
    const key = rest.trim();
    if (!key) {
      map.edit("lock room", () => map.update(id, { locked }));
      after(locked ? "Room locked: routes will avoid it." : "Room unlocked.");
    } else if (map.get(id).exits[exitKey(key)]) {
      map.edit("lock exit", () => map.setExit(id, key, locked ? { locked: true } : { locked: false, door: map.get(id).exits[exitKey(key)].door === 3 ? 2 : map.get(id).exits[exitKey(key)].door }));
      after(`Exit ${key} ${locked ? "locked" : "unlocked"}.`);
    } else say(`This room has no exit "${key}".`);
  }

  async function command(rest) {
    const t = String(rest ?? "").trim();
    if (!t) { ui.open(); return; }
    const m = /^(\S+)\s*([\s\S]*)$/.exec(t);
    const fn = Object.prototype.hasOwnProperty.call(commands, m[1].toLowerCase()) ? commands[m[1].toLowerCase()] : null;
    if (!fn) { say(`Unknown mapper command "${m[1]}". Try /mapper help.`); return; }
    try { await fn(m[2]); } catch (e) { warn(e); say(String(e.message ?? e)); }
  }

  const optional = (what, fn) => { try { fn(); } catch (e) { warn(`${what}: ${e}`); } };
  // a command's name is a plain word, so the /mapper spelling is taken from the input line
  optional("commands", () => api.on("command", "mapper", (rest) => { command(rest); }));
  // what the player types is also how a game that sends no room numbers is mapped
  optional("input", () => api.on("input", (line) => {
    const m = /^\/mapper(?:\s+([\s\S]*))?$/.exec(line);
    if (m) { command(m[1]); return false; }
    if (tracker.knows(line)) tracker.sent(line);
    return undefined;
  }));
  api.on("connect", () => { tracker.reset(); walker.cancel(null); stopTyped(); });
  api.on("disconnect", () => { walker.cancel(null); stopTyped(); persist.flush().catch(warn); });
  api.on("disable", () => { persist.flush().catch(warn); });
  optional("wrongdir", () => {
    for (const name of ["Room.WrongDir", "room.wrongdir"]) {
      cairn.gmcp.on(name, () => {
        tracker.moveFailed();
        stopTyped();
        walker.failed("the game says there is no exit that way.");
      });
    }
  });

  // The rooms passed through while nobody was watching come as one batch (client API 64) and raise no
  // events. They are put on the map and drawn once; nothing is walked, recorded or said for them.
  let away = false, ready = false, waiting = [];
  function takeAway(rooms) {
    if (!ready) { waiting.push(...rooms); return; }   // the saved map is still loading
    if (!rooms.length || shouldYield("map")) return;
    let placed = false;
    away = true;
    try {
      for (const data of rooms) store.feed("Room.Info", data);
    } finally {
      away = false;
    }
    if (tracker.here() !== null) { ui.open(); redraw(); placed = true; }
    if (placed && map.rev) persist.touch();
  }
  optional("history", () => {
    if (typeof wpmu === "undefined" || !wpmu.history) return;
    wpmu.history.on((h) => {
      try { takeAway(h.gmcp.filter((g) => g.package.toLowerCase() === "room.info").map((g) => g.data)); } catch (e) { warn(e); }
    }, { gmcp: ["Room.Info"] });
  });

  function onRoom(seen) {
    if (!seen || shouldYield("map")) return;
    if (away) { tracker.room(seen); return; }
    const before = tracker.here();
    const res = tracker.room(seen);
    if (!res) return;
    if (recording && res.id !== recording.from) {
      const { from, command: cmd, clock } = recording;
      recording = null;
      cairn.timer.cancel(clock);
      map.edit("record exit", () => map.setExit(from, cmd, { to: res.id, special: true }));
      say(`Recorded: ${cmd} leads to ${map.get(res.id).name || res.id}.`);
    }
    ui.open();
    redraw();
    if (map.rev) persist.touch();
    if (res.id !== before) walker.arrived(res.id);
  }

  Promise.all([persist.load(), cairn.store.get("mode").catch(() => null)]).then(([loaded, mode]) => {
    map = loaded;
    if (typeof mode === "string") ui.setMode(mode);
    store.on("room", (r) => { try { onRoom(r); } catch (e) { warn(e); } });
    store.on("players", () => { if (tracker.here() !== null) redraw(); });
    store.on("group", () => { if (tracker.here() !== null) redraw(); });
    store.start();
    ready = true;
    takeAway(waiting.splice(0));
  }, warn);
}
