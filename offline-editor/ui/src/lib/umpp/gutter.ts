// SPDX-License-Identifier: GPL-3.0-or-later
// What the gutter of the editor shows: the parser's diagnostics and the bracket problems of the
// commands it made, as markers on lines of the file being edited. A problem in an included file or
// in a macro's expansion is shown on the line of the base file that led to it.
import { checkBalance } from '../../../../../editor-common/ui/src/lib/mushcode/index.ts';
import { markerUser } from './markers.ts';
import type { Diagnostic, Origin, ParseResult, Severity } from './types.ts';

export interface LineMarker {
  /** line of the base file (1-based) */
  line: number;
  severity: Severity;
  message: string;
  /** where the problem really is, when not in the base file */
  where?: string;
  /** the physical line in `where` or in the base file */
  sourceLine: number;
}

const here = (file: string, line: number, base: string): string => (file === base ? '' : `${file}:${line}`);

function place(base: string, file: string, line: number, chain: { file: string; line: number }[]): { line: number; where?: string } {
  if (file === base || chain.length === 0) return { line: Math.max(1, file === base ? line : 1) };
  const w = here(file, line, base);
  return { line: Math.max(1, chain[0].line), where: w };
}

/** Markers for the base file, in line order. */
export function markersFor(base: string, result: Pick<ParseResult, 'commands' | 'diagnostics'>, opts: { markerPattern?: string } = {}): LineMarker[] {
  const out: LineMarker[] = [];
  for (const d of result.diagnostics as Diagnostic[]) {
    if (d.severity === 'info') continue;
    const p = place(base, d.file, d.line, d.includedFrom);
    out.push({ line: p.line, severity: d.severity, message: d.message, ...(p.where ? { where: p.where } : {}), sourceLine: d.line });
  }
  for (const c of result.commands) {
    if (markerUser(c.text, opts.markerPattern) !== null) continue;
    for (const issue of checkBalance(c.text, { mode: 'code' })) {
      const o: Origin = c.origin;
      const p = place(base, o.file, o.line, o.includedFrom);
      out.push({ line: p.line, severity: 'warning', message: issue.message, ...(p.where ? { where: p.where } : {}), sourceLine: o.line });
    }
  }
  return out.sort((a, b) => a.line - b.line);
}
