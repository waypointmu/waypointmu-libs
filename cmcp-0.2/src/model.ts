// SPDX-License-Identifier: GPL-3.0-or-later

// The CMCP 0.2 client model: negotiation, the definition, scopes, contexts, layouts, live data,
// presentation and levels (cmcp spec CMCP-0.2.md parts 3 and 5 to 8, 11; detailed design 20).
// It follows the cmcp repository's executable reference (tools/cmcp_ref2.py) action for action, so
// the conformance vectors (conformance/v2) check it directly. It does no I/O: Core drives it.

export type Actions = string[];

export interface DefRef {
  id: string;
  version: string;
  sha256: string;
  size?: number;
  url?: string;
}

export interface ContextType {
  scope: string;
  priority?: number;
  layout?: string;
  presentation?: string[];
  readonly?: boolean;
  ambient?: boolean;
  level?: number;
  title?: string;
  [k: string]: unknown;
}

export interface Definition {
  format?: number;
  id: string;
  version: string;
  title?: string;
  scopes?: Record<string, { owner?: { id?: string; epoch?: boolean; fixed?: string }; title?: string }>;
  packages?: Record<string, { scope?: string; always?: boolean; schema?: string }>;
  context_types: Record<string, ContextType>;
  layouts?: { id: string; version?: string; sha256?: string }[];
  [k: string]: unknown;
}

export interface Entry {
  key: string;
  ctx: number;
  type: string;
  scope: string;
  surface: string;
  layout: string;
  priority: number;
  subscribe: string[];
  serial: number;
  source: Record<string, unknown>; // the context as the server sent it (id, name, data, commands, ...)
}

type Owner = [string, number];

export const SURFACES = ["screen", "panel", "dock", "float", "window"];

// ---- negotiation (20.2) ----------------------------------------------------------------------

export interface Negotiation {
  outcome: "v1" | "v2" | "text";
  details: Record<string, unknown>;
}

export function negotiate(clientSupports: string[], serverServes: number[], answersPrefix = false): Negotiation {
  const asked = [
    ...new Set(
      clientSupports
        .filter((x) => x.split(" ")[0] === "Cobra")
        .map((x) => (x.includes(" ") ? parseInt(x.split(" ")[1], 10) : 1)),
    ),
  ].sort((a, b) => b - a);
  if (asked.length === 0) return { outcome: "text", details: { cmcp: "not offered" } };
  const common = asked.filter((n) => serverServes.includes(n));
  if (common.length) return { outcome: ("v" + common[0]) as "v1" | "v2", details: { serves: common[0] } };
  if (answersPrefix && serverServes.includes(1) && !asked.includes(1)) {
    return { outcome: "text", details: { server_sends: "Cobra.Server", client_sends: "Cobra.Bye:no_common_version", notice: "server_v1_only" } };
  }
  if (serverServes.length === 1 && serverServes[0] === 2 && asked.length === 1 && asked[0] === 1) {
    return { outcome: "text", details: { server_sends: null, upgrade_line: true } };
  }
  return { outcome: "text", details: { server_sends: null, notice: "server_v1_only", after: "cmcp_wait" } };
}

// ---- presentation (20.14) --------------------------------------------------------------------

export function chooseSurface(prefs: string[], supported: string[], remembered: string | null = null): string {
  const sup = new Set([...supported, "screen"]);
  if (remembered && sup.has(remembered)) return remembered;
  for (const p of [...prefs, "screen"]) {
    if (sup.has(p) && p !== "window") return p; // `window` is reserved in this edition
  }
  return "screen";
}

export function effectiveLevel(contextLevel: number | null | undefined, clientCap: number | null | undefined): number {
  const lv = contextLevel == null ? 3 : Math.trunc(contextLevel);
  const cap = clientCap == null ? 3 : Math.trunc(clientCap);
  return Math.max(1, Math.min(lv, cap, 3));
}

function semverMajor(v: string): number {
  return parseInt(String(v).split(".")[0], 10);
}

/** Removes null object members recursively (not inside arrays): the Go SDK's data.StripNulls. */
export function stripNulls(v: unknown): unknown {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, e] of Object.entries(v as Record<string, unknown>)) if (e !== null) out[k] = stripNulls(e);
  return out;
}

/** The per-object key cap of spec 10.3 (data.MaxKeys). */
export const MAX_KEYS = 4096;

/** data.Truncate: every object over MAX_KEYS cut to its first MAX_KEYS keys in sorted order (to depth 6). */
export function truncateKeys(v: unknown, depth: number): unknown {
  if (v === null || typeof v !== "object" || Array.isArray(v) || depth > 6) return v;
  const m = v as Record<string, unknown>;
  let keys = Object.keys(m);
  if (keys.length > MAX_KEYS) keys = keys.sort().slice(0, MAX_KEYS);
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = truncateKeys(m[k], depth + 1);
  return out;
}

// RFC 7386 JSON Merge Patch: objects merge recursively, null deletes, anything else replaces.
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const out: Record<string, unknown> =
    target !== null && typeof target === "object" && !Array.isArray(target) ? { ...(target as Record<string, unknown>) } : {};
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === null) delete out[k];
    else out[k] = mergePatch(out[k], v);
  }
  return out;
}

// ---- the client model (20.3 to 20.5, 7.2) -----------------------------------------------------

export interface DataMessage {
  seq?: number;
  owner?: string;
  epoch?: number;
  full?: boolean;
  d?: unknown;
}

export class Model {
  surfaces: string[];
  cached = new Map<string, Definition>(); // sha256 -> document
  defs: Definition | null = null;
  defsSha = "";
  textClient = false;
  owners = new Map<string, Owner | null>();
  retired = new Map<string, Owner>();
  stack: Entry[] = [];
  override = new Map<string, string>(); // key -> layout (Cobra.Layout)
  explicit = new Map<string, number>(); // explicit subscriptions
  data = new Map<string, unknown>(); // pkg -> current document
  seq = new Map<string, number>(); // pkg -> last applied seq
  desync = new Set<string>();
  lastRev = 0;
  private serial = 0;
  private shown = "none";

  /** Called when a package's stream has a gap: Core sends Cobra.Resync. */
  onResync: (pkg: string, have: number) => void = () => {};

  constructor(surfaces?: string[]) {
    this.surfaces = surfaces && surfaces.length ? [...surfaces] : ["screen"];
  }

  // -- helpers
  types(): Record<string, ContextType> {
    return this.defs?.context_types ?? {};
  }

  scopeOfPkg(pkg: string): string | undefined {
    return this.defs?.packages?.[pkg]?.scope;
  }

  /** The main screen is chosen among contexts presented as `screen` (20.14.1a rule 2). */
  active(): Entry | null {
    const cand = this.stack.filter((c) => (c.surface ?? "screen") === "screen");
    if (!cand.length) return null;
    return [...cand].sort((a, b) => a.priority - b.priority || a.ctx - b.ctx || a.serial - b.serial)[cand.length - 1];
  }

  panes(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const c of this.stack) {
      if ((c.surface ?? "screen") !== "screen") (out[c.surface] ??= []).push(c.key);
    }
    return out;
  }

  layoutOf(e: Entry): string {
    return this.override.get(e.key) || e.layout;
  }

  screen(): string {
    const a = this.active();
    return a === null ? "none" : this.layoutOf(a);
  }

  private showChange(acts: Actions): void {
    const s = this.screen();
    if (s !== this.shown) {
      this.shown = s;
      acts.push("show:" + s);
    }
  }

  refcounts(): Record<string, number> {
    const r: Record<string, number> = {};
    for (const c of this.stack) for (const p of c.subscribe) r[p] = (r[p] ?? 0) + 1;
    for (const [p, n] of this.explicit) r[p] = (r[p] ?? 0) + n;
    for (const [p, spec] of Object.entries(this.defs?.packages ?? {})) {
      if (spec.always && spec.scope !== undefined && this.owners.get(spec.scope)) r[p] = (r[p] ?? 0) + 1;
    }
    return r;
  }

  snapshotOwners(): Record<string, string | null> {
    const out: Record<string, string | null> = {};
    for (const [s, o] of this.owners) out[s] = o === null ? null : `${o[0]}@${o[1]}`;
    return out;
  }

  // -- definition
  onServerDef(ref: DefRef): Actions {
    return this.cached.has(ref.sha256) ? ["have_defs"] : ["need_defs"];
  }

  /** The definition document arrived: text is its exact bytes, sha256 the announced hash. */
  onDefs(text: string, sha256: string, actualSha256: string): Actions {
    if (actualSha256 !== sha256) {
      this.textClient = true;
      return ["reject_defs:hash"];
    }
    let doc: Definition;
    try {
      doc = JSON.parse(text) as Definition;
    } catch {
      this.textClient = true;
      return ["reject_defs:json"];
    }
    if (doc === null || typeof doc !== "object" || !("id" in doc) || !("context_types" in doc)) {
      this.textClient = true;
      return ["reject_defs:json"];
    }
    if ((doc.format ?? 1) > 1) {
      this.textClient = true;
      return ["reject_defs:format"];
    }
    this.cached.set(sha256, doc);
    return this.applyDefs(doc, sha256);
  }

  applyDefs(doc: Definition, sha256: string): Actions {
    const acts: Actions = [];
    const old = this.defs;
    this.defs = doc;
    this.defsSha = sha256;
    this.textClient = false;
    const scopes = doc.scopes ?? {};
    if (old === null) {
      for (const [s, spec] of Object.entries(scopes)) {
        if (!this.owners.has(s)) this.owners.set(s, null);
        const fixed = spec.owner?.fixed;
        if (fixed && this.owners.get(s) === null) {
          this.owners.set(s, [fixed, 1]);
          acts.push(`set_owner:${s}:${fixed}:1`);
        }
      }
      return [...acts, "defs_applied:" + doc.version];
    }
    if (semverMajor(doc.version) === semverMajor(old.version)) {
      for (const s of Object.keys(scopes)) if (!this.owners.has(s)) this.owners.set(s, null);
      return ["defs_applied:" + doc.version];
    }
    // major: drop the contexts of removed or re-scoped types and of removed scopes
    const dropped: string[] = [];
    const keep: Entry[] = [];
    for (const c of this.stack) {
      const t = doc.context_types[c.type];
      if (t === undefined || t.scope !== c.scope || !(c.scope in scopes)) dropped.push(c.key);
      else keep.push(c);
    }
    this.stack = keep;
    for (const s of [...this.owners.keys()]) if (!(s in scopes)) this.owners.delete(s);
    for (const s of Object.keys(scopes)) if (!this.owners.has(s)) this.owners.set(s, null);
    acts.push("defs_major_reset:" + (dropped.sort().join(",") || "-"));
    this.showChange(acts);
    return acts;
  }

  // -- scopes
  private resetScope(scope: string): void {
    this.stack = this.stack.filter((c) => c.scope !== scope);
    const live = new Set(this.stack.map((c) => c.key));
    for (const k of [...this.override.keys()]) if (!live.has(k)) this.override.delete(k);
    for (const [p, spec] of Object.entries(this.defs?.packages ?? {})) {
      if (spec.scope === scope) {
        this.data.delete(p);
        this.seq.delete(p);
        this.desync.delete(p);
        this.explicit.delete(p);
      }
    }
  }

  onScope(m: { rev: number; scope: string; owner?: { id: string; epoch?: number } | null }): Actions {
    if (this.defs === null) return ["ignore_no_defs"];
    if (m.rev <= this.lastRev) return ["ignore_old_rev"];
    const sc = m.scope;
    if (!(sc in (this.defs.scopes ?? {}))) return ["ignore_unknown_scope"];
    this.lastRev = m.rev;
    const nw = m.owner ?? null;
    const cur = this.owners.get(sc) ?? null;
    if (nw !== null) {
      const nid = nw.id;
      const nep = nw.epoch ?? 1;
      const ret = this.retired.get(sc);
      if (ret && ret[0] === nid && nep <= ret[1]) return ["ignore_retired_owner"];
      if (cur !== null && cur[0] === nid && cur[1] === nep) return [];
    } else if (cur === null) {
      return [];
    }
    const acts: Actions = [];
    if (cur !== null) this.retired.set(sc, cur);
    this.resetScope(sc);
    acts.push("reset_scope:" + sc);
    if (nw === null) {
      this.owners.set(sc, null);
      acts.push("clear_owner:" + sc);
    } else {
      const ep = nw.epoch ?? 1;
      this.owners.set(sc, [nw.id, ep]);
      acts.push(`set_owner:${sc}:${nw.id}:${ep}`);
    }
    this.showChange(acts);
    return acts;
  }

  // -- contexts
  private admit(c: Record<string, unknown>): [Entry | null, string] {
    const t = this.types()[String(c.type)];
    if (t === undefined) return [null, "ignore_unknown_type"];
    const scope = t.scope;
    if (c.scope !== undefined && c.scope !== null && c.scope !== scope) return [null, "ignore_scope_mismatch"];
    if (!this.owners.get(scope)) return [null, "ignore_no_owner"];
    this.serial++;
    const subs = Array.isArray(c.subscribe) ? (c.subscribe as { pkg: string }[]).map((s) => s.pkg) : [];
    return [
      {
        key: String(c.key),
        ctx: Number(c.ctx),
        type: String(c.type),
        scope,
        surface: chooseSurface(t.presentation ?? ["screen"], this.surfaces),
        layout: (c.layout as string) || t.layout || "",
        priority: c.priority !== undefined ? Number(c.priority) : (t.priority ?? 50),
        subscribe: subs,
        serial: this.serial,
        source: c,
      },
      "",
    ];
  }

  onContext(m: Record<string, unknown>): Actions {
    if (this.defs === null) return ["ignore_no_defs"];
    if (Number(m.rev) <= this.lastRev) return ["ignore_old_rev"];
    const op = m.op;
    const acts: Actions = [];
    // the packages of the contexts that leave: dropped with their data unless something else
    // still holds them (the Go SDK's ModelV2.OnContext and dropIfOrphan)
    const orphans: string[] = [];
    if (op === "push") {
      const c = m.context as Record<string, unknown>;
      const same = this.stack.find((x) => x.key === c.key);
      if (same !== undefined && Number(c.ctx) < same.ctx) return ["ignore_stale_push"];
      if (same !== undefined && Number(c.ctx) === same.ctx) {
        this.lastRev = Number(m.rev);
        return [];
      }
      const [e, why] = this.admit(c);
      if (e === null) return [why];
      this.lastRev = Number(m.rev);
      if (same !== undefined) orphans.push(...same.subscribe);
      this.stack = [...this.stack.filter((x) => x.key !== c.key), e];
      this.override.delete(String(c.key));
      acts.push("push:" + c.key);
    } else if (op === "pop") {
      const cur = this.stack.find((x) => x.key === m.key);
      if (cur === undefined || cur.ctx !== Number(m.ctx)) return ["ignore_stale_pop"];
      this.lastRev = Number(m.rev);
      this.stack = this.stack.filter((x) => x.key !== m.key);
      this.override.delete(String(m.key));
      orphans.push(...cur.subscribe);
      acts.push("pop:" + m.key);
    } else if (op === "set") {
      this.lastRev = Number(m.rev);
      for (const x of this.stack) orphans.push(...x.subscribe);
      const nw: Entry[] = [];
      for (const c of (m.stack as Record<string, unknown>[]) ?? []) {
        const [e, why] = this.admit(c);
        if (e !== null) nw.push(e);
        else acts.push(why);
      }
      this.stack = nw;
      const keys = new Set(nw.map((c) => c.key));
      for (const k of [...this.override.keys()]) if (!keys.has(k)) this.override.delete(k);
      acts.push("set_stack:" + nw.map((c) => c.key).join(","));
    } else if (op === "clear") {
      this.lastRev = Number(m.rev);
      const sc = m.scope as string | undefined;
      for (const x of this.stack) if (!(sc !== undefined && sc !== null && x.scope !== sc)) orphans.push(...x.subscribe);
      this.stack = this.stack.filter((c) => sc !== undefined && sc !== null && c.scope !== sc);
      acts.push("clear:" + (sc || "all"));
    }
    const held = this.refcounts();
    for (const p of orphans) {
      if ((held[p] ?? 0) === 0) {
        this.data.delete(p);
        this.seq.delete(p);
        this.desync.delete(p);
      }
    }
    this.showChange(acts);
    return acts;
  }

  onLayout(m: { key: string; ctx: number; layout: string }): Actions {
    if (this.defs === null) return ["ignore_no_defs"];
    const cur = this.stack.find((x) => x.key === m.key);
    if (cur === undefined || cur.ctx !== m.ctx) return ["ignore_unknown_context"];
    this.override.set(m.key, m.layout);
    const acts: Actions = [`layout:${m.key}:${m.layout}`];
    this.showChange(acts);
    return acts;
  }

  // -- data (7.1, 7.2)
  onData(pkg: string, m: DataMessage): Actions {
    if (this.defs === null) return ["ignore_no_defs"];
    const sc = this.scopeOfPkg(pkg);
    if (sc === undefined) return ["ignore_unknown_package"];
    const owner = this.owners.get(sc) ?? null;
    if (owner === null) return ["ignore_no_owner"];
    if (m.owner !== owner[0] || (m.epoch ?? 1) !== owner[1]) return ["ignore_stale_owner"];
    if ((this.refcounts()[pkg] ?? 0) === 0) return ["ignore_unheld"];
    const seq = m.seq;
    if (m.full) {
      // a full snapshot is a merge into nothing (the Go SDK's data.Store): null members are dropped,
      // and an object over the 4096-key cap is cut to its first 4096 keys in sorted order
      this.data.set(pkg, truncateKeys(stripNulls(m.d), 0));
      if (seq !== undefined) this.seq.set(pkg, seq);
      this.desync.delete(pkg);
      return ["apply_full"];
    }
    if (seq !== undefined) {
      if (this.desync.has(pkg)) return ["ignore_desync"];
      const last = this.seq.get(pkg);
      if (last === undefined || !this.data.has(pkg)) {
        this.desync.add(pkg);
        this.onResync(pkg, 0);
        return ["resync"];
      }
      if (seq <= last) return ["ignore_old_seq"];
      if (seq > last + 1) {
        this.desync.add(pkg);
        this.onResync(pkg, last);
        return ["resync"];
      }
      this.seq.set(pkg, seq);
    }
    this.data.set(pkg, mergePatch(this.data.get(pkg) ?? {}, m.d ?? {}));
    return ["apply_delta"];
  }

  subscribe(pkg: string): Actions {
    this.explicit.set(pkg, (this.explicit.get(pkg) ?? 0) + 1);
    return [];
  }
}
