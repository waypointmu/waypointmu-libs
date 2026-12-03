// SPDX-License-Identifier: GPL-3.0-or-later

// The parts of the WaypointMU JS API (waypointmu lang/js, core.APIVersion 5) this extension uses.
// The CMCP protocol is the engine's (wpmu.cmcp.*); everything else is a generic engine service.

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

interface UIEventPayload {
  tree: string;
  node: string;
  name: string;
  value: unknown;
}

/** wpmu.cmcp.cmd's answer: the game's Cobra.Reply (or the 10 s timeout). */
interface CmcpReply {
  ok: boolean;
  cmd: string;
  id?: number;
  err?: string;
  hint?: string;
  hint_cmd?: string;
  result?: Record<string, unknown>;
}

declare const wpmu: {
  display(): { Frontend?: string; Client?: { Name?: string; Version?: string }; [k: string]: unknown }; // display.Caps
  cmcp: {
    state(): unknown; // cmcp.View (state.ts CmcpState)
    data(pkg?: string): unknown;
    pack(id: string): { id: string; kind: string; text: string } | null;
    commands(): unknown[];
    on(event: "change" | "data" | "event" | "sound" | "ready" | "bye" | "notice" | "reply" | "echo", fn: (...args: unknown[]) => void): number;
    off(handle: number): void;
    cmd(verb: string, args?: Record<string, unknown>, opts?: { text?: string }): Promise<CmcpReply>;
    close(reason?: string): void;
    show(screen: string): void;
  };
  events: {
    raise(name: string, ...args: unknown[]): void;
    on(name: string, fn: (...args: unknown[]) => void): number;
    off(handle: number): void;
  };
  timer: { after(ms: number, fn: () => void): number; cancel(h: number): void };
  log: { info(t: string): void; warn(t: string): void; error(t: string): void };
  ui: {
    _raw: {
      callback(fn: (e: UIEventPayload) => void): string;
      cmcpEval(expr: string, locals: Record<string, unknown>): unknown;
      cmcpCheck(expr: string): string;
      wm: {
        info(): { current: string; console: { id: string; tree: string }; windows?: { id: string; screen: string }[] };
        screen(name: string): unknown;
        window(spec: Record<string, unknown>, root: UINode): { id: string; tree: string };
        op(id: string, op: string, arg?: unknown): void;
        tile(screen: string, dir: string, ids: string[]): void;
        show(screen: string, head: string): void;
        patch(tree: string, ops: unknown[]): void;
        data: { set(path: string, value: unknown): void; get(path: string): unknown };
        frame(screen: string, root: UINode | null): string;
        theme: {
          state(state: string): void;
          get(name: string): { name: string; current: string; player: string; state: string; [k: string]: unknown };
          set(name: string): void;
          extend(base: string, name: string, over: Record<string, unknown>): string;
        };
      };
    };
  };
};

// A widget-tree node (waypointmu ui.Node).
interface UINode {
  id: string;
  widget: string;
  props?: Record<string, unknown>;
  bind?: Record<string, string>;
  on?: Record<string, { callback: string }>;
  layout?: Record<string, unknown>;
  children?: UINode[];
}
