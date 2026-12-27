// Connects a screen's stores to the host window: what the window says goes into the stores, what the
// screen does to them (switching worlds, toasts, dialogs) goes back out. What is the screen's own
// (what opening it means, when it is shown, what leaving it tells the window) comes in as `hooks`.
import { runUndoRedo } from '../lib/editcommands';
import { useOtherWorlds, useSessions, useSettings, useUi } from '../state/stores';
import type { UiState } from '../state/stores';
import { applyTheme, setFolderThemes, BUILTIN_THEMES } from '../themes';
import type { Settings } from '../api/types';
import { appKey } from './keys';
import type { FrameMessage, HostMessage, HostState } from './protocol';
import { worldsFor } from './storage';
import type { FrameStorage } from './storage';
import type { Bridge } from './engine';
import type { EngineAPI } from '../api/types';

export const DIALOG_SIZES = 'squat.dialogSizes';

/** What the screen decides for itself. */
export interface FrameHooks {
  /** The engine of the screen's operations, over the bridge to the extension. */
  engine(bridge: Bridge): { api: EngineAPI; settle(id: number, result: unknown): void };
  /** Runs once, before anything arrives (a store that persists itself starts here). */
  start?(): void;
  /** The extension asked to open the screen: `arg` is what the user typed, `world` has handed over its storage. */
  open(arg: string, world: string): void;
  /** The state of the window changed, or a world became ready: show the screen if it should be. */
  show(host: FrameHost): void;
  /** The window shows the screen now (it did not a moment ago). */
  shown?(): void;
  /** The window asked to close the tab the screen has open. */
  closeTab?(): void;
  /** The screen's UI state changed (to leave: tell the window with host.post). */
  ui?(ui: UiState, before: UiState, host: FrameHost): void;
}

/** What the hooks may ask of the frame. */
export interface FrameHost {
  post(m: FrameMessage): void;
  /** the window's state, once it has sent one */
  state(): HostState | null;
  /** how many worlds (or the client itself, as "") have handed over their storage */
  readyCount(): number;
}

export function connectFrame(post: (m: FrameMessage) => void, storage: FrameStorage, mac: boolean, hooks: FrameHooks) {
  const greeted = new Set<string>(); // worlds asked for their storage
  const ready = new Set<string>(); // and that answered
  let state: HostState | null = null;
  let opening: { world: string; arg: string } | null = null;
  const host: FrameHost = { post, state: () => state, readyCount: () => ready.size };

  const worlds = () => state?.worlds ?? [];
  storage.writer = (key, value) => {
    for (const world of worldsFor(key, worlds())) post({ type: 'send', world, data: { t: 'store', key, value } });
  };
  const engine = hooks.engine({
    send: (world, data) => post({ type: 'send', world, data }),
    saveSettings: (s: Settings) => storage.setItem(DIALOG_SIZES, JSON.stringify(s.dialogSizes ?? {})),
  });
  useUi.getState().setEngine(engine.api);
  hooks.start?.();

  const controller = {
    switchTo: (id: string) => {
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

  // the sessions the screen sees: the host's worlds that have handed over their storage
  const publish = (): void => {
    if (!state) return;
    const shown = state.worlds.filter((w) => ready.has(w.id));
    // the window's foreground world stays it, even one the screen is not for or has not heard from yet:
    // another world is never put in its place
    const known = [...state.worlds, ...(state.others ?? [])].some((w) => w.id === state?.fg);
    const fg = known ? state.fg : (shown[0]?.id ?? null);
    useSessions.setState({
      sessions: Object.fromEntries(shown.map((w) => [w.id, w])),
      order: shown.map((w) => w.id),
      fg,
    });
  };

  const openPending = (): void => {
    if (!opening || !ready.has(opening.world)) return;
    const { arg, world } = opening;
    opening = null;
    hooks.open(arg, world);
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
    // the extension is also greeted as the client ("" is no world): a screen that needs no world is shown without one
    if (!greeted.has('')) {
      greeted.add('');
      post({ type: 'send', world: '', data: { t: 'hello' } });
    }
    publish();
    if (!s.visible) {
      useUi.getState().setView('terminal');
    } else {
      hooks.show(host);
      if (!was) {
        window.focus();
        hooks.shown?.();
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
          hooks.show(host);
          openPending();
        } else if (m.data.t === 'result') {
          engine.settle(m.data.id, m.data.result);
        } else if (m.data.t === 'open') {
          opening = { world: m.world, arg: m.data.arg };
          openPending();
        }
        break;
      case 'command':
        if (m.name === 'close-tab') hooks.closeTab?.();
        else runUndoRedo(m.name);
        break;
    }
  };

  // what the screen does to the window's stores
  let toasted = 0;
  const offUi = useUi.subscribe((ui, before) => {
    for (const t of ui.toasts) {
      if (t.id <= toasted) continue;
      toasted = t.id;
      post({ type: 'toast', level: t.level, text: t.text });
    }
    hooks.ui?.(ui, before, host);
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
