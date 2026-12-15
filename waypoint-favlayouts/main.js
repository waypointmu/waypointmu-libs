// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Layouts: named window layouts per world, on wpmu.ui.layouts, wpmu.worlds,
// wpmu.ui.menu.section and wpmu.screen. The pure helpers are exported for the unit tests;
// everything that touches the client is in start().

export const PRESETS = ["Default", "Compact", "Minimal"];
const SUFFIX = " (preset)";
export const presetLayout = (p) => p + SUFFIX;
export const presetOf = (name) => PRESETS.find((p) => presetLayout(p) === name) || null;
export const displayName = (name) => presetOf(name) || name;

const COMPACT_DEPTH = 0.18;
const MAX_RECENT = 5;
const MAX_ITEMS = 8;
// How long after a connection a world gets to say it draws its own GMCP+ screens.
const GPLUS_WAIT_MS = 1500;

/** Why name cannot be a layout of the player's, or "" when it can (the client's rules and ours). */
export function nameProblem(name) {
  if (typeof name !== "string" || !name.trim()) return "Type a name for the layout.";
  if (name !== name.trim()) return "A name cannot start or end with a space.";
  if ([...name].length > 64) return "A name can have up to 64 characters.";
  if (/[\/\\\u0000-\u001f\u007f-\u009f]/.test(name) || name.includes("..")) return 'A name cannot contain slashes, ".." or control characters.';
  if (name.toLowerCase() === "default" || PRESETS.some((p) => p.toLowerCase() === name.toLowerCase()) || presetOf(name)) return "That name belongs to a preset.";
  return "";
}

/** The most recently applied layouts first (up to MAX_RECENT), then the most used, then by name. */
export function rank(names, usage) {
  const u = (n) => usage[n] || { count: 0, last: 0 };
  const byName = (a, b) => displayName(a).localeCompare(displayName(b));
  const recent = names.filter((n) => u(n).last > 0).sort((a, b) => u(b).last - u(a).last || byName(a, b)).slice(0, MAX_RECENT);
  const rest = names.filter((n) => !recent.includes(n)).sort((a, b) => u(b).count - u(a).count || byName(a, b));
  return recent.concat(rest).slice(0, MAX_ITEMS);
}

/** A preset's placement, made from the placement the world has now (one front's profile). */
export function presetProfile(preset, current) {
  const p = JSON.parse(JSON.stringify(current || {}));
  if (preset === "Default") return {};
  if (preset === "Compact") {
    for (const e of Object.values(p.edges || {})) {
      const f = e.depth && e.depth.frac;
      e.depth = { frac: f > 0 ? Math.min(f, COMPACT_DEPTH) : COMPACT_DEPTH };
    }
    return p;
  }
  if (preset === "Minimal") {
    const keys = new Set(Object.keys(p.panels || {}));
    for (const e of Object.values(p.edges || {})) for (const s of e.slots || []) for (const k of s.tabs || []) keys.add(k);
    for (const f of p.floats || []) keys.add(f.key);
    p.panels = p.panels || {};
    for (const k of keys) p.panels[k] = { ...(p.panels[k] || {}), hidden: true, hiddenByUser: true };
    return p;
  }
  throw new Error("no preset " + preset);
}

/** A copy of an exported one-layout document under another name. */
export function renameDoc(doc, from, to) {
  const fronts = doc && doc.profiles && doc.profiles[from];
  if (!fronts) throw new Error("no layout " + from);
  return { version: doc.version, profiles: { [to]: JSON.parse(JSON.stringify(fronts)) } };
}

/** "/favlayouts save Combat" -> {verb: "save", name: "Combat"}; no arguments opens the window. */
export function parseCommand(arg) {
  const m = /^\s*(\S*)\s*(.*?)\s*$/s.exec(arg || "");
  const verb = m[1].toLowerCase();
  if (!verb) return { verb: "manage", name: "" };
  return { verb, name: m[2] };
}

/** Whether a world's own GMCP+ presentation wins over the player's chosen layout. */
export function yields(gplus, anyway) {
  return !anyway && !!gplus && (!!gplus.layout || (gplus.views || []).length > 0);
}

export function sectionSpec({ world, names, usage, applied, apply, open }) {
  return {
    id: "recent",
    title: "Recent",
    items: (world ? rank(names, usage) : []).map((n, i) => ({
      id: "layout-" + i,
      label: displayName(n),
      checked: n === applied,
      hint: world.slice(0, 80),
      run: () => apply(world, n),
    })),
    footer: [
      { id: "save", label: "Save Layout...", run: () => open("save") },
      { id: "load", label: "Load Layout...", run: () => open("load") },
      { id: "manage", label: "Manage Layouts...", run: () => open("manage") },
    ],
  };
}

export async function start() {
  for (const [cap, why] of [
    ["ui:worlds", "keep layouts per world and add Use Layout to a world's settings"],
    ["ui:layout", "save and apply the window layouts you name"],
    ["ui:client", "show your recent layouts in the WaypointMU menu and Quick access"],
  ]) {
    if (!(await wpmu.perm.request(cap, why))) {
      wpmu.log.warn("Waypoint Layouts is off: " + cap + " was not allowed");
      return;
    }
  }

  // {world: the world last worked in, worlds: {name: {applied, usage: {layout: {count, last}}}}}
  let state = { world: "", worlds: {} };
  try {
    const saved = await wpmu.store.kv.get("state");
    if (saved && typeof saved === "object" && saved.worlds) state = saved;
  } catch (e) {
    wpmu.log.warn("layout history is not remembered here: " + e);
  }
  const persist = () => {
    Promise.resolve()
      .then(() => wpmu.store.kv.set("state", state))
      .catch((e) => wpmu.log.warn("layout history was not saved: " + e));
  };
  const of = (world) => (state.worlds[world] ||= { applied: "", usage: {} });
  const list = (world) => wpmu.ui.layouts.list({ world });

  const refresh = () => {
    let names = [];
    const world = state.world;
    if (world) {
      try { names = list(world); } catch (e) { wpmu.log.warn(String(e)); }
    }
    const ws = world ? of(world) : { applied: "", usage: {} };
    wpmu.ui.menu.section.set(sectionSpec({ world, names, usage: ws.usage, applied: ws.applied, apply: runApply, open }));
  };

  const focus = (world) => {
    if (world && world !== state.world) {
      state.world = world;
      persist();
    }
  };

  function apply(world, name) {
    const preset = presetOf(name) || (PRESETS.includes(name) ? name : null);
    if (preset) {
      name = presetLayout(preset);
      let current = {};
      if (preset !== "Default") {
        // what the world shows now, read through a save and an export
        wpmu.ui.layouts.save(name, { world });
        current = wpmu.ui.layouts.export(name, { world }).profiles[name].gui || {};
      }
      wpmu.ui.layouts.import({ version: 1, profiles: { [name]: { gui: presetProfile(preset, current) } } }, { world });
    }
    wpmu.ui.layouts.load(name, { world });
    const ws = of(world);
    ws.applied = name;
    const u = (ws.usage[name] ||= { count: 0, last: 0 });
    u.count++;
    u.last = Date.now();
    state.world = world;
    persist();
    refresh();
  }

  function runApply(world, name) {
    try { apply(world, name); } catch (e) { wpmu.log.error("layout " + displayName(name) + ": " + e); }
  }

  function save(world, name) {
    const bad = nameProblem(name);
    if (bad) throw new Error(bad);
    wpmu.ui.layouts.save(name, { world });
    const ws = of(world);
    ws.applied = name;
    const u = (ws.usage[name] ||= { count: 0, last: 0 });
    u.last = Date.now();
    state.world = world;
    persist();
    refresh();
  }

  function remove(world, name) {
    wpmu.ui.layouts.remove(name, { world });
    const ws = of(world);
    delete ws.usage[name];
    if (ws.applied === name) ws.applied = "";
    if (wpmu.worlds.getField(world, "layout") === name) wpmu.worlds.setField(world, "layout", null);
    persist();
    refresh();
  }

  function rename(world, from, to) {
    const bad = nameProblem(to);
    if (bad) throw new Error(bad);
    if (list(world).includes(to)) throw new Error('This world already has a layout called "' + to + '".');
    wpmu.ui.layouts.import(renameDoc(wpmu.ui.layouts.export(from, { world }), from, to), { world });
    wpmu.ui.layouts.remove(from, { world });
    const ws = of(world);
    if (ws.usage[from]) { ws.usage[to] = ws.usage[from]; delete ws.usage[from]; }
    if (ws.applied === from) ws.applied = to;
    if (wpmu.worlds.getField(world, "layout") === from) wpmu.worlds.setField(world, "layout", to);
    persist();
    refresh();
  }

  // ---- the window: naming, loading, managing ----
  let mode = "manage";
  let screen = false;

  function open(what, world = state.world) {
    mode = what;
    if (!screen) { wpmu.log.warn("this client cannot show the layouts window; use /favlayouts save <name>"); return; }
    wpmu.screen.show("layouts", world).then(
      () => { try { push(world, world); } catch (e) { /* the page asks when it is ready */ } },
      (e) => wpmu.log.warn("layouts window: " + e),
    );
  }

  function view(world) {
    const worlds = wpmu.worlds.list().map((w) => w.name);
    const ws = world ? of(world) : { applied: "", usage: {} };
    return {
      type: "state", mode, world, worlds,
      applied: ws.applied,
      presets: PRESETS.map((p) => ({ name: presetLayout(p), label: p })),
      layouts: world ? list(world).filter((n) => !presetOf(n)).map((n) => ({ name: n, label: n, count: (ws.usage[n] || {}).count || 0 })) : [],
    };
  }

  function push(world, frame, extra = {}) {
    wpmu.screen.post("layouts", { ...view(world), ...extra }, frame);
  }

  function onMessage(m, frame) {
    if (!m || typeof m !== "object") return;
    const world = typeof m.world === "string" && m.world ? m.world : frame || state.world;
    const extra = {};
    try {
      switch (m.op) {
        case "ready": break;
        case "save": save(world, m.name); extra.done = 'Saved "' + m.name + '".'; break;
        case "load": apply(world, m.name); extra.done = 'Using "' + displayName(m.name) + '".'; break;
        case "remove": remove(world, m.name); extra.done = 'Deleted "' + m.name + '".'; break;
        case "rename": rename(world, m.name, m.to); extra.done = 'Renamed to "' + m.to + '".'; break;
        case "export": extra.doc = JSON.stringify(wpmu.ui.layouts.export(m.name, { world }), null, 2); break;
        case "import": {
          const names = wpmu.ui.layouts.import(String(m.doc), { world });
          extra.done = "Imported " + names.join(", ") + ".";
          refresh();
          break;
        }
        default: return;
      }
    } catch (e) {
      extra.error = String((e && e.message) || e);
    }
    push(world, frame, extra);
  }

  function onOpen(arg, world) {
    focus(world);
    refresh();
    const { verb, name } = parseCommand(arg);
    const w = world || state.world;
    try {
      if (verb === "save" && name) return void save(w, name);
      if (verb === "load" && name) return void apply(w, name);
      if ((verb === "rm" || verb === "delete") && name) return void remove(w, name);
    } catch (e) {
      wpmu.log.error("/favlayouts " + verb + ": " + e);
      return;
    }
    open(["save", "load"].includes(verb) ? verb : "manage", w);
  }

  if (wpmu.screen.available()) {
    try {
      wpmu.screen.register({
        id: "layouts", title: "Layouts", page: "layouts.html", command: "favlayouts",
        menu: { path: "Tools", label: "Layouts..." },
        open: onOpen, message: onMessage,
      });
      screen = true;
    } catch (e) {
      wpmu.log.warn("layouts window: " + e);
    }
  }

  // ---- the world's connection settings ----
  wpmu.worlds.fields.register({
    id: "layout", label: "Use Layout", type: "select",
    help: "Applied each time this world connects.",
    options: () => {
      // the dialog does not say which world it edits, so this is every world's layouts
      const names = new Set();
      for (const w of wpmu.worlds.list()) {
        try { for (const n of list(w.name)) if (!presetOf(n)) names.add(n); } catch (e) { /* scripts off there */ }
      }
      return [{ value: "", label: "Keep the last one" },
        ...[...names].sort().map((n) => ({ value: n, label: n })),
        ...PRESETS.map((p) => ({ value: presetLayout(p), label: p + " (preset)" }))];
    },
  });
  wpmu.worlds.fields.register({
    id: "anyway", label: "Use my layout anyway", type: "toggle",
    help: "Apply Use Layout even when the game shows its own GMCP+ screens.",
  });

  const connects = {};
  function onConnected(world) {
    focus(world);
    refresh();
    const want = wpmu.worlds.getField(world, "layout");
    if (!want) return;
    const anyway = wpmu.worlds.getField(world, "anyway") === true;
    const go = () => {
      let gp = null;
      try { gp = wpmu.world.gplus(world); } catch (e) { /* no GMCP+ in this client */ }
      if (yields(gp, anyway)) { wpmu.log.info(world + " shows its own screens; layout " + displayName(want) + " not applied"); return; }
      runApply(world, want);
    };
    if (connects[world]) wpmu.timer.cancel(connects[world]);
    if (anyway) return go();
    connects[world] = wpmu.timer.after(GPLUS_WAIT_MS, () => { delete connects[world]; go(); });
  }

  wpmu.events.on("world.opened", (e) => { focus(e.name); refresh(); });
  wpmu.events.on("world.connected", (e) => onConnected(e.name));
  wpmu.events.on("layout.changed", (e) => {
    // a layout loaded by something else (another package, the client) takes the checkmark too
    if (e.op === "load") of(e.world).applied = e.name;
    if (e.world === state.world) refresh();
  });

  refresh();
}
