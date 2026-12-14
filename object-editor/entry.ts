// SPDX-License-Identifier: GPL-3.0-or-later
// The object editor extension: it offers its screen (ui/, built to editor.html; the package folder is dist/) to the
// whole client and carries out what the screen asks with the editor's operations (src/ops), which read and
// change the game through quiet reads. It is a client-level, official package: one realm for every world, and the
// screen's messages say which world they are for (wpmu.sessions names it; the engine refuses anyone else).
import { createEditor, type FileDialogHost, type UmppHost } from './src/ops/index.ts';

declare const wpmu: any;

const SCREEN = 'object-editor';
/** The same page opened on the mushcode screen: not tied to a game family. */
const OFFLINE_SCREEN = 'offline-code-editor';
/** Where the screen's drafts, tabs and preferences are kept in the package's storage. */
const STORED = 'screen';
/** The UMPP upload profiles: a file in the package's private folder (wpmu.fs), else its key/value store. */
const PROFILES_FILE = 'umpp-profiles.json';
const PROFILES_KEY = 'umpp-profiles';
/**
 * Client-level capabilities of an official extension (waypointmu docs/design/28-client-level-packages.md):
 * wpmu.fs reaching ~/.wpmu/objedit (fs:read / fs:write declared), wpmu.exec.run gated by exec:<path> (the
 * user allows each program once), wpmu.sessions.reconnect(world, ...) and wpmu.sessions.get(world).capture.
 */
const SHARED_DIR = '~/.wpmu/objedit';
const SHARED_FILE = `${SHARED_DIR}/profiles.json`;

export function start(api: any): void {
  if (!wpmu.screen?.available()) {
    wpmu.log.warn('The object editor needs the WaypointMU desktop client, installed as waypointmu/object-editor-client or linked in developer mode.');
    return;
  }
  // one capture per world, by the name the screen gives; the UMPP upload's machine access is per world too
  const editor = createEditor(
    {
      captureFor: (world: string) => {
        const s = world ? wpmu.sessions?.get?.(world) : undefined;
        return s ? (cmds: any, opts: any) => s.capture(cmds, opts) : null;
      },
    },
    umppHost(api),
  );

  // a game the client knows to be something else gets no editor: the window offers the screen
  // only to worlds of the families it names
  // the screen's own id: a page answers over the screen it was opened as (the Object Editor's or the Offline Code Editor's)
  const post = (screen: string, data: unknown, world: string): void => {
    try {
      wpmu.screen.post(screen, data, world);
    } catch (e) {
      wpmu.log.warn(`object editor: ${e}`);
    }
  };
  const stored = (): Record<string, string> => api.storage.get(STORED) ?? {};

  const call = async (screen: string, world: string, id: number, method: string, args: unknown[]): Promise<void> => {
    const ops = editor.ops as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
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
      call(screen, world, m.id, m.method, m.args).catch((e) => wpmu.log.error(`object editor: ${m.method}: ${e}`));
    }
  };
  const open = (id: string, forceArg?: string) => (arg: string, world: string): void => {
    wpmu.screen.show(id, world).then(
      () => post(id, { t: 'open', arg: forceArg ?? String(arg ?? '') }, world),
      (e: unknown) => wpmu.log.warn(`object editor: ${e}`),
    );
  };

  // A client that cannot keep a package's screen away from itself (wpmu.screen.available() is only the engine's
  // answer; the client may still refuse the registration) says so here, once and quietly, instead of failing the load.
  const register = (screen: Parameters<typeof wpmu.screen.register>[0]): boolean => {
    try {
      wpmu.screen.register(screen);
      return true;
    } catch (e) {
      wpmu.log.info(`The ${screen.title} cannot show its screen in this client (${e})`);
      return false;
    }
  };
  // The Object Editor: for MU* games only.
  register({ id: SCREEN, title: 'Object Editor', page: 'editor.html', command: 'objedit', families: ['mush'], open: open(SCREEN), message: message(SCREEN) });
  // The Offline Code Editor (mushcode files, preprocessed and uploaded): the same page, for every game and every world.
  register({ id: OFFLINE_SCREEN, title: 'Offline Code Editor', page: 'editor.html', families: [], menu: { path: 'Tools', label: 'Offline Code Editor' }, open: open(OFFLINE_SCREEN, '--offline'), message: message(OFFLINE_SCREEN) });
}

const dirOf = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf('/')));

/**
 * The system's file panels (wpmu.dialog, waypointmu docs/design/28 "File panels"), for the workbench's Open, Save
 * and Open recent. The player's own click in the native panel is the consent; the first use asks for the
 * permission only where the client did not already grant what the manifest declares (a linked folder).
 * Absent in a client without panels (the terminal): the workbench then keeps its <input type=file>.
 */
function fileDialog(): FileDialogHost | undefined {
  const d = wpmu.dialog;
  if (!d || typeof d.available !== 'function' || typeof d.openFile !== 'function') return undefined;
  let granted = false;
  const permitted = async (): Promise<boolean> => {
    if (granted) return true;
    try {
      granted = !!d.available();
      return granted;
    } catch {
      // a permission error: ask once, then look again
    }
    try {
      if (typeof wpmu.perm?.request === 'function' && (await wpmu.perm.request('dialog:files', 'Open and save files through the system file panels'))) granted = !!d.available();
    } catch {
      granted = false;
    }
    return granted;
  };
  const need = async (): Promise<void> => {
    if (!(await permitted())) throw new Error('permission denied for the file panels');
  };
  return {
    available: permitted,
    openFile: async (o) => (await need(), d.openFile(o)),
    openFolder: async (o) => (await need(), d.openFolder(o)),
    saveFile: async (o) => (await need(), d.saveFile(o)),
    readFile: async (p, o) => (await need(), d.readFile(p, o)),
    readFolder: async (p, o) => (await need(), d.readFolder(p, o)),
    writeFile: async (p, t, o) => (await need(), d.writeFile(p, t, o)),
    recent: async () => (await need(), d.recent()),
    clearRecent: async () => (await need(), d.clearRecent()),
  };
}

/**
 * What the UMPP upload needs of the machine. Each part is offered only when this client has it:
 * the profiles always (a private file, or the key/value store), reading an included file with
 * fs:read for its folder, running cobralaunch with a launcher permission, logging in again with
 * session.reconnect. The last two are not in the client yet (docs/host-exec.md, docs/UMPP.md).
 */
function umppHost(api: any): UmppHost {
  const fs = wpmu.fs;
  const host: UmppHost = {
    character: (world: string) => {
      try {
        return wpmu.sessions?.get?.(world)?.character?.();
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
  const dialog = fileDialog();
  if (dialog) host.dialog = dialog;
  if (fs && typeof fs.read === 'function') {
    host.readFile = async (path) => {
      // a file the user picked in a file panel (or sits in the folder of one) reads without a question
      if (dialog && path.startsWith('/')) {
        try {
          const f = await wpmu.dialog.readFile(path);
          if (typeof f?.text === 'string') return f.text;
        } catch {
          // not one of those: the usual folder question below
        }
      }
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
  if (typeof wpmu.sessions?.reconnect === 'function') {
    host.reconnect = async (world, user, password, template) => {
      await wpmu.sessions.reconnect(world, { login: { user, password, ...(template ? { template } : {}) } });
    };
  }
  return host;
}
