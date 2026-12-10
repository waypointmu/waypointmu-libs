// Connects the editor's stores to the host window: what it says goes into the stores, what the
// editor does to them (leaving, switching worlds, toasts, dialogs) goes back out.
import { runUndoRedo } from '../lib/editcommands';
import { parseEditCommand } from '../lib/editor/command';
import { closeActiveEditorTab, activeEditorSession, enterEditor, runEditCommand } from '../lib/editor/view';
import { restoreWorkspace, startPersistence } from '../state/editorStore';
import type { Controller } from '../state/controller-context';
import { useOtherWorlds, useSessions, useSettings, useUi } from '../state/stores';
import { applyTheme, setFolderThemes, BUILTIN_THEMES } from '../themes';
import type { Settings } from '../api/types';
import { createFrameEngine } from './engine';
import { appKey } from './keys';
import type { FrameMessage, HostMessage, HostState } from './protocol';
import { worldsFor } from './storage';
import type { FrameStorage } from './storage';

const DIALOG_SIZES = 'squat.dialogSizes';

export function connect(post: (m: FrameMessage) => void, storage: FrameStorage, mac: boolean) {
  const greeted = new Set<string>(); // worlds asked for their storage
  const ready = new Set<string>(); // and that answered
  let state: HostState | null = null;
  let opening: { world: string; arg: string } | null = null;

  const worlds = () => state?.worlds ?? [];
  storage.writer = (key, value) => {
    for (const world of worldsFor(key, worlds())) post({ type: 'send', world, data: { t: 'store', key, value } });
  };
  const engine = createFrameEngine({
    send: (world, data) => post({ type: 'send', world, data }),
    saveSettings: (s: Settings) => storage.setItem(DIALOG_SIZES, JSON.stringify(s.dialogSizes ?? {})),
  });
  useUi.getState().setEngine(engine.api);
  startPersistence();

  const controller: Controller = {
    switchTo: (id) => {
      useSessions.getState().setFg(id);
      post({ type: 'switch', world: id });
    },
  };

  const dialogSizes = (): Settings['dialogSizes'] => {
    try {
      return JSON.parse(storage.getItem(DIALOG_SIZES) ?? '{}') as Settings['dialogSizes'];
    } catch {
      return {};
    }
  };

  // the sessions the editor sees: the host's worlds that have handed over their storage
  const publish = (): void => {
    if (!state) return;
    const shown = state.worlds.filter((w) => ready.has(w.id));
    const fg = shown.some((w) => w.id === state?.fg) ? state.fg : (shown[0]?.id ?? null);
    useSessions.setState({
      sessions: Object.fromEntries(shown.map((w) => [w.id, w])),
      order: shown.map((w) => w.id),
      fg,
    });
  };

  const openPending = (): void => {
    if (!opening || !ready.has(opening.world)) return;
    const { arg } = opening;
    opening = null;
    // /objedit --offline (View > Tools > Offline Code Editor): the mushcode screen, not an object
    // (any game: it needs a world to upload to, not a MU*; the MU* warning is the Object Editor's)
    if (arg.trim().toLowerCase() === '--offline') {
      useUi.getState().setView('umpp');
      return;
    }
    const cmd = parseEditCommand(arg ? `/objedit ${arg}` : '/objedit');
    if (cmd) void runEditCommand(cmd);
  };

  const show = (): void => {
    // the editor leaves by itself without a world, so it is shown only once one has answered
    if (!state?.visible || ready.size === 0 || useUi.getState().view !== 'terminal') return;
    if (!activeEditorSession()) return;
    enterEditor();
  };

  const onState = (s: HostState): void => {
    const was = state?.visible ?? false;
    state = s;
    useOtherWorlds.setState({ list: s.others ?? [] });
    if (!BUILTIN_THEMES.some((t) => t.id === s.theme.id)) {
      setFolderThemes([{ id: s.theme.id, file: s.theme.id, json: JSON.stringify(s.theme), modified: 0 }]);
    }
    applyTheme(s.theme);
    useSettings.getState().set({ ...s.settings, theme: s.theme.id, dialogSizes: dialogSizes() });
    for (const id of [...ready]) {
      if (id !== '' && !s.worlds.some((w) => w.id === id)) {
        ready.delete(id);
        greeted.delete(id);
      }
    }
    for (const w of s.worlds) {
      if (greeted.has(w.id)) continue;
      greeted.add(w.id);
      post({ type: 'send', world: w.id, data: { t: 'hello' } });
    }
    // the Offline Code Editor needs no world: the extension is also greeted as the client ("" is no world)
    if (!greeted.has('')) {
      greeted.add('');
      post({ type: 'send', world: '', data: { t: 'hello' } });
    }
    publish();
    if (!s.visible) {
      useUi.getState().setView('terminal');
    } else {
      show();
      if (!was) {
        window.focus();
        const sid = activeEditorSession();
        if (sid && useUi.getState().view === 'editor') void restoreWorkspace(sid);
      }
    }
  };

  const onHost = (m: HostMessage): void => {
    switch (m.type) {
      case 'state':
        onState(m);
        break;
      case 'message':
        if (m.data.t === 'hello') {
          storage.load(m.data.storage);
          useSettings.getState().set({ ...useSettings.getState().settings, dialogSizes: dialogSizes() });
          ready.add(m.world);
          publish();
          show();
          openPending();
        } else if (m.data.t === 'result') {
          engine.settle(m.data.id, m.data.result);
        } else if (m.data.t === 'open') {
          opening = { world: m.world, arg: m.data.arg };
          openPending();
        }
        break;
      case 'command':
        if (m.name === 'close-tab') closeActiveEditorTab();
        else runUndoRedo(m.name);
        break;
    }
  };

  // what the editor does to the window's stores
  let toasted = 0;
  const offUi = useUi.subscribe((ui, before) => {
    for (const t of ui.toasts) {
      if (t.id <= toasted) continue;
      toasted = t.id;
      post({ type: 'toast', level: t.level, text: t.text });
    }
    // the editor left (Escape, the Terminal button): tell the window, unless the window asked for it
    if (before.view === 'editor' && ui.view === 'terminal' && state?.visible && activeEditorSession()) {
      post({ type: 'close' });
    }
    if (ui.dialog) {
      post({ type: 'action', name: ui.dialog });
      useUi.getState().openDialog(null);
    }
  });

  const onKey = (e: KeyboardEvent): void => {
    const action = appKey(e, mac);
    if (!action) return;
    e.preventDefault();
    post({ type: 'action', ...action });
  };
  window.addEventListener('keydown', onKey);

  return {
    controller,
    onHost,
    dispose(): void {
      offUi();
      window.removeEventListener('keydown', onKey);
    },
  };
}
