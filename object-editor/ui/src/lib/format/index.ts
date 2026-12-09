/**
 * Softcode formatter: `expand` (readable, indented) and `collapse` (canonical compact line, what the
 * game stores). Pure: no DOM, no React. Rules and rationale: object-editor/FORMAT.md.
 *
 * Text model (same as the client's send rule and umpp.pl): a line that starts with whitespace
 * continues the line above, the whitespace being dropped. A *logical line* is a line plus its
 * continuation lines. Each logical line is formatted on its own; a line that cannot be parsed with
 * confidence (unbalanced `( [ {`, ...) is returned unchanged with a diagnostic.
 */
import { Builder } from './build';
import { flat, print } from './doc';
import { resolveOptions } from './options';
import type { FormatOptions } from './options';
import { parseLine } from './parse';

export { DEFAULT_ALWAYS_BREAK, resolveOptions } from './options';
export type { FormatOptions } from './options';
export { mapOffset } from './cursor';

export interface Diagnostic {
  /** 1-based number of the first physical line of the logical line */
  line: number;
  message: string;
}

export interface FormatResult {
  text: string;
  diagnostics: Diagnostic[];
}

interface Logical {
  raw: string[];
  joined: string;
  line: number;
}

const NL = /\r?\n/;

function logicalLines(code: string): Logical[] {
  const out: Logical[] = [];
  const lines = code.split(NL);
  lines.forEach((l, i) => {
    const cont = out.length > 0 && l.length > 0 && (l[0] === ' ' || l[0] === '\t');
    if (cont) {
      const last = out[out.length - 1];
      last.raw.push(l);
      last.joined += l.replace(/^[ \t]+/, '');
    } else out.push({ raw: [l], joined: l, line: i + 1 });
  });
  return out;
}

function run(code: string, opts: FormatOptions | undefined, expandIt: boolean): FormatResult {
  const o = resolveOptions(opts);
  const diagnostics: Diagnostic[] = [];
  const builder = new Builder(o);
  const outLines: string[] = [];
  for (const L of logicalLines(code)) {
    const untouched = (): void => {
      if (expandIt) outLines.push(...L.raw);
      else outLines.push(L.joined);
    };
    if (/^\s*@@/.test(L.joined) || L.joined.trim() === '') {
      untouched();
      continue;
    }
    let text: string | null = null;
    try {
      const p = parseLine(L.joined);
      if (p.ok) {
        const r = builder.line(p.nodes);
        text = expandIt ? print(r.d, o.maxWidth, o.indent) : flat(r.d);
        if (expandIt) text = rootIndent(text, o.indent);
      } else diagnostics.push({ line: L.line, message: `left as is: ${p.message}` });
    } catch (e) {
      diagnostics.push({ line: L.line, message: `left as is: ${e instanceof Error ? e.message : 'error'}` });
    }
    if (text === null) untouched();
    else outLines.push(text);
  }
  return { text: outLines.join('\n'), diagnostics };
}

/** Continuation lines must start with whitespace: the whole block sits one level in, except line 1. */
function rootIndent(text: string, indent: number): string {
  if (!text.includes('\n')) return text;
  const pad = ' '.repeat(indent);
  const [first, ...rest] = text.split('\n');
  return [first, ...rest.map((l) => pad + l)].join('\n');
}

/** Expand with diagnostics (lines that could not be parsed are left unchanged). */
export function formatExpand(code: string, opts?: FormatOptions): FormatResult {
  return run(code, opts, true);
}
/** Collapse with diagnostics. */
export function formatCollapse(code: string, opts?: FormatOptions): FormatResult {
  return run(code, opts, false);
}
export const expand = (code: string, opts?: FormatOptions): string => run(code, opts, true).text;
/**
 * The canonical compact form: one line per logical line, continuation lines joined, whitespace the
 * game ignores removed (unless `normalize: false`). `collapse(expand(x)) === collapse(x)`.
 */
export const collapse = (code: string, opts?: FormatOptions): string => run(code, opts, false).text;
