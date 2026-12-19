// SPDX-License-Identifier: GPL-3.0-or-later
// Expand / collapse a part of a source file (the context menu of the editors). Pure: text in, text
// out. The formatter (lib/format) does the rewriting of each command; this module decides WHICH lines
// are commands and keeps the result valid for the surroundings.
//
// Rules (editor-common/FORMAT.md, "Context menu"):
//  * a selection is extended to whole lines and to whole commands (the first line, at column 0, and
//    its indented continuation lines);
//  * a source with line rules of its own (the Offline Code Editor's UMPP files) hands in `rules`:
//    which lines are the first line of a command, which continue one, and whether a rewritten
//    command may stay where it was. Without rules every non-blank line is a command line.
import { formatCollapse, formatExpand } from './format/index.ts';
import type { FormatOptions } from './format/index.ts';

export type LineKind = 'head' | 'cont' | 'skip';

/** A source's own line rules (see the module comment). */
export interface RegionRules {
  /** What each physical line is: the first line of a command, a continuation of one, or not a command. */
  classify(lines: string[]): LineKind[];
  /** Why an expanded/collapsed command could not stay where it was, or null when it can. */
  unsafe(out: string[]): string | null;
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
  /** the source's own line rules, if it has any */
  rules?: RegionRules;
  format?: FormatOptions;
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
  const rules = opts.rules;
  const kinds = rules ? rules.classify(lines) : null;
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
      const bad = r.diagnostics.length === 0 ? rules!.unsafe(res) : null;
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
