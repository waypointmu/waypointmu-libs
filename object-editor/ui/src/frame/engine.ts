// The screen's engine in the frame: every operation goes to the extension, which carries it out
// (src/ops) and answers. No call rejects: check `ok`. Which operations there are, and what a failure
// the frame makes itself (a timeout) looks like, is the screen's: it hands both in.
import type { EngineAPI, Settings } from '../api/types';
import type { PageMessage } from './protocol';

/** Longer than any operation's own limit (src/ops: 20 s, queued calls can wait), then give up. */
export const CALL_TIMEOUT_MS = 90_000;

export interface Bridge {
  send(world: string, data: PageMessage): void;
  saveSettings(s: Settings): void;
}

export interface EngineSpec {
  /** the names of the operations that go to the extension */
  methods: readonly string[];
  /** The result of a call the frame gave up on: every field a result of that method has. */
  failure(method: string, args: unknown[], code: 'timeout', error: string): unknown;
}

export function createFrameEngine(bridge: Bridge, spec: EngineSpec) {
  let next = 0;
  const pending = new Map<number, (result: unknown) => void>();
  const call = (world: string, method: string, args: unknown[]): Promise<unknown> =>
    new Promise((resolve) => {
      const id = ++next;
      const timer = setTimeout(() => {
        pending.delete(id);
        resolve(spec.failure(method, args, 'timeout', 'the extension did not answer'));
      }, CALL_TIMEOUT_MS);
      pending.set(id, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      bridge.send(world, { t: 'call', id, method, args });
    });
  const api: Record<string, unknown> = {
    saveSettings: (s: Settings) => {
      bridge.saveSettings(s);
      return Promise.resolve();
    },
  };
  for (const method of spec.methods) {
    api[method] = (sessionId: string, ...args: unknown[]) => call(sessionId, method, args);
  }
  return {
    api: api as unknown as EngineAPI,
    settle(id: number, result: unknown): void {
      const done = pending.get(id);
      pending.delete(id);
      done?.(result);
    },
  };
}
