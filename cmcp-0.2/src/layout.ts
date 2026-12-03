// SPDX-License-Identifier: GPL-3.0-or-later

// Layout packs (cmcp spec 06) to widget-tree nodes (waypointmu docs/design/04, 13). A pack node
// becomes a ui node one to one: the domain widgets keep CMCP's own props as cmcp.<name>,
// containers become boxes, bindings stay CMCP expressions evaluated natively ("=cmcp:<expr>"),
// and events call back into the extension, which runs the pack's actions.

export interface PackNode {
  id?: string;
  widget: string;
  props?: Record<string, unknown>;
  bind?: Record<string, string>;
  on?: Record<string, PackAction | PackAction[]>;
  layout?: PackLayout;
  children?: PackNode[];
  fallback?: string[];
  show_if?: string;
  label?: string;
}

export interface PackLayout {
  dir?: string;
  gap?: number;
  pad?: number;
  weight?: number;
  size?: number;
  cols?: number;
  rows?: number;
  hidden?: boolean;
  order?: number;
  cell?: PackLayout;
  gpu?: PackLayout;
  [k: string]: unknown;
}

export type PackAction =
  | { cmd: string; args?: Record<string, unknown>; text?: string }
  | { set: string; to: unknown }
  | { sound: string; params?: Record<string, unknown> }
  | { show: string };

export interface Pack {
  format?: number;
  id: string;
  version?: string;
  tokens?: Record<string, string>;
  screens: Record<string, { title?: string; root?: PackNode; suggest_theme?: string; [k: string]: unknown } & Partial<PackNode>>;
  theme?: { id?: string };
  [k: string]: unknown;
}

// The core widgets every client implements (06 6.4) and the optional ones it may announce.
export const CORE_WIDGETS = new Set([
  "textport", "label", "bar", "bar-list", "list", "table", "gauge", "graph", "button", "toggle", "slider",
  "helm-controls", "radar", "schematic", "viewscreen", "contact-picker", "team-assigner", "group-picker",
  "sector-map", "portrait", "log", "pad-diagram",
]);
// Optional widgets this client draws natively (announced in Hello.widgets).
export const OPTIONAL_WIDGETS: Record<string, number> = { scope: 1, joystick: 1 };

/** The event handler a translated tree reports to: node id, CMCP event, the event value. */
export type Dispatch = (packNodeId: string, event: string, value: unknown) => void;

/** Every expression in a pack must parse, or the whole pack is refused (06 6.8). */
export function checkPack(p: Pack): string {
  if ((p.format ?? 1) > 1) return "format " + p.format + " is newer than this client";
  let bad = "";
  const check = (expr: unknown, where: string): void => {
    if (bad || typeof expr !== "string") return;
    const e = expr.startsWith("=") ? expr.slice(1) : expr;
    const why = wpmu.ui._raw.cmcpCheck(e);
    if (why) bad = where + ": " + why;
  };
  const walk = (n: PackNode | undefined, path: string): void => {
    if (!n || bad) return;
    for (const [k, v] of Object.entries(n.bind ?? {})) check(v, path + ".bind." + k);
    if (n.show_if) check(n.show_if, path + ".show_if");
    for (const [ev, a] of Object.entries(n.on ?? {})) {
      for (const act of Array.isArray(a) ? a : [a]) {
        const args = (act as { args?: Record<string, unknown> }).args ?? {};
        for (const [k, v] of Object.entries(args)) {
          for (const x of Array.isArray(v) ? v : [v]) if (typeof x === "string" && x.startsWith("=")) check(x, `${path}.on.${ev}.${k}`);
        }
        const to = (act as { to?: unknown }).to;
        if (typeof to === "string" && to.startsWith("=")) check(to, `${path}.on.${ev}.to`);
      }
    }
    (n.children ?? []).forEach((c, i) => walk(c, `${path}.${i}`));
  };
  for (const [name, s] of Object.entries(p.screens ?? {})) walk(screenRoot(s), name);
  return bad;
}

export function screenRoot(s: Pack["screens"][string]): PackNode | undefined {
  if (s.root) return s.root;
  if (typeof s.widget === "string") return s as PackNode;
  return undefined;
}

const units = (n: unknown): string | undefined => (typeof n === "number" ? `${n}px` : undefined);

/** A pack layout as a ui layout (for front ends that arrange the tree themselves). size runs along the parent's direction. */
function layoutOf(l: PackLayout | undefined, parentDir: string): Record<string, unknown> {
  if (!l) return {};
  const out: Record<string, unknown> = {};
  if (l.dir) out.dir = l.dir === "column" ? "col" : l.dir;
  if (l.gap !== undefined) out.gap = units(l.gap);
  if (l.pad !== undefined) out.pad = units(l.pad);
  if (l.weight) out.weight = l.weight;
  if (l.size !== undefined) out[parentDir === "row" ? "w" : "h"] = units(l.size);
  if (l.cols) out.cols = l.cols;
  if (l.hidden) out.hidden = true;
  if (typeof l.order === "number") out.order = l.order;
  if (l.cell) out.tui = layoutOf(l.cell, parentDir);
  if (l.gpu) out.gui = layoutOf(l.gpu, parentDir);
  return out;
}

/**
 * A node's layout for one render class, as wpmu's built-in client (the CMCP Go SDK, pack.BindNode)
 * resolves it: the base values with the class hint (layout.cell or layout.gpu) laid over them, the
 * hint's order and whether the hint hides the node. A hint key counts when it is present with the
 * right type, so `order: 0` is an order (it sorts before every sibling without one).
 */
export interface ClassLayout {
  dir: string;
  gap: number;
  pad: number;
  weight: number;
  size: number;
  has_size: boolean;
  cols: number;
  rows: number;
  col: number;
  row: number;
  colspan: number;
  rowspan: number;
  align: string;
}

const num = (v: unknown): number => (typeof v === "number" ? v : 0);
const int = (v: unknown): number => (typeof v === "number" ? Math.trunc(v) : 0);
const strOf = (v: unknown): string => (typeof v === "string" ? v : "");

export function classLayout(l: PackLayout | undefined, cls: string): { layout: ClassLayout; order: number | null; hidden: boolean } {
  const b = (l ?? {}) as Record<string, unknown>;
  const out: ClassLayout = {
    dir: strOf(b.dir), gap: num(b.gap), pad: num(b.pad), weight: num(b.weight), size: num(b.size), has_size: "size" in b,
    cols: int(b.cols), rows: int(b.rows), col: int(b.col), row: int(b.row), colspan: int(b.colspan), rowspan: int(b.rowspan), align: strOf(b.align),
  };
  const h = (cls === "cell" ? b.cell : cls === "gpu" ? b.gpu : undefined) as Record<string, unknown> | undefined;
  if (h === null || typeof h !== "object") return { layout: out, order: null, hidden: false };
  if (typeof h.dir === "string") out.dir = h.dir;
  if (typeof h.align === "string") out.align = h.align;
  for (const k of ["gap", "pad", "weight"] as const) if (typeof h[k] === "number") out[k] = h[k] as number;
  if (typeof h.size === "number") {
    out.size = h.size;
    out.has_size = true;
  }
  for (const k of ["cols", "rows", "col", "row", "colspan", "rowspan"] as const) if (typeof h[k] === "number") out[k] = Math.trunc(h[k] as number);
  return { layout: out, order: typeof h.order === "number" ? Math.trunc(h.order) : null, hidden: h.hidden === true };
}

/**
 * Sorts siblings by their class order hint (lower first), as the Go SDK's sortByOrder: a sibling
 * without a hint keeps its own position as its key, and the sort is stable.
 */
export function sortByOrder<T>(kids: T[], orderOf: (k: T) => number | null): T[] {
  if (!kids.some((k) => orderOf(k) !== null)) return kids;
  const keyed = kids.map((k, i) => ({ k, i, key: orderOf(k) ?? i }));
  keyed.sort((a, b) => a.key - b.key || a.i - b.i);
  return keyed.map((x) => x.k);
}

/** What the host's cell renderer needs to know of a translated node besides its bound props (see translate). */
export interface NodeMeta {
  path: string; // the node's position in the screen ("0", "0.2.1"): its identity for focus and per-widget state
  id: string; // the pack's id ("" when none)
  label: string; // the pack node's label
  widget: string; // the widget after the fallback rule; "" when no usable widget (its children are still laid out)
  layout: ClassLayout; // the layout with the class hint applied
  order: number | null; // the class hint's order
  hidden: boolean; // the class hint hides the node
  show_if: boolean; // the node has a show_if (bound as the "show_if" prop: shown only when it is true)
  bound: string[]; // the props that are bindings
  on: Record<string, { kind: "cmd" | "set" | "sound" | "show"; cmd?: string }[]>; // the node's actions by event
}

export interface Translated {
  root: UINode;
  actions: Map<string, Record<string, PackAction[]>>; // ui node id -> event -> actions
  meta: Record<string, NodeMeta>; // ui node id -> what the cell renderer needs
}

function actionKind(a: PackAction): { kind: "cmd" | "set" | "sound" | "show"; cmd?: string } {
  if ("cmd" in a) return { kind: "cmd", cmd: a.cmd };
  if ("set" in a) return { kind: "set" };
  if ("sound" in a) return { kind: "sound" };
  return { kind: "show" };
}

/**
 * Translates one screen's root into a ui tree, node for node as the Go SDK binds a screen
 * (pack.BindNode) for the render class cls: every pack node becomes a ui node ("cmcp.<widget>",
 * "cmcp.none" for a node with no usable widget, "textport" for the text pane), children in the
 * class's order, the widget chosen by the fallback rule against supported (the core widgets plus
 * those announced in Hello.widgets). ids are made unique per mount with prefix; locals ($ui, $ctx)
 * resolve through each node's scope to the extension's package data (dataPrefix).
 */
export function translate(root: PackNode, prefix: string, dataPrefix: string, callback: string, supported: (w: string) => boolean, cls = "cell"): Translated {
  const actions = new Map<string, Record<string, PackAction[]>>();
  const meta: Record<string, NodeMeta> = {};
  const scope = { $ui: `data:${dataPrefix}.ui`, $ctx: `data:${dataPrefix}.ctx` };
  const pick = (p: PackNode): string => {
    if (supported(p.widget)) return p.widget;
    for (const f of p.fallback ?? []) if (supported(f)) return f;
    return "";
  };
  const seen = new Set<string>();
  const conv = (p: PackNode, path: string, parentDir: string): UINode => {
    let id = prefix + (p.id || "n" + path);
    if (seen.has(id)) id = prefix + (p.id || "n") + "~" + path;
    seen.add(id);
    const cl = classLayout(p.layout, cls);
    const w = pick(p);
    const dir = (p.layout?.dir === "column" ? "col" : p.layout?.dir) || "col";
    const kids = (p.children ?? []).map((c, i) => ({ c, path: path + "." + i, order: classLayout(c.layout, cls).order }));
    const children = sortByOrder(kids, (k) => k.order).map((k) => conv(k.c, k.path, dir));
    const node: UINode = { id, widget: w === "textport" ? "textport" : "cmcp." + (w || "none") };
    if (w !== "textport") node.props = { ...(p.props ?? {}) };
    const lay = layoutOf(p.layout, parentDir);
    if (Object.keys(lay).length) node.layout = lay;
    const bind: Record<string, string> = {};
    if (w !== "textport") for (const [k, v] of Object.entries(p.bind ?? {})) bind[k] = "=cmcp:" + v;
    if (p.show_if) bind.show_if = "=cmcp:" + p.show_if;
    if (Object.keys(bind).length) {
      node.bind = bind;
      node.props = { ...(node.props ?? {}), scope };
    }
    const on: Record<string, { callback: string }> = {};
    const acts: Record<string, PackAction[]> = {};
    const kinds: NodeMeta["on"] = {};
    for (const [ev, a] of Object.entries(p.on ?? {})) {
      const list = (Array.isArray(a) ? a : [a]).slice(0, 4);
      on[ev] = { callback };
      acts[ev] = list;
      kinds[ev] = list.map(actionKind);
    }
    if (Object.keys(on).length && w !== "textport") {
      node.on = on;
      actions.set(id, acts);
    }
    if (children.length) node.children = children;
    meta[id] = {
      path, id: p.id ?? "", label: p.label ?? "", widget: w, layout: cl.layout, order: cl.order, hidden: cl.hidden,
      show_if: !!p.show_if, bound: Object.keys(p.bind ?? {}), on: kinds,
    };
    return node;
  };
  return { root: conv(root, "0", "col"), actions, meta };
}

/** The built-in screen when no layout can be found or fetched (05 5.5 fallback). */
export function fallbackScreen(prefix: string, title: string): UINode {
  return {
    id: prefix + "fallback",
    widget: "box",
    layout: { dir: "col" },
    children: [
      { id: prefix + "status", widget: "cmcp.label", props: { text: title, style: "title" } },
      { id: prefix + "text", widget: "textport", layout: { weight: 1 } },
    ],
  };
}
