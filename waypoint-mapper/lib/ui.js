// SPDX-License-Identifier: GPL-3.0-or-later
// The Map window: chrome, the mapview widget and the room menu.

import { MODES, PAGE_ABOVE, PAGE_RADIUS, areaPatch, areaScene, markersFor } from "./scene.js";

const MODE_NAMES = { nodes: "Nodes", plain: "Plain", tiles: "Tiles", rpg: "RPG" };
const COLOURS = [["Terrain", ""], ["Red", "#c0503f"], ["Amber", "#d8a13a"], ["Green", "#4f9d5c"], ["Blue", "#3f7fbf"], ["Violet", "#8a63b8"]];
const DOOR_NAMES = ["no door", "open", "closed", "locked"];

export function createUI({ raw, getMap, actions, art }) {
  let win = null, tree = null;
  let area = null, shown = new Set(), page = null;
  let view = { z: 0, zoom: 1, mode: "nodes", follow: true };
  let here = null, model = null, menuFor = null, routeIds = [], status = "";
  const opts = { art: !!art };

  const cb = (fn) => ({ callback: raw.callback(fn) });
  const btn = (id, text, fn, extra = {}) => ({ id, widget: "button", props: { text, ...extra }, on: { click: cb(fn) } });
  const set = (node, prop, value) => ({ op: "set_prop", node, prop, value });
  const patch = (ops) => { if (ops.length) raw.wm.patch(tree, ops); };
  const map = (fn, ...args) => raw.mapview[fn](tree, "m", ...args);

  // Menu buttons are made once, so their callbacks are not registered again on every right click.
  let menuCb = null;
  function menuActions() {
    if (menuCb) return menuCb;
    const act = (name, ...a) => cb(() => { const id = menuFor; if (id !== null) actions[name](id, ...a); });
    menuCb = {
      walk: act("walk"), lockRoom: act("lockRoom"), remove: act("remove"),
      close: cb(() => closeMenu()),
      undo: cb(() => actions.undo()),
      move: ["w", "n", "s", "e"].map((d) => act("move", d)),
      note: cb((e) => { if (menuFor !== null) actions.note(menuFor, String(e.value?.value ?? e.value ?? "")); }),
      symbol: cb((e) => { if (menuFor !== null) actions.symbol(menuFor, String(e.value?.value ?? e.value ?? "")); }),
      colours: COLOURS.map(([, c]) => act("color", c)),
      exits: new Map(),
    };
    return menuCb;
  }

  function menuNode(r) {
    const a = menuActions();
    const b = (id, text, on) => ({ id, widget: "button", props: { text }, on: { click: on } });
    const exitRows = Object.entries(r.exits).slice(0, 16).map(([k, x]) => {
      if (!a.exits.has(k)) a.exits.set(k, cb(() => { if (menuFor !== null) actions.cycleDoor(menuFor, k); }));
      return b(`menu-exit-${k}`, `Exit ${k}: ${x.locked ? "locked" : DOOR_NAMES[x.door]}`, a.exits.get(k));
    });
    return { id: "menu", widget: "box", props: { title: `${r.name || "Room"}  #${r.id}`, border: "rounded" }, children: [
      { id: "menu-col", widget: "col", children: [
        b("menu-walk", "Walk here", a.walk),
        { id: "menu-note", widget: "input", props: { value: r.note, placeholder: "Note, then Enter" }, on: { submit: a.note } },
        { id: "menu-symbol", widget: "input", props: { value: r.symbol, placeholder: "Symbol, then Enter" }, on: { submit: a.symbol } },
        { id: "menu-colours", widget: "row", children: COLOURS.map(([name], i) => b(`menu-colour-${i}`, name, a.colours[i])) },
        ...exitRows,
        { id: "menu-move", widget: "row", children: [["w", "\u25c0"], ["n", "\u25b2"], ["s", "\u25bc"], ["e", "\u25b6"]].map(([d, t], i) => b(`menu-move-${d}`, t, a.move[i])) },
        b("menu-undo", "Undo", a.undo),
        b("menu-lock", r.locked ? "Unlock room" : "Lock room (routes avoid it)", a.lockRoom),
        b("menu-delete", "Delete room", a.remove),
        b("menu-close", "Close", a.close),
      ] },
    ] };
  }

  function closeMenu() {
    if (menuFor === null) return;
    menuFor = null;
    patch([{ op: "remove", node: "menu" }]);
  }

  function openMenu(id) {
    const r = getMap().get(id);
    if (!r) return;
    closeMenu();
    menuFor = id;
    patch([{ op: "insert", node: "root", index: -1, sub: menuNode(r) }]);
  }

  function header() {
    const r = here === null ? null : getMap().get(here);
    return [
      set("room", "value", r ? `${r.name || "Unnamed room"}  #${r.id}` : "Waiting for a room from the game"),
      set("area", "value", area === null ? "" : area || "Unnamed area"),
      set("floor", "value", `Floor ${view.z}`),
      set("m", "alt", r ? `Map of ${area || "this area"}. You are in ${r.name || "an unnamed room"}. Exits: ${Object.keys(r.exits).join(", ") || "none"}.` : "Map"),
    ];
  }

  const send = (more = {}) => map("view", { z: view.z, zoom: view.zoom, mode: view.mode, ...(view.follow ? { follow: "you" } : {}), ...more });

  function tree0() {
    return { id: "root", widget: "col", children: [
      { id: "head", widget: "row", children: [
        { id: "room", widget: "text", props: { value: "Waiting for a room from the game", live: "polite" } },
        { id: "area", widget: "badge", props: { value: "" } },
      ] },
      { id: "modes", widget: "row", children: MODES.map((m) => btn(`mode-${m}`, MODE_NAMES[m], () => api.mode(m), { state: m === view.mode ? "down" : "up" })) },
      { id: "bar", widget: "row", children: [
        btn("zoom-out", "−", () => api.zoom(1 / 1.25), { tip: "Zoom out" }),
        btn("zoom-in", "+", () => api.zoom(1.25), { tip: "Zoom in" }),
        btn("recentre", "Recentre", () => api.recentre()),
        btn("floor-up", "▲", () => api.floor(1), { tip: "Floor up" }),
        { id: "floor", widget: "text", props: { value: "Floor 0" } },
        btn("floor-down", "▼", () => api.floor(-1), { tip: "Floor down" }),
        btn("stop", "Stop", () => actions.stop(), { tip: "Stop walking" }),
      ] },
      { id: "m", widget: "mapview", props: { alt: "Map", cell: 34, rooms: [], links: [], markers: [], ...(art ? { symbols: art } : {}), style: { grow: 1 } }, on: {
        select: cb((e) => { const id = e.value?.room ?? e.value?.id; if (id) { closeMenu(); actions.walk(String(id)); } }),
        menu: cb((e) => { const id = e.value?.room ?? e.value?.id; if (id) openMenu(String(id)); else closeMenu(); }),
        hover: cb((e) => { actions.preview(e.value?.id ? String(e.value.id) : null); }),
        view: cb((e) => { if (Number.isFinite(e.value?.zoom)) view.zoom = e.value.zoom; }),
      } },
      { id: "status", widget: "text", props: { value: "", live: "polite", wrap: true } },
    ] };
  }

  const api = {
    open() {
      if (win) return;
      win = raw.wm.window({ id: "map", title: "Map", dock: "right", role: "map", hideOnClose: true }, tree0());
      tree = win.tree;
      area = null;
      if (here !== null) api.show(here, model);
    },
    say(text) {
      status = String(text);
      if (win) patch([set("status", "value", status)]);
    },
    status: () => status,
    /** Draws what changed: the player's room, and the rooms in `changed`. */
    show(hereId, m, changed = new Set()) {
      here = hereId;
      model = m;
      if (!win) return;
      const mp = getMap();
      const r = here === null ? null : mp.get(here);
      if (!r) { patch(header()); return; }
      const big = (mp.areas.get(r.area)?.size ?? 0) > PAGE_ABOVE;
      const left = page && (Math.abs(r.x - page.x) > PAGE_RADIUS / 2 || Math.abs(r.y - page.y) > PAGE_RADIUS / 2);
      if (r.area !== area || changed.size > 2000 || (big && (!page || left))) {
        area = r.area;
        page = big && r.x !== null ? { x: r.x, y: r.y } : null;
        const scene = areaScene(mp, area, { ...opts, near: page });
        shown = new Set(scene.rooms.map((x) => x.id));
        map("load", scene);
      } else if (changed.size) {
        const p = areaPatch(mp, area, changed, shown, opts);
        for (const e of p.rooms.set) shown.add(e.id);
        for (const id of p.rooms.remove) shown.delete(id);
        map("patch", p);
      }
      map("markers", markersFor(mp, here, model, opts));
      if (view.follow && r.x !== null) {
        view.z = r.z;
        send({ x: r.x, y: -r.y });
      }
      patch(header());
      if (menuFor !== null && !mp.get(menuFor)) closeMenu();
    },
    refreshMenu() { if (menuFor !== null) openMenu(menuFor); },
    highlight(ids) {
      if (!win || (ids.length === 0 && routeIds.length === 0)) return;
      routeIds = ids;
      map("highlight", ids, { color: "accent" });
    },
    mode(m) {
      if (!MODES.includes(m)) return false;
      view.mode = m;
      actions.modeChanged(m);
      if (win) {
        patch(MODES.map((k) => set(`mode-${k}`, "state", k === m ? "down" : "up")));
        send();
      }
      return true;
    },
    setMode(m) { if (MODES.includes(m)) { view.mode = m; if (win) { patch(MODES.map((k) => set(`mode-${k}`, "state", k === m ? "down" : "up"))); send(); } } },
    zoom(f) {
      view.zoom = Math.min(8, Math.max(0.05, view.zoom * f));
      if (win) send();
    },
    recentre() {
      view.follow = true;
      const r = here === null ? null : getMap().get(here);
      if (!win || !r || r.x === null) return;
      view.z = r.z;
      send({ x: r.x, y: -r.y });
      patch(header());
    },
    floor(d) {
      view.follow = false;
      view.z += d;
      if (!win) return;
      map("view", { z: view.z, zoom: view.zoom, mode: view.mode });
      patch(header());
    },
  };
  return api;
}
