// SPDX-License-Identifier: GPL-3.0-or-later

// Draws the model through the window manager (waypointmu docs/design/13): the active screen
// context is the "cmcp" screen (its layout tiled above the game text), other contexts are docked
// or floating windows per their presentation surface (11). Live data goes to the "cmcp" data root
// and every binding is evaluated natively; JavaScript runs only for clicks and control changes.

import { Core } from "./core";
import { Entry } from "./model";
import { Pack, PackAction, fallbackScreen, screenRoot, translate } from "./layout";

const SCREEN = "cmcp";
const raw = (): typeof wpmu.ui._raw => wpmu.ui._raw;

interface Shown {
  key: string;
  ctx: number;
  layout: string; // the resolved screen name ("pack/screen" or the fallback)
  window: string;
  tree: string;
  actions: Map<string, Record<string, PackAction[]>>;
  dataKey: string;
}

export class View {
  private shown = new Map<string, Shown>(); // context key -> what is on screen
  private callback = "";
  private before = ""; // the screen that was showing before CMCP took the main screen
  private seq = 0;
  private ui = new Map<string, Record<string, unknown>>(); // per data key: the screen's $ui state
  private screenChoice = new Map<string, string>(); // per context key: a local "show" (06 6.9)

  constructor(private core: Core) {}

  private cb(): string {
    if (!this.callback) this.callback = raw().callback((e) => this.onEvent(e));
    return this.callback;
  }

  /** Publishes every package document to the "cmcp" data root. */
  publishData(): void {
    const doc: Record<string, unknown> = {};
    for (const [pkg, d] of this.core.model.data) doc[pkg] = d;
    raw().setData("cmcp", doc);
  }

  /** Brings the screen in line with the model after a control change. */
  render(): void {
    const m = this.core.model;
    const live = new Set(m.stack.map((e) => e.key));
    for (const [key, s] of this.shown) {
      const e = m.stack.find((x) => x.key === key);
      if (!live.has(key) || !e || e.ctx !== s.ctx || this.layoutName(e) !== s.layout || !this.isShownSurface(e)) this.drop(key);
    }
    const active = m.active();
    for (const e of m.stack) {
      if (!this.isShownSurface(e)) continue;
      if (e.surface === "screen" && e !== active) continue;
      if (!this.shown.has(e.key)) this.open(e, e === active);
    }
    const info = raw().wm.info();
    if (active && this.shown.has(active.key)) {
      if (info.current !== SCREEN) {
        this.before = info.current;
        raw().wm.show(SCREEN, "");
      }
    } else if (info.current === SCREEN && this.before) {
      raw().wm.show(this.before, "");
    }
  }

  private isShownSurface(e: Entry): boolean {
    return e.surface !== "window";
  }

  private layoutName(e: Entry): string {
    return this.screenChoice.get(e.key) || this.core.model.layoutOf(e);
  }

  /** Resolves a layout name to a pack screen: "pack/screen", "by:<field>" or a bare screen name. */
  resolve(e: Entry, name: string): { pack?: Pack; root?: ReturnType<typeof screenRoot>; title: string } {
    const src = e.source;
    let want = name;
    if (want.startsWith("by:")) want = String(src[want.slice(3)] ?? "");
    const title = String(src.title ?? src.name ?? src.id ?? e.key);
    const ids = [...(this.core.model.defs?.layouts ?? []).map((l) => l.id), ...this.core.packs.keys()];
    let packId = "";
    let screen = want;
    if (want.includes("/")) [packId, screen] = want.split("/", 2);
    for (const id of packId ? [packId] : ids) {
      const p = this.core.pack(id);
      const s = p?.screens?.[screen];
      if (p && s) return { pack: p, root: screenRoot(s), title: String(s.title ?? title) };
    }
    return { title };
  }

  private open(e: Entry, main: boolean): void {
    const name = this.layoutName(e);
    const r = this.resolve(e, name);
    const prefix = `c${++this.seq}.`;
    const dataKey = `cmcp.v${this.seq}`;
    raw().wm.data.set(dataKey, { ctx: { key: e.key, kind: e.type, id: e.source.id ?? null, name: e.source.name ?? null, title: e.source.title ?? null, data: e.source.data ?? {} }, ui: this.ui.get(e.key) ?? {} });
    let root: UINode;
    let actions = new Map<string, Record<string, PackAction[]>>();
    let layout = name;
    if (r.root) {
      const t = translate(r.root, prefix, dataKey, this.cb(), new Set());
      root = t.root;
      actions = t.actions;
    } else {
      root = fallbackScreen(prefix, r.title);
      layout = name || "fallback";
    }
    let spec: Record<string, unknown>;
    if (main) {
      raw().wm.screen(SCREEN);
      spec = { id: "cmcp.main." + this.seq, title: r.title, surface: "tile" };
    } else {
      const t = this.core.model.types()[e.type] ?? { scope: "" };
      const surface = e.surface === "float" ? "float" : "dock";
      spec = { id: "cmcp." + e.key + "." + this.seq, title: r.title, surface, dock: String(t.dock ?? "right") };
    }
    const w = raw().wm.window(spec, root);
    if (main) raw().wm.tile(SCREEN, "column", [w.id, info().console.id]);
    this.shown.set(e.key, { key: e.key, ctx: e.ctx, layout, window: w.id, tree: w.tree, actions, dataKey });
  }

  private drop(key: string): void {
    const s = this.shown.get(key);
    if (!s) return;
    this.shown.delete(key);
    try {
      raw().wm.op(s.window, "close");
    } catch {
      // already gone (its owner or the display closed it)
    }
  }

  /** A packed screen arrived: redraw contexts that were waiting for it on the fallback. */
  packReady(): void {
    for (const [key, s] of this.shown) if (s.layout === "fallback" || !s.actions.size) this.drop(key);
    this.render();
  }

  // -- events: a pack's actions (06 6.9)
  private onEvent(e: UIEventPayload): void {
    for (const s of this.shown.values()) {
      if (s.tree !== e.tree) continue;
      const acts = s.actions.get(e.node)?.[e.name];
      if (!acts) return;
      const locals: Record<string, unknown> = {
        ui: this.ui.get(s.key) ?? {},
        ctx: raw().wm.data.get(s.dataKey + ".ctx"),
        value: e.value,
      };
      if (e.value && typeof e.value === "object" && "row" in (e.value as object)) locals.row = (e.value as { row: unknown }).row;
      for (const a of acts) this.run(s, a, locals);
      return;
    }
  }

  private evalArg(v: unknown, locals: Record<string, unknown>): unknown {
    if (typeof v === "string" && v.startsWith("=")) return raw().cmcpEval(v.slice(1), locals);
    if (Array.isArray(v)) return v.map((x) => this.evalArg(x, locals));
    return v;
  }

  private run(s: Shown, a: PackAction, locals: Record<string, unknown>): void {
    if ("cmd" in a) {
      const args: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(a.args ?? {})) args[k] = this.evalArg(v, locals);
      void this.core.command(a.cmd, args, a.text);
    } else if ("set" in a) {
      if (!a.set.startsWith("ui.")) return;
      const ui = { ...(this.ui.get(s.key) ?? {}) };
      setPath(ui, a.set.slice(3).split("."), this.evalArg(a.to, locals));
      this.ui.set(s.key, ui);
      locals.ui = ui;
      raw().wm.data.set(s.dataKey + ".ui", ui);
    } else if ("sound" in a) {
      wpmu.events.raise("cmcp.sound", "ui", { event: a.sound, params: a.params ?? {} });
    } else if ("show" in a) {
      this.screenChoice.set(s.key, a.show);
      this.render();
    }
  }
}

function info(): ReturnType<typeof wpmu.ui._raw.wm.info> {
  return wpmu.ui._raw.wm.info();
}

function setPath(o: Record<string, unknown>, path: string[], v: unknown): void {
  let cur = o;
  for (const k of path.slice(0, -1)) {
    if (cur[k] === null || typeof cur[k] !== "object") cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[path[path.length - 1]] = v;
}
