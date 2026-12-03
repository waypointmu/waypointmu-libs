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

export interface Translated {
  root: UINode;
  actions: Map<string, Record<string, PackAction[]>>; // ui node id -> event -> actions
}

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

/** A pack layout as a ui layout. size runs along the parent's direction. */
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
  if (l.order) out.order = l.order;
  if (l.cell) out.tui = layoutOf(l.cell, parentDir);
  if (l.gpu) out.gui = layoutOf(l.gpu, parentDir);
  return out;
}

/**
 * Translates one screen's root into a ui tree. ids are made unique per mount with prefix; locals
 * ($ui, $ctx) resolve through each node's scope to the extension's package data (dataPrefix).
 */
export function translate(root: PackNode, prefix: string, dataPrefix: string, callback: string, supported: Set<string>): Translated {
  const actions = new Map<string, Record<string, PackAction[]>>();
  let n = 0;
  const scope = { $ui: `data:${dataPrefix}.ui`, $ctx: `data:${dataPrefix}.ctx` };
  const pick = (p: PackNode): string | null => {
    if (CORE_WIDGETS.has(p.widget) || p.widget in OPTIONAL_WIDGETS) return p.widget;
    for (const f of p.fallback ?? []) if (CORE_WIDGETS.has(f) || f in OPTIONAL_WIDGETS) return f;
    return null;
  };
  const conv = (p: PackNode, parentDir: string): UINode | null => {
    const id = `${prefix}${p.id ?? "n" + ++n}`;
    const kids = p.children ?? [];
    const dir = (p.layout?.dir === "column" ? "col" : p.layout?.dir) || "col";
    const children = kids.map((c) => conv(c, dir)).filter((c): c is UINode => c !== null);
    const w = pick(p);
    if (w === null) {
      // a widget this client lacks and no fallback: omit it, keep its children (06 6.5)
      return children.length ? { id, widget: "box", layout: layoutOf(p.layout, parentDir), children } : null;
    }
    const isBox = w === "label" && kids.length > 0;
    const node: UINode = { id, widget: isBox ? "box" : w === "textport" ? "textport" : "cmcp." + w };
    if (!isBox && w !== "textport") {
      node.props = { ...(p.props ?? {}) };
      if (p.label) node.props.label = p.label;
    }
    const lay = layoutOf(p.layout, parentDir);
    if (Object.keys(lay).length) node.layout = lay;
    const bind: Record<string, string> = {};
    if (!isBox && w !== "textport") for (const [k, v] of Object.entries(p.bind ?? {})) bind[k] = "=cmcp:" + v;
    if (p.show_if) bind.show_if = "=cmcp:" + p.show_if;
    if (Object.keys(bind).length) {
      node.bind = bind;
      node.props = { ...(node.props ?? {}), scope };
    }
    if (p.on && Object.keys(p.on).length && !isBox) {
      const on: Record<string, { callback: string }> = {};
      const acts: Record<string, PackAction[]> = {};
      for (const [ev, a] of Object.entries(p.on)) {
        on[ev] = { callback };
        acts[ev] = (Array.isArray(a) ? a : [a]).slice(0, 4);
      }
      node.on = on;
      actions.set(id, acts);
    }
    if (children.length) node.children = children;
    if (supported.size && !supported.has(node.widget) && !node.widget.startsWith("cmcp.")) return null;
    return node;
  };
  const r = conv(root, "col") ?? { id: prefix + "root", widget: "box" };
  return { root: r, actions };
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
