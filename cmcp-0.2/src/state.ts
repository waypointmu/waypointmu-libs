// SPDX-License-Identifier: GPL-3.0-or-later

// The engine's CMCP core as this extension reads it (wpmu.cmcp.*, waypointmu docs/design/09 part 6):
// the protocol state is the engine's (handshake, scopes, contexts, live data, packs, commands);
// this file only caches the current view and the parsed text of the verified packs. Nothing here
// applies a protocol rule.

import { Pack } from "./layout";

/** One context of the stack (waypointmu cmcp.ContextView). */
export interface Ctx {
  key: string;
  ctx: number;
  type: string;
  scope?: string;
  id?: string;
  name?: string;
  title?: string;
  layout?: string;
  layouts?: string[];
  level?: number;
  commands?: string[];
  data?: unknown;
  readonly?: boolean;
  theme?: string;
  priority: number;
  active: boolean;
  effective_layout: string;
  ambient_on: boolean;
  surface: string;
}

/** A context type of the definition (the parts the presentation reads). */
export interface CtxType {
  scope?: string;
  layout?: string;
  layouts?: string[];
  dock?: string;
  presentation?: string[];
  theme?: string;
  [k: string]: unknown;
}

/** wpmu.cmcp.state() (waypointmu cmcp.View). */
export interface CmcpState {
  edition: string;
  state: string;
  text_client: boolean;
  generation: number;
  kind: string;
  alert: string;
  title: string;
  readonly: boolean;
  scopes: Record<string, { title?: string; owner: Record<string, unknown> | null }>;
  contexts: Ctx[];
  active: string;
  layout: string;
  commands: string[];
  types: Record<string, CtxType>;
  layouts: { id: string; version?: string; sha256?: string }[];
  packs: string[];
  notice?: { id: string; kind: string; text: string; state?: string; done?: number; total?: number };
}

const EMPTY: CmcpState = {
  edition: "", state: "none", text_client: false, generation: 0, kind: "headless", alert: "", title: "", readonly: false,
  scopes: {}, contexts: [], active: "", layout: "", commands: [], types: {}, layouts: [], packs: [],
};

/** The core's view, refreshed on its change events, and the verified packs parsed once each. */
export class Source {
  st: CmcpState = EMPTY;
  private parsed = new Map<string, { text: string; pack: Pack | null }>();

  refresh(): CmcpState {
    const s = wpmu.cmcp.state() as Partial<CmcpState>;
    this.st = { ...EMPTY, ...s };
    return this.st;
  }

  active(): Ctx | null {
    return this.st.contexts.find((c) => c.active) ?? null;
  }

  types(): Record<string, CtxType> {
    return this.st.types ?? {};
  }

  data(pkg: string): unknown {
    return wpmu.cmcp.data(pkg);
  }

  /** A verified layout pack of this connection, parsed (undefined when the core holds none). */
  pack(id: string): Pack | undefined {
    const p = wpmu.cmcp.pack(id);
    if (!p || p.kind !== "layout") return undefined;
    const have = this.parsed.get(id);
    if (have && have.text === p.text) return have.pack ?? undefined;
    let pack: Pack | null = null;
    try {
      pack = JSON.parse(p.text) as Pack;
    } catch {
      pack = null; // the core verified it; a pack that does not parse here is not shown
    }
    this.parsed.set(id, { text: p.text, pack });
    return pack ?? undefined;
  }

  /** The layout packs to look a bare screen name up in: the definition's, then any held. */
  layoutIds(): string[] {
    return [...new Set([...this.st.layouts.map((l) => l.id), ...this.st.packs])];
  }

  /** Sends a catalogue verb through the core; a failed reply's hint becomes a notice. */
  command(cmd: string, args: Record<string, unknown>, text?: string): void {
    wpmu.cmcp.cmd(cmd, args, text ? { text } : {}).then(
      (r) => {
        if (!r.ok && r.hint) wpmu.events.raise("cmcp.notice", { id: "", kind: "warn", text: r.hint });
      },
      (e: unknown) => wpmu.log.info("cmcp: " + cmd + ": " + String(e)),
    );
  }
}
