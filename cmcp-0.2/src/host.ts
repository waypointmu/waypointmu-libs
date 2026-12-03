// SPDX-License-Identifier: GPL-3.0-or-later

// The host-drawn screen (a host whose cell renderer draws the CMCP screen itself, as wpmu does):
// this extension interprets the protocol and the layout packs, the host draws. The extension
// publishes its interpreted state after every change as the "cmcp.ui" event (the snapshot: the
// fields of the CMCP Go SDK's session.UI a renderer reads, computed by the SDK's rules), hands each
// verified pack's text to the host once ("cmcp.pack", for its pictures), and mounts the screen the
// host asks for ("cmcp.mount": a layout id and, for a screen the host holds itself such as the
// built-in std.* screens, its tree) as a window whose ui tree the host binds and draws; it reports
// the mounted tree with each node's layout metadata ("cmcp.screen"). Clicks come back as ui events
// and run the pack's actions here.

import { Core } from "./core";
import { ContextType, Entry } from "./model";
import { CORE_WIDGETS, NodeMeta, PackAction, PackNode, screenRoot, translate } from "./layout";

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

/** One context of the stack as the snapshot reports it (session.StackEntryV2). */
interface SnapEntry {
  key: string;
  ctx: number;
  type: string;
  scope: string;
  id: string;
  name: string;
  title: string;
  layout: string;
  layouts: string[] | null;
  level: number;
  priority: number;
  commands: string[] | null;
  data: unknown;
  readonly: boolean;
  manned_by: string;
  theme: string;
  ambient: boolean | null;
  active: boolean;
  effective_layout: string;
  ambient_on: boolean;
  surface: string;
}

/** What one entry of the model is, with the definition's defaults filled in (the SDK's admit). */
function entryOf(e: Entry, t: ContextType | undefined): Omit<SnapEntry, "active" | "effective_layout" | "surface"> {
  const s = e.source;
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  const amb = typeof s.ambient === "boolean" ? (s.ambient as boolean) : null;
  return {
    key: e.key,
    ctx: e.ctx,
    type: e.type,
    scope: e.scope,
    id: str(s.id),
    name: sanitize(str(s.name)),
    title: sanitize(str(s.title)),
    layout: str(s.layout) || str(t?.layout),
    layouts: Array.isArray(s.layouts) ? (s.layouts as string[]) : null,
    level: typeof s.level === "number" && s.level !== 0 ? Math.trunc(s.level) : typeof t?.level === "number" ? Math.trunc(t.level) : 0,
    priority: e.priority,
    commands: Array.isArray(s.commands) ? (s.commands as string[]) : null,
    data: s.data ?? null,
    readonly: s.readonly === true || t?.readonly === true,
    manned_by: sanitize(str(s.manned_by)),
    theme: str(s.theme) || str(t?.theme),
    ambient: amb,
    ambient_on: amb !== null ? amb : t?.ambient === true,
  };
}

/** msg.SanitizeText: control characters (C0 but tab, DEL, C1) removed. */
function sanitize(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/g, "");
}

/** session.EffectiveLevel: absent or out of range is 3, negative 1; the lower of the two. */
function effectiveLevel(ctx: number, cap: number): number {
  const clamp = (n: number): number => (n === 0 || n > 3 ? 3 : n < 0 ? 1 : n);
  return Math.min(clamp(ctx), clamp(cap));
}

export class HostView {
  private seq = 0;
  private callback = "";
  private mounted: Mounted | null = null;
  private uiState = new Map<string, Record<string, unknown>>(); // $ui per screen id, cleared with the generation
  private generation = 0;
  private local = ""; // the player's local screen choice (the screen menu), session.ModelV2.local
  private packsSent = new Set<string>(); // sha256 of packs handed to the host
  private snapKey = "";
  private catKey = "";
  levelCap = 0;
  /** The full owner records of the scopes (Cobra.Scope), for the frame (name, class, theme). */
  scopes = new Map<string, Record<string, unknown> | null>();

  constructor(private core: Core) {}

  private cb(): string {
    if (!this.callback) this.callback = raw().callback((e) => this.onEvent(e));
    return this.callback;
  }

  /** The model's actions after a message: a scope reset is a new generation (session.applyActions2). */
  actions(acts: string[]): void {
    for (const a of acts) {
      if (a.startsWith("reset_scope:")) {
        const scope = a.slice("reset_scope:".length);
        this.generation++;
        this.uiState.clear();
        if (this.activeScopeBefore === scope) this.local = "";
      } else if (a.startsWith("defs_major_reset:")) {
        this.generation++;
        this.uiState.clear();
      }
    }
  }

  /** The scope of the active context before a message is applied (a reset of it clears the local screen choice). */
  activeScopeBefore = "";

  noteBefore(): void {
    this.activeScopeBefore = this.core.model.active()?.scope ?? "";
  }

  /** Publishes every package document to the "cmcp" data root (the bindings and the host read it). */
  publishData(): void {
    const doc: Record<string, unknown> = {};
    for (const [pkg, d] of this.core.model.data) doc[pkg] = d;
    const key = JSON.stringify(doc);
    if (key === this.dataKey) return;
    this.dataKey = key;
    raw().setData("cmcp", doc);
  }

  private dataKey = "";

  /** Hands verified packs to the host once (their text, for the pictures and the screen choice). */
  sendPacks(): void {
    for (const [sha, text] of this.core.packText) {
      if (this.packsSent.has(sha)) continue;
      this.packsSent.add(sha);
      const p = this.core.packData.get(sha);
      if (p) wpmu.events.raise("cmcp.pack", { id: p.id, sha256: sha, kind: this.packKind(sha), text });
    }
  }

  private packKind(sha: string): string {
    for (const e of this.core.packs.values()) if (e.sha256 === sha) return e.kind || "layout";
    return "layout";
  }

  // ---- the snapshot (session.UI) ----

  private layoutRef(e: Entry, active: Entry | null): string {
    if (e === active && this.local) return this.local;
    const over = this.core.model.override.get(e.key);
    if (over) return over;
    return entryOf(e, this.core.model.types()[e.type]).layout;
  }

  private allowed(e: Entry): string[] {
    const t = this.core.model.types()[e.type];
    const en = entryOf(e, t);
    const src = en.layouts ?? ((t?.layouts as string[] | undefined) ?? null);
    if (!src || src.length === 0) {
      if (!en.layout || en.layout.startsWith("by:")) return [];
      return [en.layout];
    }
    return [...src];
  }

  /** The SDK's active(): the highest priority among the contexts presented as screen, then ctx, then arrival. */
  private active(): Entry | null {
    let best: Entry | null = null;
    for (const e of this.core.model.stack) {
      if ((e.surface ?? "screen") !== "screen") continue;
      if (best === null || e.priority > best.priority || (e.priority === best.priority && (e.ctx > best.ctx || (e.ctx === best.ctx && e.serial > best.serial)))) best = e;
    }
    return best;
  }

  /** The interpreted state as session.UI holds it (the fields the host's renderer reads). */
  snapshot(): Record<string, unknown> {
    const c = this.core;
    const m = c.model;
    const types = m.types();
    const act = this.active();
    const sorted = [...m.stack].sort((a, b) => a.priority - b.priority || a.ctx - b.ctx || a.serial - b.serial);
    const stack: SnapEntry[] = sorted.map((e) => ({
      ...entryOf(e, types[e.type]),
      active: e === act,
      effective_layout: this.layoutRef(e, act),
      surface: e.surface ?? "screen",
    }));
    const owner = (scope: string): Record<string, unknown> | null => {
      const o = m.owners.get(scope);
      if (!o) return null;
      const rec = this.scopes.get(scope);
      if (rec && rec.id === o[0]) return { ...rec, epoch: o[1] };
      return { id: o[0], epoch: o[1] };
    };
    const scopes: Record<string, unknown> = {};
    for (const [name, s] of Object.entries(m.defs?.scopes ?? {})) scopes[name] = { title: s.title ?? "", owner: owner(name) };
    const snap: Record<string, unknown> = {
      proto: c.proto,
      state: c.state,
      generation: this.generation,
      text_client: m.textClient,
      alert: c.alert,
      catalogue_complete: c.commandsComplete,
      stack,
      scopes,
      def_layouts: (m.defs?.layouts ?? []).map((l) => ({ id: l.id, version: l.version ?? "", sha256: l.sha256 ?? "" })),
      theme_packs: [...c.packs.values()].filter((p) => p.kind === "theme").map((p) => ({ id: p.id, version: p.version ?? "" })),
      packs: [...new Set([...c.packData.values()].map((p) => p.id))].sort(),
      local_screen: this.local,
      ship_theme: String((owner("ship") as Record<string, unknown> | null)?.theme ?? ""),
      ambience: false,
      readonly: false,
      title: "",
      console_theme: "",
      commands: null,
      layouts: null,
      screens: [],
      panes: {},
      ctx: null,
      screen: { id: "", resolved: "", pack_id: "", fallback: false },
      ctx_level: 3,
      effective_level: effectiveLevel(0, this.levelCap),
    };
    const panes: Record<string, unknown[]> = {};
    for (const e of m.stack) {
      const sf = e.surface ?? "screen";
      if (sf === "screen") continue;
      const t = types[e.type];
      const en = entryOf(e, t);
      (panes[sf] ??= []).push({
        surface: sf, key: e.key, ctx: e.ctx, type: e.type, scope: e.scope, id: en.id, name: en.name,
        title: en.title || String(t?.title ?? "") || en.name, layout: this.layoutRef(e, act), priority: e.priority, readonly: en.readonly,
        commands: en.commands ?? [], data: en.data, layouts: this.allowed(e),
      });
    }
    snap.panes = panes;
    if (act) {
      const t = types[act.type];
      const en = entryOf(act, t);
      const lay = this.layoutRef(act, act);
      const ctx: Record<string, unknown> = {
        type: act.type, scope: act.scope, key: act.key, id: en.id, layout: lay, surface: act.surface ?? "screen",
        layout_by: "", layout_by_value: "", layout_fallback: "", data: en.data, ambient: en.ambient_on,
        level: effectiveLevel(en.level, 0),
      };
      if (lay.startsWith("by:")) {
        ctx.layout_by = lay.slice(3);
        let v = en.id;
        if (ctx.layout_by !== "id") {
          const i = act.key.indexOf(":");
          if (i >= 0) v = act.key.slice(i + 1);
        }
        ctx.layout_by_value = v;
        ctx.layout_fallback = "std." + v;
      }
      snap.ctx = ctx;
      snap.ctx_level = ctx.level;
      snap.effective_level = effectiveLevel(en.level, this.levelCap);
      const ref = { id: lay, resolved: lay, pack_id: "", fallback: false };
      const slash = lay.indexOf("/");
      if (slash > 0) {
        ref.pack_id = lay.slice(0, slash);
        if (!c.packAvailable(ref.pack_id)) {
          ref.fallback = true;
          ref.resolved = String(t?.fallback ?? "") || "std.frame";
        }
      }
      snap.screen = ref;
      snap.title = en.title || en.name;
      snap.console_theme = en.theme;
      snap.readonly = en.readonly;
      if (!en.readonly && c.commandsComplete) snap.commands = en.commands !== null ? [...en.commands] : c.catalogueOrder();
      const al = this.allowed(act);
      snap.layouts = al.length ? al : null;
      snap.ambience = m.owners.get(act.scope) ? en.ambient_on : false;
      const seen = new Set<string>();
      const screens: unknown[] = [];
      for (const id of this.allowed(act)) {
        if (!id || seen.has(id) || id.startsWith("by:")) continue;
        seen.add(id);
        screens.push({ id, active: id === lay });
      }
      snap.screens = screens;
    }
    return snap;
  }

  /** The layout of the active context in force (session layoutRef), "" when none. */
  activeLayout(): string {
    const a = this.active();
    return a ? this.layoutRef(a, a) : "";
  }

  /** Publishes the snapshot when it changed. */
  publish(): void {
    this.sendPacks();
    const c = this.core;
    const ck = c.catalogueOrder().join(",") + "|" + c.commandsComplete;
    if (ck !== this.catKey) {
      this.catKey = ck;
      wpmu.events.raise("cmcp.catalogue", c.catalogueOrder().map((n) => c.catalogue.get(n)));
    }
    const snap = this.snapshot();
    const key = JSON.stringify(snap);
    if (key === this.snapKey) return;
    this.snapKey = key;
    wpmu.events.raise("cmcp.ui", snap);
  }

  // ---- the mounted screen ----

  /** Shows the layout the host asks for (id), its tree given by the host or found in a held pack. */
  mount(req: { id?: unknown; root?: unknown; supported?: unknown }): void {
    const id = typeof req?.id === "string" ? req.id : "";
    this.unmount();
    if (!id) {
      wpmu.events.raise("cmcp.screen", null);
      return;
    }
    let root: PackNode | undefined = req.root && typeof req.root === "object" ? (req.root as PackNode) : undefined;
    if (!root) {
      const slash = id.indexOf("/");
      if (slash > 0) {
        const p = this.core.heldPack(id.slice(0, slash));
        const s = p?.screens?.[id.slice(slash + 1)];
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
    const a = this.active();
    const ctx = a ? this.ctxLocal(a) : null;
    raw().wm.data.set(dataKey, { ctx, ui: this.uiState.get(id) ?? {} });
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

  /** $ctx of the active context (session.UI.CtxLocal). */
  private ctxLocal(a: Entry): Record<string, unknown> {
    const en = entryOf(a, this.core.model.types()[a.type]);
    const out: Record<string, unknown> = { key: a.key, type: a.type, scope: a.scope, id: en.id, layout: this.layoutRef(a, this.active()) };
    if (en.name) out.name = en.name;
    if (en.title) out.title = en.title;
    out.data = en.data && typeof en.data === "object" ? en.data : {};
    return out;
  }

  /** Keeps $ctx of the mounted screen current (it follows the active context). */
  syncCtx(): void {
    const s = this.mounted;
    const a = this.active();
    if (!s) return;
    const ctx = a ? this.ctxLocal(a) : null;
    const cur = raw().wm.data.get(s.dataKey + ".ctx");
    if (JSON.stringify(cur ?? null) !== JSON.stringify(ctx)) raw().wm.data.set(s.dataKey + ".ctx", ctx);
  }

  /** The screen menu's choice (session.Client.ShowScreen in protocol 2): a layout the active context allows; its own layout clears it. */
  showLocal(id: string): boolean {
    const a = this.active();
    if (!a) return false;
    if (!this.allowed(a).includes(id)) return false;
    const own = entryOf(a, this.core.model.types()[a.type]).layout;
    this.local = id === own && !this.core.model.override.get(a.key) ? "" : id;
    return true;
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
        void this.core.command(a.cmd, args, a.text);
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
