// SPDX-License-Identifier: GPL-3.0-or-later
// Quick Actions Bar: one bar above the input line with common commands, a compass, the room's exits and whatever other
// packages contribute (waypoint-contrib). It draws nothing itself: the shell's generic button row does, from the item spec
// that model.js builds. What the bar looks like is the theme's (--ui-row-* tokens) and the player's settings, which are the
// package's standard settings (manifest "settings": Package Manager, the package, Settings; /package settings).
import * as cairn from "cairn";
import { cairnHost, createStore, supportsFor } from "layout-core";
import { watch } from "waypoint-contrib";
import { POINT, BAR_ID, settingsFrom, settingsFromFlat, familyOf, sectionsOf, buildBar, exitsFromRoom } from "./model.js";
import { createBar } from "./bar.js";
import { settingsFormSpec, previewOf, writesFor } from "./settingsform.js";

export function start(api) {
  const store = createStore({ host: cairnHost(cairn) });
  let settings = settingsFrom(null);
  let family = "mud";
  let contributed = [];
  let act = new Map();

  const send = (line) => { try { api.send(line); } catch (e) { api.log("warn", "not sent: " + ((e && e.message) || e)); } };
  const bar = createBar({
    bar: () => (cairn.client.can("bar") ? cairn.bar : undefined),
    id: BAR_ID,
    log: (l, t) => api.log(l, t),
  });

  // the standard package settings (wpmu.pkg.settings: the manifest's schema, per world; no cairn wrapper yet)
  const pkgSettings = () => (typeof wpmu !== "undefined" && wpmu.pkg ? wpmu.pkg.settings : null);
  function loadSettings() {
    const s = pkgSettings();
    try { settings = settingsFromFlat(typeof s === "function" ? s() : s); } catch (e) { if (!/not available/i.test(String((e && e.message) || e))) api.log("warn", "quick bar: settings not read: " + ((e && e.message) || e)); } // a client without package settings: the defaults
  }

  function run(id) {
    const what = act.get(id);
    if (!what) return;
    if (what.command) send(what.command);
    else if (what.settings) showSettingsHelp();
    else if (what.contributed) watcher.click(what.contributed.section, what.contributed.item, send);
  }

  // The Settings entry pops up the bar's own settings dialog (cairn.dialog.form: a height slider with a live preview of the
  // bar); a client without form dialogs gets the package's generic settings dialog (cairn.pkg.settings.open), and an older
  // one is told where the settings are.
  const flatSettings = () => { const s = pkgSettings(); try { return (typeof s === "function" ? s() : s) || {}; } catch (e) { return {}; } };
  function generic() {
    try { if (cairn.pkg && cairn.pkg.settings.open()) return; } catch (e) { /* an older client: say where */ }
    const line = "Quick Actions Bar settings: Package Manager, Quick Actions Bar, Settings (or /package settings c/waypointmu/waypoint-quickbar).";
    try { if (typeof wpmu !== "undefined" && wpmu.echo) { wpmu.echo(line); return; } } catch (e) { /* no echo */ }
    api.log("info", line);
  }
  function showSettingsHelp() {
    let shown;
    try {
      const spec = settingsFormSpec(flatSettings(), family);
      spec.onChange = (values, field) => {
        let err = "";
        const s = pkgSettings();
        for (const [key, v] of writesFor(field, values[field])) {
          try { s.set(key, v); } catch (e) { err = String((e && e.message) || e); }
        }
        loadSettings();
        return { errors: { [field]: err }, fields: { preview: previewOf(flatSettings(), family) } };
      };
      shown = cairn.dialog.form(spec);
    } catch (e) { return generic(); } // no form dialogs in this client
    shown.then(undefined, (e) => { if (!/already open/i.test(String((e && e.message) || e))) generic(); });
  }

  function render() {
    try { render0(); } catch (e) { api.log("warn", "quick bar: " + ((e && e.message) || e)); }
  }
  function render0() {
    const m = store.model();
    const sections = sectionsOf({ settings, family, contributed, fallbackExits: exitsFromRoom(m.room, settings.prefix) });
    const built = buildBar({ sections, settings });
    act = built.act;
    bar.sync(built.spec, run);
  }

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
  try {
    const s = pkgSettings();
    if (s && typeof s.on === "function") s.on(() => { loadSettings(); render(); });
  } catch (e) { /* no change events: the settings are read at start */ }
  loadSettings();
  store.start();
  learnKind();
  render();
}
