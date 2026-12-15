// SPDX-License-Identifier: GPL-3.0-or-later
// The parts of the wpmu API this library uses. Every member is optional: the library checks for
// each one, so it also loads in a host that has only some of them.

export interface Host {
  gmcp?: {
    on?(name: string, fn: (...args: unknown[]) => void): number;
    get?(path: string): unknown;
    tree?(): unknown;
  };
  msdp?: {
    on?(fn: (vars: unknown) => void): number;
    off?(handle: number): void;
    get?(): unknown;
  };
  events?: {
    on?(name: string, fn: (...args: unknown[]) => void): number;
    off?(handle: number): void;
  };
  timer?: {
    every?(ms: number, fn: () => void): number;
    cancel?(handle: number): void;
  };
  store?: {
    kv?: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> };
  };
  world?: { gplus?(): unknown };
  log?: { warn?(text: string): void };
}

export function globalHost(): Host {
  const w = (globalThis as { wpmu?: Host }).wpmu;
  return w ?? {};
}

/** Calls fn and reports, but does not rethrow, what it throws: one bad listener must not stop the rest. */
export function safely(host: Host, what: string, fn: () => void): void {
  try { fn(); } catch (e) {
    try { host.log?.warn?.(`layout-core: ${what}: ${String(e)}`); } catch { /* no log */ }
  }
}
