// SPDX-License-Identifier: GPL-3.0-or-later
// Expand / collapse a part of a source file (the context menu of the editors). Pure: text in, text
// out. The formatter (lib/format) does the rewriting of each command; this module decides WHICH lines
// are commands and keeps the result valid for the surroundings.
//
// Rules (object-editor/FORMAT.md, "Context menu"):
//  * a selection is extended to whole lines and to whole commands (the first line, at column 0, and
//    its indented continuation lines);
//  * in an UMPP source only lines umpp.pl treats as MUSH commands are touched: never directives
//    (#include #define #if ...), comments (`#`, `@@`, `/@@ ... @@/`), blank lines, #define bodies with
//    backslash continuations, user marker lines (\COBRALAUNCH_USER: ...), a lone `-`, or any command
//    that uses a trailing backslash;
//  * a rewritten command keeps its first line at column 0 and indents its continuation lines, which
//    is how umpp.pl joins them; a rewrite that would put a `#` comment, a blank line or a backslash
//    line end into the middle of a command is not applied (the command is left as it is).
import { formatCollapse, formatExpand } from '../format/index.ts';
import type { FormatOptions } from '../format/index.ts';
import { KEYWORDS, reDirective } from './language.ts';
import { markerUser } from './markers.ts';

export interface UmppRules {
  strictAdam?: boolean;
  markerPattern?: string;
}
export type LineKind = 'head' | 'cont' | 'skip';

/** What each physical line is for umpp.pl: the first line of a command, a continuation of one, or not a command. */
export function classifyLines(lines: string[], rules: UmppRules = {}): LineKind[] {
  const n = lines.length;
  const kind: LineKind[] = new Array(n).fill('skip');
  let inBlock = false;
  let defCont = false;
  let prev = 'skip' as LineKind;
  const hashLead = rules.strictAdam ? '' : '[ \\t]*';
  const reHash = new RegExp(`^${hashLead}#`);
  for (let i = 0; i < n; i++) {
    const line = lines[i].replace(/\r$/, '');
    let k: LineKind = 'skip';
    if (inBlock) {
      if (line.includes('@@/')) inBlock = false;
    } else if (defCont) {
      defCont = line.endsWith('\\');
    } else {
      const m = reDirective.exec(line);
      const kw = m && !(rules.strictAdam && m[1] !== '') ? m[3] : '';
      if (m && KEYWORDS.has(kw) && !(rules.strictAdam && m[2] !== '')) {
        if (kw === 'define' && line.endsWith('\\')) defCont = true;
      } else if (markerUser(line, rules.markerPattern) !== null) {
        /* user marker */
      } else if (reHash.test(line) && !(!rules.strictAdam && /^[ \t]*#[0-9]+/.test(line))) {
        /* # comment */
      } else if (/^@@/.test(line) || line.trim() === '' || line.trim() === '-') {
        /* @@ comment, blank, separator */
      } else if (line.includes('/@@')) {
        const s = line.lastIndexOf('/@@');
        if (line.indexOf('@@/', s) < 0) inBlock = true;
      } else if (/^[ \t]/.test(line)) {
        k = prev === 'head' || prev === 'cont' ? 'cont' : 'skip';
      } else k = 'head';
    }
    kind[i] = k;
    prev = k;
  }
  // a command using a trailing backslash is joined by umpp.pl in ways the formatter does not model: leave it and what it joins
  for (let i = 0; i < n; i++) {
    const at = (x: number): LineKind => kind[x];
    if (at(i) === 'skip' || !lines[i].replace(/\r$/, '').endsWith('\\')) continue;
    let a = i;
    while (a > 0 && at(a) === 'cont') a--;
    let b = i;
    while (b + 1 < n && at(b + 1) === 'cont') b++;
    for (let j = a; j <= b; j++) kind[j] = 'skip';
    for (let j = b + 1; j < n && lines[j - 1].replace(/\r$/, '').endsWith('\\'); j++) kind[j] = 'skip';
  }
  for (let i = 1; i < n; i++) if (kind[i] === 'cont' && kind[i - 1] === 'skip') kind[i] = 'skip';
  return kind;
}

export interface RegionDiagnostic {
  /** 1-based line of the document */
  line: number;
  message: string;
}
export interface RegionPlan {
  /** the part of the document that is replaced: whole lines, [from, to) without the final newline */
  from: number;
  to: number;
  before: string;
  after: string;
  /** commands in the region */
  commands: number;
  diagnostics: RegionDiagnostic[];
}
export interface RegionOptions {
  /** the text is an UMPP source (the preprocessor's line rules apply) */
  umpp?: UmppRules | false;
  format?: FormatOptions;
}

/** Why an expanded/collapsed command could not stay in an UMPP source, or null when it can. */
function unsafeForUmpp(out: string[]): string | null {
  for (let i = 0; i < out.length; i++) {
    const l = out[i];
    if (l.trim() === '') return 'a blank line would end the command';
    if (i > 0 && !/^[ \t]/.test(l)) return 'a continuation line would not be indented';
    if (i > 0 && /^[ \t]*#(?![0-9])/.test(l)) return 'a continuation line would start with # and be read as a comment';
    if (i === 0 && /^[ \t]/.test(l)) return 'the command would not start at column 0';
    if (/\\$/.test(l) || l.includes('/@@')) return 'it would end a line with a backslash or open a comment';
  }
  return null;
}

/**
 * The replacement for a part of `doc`. `scope`: 'selection' is the whole lines (and commands) the
 * selection touches (an empty selection: the command under the cursor); 'all' is every command of the
 * document. Null when the part holds no command.
 */
export function planRegion(
  doc: string,
  selFrom: number,
  selTo: number,
  scope: 'selection' | 'all',
  mode: 'expand' | 'compact',
  opts: RegionOptions = {},
): RegionPlan | null {
  const lines = doc.split('\n');
  const starts: number[] = [];
  let o = 0;
  for (const l of lines) {
    starts.push(o);
    o += l.length + 1;
  }
  const lineAt = (pos: number): number => {
    let lo = 0;
    let hi = lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const umpp = opts.umpp || undefined;
  const kinds = umpp ? classifyLines(lines, umpp) : null;
  const isCont = (i: number): boolean => (kinds ? kinds[i] === 'cont' : lines[i].length > 0 && /^[ \t]/.test(lines[i]));
  let l0 = 0;
  let l1 = lines.length - 1;
  if (scope === 'selection') {
    l0 = lineAt(selFrom);
    l1 = lineAt(selTo);
    if (selTo > selFrom && l1 > l0 && selTo === starts[l1]) l1--;
    while (l0 > 0 && isCont(l0)) l0--;
    while (l1 + 1 < lines.length && isCont(l1 + 1)) l1++;
  }
  const fmt = mode === 'expand' ? formatExpand : formatCollapse;
  const diagnostics: RegionDiagnostic[] = [];
  const out: string[] = [];
  let commands = 0;
  if (!kinds) {
    const text = lines.slice(l0, l1 + 1).join('\n');
    const r = fmt(text, opts.format);
    commands = lines.slice(l0, l1 + 1).filter((l) => l.trim() !== '' && !/^\s*@@/.test(l)).length > 0 ? 1 : 0;
    for (const d of r.diagnostics) diagnostics.push({ line: l0 + d.line, message: d.message });
    out.push(r.text);
  } else {
    for (let i = l0; i <= l1; ) {
      if (kinds[i] !== 'head') {
        out.push(lines[i]);
        i++;
        continue;
      }
      let j = i;
      while (j + 1 <= l1 && kinds[j + 1] === 'cont') j++;
      const group = lines.slice(i, j + 1);
      commands++;
      const r = fmt(group.join('\n'), opts.format);
      const res = r.text.split('\n');
      const bad = r.diagnostics.length === 0 ? unsafeForUmpp(res) : null;
      if (r.diagnostics.length) for (const d of r.diagnostics) diagnostics.push({ line: i + d.line, message: d.message });
      else if (bad) diagnostics.push({ line: i + 1, message: `left as is: ${bad}` });
      out.push(...(r.diagnostics.length || bad ? group : res));
      i = j + 1;
    }
  }
  if (commands === 0) return null;
  const from = starts[l0];
  const to = starts[l1] + lines[l1].length;
  return { from, to, before: doc.slice(from, to), after: out.join('\n'), commands, diagnostics };
}
