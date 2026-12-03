// SPDX-License-Identifier: GPL-3.0-or-later

// The parts of the WaypointMU JS API (waypointmu lang/js, core.APIVersion 3) this extension uses.
// Every call is a generic engine service; none of them knows CMCP.

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

interface FetchResult {
  text: string;
  sha256: string;
  fromCache: boolean;
}

interface UIEventPayload {
  tree: string;
  node: string;
  name: string;
  value: unknown;
}

declare const wpmu: {
  display(): { Frontend?: string; Client?: { Name?: string; Version?: string }; [k: string]: unknown }; // display.Caps
  gmcp: {
    send(pkg: string, data?: unknown): void;
    claim(prefix: string, fn: (pkg: string, data: Json) => void): number;
    release(handle: number): void;
    supports: { add(entry: string): void; remove(entry: string): void };
  };
  perm: { has(cap: string): boolean; request(cap: string, why?: string): Promise<boolean> };
  fetch(url: string, opts?: { sha256?: string; maxSize?: number }): Promise<FetchResult>;
  crypto: { sha256(input: string | { base64: string | string[] }): string };
  encoding: { base64ToText(b64: string | string[]): string };
  events: {
    raise(name: string, ...args: unknown[]): void;
    on(name: string, fn: (...args: unknown[]) => void): number;
    off(handle: number): void;
  };
  timer: { after(ms: number, fn: () => void): number; cancel(h: number): void };
  log: { info(t: string): void; warn(t: string): void; error(t: string): void };
  media: { play(...a: unknown[]): void };
  ui: {
    _raw: {
      callback(fn: (e: UIEventPayload) => void): string;
      setData(root: string, value: unknown): void;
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
