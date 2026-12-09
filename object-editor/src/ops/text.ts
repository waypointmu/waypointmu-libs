// SPDX-License-Identifier: GPL-3.0-or-later
// The Go string functions the reference (squatClientDaemon pkg/engine) uses, with Go's meaning:
// Unicode White_Space for trimming (not JavaScript's set), byte lengths, SplitN keeping the rest.

const SPACE = '[\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const reTrim = new RegExp(`^${SPACE}+|${SPACE}+$`, 'g');
const reSpaces = new RegExp(`${SPACE}+`);

/** strings.TrimSpace */
export const trimSpace = (s: string): string => s.replace(reTrim, '');

/** strings.Fields */
export const fields = (s: string): string[] => s.split(reSpaces).filter((x) => x !== '');

/** strings.Cut: [before, after, found] */
export function cut(s: string, sep: string): [string, string, boolean] {
  const i = s.indexOf(sep);
  return i < 0 ? [s, '', false] : [s.slice(0, i), s.slice(i + sep.length), true];
}

/** strings.SplitN: at most n parts, the last keeping any further separators. */
export function splitN(s: string, sep: string, n: number): string[] {
  const out: string[] = [];
  let rest = s;
  while (out.length < n - 1) {
    const i = rest.indexOf(sep);
    if (i < 0) break;
    out.push(rest.slice(0, i));
    rest = rest.slice(i + sep.length);
  }
  out.push(rest);
  return out;
}

export const containsAny = (s: string, chars: string): boolean => {
  for (const c of chars) if (s.includes(c)) return true;
  return false;
};

export const equalFold = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export const replaceAll = (s: string, from: string, to: string): string => s.split(from).join(to);

/** len() of a Go string: UTF-8 bytes. */
export function byteLength(s: string): number {
  let n = 0;
  for (const c of s) {
    const p = c.codePointAt(0)!;
    n += p < 0x80 ? 1 : p < 0x800 ? 2 : p < 0x10000 ? 3 : 4;
  }
  return n;
}

/** %q, near enough for error messages. */
export function quote(s: string): string {
  let out = '"';
  for (const c of s) {
    const p = c.codePointAt(0)!;
    if (c === '"' || c === '\\') out += '\\' + c;
    else if (c === '\n') out += '\\n';
    else if (c === '\r') out += '\\r';
    else if (c === '\t') out += '\\t';
    else if (c === '\x07') out += '\\a';
    else if (c === '\b') out += '\\b';
    else if (c === '\f') out += '\\f';
    else if (c === '\v') out += '\\v';
    else if (p < 0x20 || p === 0x7f) out += '\\x' + p.toString(16).padStart(2, '0');
    else out += c;
  }
  return out + '"';
}
