// SPDX-License-Identifier: GPL-3.0-or-later
// The object editor extension: it offers its screen (ui/, built to editor.html; the package folder is dist/) to the world it
// runs in and carries out what the screen asks with the editor's operations (src/ops), which read and
// change the game through quiet reads. One realm per world, so it can only ever act on its own.
import { createEditor } from './src/ops/index.ts';

declare const wpmu: any;

const SCREEN = 'object-editor';
/** Where the screen's drafts, tabs and preferences are kept in the package's storage. */
const STORED = 'screen';

export function start(api: any): void {
  if (!wpmu.screen?.available()) {
    wpmu.log.warn('The object editor needs the WaypointMU desktop client, installed as waypointmu/object-editor or linked in developer mode.');
    return;
  }
  const here: string = api.world;
  const editor = createEditor({ captureFor: () => (cmds, opts) => wpmu.session.capture(cmds, opts) });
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
