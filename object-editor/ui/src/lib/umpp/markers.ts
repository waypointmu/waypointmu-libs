// SPDX-License-Identifier: GPL-3.0-or-later
// The "upload as this user" marker. The owner's cobradeploy.pl (~/mush/softcode/code/cobradeploy.pl) defines it:
//
//     \COBRALAUNCH_USER: <account name>
//
// on a line of its own, after umpp.pl has run. A leading backslash is the game's @emit shortcut,
// so a file uploaded by any other means just emits the text to the room, and umpp.pl passes the line
// through untouched (no leading # or @@). Everything up to the next marker belongs to that account;
// what comes before the first marker has no account. The owner also calls it `\USERNAME`; the
// default pattern accepts that and `\USER:` as well, and a profile can set its own.
import type { Command } from './types.ts';

export const DEFAULT_MARKER_PATTERN = String.raw`^\\(?:COBRALAUNCH_USER|USERNAME|USER):[ \t\n\r\f\v]*(\S+)[ \t\n\r\f\v]*$`;

/** The account a marker line names, or null when the line is not a marker. */
export function markerUser(text: string, pattern: string = DEFAULT_MARKER_PATTERN): string | null {
  let re: RegExp;
  try {
    re = new RegExp(pattern);
  } catch {
    re = new RegExp(DEFAULT_MARKER_PATTERN);
  }
  const m = re.exec(text);
  return m && m[1] ? m[1] : null;
}

export interface Chunk {
  /** null: the lines before the first marker */
  user: string | null;
  /** the line of the marker that opened it (null for the first, unmarked chunk) */
  marker: Command | null;
  commands: Command[];
}

/**
 * cobradeploy.pl's split: chunks by marker; a chunk with no non-blank command is dropped. The
 * marker lines themselves are not in `commands`.
 */
export function splitByUser(commands: Command[], pattern?: string): Chunk[] {
  const chunks: Chunk[] = [];
  let cur: Chunk | null = null;
  for (const c of commands) {
    const u = markerUser(c.text, pattern);
    if (u !== null) {
      if (cur) chunks.push(cur);
      cur = { user: u, marker: c, commands: [] };
    } else {
      if (!cur) cur = { user: null, marker: null, commands: [] };
      cur.commands.push(c);
    }
  }
  if (cur) chunks.push(cur);
  return chunks.filter((ch) => ch.commands.some((c) => /\S/.test(c.text)));
}

export const hasMarkers = (commands: Command[], pattern?: string): boolean => commands.some((c) => markerUser(c.text, pattern) !== null);

/**
 * Every account the script names: each marker line (the profile's pattern), in order, once each
 * (case-insensitive), then `defaultUser` when set and not already there. The commands are the parsed
 * output, so markers in included files count.
 */
export function collectUsers(commands: Command[], pattern?: string, defaultUser = ''): string[] {
  const out: string[] = [];
  const add = (n: string): void => {
    if (n && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n);
  };
  for (const c of commands) {
    const u = markerUser(c.text, pattern);
    if (u !== null) add(u);
  }
  add(defaultUser.trim());
  return out;
}
