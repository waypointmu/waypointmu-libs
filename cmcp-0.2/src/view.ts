// SPDX-License-Identifier: GPL-3.0-or-later

// Draws the model through the window manager (waypointmu docs/design/13): the active screen
// context is the "cmcp" screen, framed by the theme's chrome (LCARS elbows, a title band, a
// status strip and a column of the console's screens, the look wpmu's built-in client draws);
// the game text goes where the screen's textport is. Other contexts are docked or floating
// windows per their presentation surface (11), except on a terminal, which shows only the main
// screen as wpmu's built-in client does. Live data goes to the "cmcp" data root and every binding
// is evaluated natively; JavaScript runs only for clicks, control changes and the frame's text.

import { Core } from "./core";
import { Entry } from "./model";
import { CORE_WIDGETS, OPTIONAL_WIDGETS, Pack, PackAction, fallbackScreen, screenRoot, translate } from "./layout";
import { suggestTheme } from "./themes";

const SCREEN = "cmcp";
const FRAME_NODE = "cmcp.frame";
const raw = (): typeof wpmu.ui._raw => wpmu.ui._raw;

interface Shown {
  key: string;
  ctx: number;
  layout: string; // the resolved screen name ("pack/screen" or the fallback)
  title: string;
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
  private frameKey = ""; // the frame's props as last set (JSON), "" when there is none
  /** The ship's state the frame shows: set by the extension from Cobra.Scope and Cobra.Event. */
  scopes = new Map<string, Record<string, unknown> | null>();
  alert = "";
  private noticeText = ""; // the notice the frame shows (06 6.16), until noticeTimer clears it
  private noticeTimer = 0;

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
    this.updateFrame();
  }

  /**
   * Shows a notice in the frame's title band, replacing the one shown: a finished download lingers
   * 5.5 s, a failure 8 s, anything else 5 s (the times wpmu's built-in client keeps its notice line).
   */
  notice(text: string): void {
    this.noticeText = text;
    if (this.noticeTimer) wpmu.timer.cancel(this.noticeTimer);
    const ms = text.startsWith("Downloaded") ? 5500 : /^(Could not|A download|A pack|Pack .* was refused)/.test(text) ? 8000 : 5000;
    this.noticeTimer = wpmu.timer.after(ms, () => {
      this.noticeTimer = 0;
      if (this.noticeText === text) this.noticeText = "";
      this.updateFrame();
    });
    this.updateFrame();
  }

  /** Shows a screen of the active context locally (the menu, /cmcp screen); "" returns to the game's choice. */
  show(name: string): void {
    const a = this.core.model.active();
    if (!a) return;
    if (name) this.screenChoice.set(a.key, name);
    else this.screenChoice.delete(a.key);
    this.render();
  }

  /** Brings the screen in line with the model after a control change. */
  render(): void {
    const m = this.core.model;
    const active = m.active();
    const tty = this.core.kind() === "tty";
    const wanted = (e: Entry): boolean => this.isShownSurface(e) && (e.surface === "screen" ? e === active : !tty);
    for (const [key, s] of this.shown) {
      const e = m.stack.find((x) => x.key === key);
      if (!e || e.ctx !== s.ctx || this.layoutName(e) !== s.layout || !wanted(e)) this.drop(key);
    }
    for (const e of m.stack) {
      if (wanted(e) && !this.shown.has(e.key)) this.open(e, e === active);
    }
    const info = raw().wm.info();
    if (active && this.shown.has(active.key)) {
      if (suggestTheme(active.source.theme ?? this.ship()?.theme)) this.syncState();
      if (info.current !== SCREEN) {
        this.before = info.current;
        raw().wm.show(SCREEN, "");
      }
    } else if (info.current === SCREEN && this.before) {
      raw().wm.show(this.before, "");
    }
    this.updateFrame();
  }

  /** Puts the theme in the alert's state (red, yellow) or back to normal; a theme without that state stays as it is. */
  syncState(): void {
    const level = this.alert === "green" || this.alert === "" ? "normal" : this.alert;
    try {
      wpmu.ui._raw.wm.theme.state(level);
    } catch {
      // no window manager, or the theme has no such state
    }
  }

  private isShownSurface(e: Entry): boolean {
    return e.surface !== "window";
  }

  private layoutName(e: Entry): string {
    return this.screenChoice.get(e.key) || this.core.model.layoutOf(e);
  }

  /** The owner record of the active context's scope (the ship: name, class, theme), if any. */
  private ship(): Record<string, unknown> | undefined {
    const a = this.core.model.active();
    return (a && this.scopes.get(a.scope)) || undefined;
  }

  /** Resolves a layout name to a pack screen: "pack/screen", "by:<field>" or a bare screen name. */
  resolve(e: Entry, name: string): { pack?: Pack; packId?: string; root?: ReturnType<typeof screenRoot>; title: string } {
    const src = e.source;
    let want = name;
    if (want.startsWith("by:")) want = String(src[want.slice(3)] ?? "");
    const title = String(src.title ?? src.name ?? src.id ?? e.key);
    let packId = "";
    let screen = want;
    if (want.includes("/")) [packId, screen] = want.split("/", 2);
    // std.* are the built-in screens (the fallback here); a bare name is looked up in the layout
    // packs only (theme and sound packs hold no screens and are not fetched for it)
    if (!packId && (want === "" || want.startsWith("std."))) return { title };
    const layouts = [...this.core.packs.values()].filter((p) => p.kind === "layout").map((p) => p.id);
    const ids = [...new Set([...(this.core.model.defs?.layouts ?? []).map((l) => l.id), ...layouts])];
    for (const id of packId ? [packId] : ids) {
      const p = this.core.pack(id);
      const s = p?.screens?.[screen];
      if (p && s) return { pack: p, packId: id, root: screenRoot(s), title: String(s.title ?? title) };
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
      const t = translate(r.root, prefix, dataKey, this.cb(), (w) => CORE_WIDGETS.has(w) || w in OPTIONAL_WIDGETS);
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
    // A screen with a textport puts the game text there (the host draws its own text view in the
    // textport's place, "the real text pane"); one without stacks the console under it.
    if (main) raw().wm.tile(SCREEN, "column", hasWidget(root, "textport") ? [w.id] : [w.id, info().console.id]);
    this.shown.set(e.key, { key: e.key, ctx: e.ctx, layout, title: r.title, window: w.id, tree: w.tree, actions, dataKey });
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

  // -- the frame: the theme's chrome around the main screen
  /**
   * The frame's text: a title band (screen, ship, contexts, alert), a status strip (hull,
   * shields, core, lock, alert: the same items wpmu's built-in client shows) and the screens the
   * console may show as the nav column, the shown one current.
   */
  frameProps(): Record<string, unknown> | null {
    const a = this.core.model.active();
    const s = a ? this.shown.get(a.key) : undefined;
    if (!a || !s) return null;
    const alert = this.alertText();
    const ship = this.ship();
    const top = [s.title.toUpperCase()];
    const shipName = String(ship?.name ?? a.source.ship ?? "");
    if (shipName) top.push(shipName.toUpperCase());
    top.push(this.core.model.stack.length + (this.core.model.stack.length === 1 ? " CONTEXT" : " CONTEXTS"));
    if (alert) top.push(alert);
    top.push("TAB: SCREEN KEYS"); // Tab from an empty input line enters the screen's keys
    if (this.noticeText) top.push(this.noticeText);
    // the screen menu as the Go SDK builds it (session screenOptions2): the layouts the context
    // allows (its own list, else its type's, else its own layout), titled from the pack's screens
    const nav: { label: string; show: string }[] = [];
    const t = this.core.model.types()[a.type];
    let allowed = (Array.isArray(a.source.layouts) ? (a.source.layouts as string[]) : (t?.layouts as string[] | undefined)) ?? [];
    if (!allowed.length && a.layout && !a.layout.startsWith("by:")) allowed = [a.layout];
    for (const id of [...new Set(allowed)]) {
      if (!id || id.startsWith("by:")) continue;
      const r = this.resolve(a, id);
      nav.push({ label: String(r.root ? r.title : id.slice(id.indexOf("/") + 1)).toUpperCase(), show: id });
    }
    return { top, bottom: this.statusStrip(alert), nav, current: s.layout };
  }

  private alertText(): string {
    // the ship's alert as the Go SDK keeps it: from the status documents (Core.alert)
    const level = this.core.alert;
    return level && level !== "green" && level !== "normal" ? level.toUpperCase() + " ALERT" : "";
  }

  private statusStrip(alert: string): string[] {
    const d = (pkg: string): Record<string, unknown> | undefined => this.core.model.data.get(pkg) as Record<string, unknown> | undefined;
    const out: string[] = [];
    const hull = d("Space.Damage.Stat")?.hull as Record<string, unknown> | undefined;
    if (hull && typeof hull.cur === "number" && typeof hull.max === "number" && hull.max > 0) out.push(`HULL ${pct(hull.cur / hull.max * 100)}%`);
    const fc = d("Space.Shields")?.facings as Record<string, Record<string, unknown>> | undefined;
    if (fc) {
      const ps = Object.values(fc).map((f) => f?.pct).filter((p): p is number => typeof p === "number");
      if (ps.length) out.push(`SHIELDS ${pct(ps.reduce((x, y) => x + y, 0) / ps.length)}%`);
    }
    const comp = (d("Space.Power")?.components as Record<string, unknown> | undefined)?.pct;
    if (typeof comp === "number") out.push(`CORE ${pct(comp)}%`);
    const cid = d("Ship.Target")?.cid;
    out.push(typeof cid === "number" ? `LOCK ${pct(cid)}` : "LOCK -");
    if (alert) out.push(alert);
    return out;
  }

  private updateFrame(): void {
    const props = this.frameProps();
    const key = props ? JSON.stringify(props) : "";
    if (key === this.frameKey) return;
    this.frameKey = key;
    try {
      raw().wm.frame(SCREEN, props ? { id: FRAME_NODE, widget: "frame", props } : null);
    } catch {
      // no "cmcp" screen yet, or no window manager in this front end
    }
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

function pct(v: number): string {
  return String(Math.round(v));
}

/** Whether a tree has a node of this widget kind. */
export function hasWidget(n: UINode, widget: string): boolean {
  return n.widget === widget || (n.children ?? []).some((c) => hasWidget(c, widget));
}

function setPath(o: Record<string, unknown>, path: string[], v: unknown): void {
  let cur = o;
  for (const k of path.slice(0, -1)) {
    if (cur[k] === null || typeof cur[k] !== "object") cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[path[path.length - 1]] = v;
}
