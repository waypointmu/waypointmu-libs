// The editor's EngineAPI in the frame: every operation goes to the world's extension, which runs it
// in the game (src/ops) and answers. No call rejects: check `ok`.
import { EDIT_METHODS, FILE_METHODS, UMPP_METHODS } from '../api/types';
import type { EditCode, EditDetails, EngineAPI, Settings } from '../api/types';
import type { PageMessage } from './protocol';

/** Longer than any operation's own limit (src/ops: 20 s, queued calls can wait), then give up. */
export const CALL_TIMEOUT_MS = 90_000;

const emptyDetails = (dbref: string): EditDetails => ({
  dbref,
  name: '',
  type: '',
  owner: '',
  parent: '',
  zone: '',
  location: '',
  home: '',
  destination: '',
  pennies: null,
  created: '',
  modified: '',
  flags: [],
  flagLetters: '',
  powers: [],
  locks: [],
  contents: [],
  exits: [],
  attrCount: -1,
  names: {},
  warnings: '',
  parentChain: [],
  extra: {},
});

const place = { dbref: '', name: '', type: '', owner: '' };

/** A failure the frame makes itself, with every field a result of that method has. */
export function failure(method: string, args: unknown[], code: EditCode, error: string): unknown {
  const dbref = typeof args[0] === 'string' ? args[0] : '';
  return {
    ok: false,
    code,
    error,
    dbref,
    name: '',
    type: '',
    owner: '',
    flags: method === 'editDetails' ? [] : '',
    location: '',
    attrs: [],
    exists: false,
    value: '',
    editable: '',
    controls: 'unknown',
    known: false,
    items: [],
    flagNames: '',
    writable: 'unknown',
    reply: '',
    details: emptyDetails(dbref),
    result: 'unknown',
    raw: '',
    locked: 'unknown',
    lines: [],
    restricted: false,
    truncated: false,
    room: place,
    desc: '',
    exits: [],
    contents: [],
  };
}

export interface Bridge {
  send(world: string, data: PageMessage): void;
  saveSettings(s: Settings): void;
}

export function createFrameEngine(bridge: Bridge) {
  let next = 0;
  const pending = new Map<number, (result: unknown) => void>();
  const call = (world: string, method: string, args: unknown[]): Promise<unknown> =>
    new Promise((resolve) => {
      const id = ++next;
      const timer = setTimeout(() => {
        pending.delete(id);
        resolve(failure(method, args, 'timeout', 'the object editor extension did not answer'));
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
  for (const method of [...EDIT_METHODS, ...UMPP_METHODS, ...FILE_METHODS]) {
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
