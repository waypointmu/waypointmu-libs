// The part of the client's api/types.ts both screens use, unchanged: the window's state they draw
// with. Each screen adds its own operations to EngineAPI (module augmentation: see its api/types.ts).

export type Color = number | string; // 0-15 theme ANSI, 16-255 xterm palette, "#rrggbb" truecolor

export interface Span {
  s: string;
  fg?: Color;
  bg?: Color;
  b?: true;
  dim?: true;
  i?: true;
  u?: true;
  st?: true;
  blink?: true;
  rev?: true;
  /** A URL, or for MXP/Pueblo links that send or prompt, the text (linkKind says which). */
  link?: string;
  linkKind?: 'url' | 'send' | 'prompt' | 'mudlet';
  /** The link's hint (tooltip). */
  hint?: string;
}

export type SessionState = 'connecting' | 'connected' | 'ended';

export interface SessionInfo {
  id: string;
  name: string;
  host: string;
  port: number;
  tls: boolean;
  state: SessionState;
  startedAt: number;
  firstSeq: number;
  lastSeq: number;
  unread: number;
  attached: number;
  remoteEcho: boolean;
  via: 'direct' | string;
  /** Id of the world this session was opened from (absent for quick connects). */
  worldId?: string;
  /** Kind of game ("pennmush", "cobramush", ...); absent until known. */
  gameType?: string;
  /** Module family of the game: "mush" for the MU* family. */
  gameFamily?: string;
  gameTypeName?: string;
}

export interface Settings {
  theme: string;
  fontFamily: string;
  fontSize: number;
  boldAsBright: boolean;
  /** 'game' (standard palette, the default) | 'theme' | 'game-readable': how the game's colours are painted (the host's Output colours). */
  outputColours?: string;
  minContrast: number;
  linkify: boolean;
  /** The size the user gave each resizable dialog, by title. */
  dialogSizes?: Record<string, { w: number; h: number }>;
}

export const DEFAULT_FONT = 'JetBrains Mono, SF Mono, Menlo, Consolas, monospace';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'waypointmu',
  fontFamily: DEFAULT_FONT,
  fontSize: 14,
  boldAsBright: true,
  outputColours: 'game',
  minContrast: 0,
  linkify: true,
};

export interface ThemeFile {
  id: string;
  file: string;
  json: string;
  modified: number;
}


/** The screen's engine: what every screen has (saving the window's settings); each adds its own operations. */
export interface EngineAPI {
  saveSettings(s: Settings): Promise<void>;
}
