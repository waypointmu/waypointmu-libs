// SPDX-License-Identifier: GPL-3.0-or-later

// The host-drawn screen (a host whose cell renderer draws the CMCP screen itself, as wpmu does).
// The protocol state is the engine's CMCP core, which the host reads directly; this file is only
// the 0.2 presentation for it: the host asks for a layout ("cmcp.mount": a layout id, its $ctx and
// the optional widgets, and the tree for a screen the host holds itself such as the built-in std.*
// screens), this extension translates the pack screen into a window whose ui tree the host binds
// and draws, reports each node's layout metadata ("cmcp.screen"), keeps the screen's $ui and runs
// the pack's actions for the host's widget events (a command goes to the core with wpmu.cmcp.cmd).

import { CORE_WIDGETS, NodeMeta, PackAction, PackNode, screenRoot, translate } from "./layout";
import { Source } from "./state";

const raw = (): typeof wpmu.ui._raw => wpmu.ui._raw;
const SCREEN = "cmcp";

interface Mounted {
  id: string; // the layout the host asked for
  window: string;
  tree: string;
  actions: Map<string, Record<string, PackAction[]>>;
  meta: Record<string, NodeMeta>;
  dataKey: string;
}

export class HostView {
  private seq = 0;
  private callback = "";
  private mounted: Mounted | null = null;
  private uiState = new Map<string, Record<string, unknown>>(); // $ui per screen id, cleared with the generation
  private generation = -1;

  constructor(private core: Source) {}

  private cb(): string {
    if (!this.callback) this.callback = raw().callback((e) => this.onEvent(e));
    return this.callback;
  }

  /** A scope reset is a new generation in the core: the screens' $ui starts again. */
  followGeneration(): void {
    const g = this.core.st.generation;
    if (g !== this.generation) {
      this.generation = g;
      this.uiState.clear();
    }
  }

  /** Shows the layout the host asks for (id), its tree given by the host or found in a held pack. */
  mount(req: { id?: unknown; root?: unknown; supported?: unknown; ctx?: unknown }): void {
    const id = typeof req?.id === "string" ? req.id : "";
    this.unmount();
    this.followGeneration();
    if (!id) {
      wpmu.events.raise("cmcp.screen", null);
      return;
    }
    let root: PackNode | undefined = req.root && typeof req.root === "object" ? (req.root as PackNode) : undefined;
    if (!root) {
      const slash = id.indexOf("/");
      if (slash > 0) {
        const s = this.core.pack(id.slice(0, slash))?.screens?.[id.slice(slash + 1)];
        if (s) root = screenRoot(s);
      }
    }
    if (!root) {
      wpmu.events.raise("cmcp.screen", { id, missing: true });
      return;
    }
    const supported = new Set<string>(Array.isArray(req.supported) ? (req.supported as string[]) : []);
    const has = (w: string): boolean => CORE_WIDGETS.has(w) || supported.has(w);
    const seq = ++this.seq;
    const prefix = `c${seq}.`;
    const dataKey = `cmcp.v${seq}`;
    raw().wm.data.set(dataKey, { ctx: req.ctx ?? null, ui: this.uiState.get(id) ?? {} });
    const t = translate(root, prefix, dataKey, this.cb(), has, "cell");
    raw().wm.screen(SCREEN);
    const w = raw().wm.window({ id: "cmcp.host." + seq, title: id, surface: "tile" }, t.root);
    this.mounted = { id, window: w.id, tree: w.tree, actions: t.actions, meta: t.meta, dataKey };
    wpmu.events.raise("cmcp.screen", { id, window: w.id, tree: w.tree, meta: t.meta, ui: this.uiState.get(id) ?? {} });
  }

  unmount(): void {
    const s = this.mounted;
    this.mounted = null;
    if (!s) return;
    try {
      raw().wm.op(s.window, "close");
    } catch {
      // already gone
    }
  }

  /** $ctx of the mounted screen: the host gives the core's (session.UI.CtxLocal) when it changes. */
  setCtx(ctx: unknown): void {
    const s = this.mounted;
    if (s) raw().wm.data.set(s.dataKey + ".ctx", ctx ?? null);
  }

  /** A $ui write the host's renderer made (the team-assigner's first step writes $ui.team). */
  setUI(id: string, key: string, value: unknown): void {
    const ui = { ...(this.uiState.get(id) ?? {}) };
    ui[key] = value;
    this.uiState.set(id, ui);
    if (this.mounted?.id === id) raw().wm.data.set(this.mounted.dataKey + ".ui", ui);
    wpmu.events.raise("cmcp.uistate", id, ui);
  }

  // ---- events: a pack's actions (06 6.9), as pack.Node.Perform runs them ----
  private onEvent(e: UIEventPayload): void {
    const s = this.mounted;
    if (!s || s.tree !== e.tree) return;
    const acts = s.actions.get(e.node)?.[e.name];
    if (!acts) return;
    let ui = { ...(this.uiState.get(s.id) ?? {}) };
    const locals = (): Record<string, unknown> => {
      return { ui, ctx: raw().wm.data.get(s.dataKey + ".ctx"), value: e.value };
    };
    for (const a of acts) {
      if ("cmd" in a) {
        const args: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(a.args ?? {})) {
          const r = evalArg(v, locals());
          if (r !== null && r !== undefined) args[k] = r;
        }
        this.core.command(a.cmd, args, a.text);
      } else if ("set" in a) {
        if (!a.set.startsWith("ui.")) continue;
        const key = a.set.slice(3);
        ui = { ...ui };
        setPath(ui, key.split("."), evalArg(a.to, locals()));
        this.uiState.set(s.id, ui);
        raw().wm.data.set(s.dataKey + ".ui", ui);
        wpmu.events.raise("cmcp.uistate", s.id, ui);
      } else if ("sound" in a) {
        wpmu.events.raise("cmcp.sound", "ui", { event: a.sound, params: a.params ?? {} });
      } else if ("show" in a) {
        wpmu.events.raise("cmcp.override", a.show);
      }
    }
  }
}

function evalArg(v: unknown, locals: Record<string, unknown>): unknown {
  if (typeof v === "string" && v.startsWith("=")) return raw().cmcpEval(v.slice(1), locals);
  return v;
}

/** pack's setPath: a dotted path inside m, objects created as needed; null deletes. */
function setPath(o: Record<string, unknown>, path: string[], v: unknown): void {
  let cur = o;
  for (const k of path.slice(0, -1)) {
    if (cur[k] === null || typeof cur[k] !== "object") cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  const last = path[path.length - 1];
  if (v === null || v === undefined) delete cur[last];
  else cur[last] = v;
}
