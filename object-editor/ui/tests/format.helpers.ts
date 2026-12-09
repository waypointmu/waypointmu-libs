import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { rng } from './mushcode.helpers';
import type { Rand } from './mushcode.helpers';
import { joinContinuations } from '../src/lib/mushcode';

export { rng };
export type { Rand };

const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (r: Rand, a: number, b: number): number => a + Math.floor(r() * (b - a + 1));

const KNOWN = ['add', 'mul', 'iter', 'if', 'ifelse', 'switch', 'case', 'cand', 'cor', 'strcat', 'u', 'ulocal', 'get', 'setq', 'trim', 'elements', 'lnum', 'edit', 'center', 'name', 'lit', 'regedit', 'ansi', 'default'];
const UNKNOWN = ['myfn', 'xlocate', 'descfn', 'fn_foo'];
const ATOMS = ['foo', 'bar', '42', '-7', '3.14', '#123', '#-1', '|', '%0', '%1', '%#', '%q0', '%q<name>', '%i0', '##', '%b', '%r', '%t', '\\,', '\;', '%,', '%(', '%)', '%;', '%[', '\\ ', 'a:b', '*', '?', '1?0', '@@', '<=>', "it's", ':)'];

/** Random softcode inside the grammar the formatter models (balanced; spaces everywhere they can occur). */
export function genExpr(r: Rand, depth: number, spaces = true): string {
  const sp = (): string => (spaces && r() < 0.35 ? ' '.repeat(int(r, 1, 2)) : '');
  const n = int(r, 1, 3);
  let s = '';
  for (let i = 0; i < n; i++) {
    const roll = r();
    if (depth <= 0 || roll < 0.45) s += pick(r, ATOMS) + (r() < 0.2 ? ' ' + pick(r, ATOMS) : '');
    else if (roll < 0.8) s += genCall(r, depth - 1, spaces);
    else if (roll < 0.9) s += '[' + genExpr(r, depth - 1, spaces) + ']';
    else if (roll < 0.95) s += '{' + genExpr(r, depth - 1, spaces) + '}';
    else s += '(' + genExpr(r, depth - 1, spaces) + ')';
    if (i < n - 1 && r() < 0.3) s += ' ';
  }
  return sp() + s + sp();
}

function genCall(r: Rand, depth: number, spaces: boolean): string {
  const name = r() < 0.85 ? pick(r, KNOWN) : pick(r, UNKNOWN);
  const nargs = r() < 0.1 ? 0 : int(r, 1, 7);
  const args: string[] = [];
  for (let i = 0; i < nargs; i++) args.push(r() < 0.1 ? '' : genExpr(r, depth, spaces));
  return `${name}(${args.join(',')})`;
}

const CMDS = ['@pemit %#=', '@pemit me=', 'think ', '@set me=A:', '@trigger me/foo=', '&attr me=', '@remit %L='];
export function genCommand(r: Rand, depth: number): string {
  const roll = r();
  const sp = (): string => (r() < 0.3 ? ' ' : '');
  if (depth > 0 && roll < 0.25) {
    const arms = int(r, 1, 4);
    let s = `@switch${r() < 0.2 ? '/first' : ''} ${genExpr(r, 1)}${sp()}=${sp()}`;
    const parts: string[] = [];
    for (let i = 0; i < arms; i++) parts.push(genExpr(r, 0, false).trim() || 'x', actionBody(r, depth - 1));
    if (r() < 0.5) parts.push(actionBody(r, depth - 1));
    s += parts.join(sp() + ',' + sp());
    return s;
  }
  if (depth > 0 && roll < 0.35) return `@dolist ${genExpr(r, 1)}=${actionBody(r, depth - 1)}`;
  if (depth > 0 && roll < 0.42) return `@wait ${int(r, 0, 9)}${sp()}=${sp()}${actionBody(r, depth - 1)}`;
  return pick(r, CMDS) + genExpr(r, depth);
}

function actionBody(r: Rand, depth: number): string {
  if (r() < 0.55) return '{' + (r() < 0.3 ? ' ' : '') + genCmdList(r, depth) + (r() < 0.3 ? ' ' : '') + '}';
  return genCommand(r, 0);
}

export function genCmdList(r: Rand, depth: number): string {
  const n = int(r, 1, 4);
  const cmds: string[] = [];
  for (let i = 0; i < n; i++) cmds.push(genCommand(r, depth));
  return cmds.join(r() < 0.5 ? '; ' : ';') + (r() < 0.15 ? ';' : '');
}

/** A random attribute body of any of the shapes real code has. */
export function genBody(r: Rand): string {
  const roll = r();
  if (roll < 0.3) return genExpr(r, int(r, 1, 5));
  if (roll < 0.45) return '[' + genExpr(r, int(r, 1, 4)) + ']';
  if (roll < 0.75) return genCmdList(r, int(r, 0, 3));
  return pick(r, ['$cmd *:', '$+x/y *=*:', '^*waves*:']) + (r() < 0.5 ? ' ' : '') + genCmdList(r, int(r, 0, 3));
}

// ------------------------------------------------------------------ real code

export const SOFTCODE_DIR = process.env.SOFTCODE_DIR ?? '' // set it to a softcode tree to also run the real-code checks; nothing of it is committed;

function walk(dir: string, out: string[]): void {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(mush|umpp)$/.test(f)) out.push(p);
  }
}

export interface RealSample {
  file: string;
  /** `&attr obj=` value, or a whole `@command` line */
  body: string;
}

/** Attribute values and command lines of the real softcode: lines joined by the umpp rule. */
export function realSamples(dir = SOFTCODE_DIR): RealSample[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  walk(dir, files);
  const seen = new Set<string>();
  const out: RealSample[] = [];
  for (const file of files.sort()) {
    const text = readFileSync(file, 'utf8').replace(/\r/g, '');
    for (const line of joinContinuations(text).split('\n')) {
      if (/^\s*$/.test(line) || /^@@/.test(line) || /^#[A-Za-z]/.test(line)) continue;
      const m = /^&(\S+)\s+(\S+)\s*=\s*(.*)$/.exec(line);
      const body = m ? m[3] : /^@[A-Za-z]/.test(line) ? line : null;
      if (body === null || body === '' || seen.has(body)) continue;
      seen.add(body);
      out.push({ file: file.slice(dir.length + 1), body });
    }
  }
  return out;
}

/**
 * Independent whitespace-significance check (does not use the formatter's parser): `after` must be
 * `before` with some runs of spaces deleted, and every deleted run must touch one of the characters
 * next to which the game ignores spaces. Returns an error message or null.
 */
export function onlyInsignificantSpaceDeleted(before: string, after: string): string | null {
  const STRUCT_BEFORE = '(,;={:'; // char in front of the run
  const STRUCT_AFTER = '),;=}'; // char after the run
  let i = 0;
  let j = 0;
  while (i < before.length) {
    if (j < after.length && before[i] === after[j]) {
      i++;
      j++;
      continue;
    }
    if (before[i] !== ' ') return `char mismatch at ${i}: ${JSON.stringify(before.slice(Math.max(0, i - 15), i + 15))}`;
    let e = i;
    while (e < before.length && before[e] === ' ') e++;
    const prev = i > 0 ? before[i - 1] : '';
    const next = e < before.length ? before[e] : '';
    const ok = prev === '' || STRUCT_BEFORE.includes(prev) || next === '' || STRUCT_AFTER.includes(next);
    if (!ok) return `significant space run deleted at ${i}: ${JSON.stringify(before.slice(Math.max(0, i - 15), i + 15))}`;
    i = e;
  }
  return j === after.length ? null : 'extra characters in result';
}
