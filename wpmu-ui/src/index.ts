// SPDX-License-Identifier: GPL-3.0-or-later
//
// wpmu-ui: the object-oriented WaypointMU UI API (waypointmu docs/design/13-ui-api.md).
//
// A WindowManager per world holds Screens, which hold Windows, which hold Elements. The classes
// here are thin handles: window placement, z-order, focus, theme resolution, bindings and layout
// all live in Go (waypointmu/ui and ui/wm) behind the internal wpmu.ui._raw primitives, so every
// language and every display shares one state. Setting a property queues a patch; every handler
// (and every turn of the event loop) flushes its patches as one atomic update per tree. No
// JavaScript runs per frame: bound values are evaluated natively when data changes.
//
// This file is a script library (ruling R6): it is loaded from disk by lang/js, never compiled
// into a binary.

declare const wpmu: any;
declare function queueMicrotask(fn: () => void): void;

const raw = wpmu.ui._raw;

// ---------------------------------------------------------------------------------------------
// Batching: one atomic patch per tree per turn.

const pending = new Map<string, any[]>();
let scheduled = false;

function queue(tree: string, ...ps: any[]): void {
  let l = pending.get(tree);
  if (!l) {
    l = [];
    pending.set(tree, l);
  }
  l.push(...ps);
  if (!scheduled) {
    scheduled = true;
    queueMicrotask(flush);
  }
}

/** Sends every queued patch now, one batch per tree. */
export function flush(): void {
  scheduled = false;
  if (pending.size === 0) return;
  const all = [...pending];
  pending.clear();
  for (const [tree, ps] of all) {
    try {
      raw.wm.patch(tree, ps);
    } catch (e) {
      wpmu.log.error("wpmu-ui: " + String(e));
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Data, computed values and verbs.

/** A computed value: an expression evaluated natively (never JavaScript). */
export class Computed {
  constructor(readonly expr: string, readonly vars: Record<string, string> = {}) {}
}

/** computed("hp / maxhp * 100", { hp: "gmcp:Char.Vitals.hp", maxhp: "gmcp:Char.Vitals.maxhp" }). Names
 * without a source resolve to the element's own props and the vars of its frame or ancestors. */
export function computed(expr: string, vars?: Record<string, string>): Computed {
  return new Computed(expr, vars || {});
}

/** A verb: a command sent as player input when pressed. {name} reads args at the moment of the press. */
export class Verb {
  constructor(readonly template: string, readonly args: Record<string, unknown> = {}) {}
}

export function verb(template: string, args?: Record<string, unknown>): Verb {
  return new Verb(template, args || {});
}

/** Package data, bound with "data:" sources. */
export const data = {
  set(path: string, v: unknown): void {
    flush();
    raw.wm.data.set(path, v);
  },
  get(path: string): unknown {
    return raw.wm.data.get(path);
  },
};

// ---------------------------------------------------------------------------------------------
// Events.

export interface UIEvent {
  type: string;
  target: Element | Window | null;
  value: unknown;
  contact?: unknown;
  item?: unknown;
  command?: string;
  head?: string;
  stopPropagation(): void;
}

type Handler = (e: any) => void;
export type Off = () => void;

const uiToApi: Record<string, string> = { click: "press", pick: "pick", select: "select", change: "change", submit: "submit", toggle: "toggle", resize: "resize", key: "key", link: "link" };
const apiToUi: Record<string, string> = { press: "click" };

let dispatcherId: string | null = null;
function dispatcher(): string {
  if (dispatcherId === null) dispatcherId = raw.callback(onUIEvent);
  return dispatcherId as string;
}

let catalogue: Record<string, string[]> | null = null;
function eventsOf(widget: string): string[] {
  if (catalogue === null) catalogue = raw.catalogue() as Record<string, string[]>;
  return catalogue[widget] || [];
}

const byNode = new Map<string, Element>(); // "tree|node" -> element
const registry = new Map<string, Element>(); // user and generated ids -> element (this package only)

function onUIEvent(e: { tree: string; node: string; name: string; value: unknown }): void {
  const el = byNode.get(e.tree + "|" + e.node) || null;
  let stopped = false;
  const evt: UIEvent = {
    type: uiToApi[e.name] || e.name,
    target: el,
    value: e.value,
    stopPropagation() {
      stopped = true;
    },
  };
  if (evt.type === "pick") evt.contact = e.value;
  if (evt.type === "select") evt.item = e.value;
  let cur: Element | null = el;
  while (cur && !stopped) {
    cur._emit(evt);
    cur = cur.parent;
  }
  if (!stopped) wm._emit(evt);
}

// ---------------------------------------------------------------------------------------------
// Lengths, layout and props.

export type Length = number | string;
export interface Size {
  w?: Length;
  h?: Length;
}

function len(v: Length | undefined): string | undefined {
  if (v === undefined || v === null) return undefined;
  return typeof v === "number" ? `${v}c` : String(v);
}

const layoutKeys = ["size", "min", "max", "grow", "gap", "pad", "overflow", "collapse", "order"];

let seq = 0;

/** The shared base of everything inside a window. */
export class Element {
  readonly id: string;
  readonly kind: string;
  readonly widget: string;
  parent: Container | null = null;
  _tree: string | null = null;
  protected _props: Record<string, any> = {};
  protected _layout: Record<string, any> = {};
  protected _bind: Record<string, string> = {};
  protected _scope: Record<string, string> = {};
  protected _on: Record<string, any> = {};
  protected _handlers = new Map<string, Handler[]>();
  protected _map: Record<string, string>;

  constructor(kind: string, widget: string, props: Record<string, any> = {}, map: Record<string, string> = {}) {
    this.kind = kind;
    this.widget = widget;
    this._map = map;
    this.id = props.id !== undefined ? String(props.id) : `_${kind}${++seq}`;
    registry.set(this.id, this);
    for (const k of Object.keys(props)) {
      if (k !== "id") this._apply(k, props[k]);
    }
  }

  // --- property plumbing ---

  /** Maps an API property to node changes; returns patches when mounted. */
  _apply(k: string, v: any): any[] {
    const ps: any[] = [];
    const id = this.id;
    const setProp = (prop: string, value: any) => {
      if (value instanceof Computed) return bindProp(prop, value);
      if (value === undefined) delete this._props[prop];
      else this._props[prop] = value;
      ps.push({ op: "set_prop", node: id, prop, value: value === undefined ? null : value });
    };
    const bindProp = (prop: string, src: string | Computed) => {
      let path: string;
      if (src instanceof Computed) {
        path = "=" + src.expr;
        if (Object.keys(src.vars).length) {
          Object.assign(this._scope, src.vars);
          this._props.scope = { ...this._scope };
          ps.push({ op: "set_prop", node: id, prop: "scope", value: this._props.scope });
        }
      } else {
        path = src;
      }
      this._bind[prop] = path;
      ps.push({ op: "bind", node: id, prop, value: path });
    };
    const setLayout = () => ps.push({ op: "set_layout", node: id, layout: { ...this._layout } });
    switch (k) {
      case "visible":
        this._layout.hidden = !v;
        setLayout();
        break;
      case "layout":
        for (const lk of Object.keys(v || {})) this._apply(lk, v[lk]).forEach((p) => ps.push(p));
        break;
      case "size":
        if (v?.w !== undefined) this._layout.w = len(v.w);
        if (v?.h !== undefined) this._layout.h = len(v.h);
        setLayout();
        break;
      case "min":
        if (v?.w !== undefined) this._layout.min_w = len(v.w);
        if (v?.h !== undefined) this._layout.min_h = len(v.h);
        setLayout();
        break;
      case "max":
        if (v?.w !== undefined) this._layout.max_w = len(v.w);
        if (v?.h !== undefined) this._layout.max_h = len(v.h);
        setLayout();
        break;
      case "grow":
        this._layout.weight = Number(v);
        setLayout();
        break;
      case "gap":
      case "pad":
        this._layout[k] = len(v);
        setLayout();
        break;
      case "overflow":
      case "collapse":
      case "order":
        this._layout[k] = v;
        setLayout();
        break;
      case "tooltip":
        setProp("tip", v);
        break;
      case "style": {
        const style: Record<string, any> = {};
        for (const sk of Object.keys(v || {})) {
          const sv = v[sk];
          if (sv instanceof Computed || (typeof sv === "string" && /^(gmcp|data|var|cmcp):/.test(sv))) {
            bindProp(sk === "fill" || sk === "color" ? sk : "style_" + sk, sv); // computed styles bind a prop the widget has
          } else {
            style[sk] = sv;
          }
        }
        setProp("style", style);
        break;
      }
      case "variants": {
        const out: Record<string, any> = {};
        for (const vk of Object.keys(v || {})) {
          const o: Record<string, any> = {};
          for (const pk of Object.keys(v[vk] || {})) o[this._map[pk] || pk] = v[vk][pk];
          out[vk] = o;
        }
        setProp("variants", out);
        break;
      }
      case "verb":
        if (v instanceof Verb) this._setVerb(v);
        else setProp("verb", v);
        break;
      default:
        setProp(this._map[k] || k, v);
    }
    return ps;
  }

  _setVerb(v: Verb): void {
    const ev = this.widget === "list" || this.widget === "tree" || this.widget === "table" ? "select" : "click";
    const args: Record<string, unknown> = {};
    for (const k of Object.keys(v.args)) args[k] = v.args[k];
    this._on[ev] = { command: v.template, args };
    if (this._tree) this._replace();
  }

  /** Replaces this node (after a change to its actions). */
  _replace(): void {
    if (this._tree) queue(this._tree, { op: "replace", node: this.id, sub: this._node() });
  }

  _get(k: string): any {
    if (k === "visible") return !this._layout.hidden;
    if (k === "tooltip") return this._props.tip;
    return this._props[this._map[k] || k];
  }

  _set(k: string, v: any): void {
    const ps = this._apply(k, v);
    if (this._tree && ps.length) queue(this._tree, ...ps);
  }

  /** Sets several properties in one patch. */
  set(props: Record<string, any>): this {
    for (const k of Object.keys(props)) this._set(k, props[k]);
    return this;
  }

  /** Binds a property to live data ("gmcp:Char.Vitals.hp", "data:ops.target", "var:x", "cmcp:...")
   * or a computed value; it is evaluated natively whenever the data changes. */
  bind(prop: string, source: string | Computed): this {
    const uiProp = prop === "items" ? this._map.items || "rows" : this._map[prop] || prop;
    let path: string;
    const ps: any[] = [];
    if (source instanceof Computed) {
      path = "=" + source.expr;
      if (Object.keys(source.vars).length) {
        Object.assign(this._scope, source.vars);
        this._props.scope = { ...this._scope };
        ps.push({ op: "set_prop", node: this.id, prop: "scope", value: this._props.scope });
      }
    } else {
      path = source;
    }
    this._bind[uiProp] = path;
    ps.push({ op: "bind", node: this.id, prop: uiProp, value: path });
    if (this._tree) queue(this._tree, ...ps);
    return this;
  }

  unbind(prop: string): this {
    const uiProp = this._map[prop] || prop;
    delete this._bind[uiProp];
    if (this._tree) queue(this._tree, { op: "bind", node: this.id, prop: uiProp, value: "" });
    return this;
  }

  /** Listens to an event (chainable); events bubble from the element through its containers to the
   * window and the WindowManager. off(ev, fn) removes the listener. */
  on(ev: string, fn: Handler): this {
    let l = this._handlers.get(ev);
    if (!l) {
      l = [];
      this._handlers.set(ev, l);
    }
    l.push(fn);
    return this;
  }

  off(ev: string, fn: Handler): this {
    const l = this._handlers.get(ev);
    const i = l ? l.indexOf(fn) : -1;
    if (i >= 0) l!.splice(i, 1);
    return this;
  }

  _emit(e: UIEvent): void {
    for (const fn of this._handlers.get(e.type) || []) fn(e);
  }

  /** Per-display adaptations: { tui: {...}, reader: {...}, narrow: {...}, gui: {...} }, chosen by the engine. */
  variants(v: Record<string, Record<string, any>>): this {
    this._set("variants", v);
    return this;
  }

  /** A transition the renderer runs (no JavaScript per frame). */
  animate(prop: string, to: unknown, ms: number, ease = "ease"): this {
    const anim = { ...(this._props.anim || {}) };
    anim[this._map[prop] || prop] = { to, ms, ease };
    this._set("anim", anim);
    return this;
  }

  /** Unmounts and frees the element. */
  dispose(): void {
    if (this.parent) this.parent.remove(this);
    this._unmount();
    registry.delete(this.id);
  }

  _node(): any {
    const on: Record<string, any> = {};
    for (const ev of eventsOf(this.widget)) on[ev] = { callback: dispatcher() };
    for (const ev of Object.keys(this._on)) on[ev] = { ...(on[ev] || {}), ...this._on[ev] };
    const n: any = { id: this.id, widget: this.widget, props: { ...this._props }, on };
    if (Object.keys(this._bind).length) n.bind = { ...this._bind };
    if (Object.keys(this._layout).length) n.layout = { ...this._layout };
    return n;
  }

  _mount(tree: string): void {
    this._tree = tree;
    byNode.set(tree + "|" + this.id, this);
  }

  _unmount(): void {
    if (this._tree) byNode.delete(this._tree + "|" + this.id);
    this._tree = null;
  }
}

/** Defines get/set accessors that read and patch props. */
function accessors(cls: any, names: string[]): void {
  for (const n of names) {
    Object.defineProperty(cls.prototype, n, {
      get(this: Element) {
        return this._get(n);
      },
      set(this: Element, v: any) {
        this._set(n, v);
      },
      configurable: true,
    });
  }
}
accessors(Element, ["visible", "enabled", "label", "role", "tooltip", "style"]);

export type Child = Element | string | null | undefined | false;

function toElement(c: Child): Element | null {
  if (!c) return null;
  if (typeof c === "string") return Label({ text: c });
  return c;
}

/** A container of elements. */
export class Container extends Element {
  readonly children: Element[] = [];

  add(...cs: Child[]): this {
    for (const c of cs) this.insert(-1, c);
    return this;
  }

  insert(i: number, c: Child): this {
    const el = toElement(c);
    if (!el) return this;
    el.parent = this;
    if (i < 0 || i >= this.children.length) this.children.push(el);
    else this.children.splice(i, 0, el);
    if (this._tree) {
      queue(this._tree, { op: "insert", node: this.id, sub: el._node(), index: i });
      el._mount(this._tree);
    }
    return this;
  }

  remove(c: Element): this {
    const i = this.children.indexOf(c);
    if (i < 0) return this;
    this.children.splice(i, 1);
    c.parent = null;
    if (this._tree) queue(this._tree, { op: "remove", node: c.id });
    c._unmount();
    return this;
  }

  clear(): this {
    for (const c of [...this.children]) this.remove(c);
    return this;
  }

  _node(): any {
    const n = super._node();
    n.children = this.children.map((c) => c._node());
    return n;
  }

  _mount(tree: string): void {
    super._mount(tree);
    for (const c of this.children) c._mount(tree);
  }

  _unmount(): void {
    for (const c of this.children) c._unmount();
    super._unmount();
  }

  /** Finds an element of this package by id, below this container. */
  find<T extends Element = Element>(id: string): T | undefined {
    for (const c of this.children) {
      if (c.id === id) return c as T;
      if (c instanceof Container) {
        const f = c.find<T>(id);
        if (f) return f;
      }
    }
    return undefined;
  }
}

// ---------------------------------------------------------------------------------------------
// Containers.

export function Stack(props: Record<string, any> = {}, ...c: Child[]): Container {
  const { dir, ...rest } = props;
  const s = new Container("stack", "stack", rest);
  s._apply("layout", {});
  (s as any)._layout.dir = dir === "row" ? "row" : "col";
  return s.add(...c);
}

export function Grid(props: Record<string, any> = {}, ...c: Child[]): Container {
  const { cols, ...rest } = props;
  const g = new Container("grid", "grid", rest);
  const n = typeof cols === "number" ? cols : String(cols || "").trim().split(/\s+/).filter(Boolean).length || 2;
  (g as any)._layout.dir = "grid";
  (g as any)._layout.cols = n;
  return g.add(...c);
}

export function Split(props: Record<string, any>, a: Child, b: Child): Container {
  const s = new Container("split", "split", { ...props, dir: props.dir === "column" ? "col" : props.dir || "row" });
  return s.add(a, b);
}

export function Tabs(props: Record<string, any> = {}, ...pages: Child[]): Container {
  return new Container("tabs", "tabs", props).add(...pages);
}

/** Themed chrome around a screen: LCARS elbows, bands and nav pills, or a plain border.
 * Strings in top/bottom are templates: {name} reads the frame's vars (bind("vars", ...)). */
export function Frame(props: Record<string, any> = {}, ...c: Child[]): Container {
  const f = new Container("frame", "frame", props);
  f.on("select", (e: UIEvent) => {
    if (typeof e.value === "string") wm.show(e.value);
  });
  return f.add(...c);
}

// ---------------------------------------------------------------------------------------------
// Widgets.

export class ConsoleElement extends Element {
  private _lines: string[] = [];
  /** Appends a line (spans and links are kept by the renderer). */
  append(line: string): this {
    this._lines.push(String(line));
    const max = Number(this._props.max || 1000);
    if (this._lines.length > max) this._lines = this._lines.slice(-max);
    this._set("lines", [...this._lines]);
    return this;
  }
  clear(): this {
    this._lines = [];
    this._set("lines", []);
    return this;
  }
}

export function Console(p: Record<string, any> = {}): ConsoleElement {
  return new ConsoleElement("console", "console", p, { scrollback: "max" });
}

export function Label(p: Record<string, any> = {}): Element {
  return new Element("label", "label", p);
}

export function Gauge(p: Record<string, any> = {}): Element {
  const { vertical, ...rest } = p;
  const g = new Element("gauge", "gauge", { value: 0, ...rest });
  if (vertical) g._apply("orient", "v");
  return g;
}

export function Button(p: Record<string, any> = {}): Element {
  const { role, ...rest } = p;
  const b = new Element("button", "button", rest);
  if (role) b._apply("style", { ...(rest.style || {}), fill: role });
  return b;
}

export function Input(p: Record<string, any> = {}): Element {
  return new Element("input", "input", p);
}

function rows(items: any, item: any): any {
  if (!Array.isArray(items)) return items;
  return items.map((it) => (typeof item === "function" ? { text: String(item(it)), value: it } : it));
}

/** A list. `item` is a field name (for bound items: the engine shows it) or a function (static items). */
export function List(p: Record<string, any> = {}): Element {
  const { items, item, verbFor, title, ...rest } = p;
  const l = new Element("list", "list", { rows: rows(items || [], item), ...rest }, { items: "rows" });
  if (typeof item === "string") l._apply("columns", [item]);
  if (title) l._apply("label", title);
  if (typeof verbFor === "function") throw new Error("List verbFor is a template like 'look {id}': it runs natively, not as JavaScript");
  if (verbFor) l._setVerb(new Verb(String(verbFor)));
  return l;
}

export function Tree(p: Record<string, any> = {}): Element {
  const { items, item, ...rest } = p;
  return new Element("tree", "tree", { nodes: rows(items || [], item), ...rest }, { items: "nodes" });
}

export function Table(p: Record<string, any> = {}): Element {
  const { items, ...rest } = p;
  return new Element("table", "table", { rows: items || [], ...rest }, { items: "rows" });
}

export function Map_(p: Record<string, any> = {}): Element {
  return new Element("map", "map", p);
}

export function Radar(p: Record<string, any> = {}): Element {
  return new Element("radar", "radar", p);
}

export function Image(p: Record<string, any>): Element {
  if (!p || !p.alt) throw new Error("Image needs alt text");
  return new Element("image", "image", p);
}

export function Scene(p: Record<string, any>): Element {
  return new Element("scene", "scene", { alt: "", ...p });
}

export function Editor(p: Record<string, any> = {}): Element {
  return new Element("editor", "editor", p, { language: "lang" });
}

export function Menubar(menus: any[]): Element {
  return new Element("menubar", "menubar", { menus });
}

export function Statusbar(segments: any[]): Element {
  return new Element("statusbar", "statusbar", { segments });
}

export function Elbow(p: Record<string, any> = {}): Element {
  return new Element("elbow", "elbow", p);
}

export function Band(p: Record<string, any> = {}): Element {
  return new Element("band", "band", p);
}

accessors(Element, ["text", "value", "max", "items", "fill", "color", "placeholder", "contacts", "lines", "src", "alt"]);

// ---------------------------------------------------------------------------------------------
// Windows.

export type Surface = "tile" | "dock" | "float" | "tab" | "overlay" | "fullscreen" | "window";

export interface WindowOptions {
  id?: string;
  title?: string;
  surface?: Surface;
  dock?: "left" | "right" | "top" | "bottom";
  tabGroup?: string;
  size?: Size;
  min?: Size;
  max?: Size;
  at?: { x: Length; y: Length };
  resizable?: boolean;
  closable?: boolean;
  minimisable?: boolean;
  snap?: boolean;
  role?: string;
  label?: string;
  variants?: Record<string, Partial<WindowOptions>>;
}

function specOf(o: WindowOptions): any {
  const size = (s?: Size) => (s ? { w: len(s.w), h: len(s.h) } : undefined);
  const spec: any = { ...o, size: size(o.size), min: size(o.min), max: size(o.max) };
  if (o.at) spec.at = { x: len(o.at.x), y: len(o.at.y) };
  if (o.variants) {
    spec.variants = {};
    for (const k of Object.keys(o.variants)) spec.variants[k] = specOf(o.variants[k] as WindowOptions);
  }
  return spec;
}

/** A window: a container with a surface, z-order and focus, managed by the WindowManager. */
export class Window extends Container {
  windowId: string;
  private _opts: WindowOptions;

  constructor(opts: WindowOptions, existing?: { id: string; tree: string }) {
    super("window", "stack", { id: "root" });
    registry.delete("root");
    (this as any)._layout.dir = "col";
    this._opts = { ...opts };
    this.windowId = existing ? existing.id : opts.id || "";
    if (existing) this._mount(existing.tree);
  }

  _open(): this {
    flush();
    const r = raw.wm.window(specOf(this._opts), this._node());
    this.windowId = r.id;
    this._mount(r.tree);
    windows.set(this.windowId, this);
    return this;
  }

  private _info(): any {
    return (raw.wm.info().windows as any[]).find((w) => w.id === this.windowId) || {};
  }

  get title(): string {
    return this._info().title;
  }
  set title(t: string) {
    raw.wm.op(this.windowId, "title", t);
  }
  get surface(): Surface {
    return this._info().surface;
  }
  set surface(s: Surface) {
    raw.wm.op(this.windowId, "surface", s);
  }
  get z(): number {
    return this._info().z;
  }

  minimise(): void {
    raw.wm.op(this.windowId, "minimise");
  }
  restore(): void {
    raw.wm.op(this.windowId, "restore");
  }
  maximise(): void {
    raw.wm.op(this.windowId, "maximise");
  }
  raise(): void {
    raw.wm.op(this.windowId, "raise");
  }
  focus(head?: string): void {
    raw.wm.focus(this.windowId, head || "");
  }
  dockTo(edge: "left" | "right" | "top" | "bottom"): void {
    raw.wm.op(this.windowId, "dock", edge);
  }
  float(at?: { x: Length; y: Length }): void {
    raw.wm.op(this.windowId, "float", at ? { x: len(at.x), y: len(at.y) } : null);
  }
  tabWith(other: Window): void {
    raw.wm.op(this.windowId, "tab", other.windowId);
  }
  close(): void {
    flush();
    raw.wm.op(this.windowId, "close");
  }

  /** Window variants change its surface, dock or size per display. */
  variants(v: Record<string, Record<string, any>>): this {
    this._opts.variants = v as any;
    raw.wm.op(this.windowId, "spec", specOf(this._opts));
    return this;
  }

  _closed(): void {
    windows.delete(this.windowId);
    this._unmount();
    this._emit({ type: "close", target: this, value: null, stopPropagation() {} });
  }
}

const windows = new Map<string, Window>();

// ---------------------------------------------------------------------------------------------
// Screens.

/** A named arrangement, like a space: an optional frame and a tiling root. */
export class Screen {
  private _frame: Container | null = null;
  constructor(readonly name: string) {}

  get frame(): Container | null {
    return this._frame;
  }
  set frame(f: Container | null) {
    flush();
    if (this._frame) this._frame._unmount();
    this._frame = f;
    const tree = raw.wm.frame(this.name, f ? f._node() : null);
    if (f && tree) {
      f._mount(tree);
      f._set("current", wm.current.name);
    }
  }

  /** Sets the tiling root: windows in a row or a column (the console may be one of them). */
  tile(dir: "row" | "column", ...ws: Window[]): this {
    flush();
    raw.wm.tile(this.name, dir === "row" ? "row" : "column", ws.map((w) => w.windowId));
    return this;
  }

  get windows(): Window[] {
    return (raw.wm.info().windows as any[]).filter((w) => w.screen === this.name && windows.has(w.id)).map((w) => windows.get(w.id)!);
  }

  dispose(): void {
    this.frame = null;
  }
}

// ---------------------------------------------------------------------------------------------
// Themes.

export interface ThemeSpec {
  name: string;
  roles?: Record<string, string>;
  fonts?: Record<string, string>;
  shapes?: Record<string, string>;
  sounds?: Record<string, string>;
  states?: Record<string, Record<string, string>>;
  inset?: [number, number, number, number];
}

/** A theme: role colours, fonts, shapes, sounds and named states ("normal", "red"). */
export class Theme {
  constructor(readonly name: string) {}
  private _get(): any {
    return raw.wm.theme.get(this.name);
  }
  get roles(): Record<string, string> {
    return this._get().roles;
  }
  get fonts(): Record<string, string> {
    return this._get().fonts;
  }
  get shapes(): Record<string, string> {
    return this._get().shapes;
  }
  get sounds(): Record<string, string> {
    return this._get().sounds;
  }
  get states(): Record<string, Record<string, string>> {
    return this._get().states;
  }
  /** The world's theme state; setting it swaps the palette everywhere at once (red alert). */
  get state(): string {
    return raw.wm.theme.get().state;
  }
  set state(s: string) {
    flush();
    raw.wm.theme.state(s);
  }
  /** A new theme with parts of this one replaced. */
  extend(over: Partial<ThemeSpec> & { name?: string }): Theme {
    const name = over.name || this.name + "-" + ++seq;
    return new Theme(raw.wm.theme.extend(this.name, name, over));
  }
}

export const themes = {
  lcars: new Theme("lcars"),
  plain: new Theme("plain"),
  register(t: ThemeSpec): Theme {
    return new Theme(raw.wm.theme.register(t));
  },
};

// ---------------------------------------------------------------------------------------------
// The WindowManager.

const screens = new Map<string, Screen>();

/** One per world, shared by every display. */
export class WindowManager {
  private _handlers = new Map<string, Handler[]>();
  private _subscribed = false;
  private _console: Window | null = null;

  /** The game text: always present, never removable. */
  get console(): Window {
    if (!this._console) {
      const c = raw.wm.info().console;
      this._console = new Window({ id: c.id }, c);
      windows.set(c.id, this._console);
    }
    return this._console;
  }

  get theme(): Theme {
    return new Theme(raw.wm.theme.get().current);
  }

  setTheme(t: Theme | string): void {
    flush();
    raw.wm.theme.set(typeof t === "string" ? t : t.name);
  }

  /** Creates or returns a screen; build runs once, when it is created. */
  screen(name: string, build?: (s: Screen) => void): Screen {
    let s = screens.get(name);
    if (!s) {
      raw.wm.screen(name);
      s = new Screen(name);
      screens.set(name, s);
      if (build) build(s);
    }
    return s;
  }

  /** Switches the visible screen (for one display, or all). */
  show(s: Screen | string, head?: string): void {
    flush();
    const name = typeof s === "string" ? s : s.name;
    raw.wm.show(name, head || "");
    for (const sc of screens.values()) if (sc.frame) sc.frame._set("current", name);
  }

  get current(): Screen {
    const name = raw.wm.info().current;
    return screens.get(name) || new Screen(name);
  }

  /** Opens a window on the current screen. */
  window(opts: WindowOptions, ...children: Child[]): Window {
    const w = new Window(opts);
    w.add(...children);
    return w._open();
  }

  /** Finds an element or window of this package by id. */
  find<T = Element>(id: string): T | undefined {
    if (id === "console") return this.console as unknown as T;
    return ((windows.get(id) as unknown) || (registry.get(id) as unknown)) as T | undefined;
  }

  get heads(): any[] {
    return raw.wm.info().heads || [];
  }

  /** WM events (screen, focus, theme, head) and element events that bubbled up. */
  on(ev: string, fn: Handler): Off {
    this._subscribe();
    let l = this._handlers.get(ev);
    if (!l) {
      l = [];
      this._handlers.set(ev, l);
    }
    l.push(fn);
    return () => {
      const i = l!.indexOf(fn);
      if (i >= 0) l!.splice(i, 1);
    };
  }

  _subscribe(): void {
    if (this._subscribed) return;
    this._subscribed = true;
    raw.wm.on((e: any) => this._wmEvent(e));
  }

  _wmEvent(e: any): void {
    if (e.kind === "window" && e.detail === "close") {
      const w = windows.get(e.window);
      if (w) w._closed();
    }
    this._emit({ type: e.kind, target: null, value: e, head: e.head, stopPropagation() {} });
  }

  _emit(e: UIEvent): void {
    for (const fn of this._handlers.get(e.type) || []) fn(e);
  }

  /** Runs fn and sends its changes as one batch now (every handler already is one). */
  batch(fn: () => void): void {
    fn();
    flush();
  }
}

export const wm = new WindowManager();
wm._subscribe();

// ---------------------------------------------------------------------------------------------
// Workspaces: one full-screen environment for both front ends (11).

export interface WorkspaceSpec {
  id?: string;
  title: string;
  menus?: { label: string; items: { label: string; key?: string; command?: string; sep?: boolean }[] }[];
  panes: any;
  status?: Element | { id?: string; text: string }[];
}

export class Workspace {
  private _handlers = new Map<string, Handler[]>();
  readonly elements: Element[] = [];
  constructor(readonly tree: string) {}

  on(ev: string, fn: Handler): Off {
    let l = this._handlers.get(ev);
    if (!l) {
      l = [];
      this._handlers.set(ev, l);
    }
    l.push(fn);
    return () => {
      const i = l!.indexOf(fn);
      if (i >= 0) l!.splice(i, 1);
    };
  }

  _event(e: { name: string; value: any }): void {
    const type = e.name.replace(/^workspace\./, "");
    const evt: any = { type, value: e.value, command: type === "command" ? e.value : undefined };
    for (const fn of this._handlers.get(type) || []) fn(evt);
  }

  find<T extends Element = Element>(id: string): T | undefined {
    return registry.get(id) as T | undefined;
  }

  status(id: string, text: string): void {
    raw.workspace.call(this.tree, "status", id, text);
  }
  set title(t: string) {
    raw.workspace.call(this.tree, "title", t);
  }
  enable(command: string, on: boolean): void {
    raw.workspace.call(this.tree, "enable", command, on);
  }
  focus(pane: string): void {
    raw.workspace.call(this.tree, "focus", pane);
  }
  close(): void {
    raw.workspace.call(this.tree, "close");
  }
  prompt(label: string, def = ""): Promise<string | null> {
    flush();
    return new Promise((resolve) => raw.workspace.call(this.tree, "prompt", label, def, (v: string, ok: boolean) => resolve(ok ? v : null)));
  }
  confirm(text: string): Promise<boolean> {
    flush();
    return new Promise((resolve) => raw.workspace.call(this.tree, "confirm", text, (ok: boolean) => resolve(ok)));
  }
}

function paneOf(p: any, els: Element[]): any {
  if (p.element) {
    els.push(p.element);
    return { id: p.id, node: (p.element as Element)._node() };
  }
  return {
    id: p.id || "",
    dir: p.dir === "column" ? "col" : p.dir || "row",
    sizes: (p.children || []).map((c: any) => len(c.size) || "1fr"),
    children: (p.children || []).map((c: any) => paneOf(c, els)),
  };
}

/** Opens a workspace: full screen in wpmu (F2 peeks at the game), a window or tab in the GUI. */
export function workspace(spec: WorkspaceSpec): Workspace {
  flush();
  const els: Element[] = [];
  const keymap: Record<string, string> = {};
  const menus = (spec.menus || []).map((m) => ({
    label: m.label,
    items: (m.items || []).map((it) => {
      if (it.key && it.command) keymap[it.key] = it.command;
      return { label: it.label, cmd: it.command || "", key: it.key || "", sep: !!it.sep };
    }),
  }));
  let status: any[] = [];
  if (spec.status instanceof Element) status = (spec.status as any)._props.segments || [];
  else if (Array.isArray(spec.status)) status = spec.status;
  status = status.map((s: any) => ({ id: s.id || "", text: s.text || "" }));
  let ws: Workspace | null = null;
  const tree = raw.workspace.open({ id: spec.id || "", title: spec.title, menus, panes: paneOf(spec.panes, els), status, keymap }, (e: any) => ws && ws._event(e));
  ws = new Workspace(tree);
  for (const el of els) el._mount(tree);
  return ws;
}

// ---------------------------------------------------------------------------------------------
// Plain object trees.

const factories: Record<string, (p: any, ...c: Child[]) => Element> = {
  stack: Stack,
  grid: Grid,
  tabs: Tabs,
  frame: Frame,
  console: Console,
  label: Label,
  gauge: Gauge,
  button: Button,
  input: Input,
  list: List,
  tree: Tree,
  table: Table,
  map: Map_,
  radar: Radar,
  image: Image,
  scene: Scene,
  editor: Editor,
  elbow: Elbow,
  band: Band,
};

/** Builds objects from a plain object tree ({ window: {...}, children: [...] }) and returns the root. */
export function from(spec: any): Element | Window {
  const kids = (spec.children || []).map((c: any) => from(c));
  if (spec.window) return wm.window(spec.window, ...kids);
  const kind = Object.keys(spec).find((k) => factories[k]);
  if (!kind) throw new Error("wpmu.ui.from: unknown element " + JSON.stringify(Object.keys(spec)));
  const el = factories[kind](spec[kind] || {}, ...kids);
  for (const prop of Object.keys(spec.bind || {})) el.bind(prop, spec.bind[prop]);
  return el;
}

// ---------------------------------------------------------------------------------------------

const api = {
  wm,
  Stack,
  Grid,
  Split,
  Tabs,
  Frame,
  Console,
  Label,
  Gauge,
  Button,
  Input,
  List,
  Tree,
  Table,
  Map: Map_,
  Radar,
  Image,
  Scene,
  Editor,
  Menubar,
  Statusbar,
  Elbow,
  Band,
  computed,
  verb,
  data,
  themes,
  workspace,
  from,
  flush,
  Element,
  Container,
  Window,
  Screen,
  Theme,
  WindowManager,
};
Object.assign(wpmu.ui, api);
