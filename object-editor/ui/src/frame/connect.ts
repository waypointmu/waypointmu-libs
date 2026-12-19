// The Object Editor's side of the frame: it opens as the editor view of the first MU* world that
// has answered, and tells the window when the user leaves it.
import { parseEditCommand } from '../lib/editor/command';
import { closeActiveEditorTab, activeEditorSession, enterEditor, runEditCommand } from '../lib/editor/view';
import { restoreWorkspace, startPersistence } from '../state/editorStore';
import type { Controller } from '../state/controller-context';
import { useUi } from '../../../../editor-common/ui/src/state/stores';
import { connectFrame } from '../../../../editor-common/ui/src/frame/connect';
import type { FrameHooks } from '../../../../editor-common/ui/src/frame/connect';
import { createEditEngine } from './editEngine';
import type { FrameMessage } from '../../../../editor-common/ui/src/frame/protocol';
import type { FrameStorage } from '../../../../editor-common/ui/src/frame/storage';

const hooks: FrameHooks = {
  engine: createEditEngine,
  start: startPersistence,
  open: (arg) => {
    const cmd = parseEditCommand(arg ? `/objedit ${arg}` : '/objedit');
    if (cmd) void runEditCommand(cmd);
  },
  show: (host) => {
    // the editor leaves by itself without a world, so it is shown only once one has answered
    if (!host.state()?.visible || host.readyCount() === 0 || useUi.getState().view !== 'terminal') return;
    if (!activeEditorSession()) return;
    enterEditor();
  },
  shown: () => {
    const sid = activeEditorSession();
    if (sid && useUi.getState().view === 'editor') void restoreWorkspace(sid);
  },
  closeTab: closeActiveEditorTab,
  ui: (ui, before, host) => {
    // the editor left (Escape, the Terminal button): tell the window, unless the window asked for it
    if (before.view === 'editor' && ui.view === 'terminal' && host.state()?.visible && activeEditorSession()) {
      host.post({ type: 'close' });
    }
  },
};

export function connect(post: (m: FrameMessage) => void, storage: FrameStorage, mac: boolean): ReturnType<typeof connectFrame> & { controller: Controller } {
  return connectFrame(post, storage, mac, hooks);
}
