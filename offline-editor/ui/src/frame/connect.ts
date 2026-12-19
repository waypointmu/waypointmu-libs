// The Offline Code Editor's side of the frame: it opens as the workbench, for any world or none (the client
// itself, "", answers the hello), and tells the window when the user leaves it with Back.
import { createFrameEngine } from '../../../../editor-common/ui/src/frame/engine';
import { connectFrame } from '../../../../editor-common/ui/src/frame/connect';
import type { FrameHooks } from '../../../../editor-common/ui/src/frame/connect';
import type { FrameMessage } from '../../../../editor-common/ui/src/frame/protocol';
import type { FrameStorage } from '../../../../editor-common/ui/src/frame/storage';
import { useUi } from '../../../../editor-common/ui/src/state/stores';
import { FILE_METHODS, UMPP_METHODS } from '../api/types';

const hooks: FrameHooks = {
  engine: (bridge) =>
    createFrameEngine(bridge, {
      methods: [...UMPP_METHODS, ...FILE_METHODS],
      // none of these results rejects: a call the frame gave up on says so in `error`
      failure: (_method, _args, code, error) => ({ ok: false, code, error: error.replace('the extension', 'the offline code editor extension') }),
    }),
  // /objedit --offline, or Tools > Offline Code Editor: the mushcode screen (any game: it needs a world
  // to upload to, not a MU*)
  open: () => useUi.getState().setView('workbench'),
  // the workbench is shown when the extension opens it, never by itself
  show: () => {},
  ui: (ui, before, host) => {
    // the workbench was left (Back): tell the window, unless the window asked for it
    if (before.view === 'workbench' && ui.view === 'terminal' && host.state()?.visible) host.post({ type: 'close' });
  },
};

export function connect(post: (m: FrameMessage) => void, storage: FrameStorage, mac: boolean) {
  return connectFrame(post, storage, mac, hooks);
}
