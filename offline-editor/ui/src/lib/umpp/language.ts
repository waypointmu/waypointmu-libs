// SPDX-License-Identifier: GPL-3.0-or-later
// Syntax highlighting of an UMPP source file: the directives, the comments of both kinds, the
// "upload as" marker, macros the file defines, and the mushcode itself (the editor's own tokenizer:
// functions, %-substitutions, [] () {} ...). Pure: it returns ranges; the CodeMirror plug-in is in
// components/umpp/UmppEditor.tsx.
import { styledRanges, tokenize } from '../../../../../editor-common/ui/src/lib/mushcode/index.ts';
import { markerUser } from './markers.ts';

export interface UmppRange {
  from: number;
  to: number;
  className: string;
}

export const UMPP_CLASS = {
  directive: 'umpp-directive',
  hashComment: 'mc-comment',
  atComment: 'mc-comment',
  blockComment: 'mc-comment',
  marker: 'umpp-user',
  macroDef: 'umpp-macro-def',
  macroUse: 'umpp-macro',
  include: 'umpp-include',
  condition: 'umpp-condition',
  continuation: 'umpp-continuation',
} as const;

export const KEYWORDS = new Set(['comment', 'define', 'echo', 'elif', 'else', 'endif', 'error', 'if', 'ifdef', 'ifndef', 'include', 'pragma', 'undef', 'warning']);
export const reDirective = /^([ \t]*)#([ \t]*)([A-Za-z0-9_]+)\b/;

export interface HighlightOptions {
  /** -uf: directives and comments must start in column 0 */
  strictAdam?: boolean;
  /** macro names to mark where they are used (the defines of the last parse) */
  macros?: string[];
  markerPattern?: string;
}

/** Ranges to decorate, in no particular order. */
export function umppRanges(text: string, opts: HighlightOptions = {}): UmppRange[] {
  const out: UmppRange[] = [];
  const lines = text.split('\n');
  // the text the mushcode tokenizer sees: directives, comments and markers blanked
  const masked: string[] = [];
  let pos = 0;
  let inBlock = false;
  const macros = (opts.macros ?? []).filter((m) => m !== '').sort((a, b) => b.length - a.length);
  const macroRe = macros.length ? new RegExp(macros.map((m) => m.replace(/[^A-Za-z0-9_]/g, '\\$&')).join('|'), 'g') : null;
  for (const line of lines) {
    const start = pos;
    const end = start + line.length;
    pos = end + 1;
    let blank = false;
    if (inBlock) {
      const e = line.indexOf('@@/');
      if (e < 0) {
        out.push({ from: start, to: end, className: UMPP_CLASS.blockComment });
        masked.push(' '.repeat(line.length));
        continue;
      }
      out.push({ from: start, to: start + e + 3, className: UMPP_CLASS.blockComment });
      inBlock = false;
      masked.push(' '.repeat(e + 3) + line.slice(e + 3));
      continue;
    }
    const m = reDirective.exec(line);
    const kw = m && !(opts.strictAdam && m[1] !== '') ? m[3] : '';
    if (m && KEYWORDS.has(kw) && !(opts.strictAdam && m[2] !== '')) {
      const kwStart = start + m[1].length;
      const kwEnd = kwStart + 1 + m[2].length + kw.length;
      out.push({ from: kwStart, to: kwEnd, className: UMPP_CLASS.directive });
      const rest = line.slice(kwEnd - start);
      const restStart = kwEnd;
      const ws = /^[ \t]*/.exec(rest)![0].length;
      const arg = rest.slice(ws);
      const argStart = restStart + ws;
      if (arg !== '') {
        if (kw === 'define') {
          const name = /^\S+/.exec(arg)![0];
          out.push({ from: argStart, to: argStart + name.length, className: UMPP_CLASS.macroDef });
        } else if (kw === 'include') {
          out.push({ from: argStart, to: argStart + arg.trimEnd().length, className: UMPP_CLASS.include });
        } else if (kw === 'ifdef' || kw === 'ifndef' || kw === 'undef') {
          const name = /^\S+/.exec(arg)![0];
          out.push({ from: argStart, to: argStart + name.length, className: UMPP_CLASS.macroDef });
        } else if (kw === 'if' || kw === 'elif') {
          out.push({ from: argStart, to: argStart + arg.length, className: UMPP_CLASS.condition });
        } else if (kw === 'warning' || kw === 'error' || kw === 'echo' || kw === 'comment' || kw === 'pragma') {
          out.push({ from: argStart, to: argStart + arg.length, className: UMPP_CLASS.hashComment });
        }
      }
      // a #define body is mushcode: keep it for the tokenizer, with the head blanked
      const bodyAt = kw === 'define' ? argStart + (/^\S+/.exec(arg)?.[0].length ?? 0) : end;
      masked.push(' '.repeat(Math.min(bodyAt, end) - start) + line.slice(Math.min(bodyAt, end) - start));
      continue;
    }
    if (markerUser(line.replace(/\r$/, ''), opts.markerPattern) !== null) {
      out.push({ from: start, to: end, className: UMPP_CLASS.marker });
      masked.push(' '.repeat(line.length));
      continue;
    }
    // `#text` in column 0 is a comment unless it is `#123`
    const lead = opts.strictAdam ? '' : '[ \\t]*';
    if (new RegExp(`^${lead}#`).test(line) && !(!opts.strictAdam && /^[ \t]*#[0-9]+/.test(line))) {
      out.push({ from: start, to: end, className: UMPP_CLASS.hashComment });
      masked.push(' '.repeat(line.length));
      continue;
    }
    if (/^@@/.test(line)) {
      out.push({ from: start, to: end, className: UMPP_CLASS.atComment });
      masked.push(' '.repeat(line.length));
      continue;
    }
    // /@@ ... @@/ comments, possibly across lines
    let work = line;
    let at = 0;
    for (;;) {
      const s = work.indexOf('/@@', at);
      if (s < 0 || work.slice(Math.max(0, s - 1), s + 3) === '\\/@@') break;
      const e = work.indexOf('@@/', s);
      if (e < 0) {
        out.push({ from: start + s, to: end, className: UMPP_CLASS.blockComment });
        work = work.slice(0, s) + ' '.repeat(work.length - s);
        inBlock = true;
        break;
      }
      out.push({ from: start + s, to: start + e + 3, className: UMPP_CLASS.blockComment });
      work = work.slice(0, s) + ' '.repeat(e + 3 - s) + work.slice(e + 3);
      at = e + 3;
    }
    if (/\\$/.test(line)) out.push({ from: end - 1, to: end, className: UMPP_CLASS.continuation });
    blank = false;
    void blank;
    masked.push(work);
  }
  for (const r of styledRanges(tokenize(masked.join('\n')))) out.push(r);
  if (macroRe) {
    let off = 0;
    masked.forEach((l) => {
      for (const m of l.matchAll(macroRe)) out.push({ from: off + m.index!, to: off + m.index! + m[0].length, className: UMPP_CLASS.macroUse });
      off += l.length + 1;
    });
  }
  return out;
}
