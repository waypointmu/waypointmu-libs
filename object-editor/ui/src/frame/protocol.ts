// What passes between the screen's frame and the client's window (the client's
// frontend/src/screens, waypointmu docs/adr/0006), and between the screen and its extension
// (../../../entry.ts), which travels inside "send" and "message".
import type { SessionInfo, Settings } from '../api/types';
import type { Theme } from '../themes/schema';

export interface HostState {
  /** the worlds that offer this screen and are of a game it is for, in tab order */
  worlds: SessionInfo[];
  /** other live worlds, not offered this screen: shown as tabs that leave it for that world */
  others?: { id: string; name: string; host: string; port: number }[];
  /** the window's foreground session */
  fg: string | null;
  settings: Settings;
  theme: Theme;
  visible: boolean;
}

export type HostMessage =
  | ({ type: 'state' } & HostState)
  | { type: 'message'; world: string; data: ExtMessage }
  | { type: 'command'; name: 'close-tab' | 'undo' | 'redo' };

export type AppAction =
  | { name: 'toggle' | 'worlds' | 'settings' | 'help' | 'devtools' | 'next-world' | 'previous-world' }
  | { name: 'world'; index: number };

export type FrameMessage =
  | { type: 'ready' }
  | { type: 'send'; world: string; data: PageMessage }
  | { type: 'close' }
  | { type: 'switch'; world: string }
  | { type: 'toast'; level: 'info' | 'warn' | 'error'; text: string }
  | { type: 'copy'; text: string }
  | ({ type: 'action' } & AppAction);

/** The screen to its extension, in one world. */
export type PageMessage =
  | { t: 'hello' }
  | { t: 'call'; id: number; method: string; args: unknown[] }
  | { t: 'store'; key: string; value: string | null };

/** The extension to its screen. */
export type ExtMessage =
  | { t: 'hello'; storage: Record<string, string> }
  | { t: 'result'; id: number; result: unknown }
  | { t: 'open'; arg: string };
