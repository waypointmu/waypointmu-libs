// SPDX-License-Identifier: GPL-3.0-or-later
// What both extensions' operations (the object editor's reads, the offline editor's upload) share of the
// contract with their screens: the codes a failure carries and the styled text a capture returns.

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

// ---- in-game object/attribute editor (docs/EDIT.md sections 9 and 10)

export type EditCode =
  | 'no_session'
  | 'no_such_object'
  | 'permission'
  | 'invalid'
  | 'timeout'
  | 'session_ended'
  | 'rejected'
  | 'mismatch'
  | 'unsafe_value'
  | 'bad_reply'
  | 'ambiguous'
  | 'error';
