// SPDX-License-Identifier: GPL-3.0-or-later
// What both extensions do the same way to show a screen: the page's messages (hello, storage, calls) answered
// from the package's storage and the extension's operations, the screen opened over a world, and the
// registration the client may refuse. The page is one editor.html per package; its storage is the package's.

declare const wpmu: any;

/** The package's storage key holding the page's drafts, tabs and preferences. */
export const STORED = 'screen';

export interface ScreenOptions {
  /** The extension's operations by method name; each takes the world first and never rejects. */
  ops: unknown;
  /** The log prefix: "object editor", "offline code editor". */
  label: string;
}

export function screenServer(api: any, o: ScreenOptions) {
  const ops = o.ops as Record<string, (...a: unknown[]) => Promise<unknown>>;
  // the screen's own id: a page answers over the screen it was opened as
  const post = (screen: string, data: unknown, world: string): void => {
    try {
      wpmu.screen.post(screen, data, world);
    } catch (e) {
      wpmu.log.warn(`${o.label}: ${e}`);
    }
  };
  const stored = (): Record<string, string> => api.storage.get(STORED) ?? {};

  const call = async (screen: string, world: string, id: number, method: string, args: unknown[]): Promise<void> => {
    if (!Object.prototype.hasOwnProperty.call(ops, method)) return;
    post(screen, { t: 'result', id, result: await ops[method](world, ...args) }, world);
  };

  const message = (screen: string) => (m: any, world: string): void => {
    if (m?.t === 'hello') {
      post(screen, { t: 'hello', storage: stored() }, world);
    } else if (m?.t === 'store' && typeof m.key === 'string' && m.key.startsWith('squat.')) {
      const all = stored();
      if (typeof m.value === 'string') all[m.key] = m.value;
      else delete all[m.key];
      api.storage.set(STORED, all);
    } else if (m?.t === 'call' && typeof m.id === 'number' && typeof m.method === 'string' && Array.isArray(m.args)) {
      call(screen, world, m.id, m.method, m.args).catch((e) => wpmu.log.error(`${o.label}: ${m.method}: ${e}`));
    }
  };
  const open = (id: string, forceArg?: string) => (arg: string, world: string): void => {
    wpmu.screen.show(id, world).then(
      () => post(id, { t: 'open', arg: forceArg ?? String(arg ?? '') }, world),
      (e: unknown) => wpmu.log.warn(`${o.label}: ${e}`),
    );
  };
  // A client that cannot keep a package's screen away from itself (wpmu.screen.available() is only the engine's
  // answer; the client may still refuse the registration) says so here, once and quietly, instead of failing the load.
  const register = (screen: { title: string; [k: string]: unknown }): boolean => {
    try {
      wpmu.screen.register(screen);
      return true;
    } catch (e) {
      wpmu.log.info(`The ${screen.title} cannot show its screen in this client (${e})`);
      return false;
    }
  };
  return { message, open, register };
}
