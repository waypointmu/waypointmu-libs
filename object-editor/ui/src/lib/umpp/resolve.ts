// SPDX-License-Identifier: GPL-3.0-or-later
// Files for #include. The parser reads synchronously; files come from the files the user opened (kept
// in memory) and, asynchronously, from the machine through the host. parseWithFiles runs the parser,
// fetches what it could not read, and runs it again until nothing new turns up.
import { parse } from './engine.ts';
import type { ParseOptions, ParseResult } from './types.ts';

export type Files = Record<string, string>;

const norm = (p: string): string => {
  const parts: string[] = [];
  for (const s of p.split('/')) {
    if (s === '' || s === '.') continue;
    if (s === '..') parts.pop();
    else parts.push(s);
  }
  return (p.startsWith('/') ? '/' : '') + parts.join('/');
};
const base = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

/** A file by its path, else (the browser hands over names, not paths) the one with the same name. */
export function lookup(files: Files, path: string): string | undefined {
  const p = norm(path);
  for (const k of Object.keys(files)) if (norm(k) === p) return files[k];
  const b = base(p);
  const same = Object.keys(files).filter((k) => base(k) === b);
  return same.length === 1 ? files[same[0]] : undefined;
}

export async function parseWithFiles(
  text: string,
  opts: ParseOptions,
  files: Files,
  fetchFile?: (path: string) => Promise<string | undefined>,
): Promise<ParseResult> {
  const fetched: Files = {};
  const missing = new Set<string>();
  const tried = new Set<string>();
  const readFile = (p: string): string | undefined => {
    const v = lookup(files, p) ?? lookup(fetched, p);
    if (v === undefined && !tried.has(p)) missing.add(p);
    return v;
  };
  let result = parse(text, { ...opts, readFile });
  for (let round = 0; round < 25 && fetchFile && missing.size > 0; round++) {
    const want = [...missing];
    missing.clear();
    let got = false;
    for (const p of want) {
      tried.add(p);
      const v = await fetchFile(p);
      if (v !== undefined) {
        fetched[p] = v;
        got = true;
      }
    }
    if (!got) break;
    result = parse(text, { ...opts, readFile });
  }
  return result;
}
