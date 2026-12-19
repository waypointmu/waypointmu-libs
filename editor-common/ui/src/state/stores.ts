// The window's stores, as far as the editor reads them, with the same names. In the client these
// hold the whole window; here the frame fills them from what the host window sends (frame/main.tsx).
import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '../api/types';
import type { EngineAPI, SessionInfo, Settings } from '../api/types';

export interface SessionsState {
  sessions: Record<string, SessionInfo>;
  order: string[];
  fg: string | null;
  upsert(info: SessionInfo): void;
  remove(id: string): void;
  setFg(id: string | null): void;
}

/** Live worlds the editor is not for (the host lists them): tabs that leave the editor for that world. */
export const useOtherWorlds = create<{ list: { id: string; name: string; host: string; port: number }[] }>(() => ({
  list: [],
}));

export const useSessions = create<SessionsState>((set) => ({
  sessions: {},
  order: [],
  fg: null,
  upsert: (info) =>
    set((s) => ({
      sessions: { ...s.sessions, [info.id]: info },
      order: s.order.includes(info.id) ? s.order : [...s.order, info.id],
      fg: s.fg ?? info.id,
    })),
  remove: (id) =>
    set((s) => {
      const { [id]: _gone, ...sessions } = s.sessions;
      return { sessions, order: s.order.filter((x) => x !== id) };
    }),
  setFg: (fg) => set({ fg }),
}));

export interface SettingsState {
  settings: Settings;
  loaded: boolean;
  set(s: Settings): void;
}
export const useSettings = create<SettingsState>((set) => ({
  settings: { ...DEFAULT_SETTINGS },
  loaded: false,
  set: (settings) => set({ settings, loaded: true }),
}));

/** What the page shows: nothing yet, the Object Editor's editor, or the Offline Code Editor's workbench. */
export type AppView = 'terminal' | 'editor' | 'workbench';
export type DialogId = 'worlds' | 'settings' | null;

export interface Toast {
  id: number;
  level: 'info' | 'warn' | 'error';
  text: string;
}

export interface UiState {
  engine: EngineAPI | null;
  view: AppView;
  dialog: DialogId;
  toasts: Toast[];
  setEngine(e: EngineAPI): void;
  setView(v: AppView): void;
  openDialog(d: DialogId): void;
  toast(level: Toast['level'], text: string): void;
}

let toastId = 0;
export const useUi = create<UiState>((set) => ({
  engine: null,
  view: 'terminal',
  dialog: null,
  toasts: [],
  setEngine: (engine) => set({ engine }),
  setView: (view) => set({ view }),
  openDialog: (dialog) => set({ dialog }),
  toast: (level, text) => set((s) => ({ toasts: [...s.toasts.slice(-3), { id: ++toastId, level, text }] })),
}));

export function resetStores(): void {
  useSessions.setState({ sessions: {}, order: [], fg: null });
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS }, loaded: false });
  useUi.setState({ engine: null, view: 'terminal', dialog: null, toasts: [] });
}
