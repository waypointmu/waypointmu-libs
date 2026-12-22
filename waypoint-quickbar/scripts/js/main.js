// SPDX-License-Identifier: GPL-3.0-or-later
// Quick Actions Bar: one bar above the input line with common commands, a compass, the room's exits and whatever other
// packages contribute (waypoint-contrib). It draws nothing itself: the shell's generic button row does, from the item spec
// that model.js builds. What the bar looks like is the theme's (--ui-row-* tokens) and the player's settings.
import * as cairn from "cairn";
import { cairnHost, createStore, supportsFor } from "layout-core";
import { watch } from "waypoint-contrib";
import { POINT, BAR_ID, DEFAULTS, settingsFrom, familyOf, sectionsOf, buildBar, exitsFromRoom, captionFor, cleanCommand, commandList, moveCommand } from "./model.js";
import { createBar } from "./bar.js";

const KEY = "quickbar.settings";
const STYLES = ["", "blocks", "pills"], STYLE_NAME = { "": "the theme's", blocks: "rounded blocks", pills: "pills" };

export function start(api) {
  const store = createStore({ host: cairnHost(cairn) });
  let settings = settingsFrom(null);
  let family = "mud";
  let contributed = [];
  let act = new Map();
  let win = null, picked = "", note = "";

  const send = (line) => { try { api.send(line); } catch (e) { api.log("warn", "not sent: " + ((e && e.message) || e)); } };
  const bar = createBar({
    bar: () => (cairn.client.can("bar") ? cairn.bar : undefined),
    id: BAR_ID,
    log: (l, t) => api.log(l, t),
  });
  const save = () => Promise.resolve(cairn.store.set(KEY, settings)).catch((e) => api.log("warn", "settings not saved: " + e));
  const change = (patch) => { settings = settingsFrom({ ...settings, ...patch }); save(); render(); };

  function run(id) {
    const what = act.get(id);
    if (!what) return;
    if (what.command) send(what.command);
    else if (what.settings) openSettings();
    else if (what.contributed) watcher.click(what.contributed.section, what.contributed.item, send);
  }

  function render() {
    try { render0(); } catch (e) { api.log("warn", "quick bar: " + ((e && e.message) || e)); }
  }
  function render0() {
    const m = store.model();
    const sections = sectionsOf({ settings, family, contributed, fallbackExits: exitsFromRoom(m.room, settings.prefix) });
    const built = buildBar({ sections, settings, caption: captionFor(m.room) });
    act = built.act;
    bar.sync(built.spec, run);
    paint();
  }

  // ---- settings window ------------------------------------------------------------------------------------------
  const onoff = (b) => (b ? "shown" : "hidden");
  const bindings = () => {
    const list = commandList(settings, family);
    return {
      style: "Style: " + STYLE_NAME[settings.style],
      layout: "Many exits: " + (settings.exits.layout === "wrap" ? "wrap to a second line" : "scroll sideways"), caption: "Room line under the bar: " + onoff(settings.caption),
      commandsOn: "Common commands: " + onoff(settings.commands.show), compassOn: "Compass arrows: " + onoff(settings.compass.show), exitsOn: "Named exits: " + onoff(settings.exits.show),
      prefix: settings.prefix,
      cmdnote: picked ? "Picked: " + ((list.find((c) => c.id === picked) || {}).label || "") : "Pick a command, then move, hide or remove it.",
      hide: settings.commands.hidden.includes(picked) ? "Show on bar" : "Move to ... menu", note,
    };
  };
  const paint = () => {
    if (!win) return;
    cairn.layout.publish("Qb", bindings());
    const list = commandList(settings, family);
    const key = JSON.stringify([list.map((c) => [c.id, c.label]), picked, settings.commands.hidden]);
    if (win.key === key) return;
    win.key = key;
    win.cmds.clear();
    for (const c of list) {
      const b = cairn.Button({ id: "cmd:" + c.id, text: (c.icon ? c.icon + " " : "") + c.label + " = " + c.command + (settings.commands.hidden.includes(c.id) ? "  (in the menu)" : ""), role: c.id === picked ? "primary" : "chip" });
      b.on("click", () => { picked = c.id; paint(); });
      win.cmds.add(b);
    }
  };
  const custom = () => commandList(settings, family).map((c) => ({ ...c }));
  const setList = (items) => change({ commands: { ...settings.commands, items } });
  function openSettings() {
    if (win) return;
    cairn.layout.publish("Qb", bindings());
    const layout = cairn.layout.loadSource({ xml: api.read("widgets/quickbar.layout.xml") });
    const at = (id) => layout.root.find("quickbar:" + id);
    win = { layout, cmds: at("cmds"), key: "" };
    const cycle = (list, v) => list[(list.indexOf(v) + 1) % list.length];
    at("style").on("click", () => change({ style: cycle(STYLES, settings.style) }));
    at("layout").on("click", () => change({ exits: { ...settings.exits, layout: settings.exits.layout === "wrap" ? "scroll" : "wrap" } }));
    at("caption").on("click", () => change({ caption: !settings.caption }));
    at("commandsOn").on("click", () => change({ commands: { ...settings.commands, show: !settings.commands.show } }));
    at("compassOn").on("click", () => change({ compass: { show: !settings.compass.show } }));
    at("exitsOn").on("click", () => change({ exits: { ...settings.exits, show: !settings.exits.show } }));
    at("prefix").on("submit", (e) => { change({ prefix: String(e && e.value !== undefined ? e.value : "").replace(/^\s+/, "") }); at("prefix").set({ value: "" }); });
    at("up").on("click", () => picked && setList(moveCommand(custom(), picked, -1)));
    at("down").on("click", () => picked && setList(moveCommand(custom(), picked, 1)));
    at("hide").on("click", () => {
      if (!picked) return;
      const h = new Set(settings.commands.hidden);
      if (!h.delete(picked)) h.add(picked);
      change({ commands: { ...settings.commands, hidden: [...h] } });
    });
    at("remove").on("click", () => { if (picked) { setList(custom().filter((c) => c.id !== picked)); picked = ""; } });
    at("reset").on("click", () => { picked = ""; note = "Standard commands for this game."; change({ commands: { ...DEFAULTS.commands, show: settings.commands.show } }); });
    at("add").on("submit", (e) => {
      // "Score = score | S": label, command, optional icon
      const [lc, icon = ""] = String(e && e.value !== undefined ? e.value : "").split("|");
      const [label, ...cmd] = lc.split("=");
      const used = new Set(custom().map((c) => c.id));
      const c = cleanCommand({ label, command: cmd.join("="), icon }, used);
      note = c ? "Added " + c.label + "." : "Type: Label = command | icon";
      if (c) setList([...custom(), c]);
      at("add").set({ value: "" });
      paint();
    });
    const mine = cairn.wm.window({ id: "waypoint-quickbar", title: "Quick Actions Bar", role: "settings", surface: "float", size: { w: "34%", h: "60%" } }, layout.root);
    mine.on("close", () => { if (win && win.mine === mine) { win.layout.dispose?.(); win = null; note = ""; } });
    win.mine = mine;
    paint();
  }

  // ---- wiring ---------------------------------------------------------------------------------------------------
  const watcher = watch(POINT, (list) => { contributed = list; render(); });
  for (const role of ["room", "status"]) store.on(role, render);
  const learnKind = () => {
    try {
      const got = cairn.session.gameType();
      const set = (g) => { const f = familyOf(g); if (f !== family) { family = f; render(); } };
      if (got && typeof got.then === "function") got.then(set, () => {}); else set(got);
    } catch (e) { /* no gameType: the lower-case commands stay */ }
  };
  api.on("connect", () => {
    learnKind();
    for (const entry of supportsFor()) {
      try { cairn.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
    render();
  });
  try { api.on("disconnect", () => { store.reset(); bar.clear(); }); } catch (e) { /* no disconnect event */ }
  Promise.resolve(cairn.store.get(KEY)).then((saved) => { settings = settingsFrom(saved); render(); }, () => {});
  store.start();
  learnKind();
  render();
}
