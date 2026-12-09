// SPDX-License-Identifier: GPL-3.0-or-later
// The object editor extension: it offers its screen (ui/, built to editor.html; the package folder is dist/) to the world it
// runs in and carries out what the screen asks with the editor's operations (src/ops), which read and
// change the game through quiet reads. One realm per world, so it can only ever act on its own.
import { createEditor, type UmppHost } from './src/ops/index.ts';

declare const wpmu: any;

const SCREEN = 'object-editor';
/** Where the screen's drafts, tabs and preferences are kept in the package's storage. */
const STORED = 'screen';
/** The UMPP upload profiles: a file in the package's private folder (wpmu.fs), else its key/value store. */
const PROFILES_FILE = 'umpp-profiles.json';
const PROFILES_KEY = 'umpp-profiles';
/**
 * ASSUMED client-level capabilities (docs/host-exec.md lists them for the engine side): wpmu.fs reaching
 * a folder the user granted with fs:read:<dir> / fs:write:<dir>, wpmu.exec.run gated by exec:<path>,
 * wpmu.session.reconnect, and wpmu.sessions.get(id).capture for the other worlds' sessions.
 */
const SHARED_DIR = '~/.wpmu/objedit';
const SHARED_FILE = `${SHARED_DIR}/profiles.json`;

export function start(api: any): void {
  if (!wpmu.screen?.available()) {
    wpmu.log.warn('The object editor needs the WaypointMU desktop client, installed as waypointmu/object-editor or linked in developer mode.');
    return;
  }
  const here: string = api.world;
  // one capture per world: this one's own, and (client-level editor) any other world's through wpmu.sessions
  const editor = createEditor(
    {
      captureFor: (sid: string) => {
        const other = sid && sid !== here ? wpmu.sessions?.get?.(sid) : undefined;
        const s = other ?? wpmu.session;
        return s?.capture ? (cmds: any, opts: any) => s.capture(cmds, opts) : null;
      },
    },
    umppHost(api),
  );
  api.on('connect', () => editor.forget(here));

  // a game the client knows to be something else gets no editor; the window judges the rest
  const mush = (): boolean => {
    const g = wpmu.session.gameType();
    return !g?.type || g.family === 'mush';
  };
  const post = (data: unknown): void => {
    try {
      wpmu.screen.post(SCREEN, data);
    } catch (e) {
      wpmu.log.warn(`object editor: ${e}`);
    }
  };
  const stored = (): Record<string, string> => api.storage.get(STORED) ?? {};

  const call = async (id: number, method: string, args: unknown[]): Promise<void> => {
    const ops = editor.ops as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    if (!Object.prototype.hasOwnProperty.call(ops, method) || !mush()) return;
    post({ t: 'result', id, result: await ops[method](here, ...args) });
  };

  wpmu.screen.register({
    id: SCREEN,
    title: 'Object Editor',
    page: 'editor.html',
    command: 'objedit',
    families: ['mush'],
    open: (arg: string) => {
      if (!mush()) return;
      wpmu.screen.show(SCREEN).then(
        () => post({ t: 'open', arg: String(arg ?? '') }),
        (e: unknown) => wpmu.log.warn(`object editor: ${e}`),
      );
    },
    message: (m: any) => {
      if (m?.t === 'hello') {
        post({ t: 'hello', storage: stored() });
      } else if (m?.t === 'store' && typeof m.key === 'string' && m.key.startsWith('squat.')) {
        const all = stored();
        if (typeof m.value === 'string') all[m.key] = m.value;
        else delete all[m.key];
        api.storage.set(STORED, all);
      } else if (m?.t === 'call' && typeof m.id === 'number' && typeof m.method === 'string' && Array.isArray(m.args)) {
        call(m.id, m.method, m.args).catch((e) => wpmu.log.error(`object editor: ${m.method}: ${e}`));
      }
    },
  });
}

const dirOf = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf('/')));

/**
 * What the UMPP upload needs of the machine. Each part is offered only when this client has it:
 * the profiles always (a private file, or the key/value store), reading an included file with
 * fs:read for its folder, running cobralaunch with a launcher permission, logging in again with
 * session.reconnect. The last two are not in the client yet (docs/host-exec.md, docs/UMPP.md).
 */
function umppHost(api: any): UmppHost {
  const fs = wpmu.fs;
  const host: UmppHost = {
    character: () => {
      try {
        return wpmu.session.character?.();
      } catch {
        return undefined;
      }
    },
  };
  const shared = fs && typeof fs.read === 'function' && typeof fs.write === 'function' && typeof wpmu.perm?.request === 'function';
  if (shared) {
    // the owner's file, shared by every world: ~/.wpmu/objedit/profiles.json, asked once (fs:read/write:<dir>)
    const allowed = async (): Promise<boolean> =>
      (await wpmu.perm.request(`fs:read:${SHARED_DIR}`, 'Read your upload profiles')) && (await wpmu.perm.request(`fs:write:${SHARED_DIR}`, 'Save your upload profiles'));
    host.profiles = {
      kind: 'shared',
      load: async () => {
        if (!(await allowed())) throw new Error('permission denied for ~/.wpmu/objedit');
        try {
          return String(await fs.read(SHARED_FILE));
        } catch {
          return undefined;
        }
      },
      save: async (text) => {
        await fs.write(SHARED_FILE, text);
      },
      aside: async (text) => {
        await fs.write(`${SHARED_DIR}/profiles.corrupt-${Date.now()}.json`, text);
      },
    };
  } else if (fs && typeof fs.read === 'function' && typeof fs.write === 'function') {
    host.profiles = {
      kind: 'file',
      load: async () => {
        try {
          return String(await fs.read(PROFILES_FILE));
        } catch {
          return undefined; // no file yet
        }
      },
      save: async (text) => {
        await fs.write(PROFILES_FILE, text);
      },
      aside: async (text) => {
        await fs.write(`umpp-profiles.corrupt-${Date.now()}.json`, text);
      },
    };
  } else {
    host.profiles = {
      kind: 'kv',
      load: async () => api.storage.get(PROFILES_KEY) ?? undefined,
      save: async (text) => api.storage.set(PROFILES_KEY, text),
      aside: async (text) => api.storage.set(`${PROFILES_KEY}.corrupt.${Date.now()}`, text),
    };
  }
  if (fs && typeof fs.read === 'function') {
    host.readFile = async (path) => {
      // outside the private folder the user is asked once per folder (fs:read:<dir>)
      if (path.startsWith('/') && !(await wpmu.perm.request(`fs:read:${dirOf(path)}`, 'Read the files a mushcode file includes'))) return undefined;
      try {
        return String(await fs.read(path));
      } catch {
        return undefined;
      }
    };
  }
  if (wpmu.exec && typeof wpmu.exec.run === 'function') {
    host.exec = async (spec) => {
      // one consent per program: the path the profile names, and nothing else
      if (!(await wpmu.perm.request(`exec:${spec.path}`, 'Run this game\'s cobralaunch to upload code as another account'))) throw new Error('permission denied');
      return wpmu.exec.run(spec);
    };
  }
  if (typeof wpmu.session.reconnect === 'function') {
    host.reconnect = async (user, password) => {
      await wpmu.session.reconnect({ login: { user, password } });
    };
  }
  return host;
}
