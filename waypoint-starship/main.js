// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Starship: deck plans that map themselves as you walk. Rooms come from plain GMCP
// Room.Info (read through layout-core); alert state, sealed bulkheads and a suggested route come
// from Ship.Status. The window is the client's mapview with the starship tile pack.

import { createStore } from "layout-core";
import { deckLabel, sceneOf, markersOf, sealKey } from "./lib/deck.js";

export function start(api) {
  const raw = wpmu.ui._raw;
  const warn = (e) => api.log("warn", `waypoint-starship: ${e && e.stack ? `${e}\n${e.stack}` : e}`);
  const safe = (fn) => (...a) => { try { return fn(...a); } catch (e) { warn(e); return undefined; } };

  const rooms = new Map();
  const decks = new Map(); // z -> { deck, name }
  let here = null, z = null, model = null;
  let alert = false, sealed = new Set(), route = [];
  let win = null, tree = null, loaded = null, deckKey = "", alertShown = null;
  let mode = "rpg";

  const cb = (fn) => ({ callback: raw.callback(safe(fn)) });
  const set = (node, prop, value) => ({ op: "set_prop", node, prop, value });
  const patch = (ops) => { if (ops.length) raw.wm.patch(tree, ops); };

  // One button per deck that has been visited, and one spare slot for each deck still dark.
  const SLOTS = 8;
  const deckZ = () => [...decks.keys()].sort((a, b) => b - a);
  const slotCb = [];
  function decksNode(list) {
    const buttons = list.slice(0, SLOTS).map((k, i) => {
      slotCb[i] ??= cb(() => { const d = deckZ()[i]; if (d !== undefined) look(d); });
      return { id: `deck-${i}`, widget: "button", props: { text: `${k === z ? "▸ " : ""}${deckLabel(decks.get(k))}` }, on: { click: slotCb[i] } };
    });
    return { id: "decks", widget: "col", layout: { gui: { x: "10px", y: `-${34 * Math.max(1, buttons.length) + 8}px`, w: "172px", h: `${34 * Math.max(1, buttons.length)}px`, gap: "4px" }, tui: { dir: "row", gap: "1c", h: "1c" } }, children: buttons };
  }
  function tree0() {
    return { id: "root", widget: "col", layout: { weight: 1, gui: { dir: "abs" } }, children: [
      { id: "m", widget: "mapview", layout: { weight: 1, gui: { x: "0px", y: "0px" } },
        props: { alt: "Deck plan", cell: 34, rooms: [], links: [], markers: [], mode, pack: "package:tilepack",
          chrome: { title: "Waiting for the ship" }, style: { grow: 1 } },
        on: { mode: cb((e) => { if (e.value?.mode) mode = e.value.mode; }) } },
      decksNode([]),
      { id: "alert", widget: "button", layout: { h: "1c", gui: { x: "-132px", y: "-42px", w: "122px", h: "30px" } },
        props: { text: "Red alert", tip: "Red alert lighting" }, on: { click: cb(() => setAlert(!alert)) } },
    ] };
  }

  function open() {
    if (win) return;
    win = raw.wm.window({ id: "deck", title: "Deck plan", dock: "right", role: "map", hideOnClose: true }, tree0());
    tree = win.tree;
    loaded = null; deckKey = ""; alertShown = null;
  }

  function chrome() {
    const r = here === null ? null : rooms.get(here);
    const d = decks.get(z);
    const label = d ? deckLabel(d) : "";
    const ops = [
      set("m", "chrome", { title: r ? r.name : "Waiting for the ship", subtitle: [alert ? "RED ALERT" : "", label, r?.area ?? ""].filter(Boolean).join("  ·  "), area: label }),
      set("m", "alt", r ? `Deck plan, ${label}. You are in ${r.name}.${alert ? " Red alert." : ""} Exits: ${Object.keys(r.exits).join(", ") || "none"}.` : "Deck plan"),
    ];
    const list = deckZ();
    const key = JSON.stringify([list, z]);
    if (key !== deckKey) {
      deckKey = key;
      ops.push({ op: "remove", node: "decks" }, { op: "insert", node: "root", index: 1, sub: decksNode(list) });
    }
    if (alertShown !== alert) {
      alertShown = alert;
      ops.push(set("alert", "text", alert ? "Stand down" : "Red alert"));
      // the lighting is the renderer's time-of-day tint: evening light is the red end of it
      raw.mapview.effects(tree, "m", { hour: alert ? 19.05 : 13 });
    }
    patch(ops);
  }

  function draw(refit) {
    if (!win || z === null) return;
    const scene = sceneOf(rooms, sealed);
    const json = JSON.stringify(scene);
    if (json !== loaded) { loaded = json; raw.mapview.load(tree, "m", scene); }
    raw.mapview.markers(tree, "m", markersOf(rooms, here, model, alert));
    const r = rooms.get(here);
    if (r && r.z === z) raw.mapview.view(tree, "m", { x: r.x, y: -r.y, z, zoom: 2, mode, follow: "you", fit: true });
    else if (refit) {
      const first = [...rooms.values()].find((x) => x.z === z);
      raw.mapview.view(tree, "m", { x: first ? first.x : 0, y: first ? -first.y : 0, z, zoom: 1.7, mode });
    }
    const onRoute = route.length > 1;
    raw.mapview.highlight(tree, "m", onRoute ? route : [], { color: alert ? "alert" : "accent" });
    chrome();
  }

  function look(to) {
    if (!decks.has(to)) return;
    z = to;
    draw(true);
  }

  function setAlert(on) {
    alert = !!on;
    if (win) draw(false);
  }

  function onRoom(room) {
    if (!room || room.id === null || room.x === null || room.y === null) return;
    const x = room.extra ?? {};
    if (x.deck === undefined && !rooms.size) return; // not a ship
    const exits = {};
    for (const [k, e] of Object.entries(room.exits)) exits[k] = { to: e.to, door: !!e.door, locked: !!e.locked, closed: !!e.closed };
    const rz = room.z ?? 0;
    rooms.set(String(room.id), { id: String(room.id), name: room.name, area: room.area || "", x: room.x, y: room.y, z: rz,
      terrain: room.terrain || "plating", exits, fixtures: Array.isArray(x.fixtures) ? x.fixtures.map(String) : [] });
    decks.set(rz, { deck: x.deck ?? rz, name: x.deckname ?? "" });
    here = String(room.id);
    const i = route.indexOf(here);
    if (i > 0) route = route.slice(i);
    z = rz;
    open();
    draw(false);
  }

  function onShip() {
    const s = wpmu.gmcp.get("Ship.Status");
    if (!s || typeof s !== "object") return;
    alert = String(s.alert ?? "").toLowerCase() === "red";
    sealed = new Set((Array.isArray(s.sealed) ? s.sealed : []).filter(Array.isArray).map(([a, b]) => sealKey(a, b)));
    if (Array.isArray(s.route)) route = s.route.map(String);
    if (win) draw(false);
  }

  function command(rest) {
    const t = String(rest ?? "").trim().toLowerCase();
    open();
    const m = /^deck\s+(\d+)$/.exec(t);
    if (m) {
      const hit = [...decks].find(([, d]) => Number(d.deck) === Number(m[1]));
      if (hit) look(hit[0]); else api.log("info", `ship: deck ${m[1]} has not been mapped yet.`);
    } else if (t === "alert") setAlert(!alert);
    else api.log("info", "/ship deck <number> | alert");
  }
  try {
    api.on("input", (line) => {
      const m = /^\/ship(?:\s+([\s\S]*))?$/.exec(line);
      if (m) { safe(command)(m[1]); return false; }
      return undefined;
    });
  } catch (e) { warn(e); }

  for (const name of ["Ship.Status", "ship.status"]) {
    try { wpmu.gmcp.on(name, safe(onShip)); } catch (e) { warn(e); }
  }
  const store = createStore();
  store.on("room", safe(onRoom));
  for (const role of ["group", "players", "status"]) store.on(role, safe(() => { model = store.model(); if (here !== null && win) draw(false); }));
  store.start();
  model = store.model();
  safe(onShip)();
}
