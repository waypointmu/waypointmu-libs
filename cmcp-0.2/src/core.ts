// SPDX-License-Identifier: GPL-3.0-or-later

// The CMCP 0.2 protocol driver: the client state machine (CMCP-0.2.md 3.3), the definition and
// pack transfers (5.2, 10), the command catalogue and Cobra.Cmd (8.4), Context.Close (8.2),
// resync (7.2), events and sound. It holds no UI: View draws from Model.

import { Actions, DefRef, Definition, Model, negotiate } from "./model";
import { Pack, checkPack } from "./layout";

export interface Verb {
  name: string;
  consoles?: string[];
  mutating?: boolean;
  class?: string;
  text?: string;
  args?: Record<string, ArgSpec>;
  rate_per_s?: number;
  [k: string]: unknown;
}

export interface ArgSpec {
  type?: string;
  min?: number;
  max?: number;
  maxlen?: number;
  values?: unknown[];
  pattern?: string;
  required?: boolean;
  items?: ArgSpec;
  maxitems?: number;
}

export interface PackEntry {
  id: string;
  kind: string;
  version?: string;
  sha256: string;
  size?: number;
  inline?: boolean;
  url?: string;
}

export interface Reply {
  id?: number;
  ok: boolean;
  err?: string;
  hint?: string;
  hint_cmd?: string;
  [k: string]: unknown;
}

export interface Hooks {
  changed(acts: Actions): void; // control or data changed: redraw
  data(pkg: string): void; // one package's document changed
  notice(text: string, n?: NoticeInfo): void; // the notice line (06 6.16)
  event(e: Record<string, unknown>): void; // Cobra.Event
  sound(pkg: string, m: Record<string, unknown>): void; // Sound.*
  echo(text: string): void; // a mutating command's typed form (8.4)
  packReady(p: Pack): void;
}

/**
 * A notice as the CMCP Go SDK's notice package holds it: an id (a newer notice with the same id
 * replaces it in place), its kind and state, and the text. A host with a notice queue of its own
 * (wpmu) shows them with the SDK's timing.
 */
export interface NoticeInfo {
  id: string;
  kind: "info" | "download" | "accepted" | "using" | "warning" | "error";
  state?: "active" | "done" | "failed";
  text: string;
  done?: number;
  total?: number;
}

export interface ClientInfo {
  name: string;
  version: string;
  kind: string; // gui, tty, headless
  surfaces: string[];
  render?: { kind: string; fps?: number; surfaces: string[] };
  widgets: Record<string, number>;
  themes?: string[]; // Hello.themes: the themes this client draws
  theme?: () => string; // Hello.theme: the player's choice when the Hello is sent
}

// Hello.max: the largest message this client accepts (the Welcome with a whole catalogue is about
// 20 KiB); the same as wpmu's built-in client announces.
const MAX_BODY = 65536;

const CHUNK_TIMEOUT_MS = 30000;
const REPLY_TIMEOUT_MS = 10000;
const CLOSE_TIMEOUT_MS = 5000;
const MAX_DEFS = 1 << 20;

type State = "off" | "declared" | "hello_sent" | "ready" | "closed";

interface Chunks {
  sha256: string;
  parts: string[];
  got: number;
  total: number;
  timer: number;
  done: (text: string, b64: string[]) => void;
}

export class Core {
  state: State = "off";
  proto = 0;
  model: Model;
  welcome: Record<string, unknown> = {};
  catalogue = new Map<string, Verb>();
  commandsComplete = false; // no verb is offered before the Welcome's catalogue is whole (session catalogComplete)
  private commandParts = new Map<number, Verb[]>();
  private commandPartsTotal = 1;
  packs = new Map<string, PackEntry>(); // id -> entry (latest announced)
  packData = new Map<string, Pack>(); // sha256 -> verified pack
  packText = new Map<string, string>(); // sha256 -> the verified pack's text
  /** The ship's alert as the Go SDK keeps it: the alert member of the latest document of a scope with always-held packages. */
  alert = "";
  private packWanted = new Set<string>(); // sha256 being fetched
  private chunks = new Map<string, Chunks>(); // "defs:" or "pack:" + sha256
  private nextId = 0;
  private pending = new Map<number, { resolve: (r: Reply) => void; timer: number }>();
  private rate = new Map<string, number[]>(); // verb -> recent send times (ms)
  private resyncAt = new Map<string, number>();
  private defsRef: DefRef | null = null;
  private now: () => number;

  constructor(
    private info: ClientInfo,
    private hooks: Hooks,
    now: () => number = () => Date.now(),
  ) {
    this.model = new Model(info.surfaces);
    this.now = now;
    this.model.onResync = (pkg, have) => this.resync(pkg, have);
  }

  /** session.scopeHasAlert: a scope whose always-held packages carry the ship's status (the ship scope of a space game). */
  scopeHasAlert(scope: string): boolean {
    return Object.values(this.model.defs?.packages ?? {}).some((p) => p.scope === scope && p.always === true);
  }

  /** The verbs of the catalogue in the order the game sent them (session catalogOrder). */
  catalogueOrder(): string[] {
    const out: string[] = [];
    for (const part of [...this.commandParts.keys()].sort((a, b) => a - b)) for (const v of this.commandParts.get(part) ?? []) if (!out.includes(v.name)) out.push(v.name);
    return out;
  }

  /** A layout pack held and verified (session PackAvailable). */
  packAvailable(id: string): boolean {
    return [...this.packData.values()].some((p) => p.id === id);
  }

  /** The held pack with this id (the latest verified), without fetching it. */
  heldPack(id: string): Pack | undefined {
    const e = this.packs.get(id);
    if (e) {
      const p = this.packData.get(e.sha256);
      if (p) return p;
    }
    let out: Pack | undefined;
    for (const p of this.packData.values()) if (p.id === id) out = p;
    return out;
  }

  /** The client kind this core announces (gui, tty, headless). */
  kind(): string {
    return this.info.kind;
  }

  private send(pkg: string, data?: unknown): void {
    wpmu.gmcp.send(pkg, data);
  }

  /** The gate is declared (Core.Supports has "Cobra 2"): wait for Cobra.Server. */
  declare(): void {
    if (this.state === "off" || this.state === "closed") this.state = "declared";
  }

  /** Routes one received message. */
  handle(pkg: string, m: Record<string, unknown>): void {
    const acts = this.dispatch(pkg, m ?? {});
    if (acts.length) this.hooks.changed(acts);
  }

  private dispatch(pkg: string, m: Record<string, unknown>): Actions {
    switch (pkg) {
      case "Cobra.Server":
        return this.onServer(m);
      case "Cobra.Welcome":
        return this.onWelcome(m);
      case "Cobra.Commands":
        this.onCommands(m);
        return [];
      case "Cobra.Bye":
        this.state = "closed";
        this.hooks.notice("The game ended its graphical session" + (m.text ? ": " + m.text : "."));
        return ["bye"];
      case "Cobra.Defs":
        if (m.def) return this.announceDefs(m.def as DefRef);
        return [];
      case "Cobra.Defs.Ref":
        this.fetchDefs(m as unknown as DefRef);
        return [];
      case "Cobra.Defs.Data":
        this.chunk("defs:", m, (text) => this.defsArrived(text));
        return [];
      case "Cobra.Defs.Fail":
        this.hooks.notice("The game could not send its interface definition: " + (m.reason ?? "unknown") + ". Text mode.");
        return [];
      case "Cobra.Pack.Ref":
        this.fetchPack(m as unknown as PackEntry);
        return [];
      case "Cobra.Pack.Data":
        this.chunk("pack:", m, (text) => this.packArrived(String(m.sha256), text));
        return [];
      case "Cobra.Pack.Fail":
        this.packWanted.delete(String(m.sha256 ?? ""));
        this.hooks.notice("Could not download pack " + (m.id ?? "") + ": " + (m.err ?? "failed") + ", using built-in");
        return [];
      case "Cobra.Scope": {
        const acts = this.model.onScope(m as never);
        for (const a of acts) if (a.startsWith("reset_scope:") && this.scopeHasAlert(a.slice(12))) this.alert = "";
        if (acts.length && !acts[0].startsWith("ignore_")) this.wantOwnerPack(m);
        return acts;
      }
      case "Cobra.Context":
        return this.model.onContext(m);
      case "Cobra.Layout":
        return this.model.onLayout(m as never);
      case "Cobra.Reply":
      case "Cobra.Error":
        this.onReply(m as Reply);
        return [];
      case "Cobra.Event":
        this.hooks.event(m);
        return [];
      case "Cobra.Subscribed":
        return [];
    }
    if (pkg.startsWith("Sound.")) {
      this.hooks.sound(pkg, m);
      return [];
    }
    if (pkg.startsWith("Cobra.")) return [];
    const acts = this.model.onData(pkg, m);
    if (acts[0] === "apply_full" || acts[0] === "apply_delta") {
      const sc = this.model.scopeOfPkg(pkg);
      if (sc !== undefined && this.scopeHasAlert(sc)) {
        const doc = this.model.data.get(pkg) as Record<string, unknown> | undefined;
        const al = typeof doc?.alert === "string" ? doc.alert : "";
        if (al !== "" && al !== this.alert) this.alert = al;
      }
      this.hooks.data(pkg);
    }
    return [];
  }

  // -- negotiation (3.3 to 3.7)
  private onServer(m: Record<string, unknown>): Actions {
    if (this.state !== "declared" && this.state !== "hello_sent" && this.state !== "ready") return [];
    const n = negotiate(["Cobra 2"], (m.proto as number[]) ?? []);
    if (n.outcome !== "v2") {
      this.send("Cobra.Bye", { reason: "no_common_version" });
      this.state = "closed";
      this.hooks.notice("This game's graphical console speaks another CMCP edition: text mode.");
      return ["text"];
    }
    this.proto = 2;
    this.sendHello();
    if (m.def) return this.announceDefs(m.def as DefRef);
    return [];
  }

  /**
   * Sends Cobra.Hello. The members go in the order of the CMCP Go SDK's msg.Hello (proto, client,
   * max, render, widgets, themes, theme, audio, packs, ..., defs) and empty ones are left out as
   * it leaves them out, so a game sees the same bytes from this extension as from wpmu's built-in
   * client. No audio is claimed: wpmu.media.play is not implemented, so no Sound.* is wanted.
   */
  sendHello(): void {
    const i = this.info;
    const hello: Record<string, unknown> = { proto: 2, client: { name: i.name, version: i.version, kind: i.kind }, max: MAX_BODY };
    if (i.render) hello.render = { kind: i.render.kind, fps: i.render.fps, surfaces: i.render.surfaces };
    if (Object.keys(i.widgets).length) hello.widgets = canonical(i.widgets);
    if (i.themes?.length) hello.themes = i.themes;
    const theme = i.theme?.() ?? "";
    if (theme) hello.theme = theme;
    const packs: Record<string, unknown> = { formats: [1], inline: true, https: true };
    const cache = [...this.packData.values()].slice(-16).map((p) => ({ id: p.id, version: p.version, sha256: this.shaOf(p) }));
    if (cache.length) packs.cache = cache;
    hello.packs = packs;
    if (this.model.defs) hello.defs = [{ id: this.model.defs.id, version: this.model.defs.version, sha256: this.model.defsSha }];
    this.send("Cobra.Hello", hello);
    this.state = "hello_sent";
  }

  private shaOf(p: Pack): string {
    for (const [sha, q] of this.packData) if (q === p) return sha;
    return "";
  }

  private onWelcome(m: Record<string, unknown>): Actions {
    this.welcome = m;
    this.state = "ready";
    this.catalogue.clear();
    this.commandParts.clear();
    const parts = Number(m.commands_parts ?? 1);
    this.commandPartsTotal = parts > 1 ? parts : 1;
    this.commandParts.set(1, (m.commands as Verb[]) ?? []);
    this.rebuildCatalogue();
    for (const p of (m.packs as PackEntry[]) ?? []) this.packs.set(p.id, p);
    const acts: Actions = ["ready"];
    if (m.def) acts.push(...this.announceDefs(m.def as DefRef));
    return acts;
  }

  private onCommands(m: Record<string, unknown>): void {
    this.commandParts.set(Number(m.part), (m.commands as Verb[]) ?? []);
    this.commandPartsTotal = Number(m.parts ?? this.commandPartsTotal);
    this.rebuildCatalogue();
  }

  private rebuildCatalogue(): void {
    this.catalogue.clear();
    for (const vs of this.commandParts.values()) for (const v of vs) this.catalogue.set(v.name, v);
    this.commandsComplete = this.commandParts.size >= this.commandPartsTotal;
  }

  // -- the definition (5.2)
  private defsAsked = "";

  private announceDefs(ref: DefRef): Actions {
    const acts = this.model.onServerDef(ref);
    this.defsRef = ref;
    if (acts[0] === "need_defs") {
      if (this.defsAsked === ref.sha256) return acts; // Server and Welcome both announce it: ask once
      this.defsAsked = ref.sha256;
      this.send("Cobra.Defs.Get", { id: ref.id, version: ref.version, sha256: ref.sha256 });
    } else if (this.model.defsSha !== ref.sha256) {
      const doc = this.model.cached.get(ref.sha256) as Definition;
      acts.push(...this.model.applyDefs(doc, ref.sha256));
      this.send("Cobra.Defs.Have", { id: ref.id, version: ref.version, sha256: ref.sha256 });
    }
    return acts;
  }

  private fetchDefs(ref: DefRef): void {
    if (!ref.url) return;
    wpmu.fetch(ref.url, { sha256: ref.sha256, maxSize: ref.size || MAX_DEFS }).then(
      (r) => this.defsArrived(r.text),
      (e: unknown) => this.hooks.notice("Could not download the interface definition: " + String(e) + ". Text mode."),
    );
  }

  private defsArrived(text: string): void {
    const ref = this.defsRef;
    if (!ref) return;
    const acts = this.model.onDefs(text, ref.sha256, wpmu.crypto.sha256(text));
    if (acts[0]?.startsWith("reject_defs")) {
      this.hooks.notice(
        acts[0] === "reject_defs:format" ? "This game needs a newer client for its graphical console: text mode." : "The game's interface definition is invalid: text mode.",
      );
    } else {
      this.send("Cobra.Defs.Have", { id: ref.id, version: ref.version, sha256: ref.sha256 });
    }
    this.hooks.changed(acts);
  }

  // -- inline transfers (10.2): base64 chunks, verified at the end
  private chunk(kind: string, m: Record<string, unknown>, done: (text: string) => void): void {
    const sha = String(m.sha256 ?? "");
    const key = kind + sha;
    const parts = Number(m.parts ?? 1);
    const part = Number(m.part ?? 1);
    if (!sha || parts < 1 || parts > 64 || part < 1 || part > parts) return;
    let c = this.chunks.get(key);
    if (!c) {
      c = { sha256: sha, parts: new Array<string>(parts).fill(""), got: 0, total: parts, timer: 0, done: () => {} };
      this.chunks.set(key, c);
    }
    const cur = c;
    if (cur.parts[part - 1]) {
      if (cur.parts[part - 1] !== m.data) this.abortChunks(key, "a conflicting duplicate part");
      return;
    }
    cur.parts[part - 1] = String(m.data ?? "");
    cur.got++;
    if (cur.timer) wpmu.timer.cancel(cur.timer);
    cur.timer = wpmu.timer.after(CHUNK_TIMEOUT_MS, () => this.abortChunks(key, "a missing part"));
    if (cur.got < cur.total) return;
    wpmu.timer.cancel(cur.timer);
    this.chunks.delete(key);
    if (wpmu.crypto.sha256({ base64: cur.parts }) !== sha) {
      this.hooks.notice("A download failed its integrity check and was discarded.");
      return;
    }
    let text: string;
    try {
      text = wpmu.encoding.base64ToText(cur.parts);
    } catch {
      this.hooks.notice("A download was not valid text and was discarded.");
      return;
    }
    done(text);
  }

  private abortChunks(key: string, why: string): void {
    const c = this.chunks.get(key);
    if (!c) return;
    wpmu.timer.cancel(c.timer);
    this.chunks.delete(key);
    this.hooks.notice("A transfer ended early (" + why + ").");
  }

  // -- packs (10)
  /**
   * Gets a pack the client needs now, once (session maybeWant): a held one (by sha256) or one
   * already on its way is not asked again. An inline pack is asked for with Cobra.Pack.Get, any
   * other is downloaded from its url (session wpmu's packFetch order).
   */
  want(p: PackEntry): void {
    if (!p?.sha256 || this.packData.has(p.sha256) || this.packWanted.has(p.sha256)) return;
    this.packWanted.add(p.sha256);
    if (!this.packs.has(p.id) || this.packs.get(p.id)!.sha256 !== p.sha256) this.packs.set(p.id, p);
    if (p.inline || !p.url) {
      this.progress(p);
      this.send("Cobra.Pack.Get", { id: p.id, version: p.version, sha256: p.sha256 });
      return;
    }
    this.fetchPack(p);
  }

  /** The packs needed now (session refreshWanted2): the layout pack of the active context's layout, from the Welcome or the definition. */
  refreshWanted(activeLayout: string): void {
    if (this.state !== "ready") return;
    const i = activeLayout.indexOf("/");
    if (i <= 0) return;
    const id = activeLayout.slice(0, i);
    const inWelcome = ((this.welcome.packs as PackEntry[]) ?? []).filter((p) => p.id === id);
    for (const p of inWelcome) if (p.kind !== "theme" && p.kind !== "sounds") this.want(p);
    if (!inWelcome.length) for (const l of this.model.defs?.layouts ?? []) if (l.id === id && l.sha256) this.want({ id: l.id, kind: "layout", version: l.version, sha256: l.sha256 });
  }

  /** A new scope owner names its own layout pack (session wantOwnerPack): it is wanted at once. */
  wantOwnerPack(m: Record<string, unknown>): void {
    const o = m.owner as { pack?: { sha256?: string }; packs?: PackEntry[] } | null | undefined;
    if (!o?.pack?.sha256) return;
    for (const p of o.packs ?? []) if (p.sha256 === o.pack.sha256) this.want(p);
  }

  /** Makes sure the pack with this id is held; fetches it lazily. Returns it when present. */
  pack(id: string): Pack | undefined {
    const e = this.packs.get(id);
    if (!e) return undefined;
    const have = this.packData.get(e.sha256);
    if (have) return have;
    if (this.packWanted.has(e.sha256)) return undefined;
    this.packWanted.add(e.sha256);
    if (e.url && !e.inline) this.fetchPack(e);
    else {
      this.progress(e);
      this.send("Cobra.Pack.Get", { id: e.id, version: e.version, sha256: e.sha256 });
    }
    return undefined;
  }

  private fetchPack(e: PackEntry): void {
    if (!e.url) return;
    this.progress(e);
    wpmu.fetch(e.url, { sha256: e.sha256, maxSize: e.size || 1 << 20 }).then(
      (r) => this.packArrived(e.sha256, r.text),
      (err: unknown) => {
        this.packWanted.delete(e.sha256);
        this.packFailed(e, String(err));
      },
    );
  }

  /** The SDK's notice texts for a pack transfer (session PackProgress, PackDownloaded, PackFailed). */
  private packNotice(e: { id: string; kind?: string }): { id: string; name: string } {
    const kind = e.kind || "layout";
    return { id: "pack:" + kind + ":" + e.id, name: e.id + " " + kind + " pack" };
  }

  private progress(e: PackEntry): void {
    const n = this.packNotice(e);
    this.hooks.notice("Downloading " + n.name, { id: n.id, kind: "download", state: "active", text: "Downloading " + n.name, done: 0, total: e.size ?? 0 });
  }

  private packFailed(e: PackEntry, why: string): void {
    const n = this.packNotice(e);
    const text = "Could not download " + n.name + ": " + why + ", using built-in";
    this.hooks.notice(text, { id: n.id, kind: "download", state: "failed", text });
  }

  private packArrived(sha256: string, text: string): void {
    this.packWanted.delete(sha256);
    let p: Pack;
    try {
      p = JSON.parse(text) as Pack;
    } catch {
      this.hooks.notice("A pack was not valid JSON and was discarded.");
      return;
    }
    const why = checkPack(p);
    if (why) {
      this.hooks.notice("Pack " + p.id + " was refused: " + why);
      return;
    }
    this.packData.set(sha256, p);
    this.packText.set(sha256, text);
    // the words wpmu's built-in client uses on its notice line
    const kind = [...this.packs.values()].find((x) => x.sha256 === sha256)?.kind || "layout";
    const n = this.packNotice({ id: p.id, kind });
    this.hooks.notice("Downloaded " + n.name, { id: n.id, kind: "download", state: "done", text: "Downloaded " + n.name });
    this.hooks.packReady(p);
  }

  /** Adds a verified pack directly (tests, a local cache). */
  addPack(sha256: string, p: Pack): string {
    const why = checkPack(p);
    if (!why) this.packData.set(sha256, p);
    return why;
  }

  // -- commands (8.4)
  /** The verbs the player may use now: the active context's, plus verbs usable anywhere. */
  offered(): Set<string> {
    const out = new Set<string>();
    const a = this.model.active();
    if (a && (a.source.readonly === true || this.model.types()[a.type]?.readonly === true && a.source.readonly !== false)) return out;
    for (const c of (a?.source.commands as string[]) ?? []) out.add(c);
    for (const v of this.catalogue.values()) if (Array.isArray(v.consoles) && v.consoles.length === 0) out.add(v.name);
    return out;
  }

  /** Checks a command against the catalogue and its argument specs; "" when it may be sent. */
  check(cmd: string, args: Record<string, unknown>): string {
    if (this.state !== "ready" || !this.commandsComplete) return "not_ready";
    const v = this.catalogue.get(cmd);
    if (!v) return "unknown_cmd";
    if (!this.offered().has(cmd)) return "not_available";
    for (const [name, spec] of Object.entries(v.args ?? {})) {
      const why = checkArg(spec, args[name]);
      if (why) return "bad_args:" + name + ":" + why;
    }
    return "";
  }

  /** Sends Cobra.Cmd; the promise settles with the reply (or a local refusal). */
  command(cmd: string, args: Record<string, unknown> = {}, text?: string): Promise<Reply> {
    const why = this.check(cmd, args);
    if (why) return Promise.resolve({ ok: false, err: why.split(":")[0], hint: why });
    const v = this.catalogue.get(cmd)!;
    if (!this.allowRate(cmd, v)) return Promise.resolve({ ok: false, err: "rate_limited" });
    if (v.mutating && v.text) this.hooks.echo(fillTemplate(v.text, args));
    const id = (this.nextId = (this.nextId % 4294967295) + 1);
    // args with their members sorted, as the Go SDK encodes a map: the same bytes as wpmu's
    // built-in client sends for the same command, whatever order a pack wrote them in.
    const msg: Record<string, unknown> = { id, cmd, args: canonical(args) };
    if (text) msg.text = text;
    const scope = this.verbScope(cmd);
    const owner = scope ? this.model.owners.get(scope) : undefined;
    if (owner) msg.epoch = owner[1];
    this.send("Cobra.Cmd", msg);
    return new Promise((resolve) => {
      const timer = wpmu.timer.after(REPLY_TIMEOUT_MS, () => {
        this.pending.delete(id);
        resolve({ id, ok: false, err: "timeout" });
      });
      this.pending.set(id, { resolve, timer });
    });
  }

  private verbScope(cmd: string): string | undefined {
    const a = this.model.active();
    if (a && ((a.source.commands as string[]) ?? []).includes(cmd)) return a.scope;
    return undefined;
  }

  private allowRate(cmd: string, v: Verb): boolean {
    const now = this.now();
    const limits: [string, number][] = [];
    const lim = (this.welcome.limits as Record<string, number>) ?? {};
    if (lim.cmd_rate_per_s) limits.push(["*", lim.cmd_rate_per_s]);
    if (v.rate_per_s) limits.push([cmd, v.rate_per_s]);
    for (const [k, perS] of limits) {
      const ts = (this.rate.get(k) ?? []).filter((t) => now - t < 1000);
      if (ts.length >= perS) return false;
      this.rate.set(k, ts);
    }
    for (const [k] of limits) this.rate.get(k)!.push(now);
    return true;
  }

  private onReply(r: Reply): void {
    const id = Number(r.id);
    const p = this.pending.get(id);
    if (!p) return;
    wpmu.timer.cancel(p.timer);
    this.pending.delete(id);
    if (!r.ok && r.hint) this.hooks.notice(r.hint);
    p.resolve(r);
  }

  /** The player closed the active screen: tell the game, which decides (8.2). */
  close(reason = "user"): Promise<Reply> {
    const a = this.model.active();
    if (!a) return Promise.resolve({ ok: false, err: "not_found" });
    const id = (this.nextId = (this.nextId % 4294967295) + 1);
    this.send("Cobra.Context.Close", { id, key: a.key, ctx: a.ctx, reason });
    return new Promise((resolve) => {
      const timer = wpmu.timer.after(CLOSE_TIMEOUT_MS, () => {
        this.pending.delete(id);
        resolve({ id, ok: false, err: "timeout" });
      });
      this.pending.set(id, { resolve, timer });
    });
  }

  // -- live data (7.2): at most one Resync per package per second
  private resync(pkg: string, have: number): void {
    const now = this.now();
    if (now - (this.resyncAt.get(pkg) ?? -Infinity) < 1000) return;
    this.resyncAt.set(pkg, now);
    this.send("Cobra.Resync", { pkg, have });
  }
}

/** A copy of v with every object's members in sorted key order (Go's encoding of a map). */
export function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) out[k] = canonical((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}

/** A verb's text template with {arg} filled in. */
export function fillTemplate(t: string, args: Record<string, unknown>): string {
  return t.replace(/\{([a-z_][a-z0-9_]*)\}/g, (_, k: string) => (args[k] === undefined ? "" : String(args[k])));
}

function checkArg(spec: ArgSpec, v: unknown): string {
  if (v === undefined || v === null) return spec.required ? "required" : "";
  const isInt = (x: unknown): boolean => typeof x === "number" && Number.isInteger(x);
  switch (spec.type) {
    case "int":
      if (!isInt(v)) return "not an integer";
      break;
    case "number":
      if (typeof v !== "number" || !Number.isFinite(v)) return "not a number";
      break;
    case "bool":
      if (typeof v !== "boolean") return "not a boolean";
      break;
    case "enum":
      if (spec.values && !spec.values.includes(v)) return "not one of the values";
      break;
    case "list":
      if (!Array.isArray(v)) return "not a list";
      if (spec.maxitems !== undefined && v.length > spec.maxitems) return "too many items";
      if (spec.items) for (const x of v) if (checkArg(spec.items, x)) return "bad item";
      return "";
    case "string":
    case "text":
    case "id":
    case "cid":
      if (typeof v !== "string") return "not a string";
      break;
  }
  if (typeof v === "number") {
    if (spec.min !== undefined && v < spec.min) return "below min";
    if (spec.max !== undefined && v > spec.max) return "above max";
  }
  if (typeof v === "string") {
    if (spec.maxlen !== undefined && v.length > spec.maxlen) return "too long";
    if (spec.pattern && !new RegExp("^(?:" + spec.pattern + ")$").test(v)) return "does not match";
  }
  return "";
}
