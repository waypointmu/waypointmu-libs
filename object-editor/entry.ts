// SPDX-License-Identifier: GPL-3.0-or-later
// The object editor extension: it offers its screen (ui/, built to editor.html; the package folder is dist/) to the
// whole client and carries out what the screen asks with the editor's operations (src/ops), which read and
// change the game through quiet reads. It is a client-level, official package: one realm for every world, and the
// screen's messages say which world they are for (wpmu.sessions names it; the engine refuses anyone else).
// The Offline Code Editor (mushcode files, preprocessed and uploaded) is its own package: ../offline-editor.
import { createEditor } from './src/ops/index.ts';
import { screenServer } from '../editor-common/ops/screen.ts';

declare const wpmu: any;

const SCREEN = 'object-editor';

export function start(api: any): void {
  if (!wpmu.screen?.available()) {
    wpmu.log.warn('The object editor needs the WaypointMU desktop client, installed as waypointmu/object-editor-client or linked in developer mode.');
    return;
  }
  // one capture per world, by the name the screen gives
  const editor = createEditor({
    captureFor: (world: string) => {
      const s = world ? wpmu.sessions?.get?.(world) : undefined;
      return s ? (cmds: any, opts: any) => s.capture(cmds, opts) : null;
    },
  });
  const screen = screenServer(api, { ops: editor.ops, label: 'object editor' });
  // The Object Editor: for MU* games only. A game the client knows to be something else gets no editor: the window
  // offers the screen only to worlds of the families it names.
  screen.register({ id: SCREEN, title: 'Object Editor', page: 'editor.html', command: 'objedit', families: ['mush'], open: screen.open(SCREEN), message: screen.message(SCREEN) });
}
