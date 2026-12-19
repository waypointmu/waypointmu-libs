// SPDX-License-Identifier: GPL-3.0-or-later
// The few Perl semantics umpp.pl leans on, kept in one place so the port can read like the original.
// Perl treats the file as bytes: \s is [ \t\n\r\f\v] and \w is [A-Za-z0-9_] (no Unicode spaces, no NBSP).

/** One whitespace character, as Perl's \s on a byte string. */
export const WS = '[ \\t\\n\\r\\f\\v]';
/** One non-whitespace character (\S). */
export const NWS = '[^ \\t\\n\\r\\f\\v]';

export const reStartWs = new RegExp(`^${WS}+`);
export const reHasNonWs = new RegExp(NWS);
export const reAllWs = new RegExp(`^${WS}*$`);

/** Perl truthiness of a string: false for "" and "0" only. */
export const truthy = (s: string | undefined | null): boolean => s !== undefined && s !== null && s !== '' && s !== '0';

/** CleanStart: strip leading whitespace. */
export const cleanStart = (s: string): string => s.replace(reStartWs, '');

/** chop: remove the last character; returns [rest, removed]. */
export const chop = (s: string): [string, string] => [s.slice(0, -1), s.slice(-1)];

/** chomp: remove one trailing newline. */
export const chomp = (s: string): string => (s.endsWith('\n') ? s.slice(0, -1) : s);

/** Quote a literal for use inside a RegExp (Perl's \Q..\E). */
export const quoteMeta = (s: string): string => s.replace(/[^A-Za-z0-9_]/g, '\\$&');

/** Perl's numeric value of a string: its leading number, else 0. */
export function perlNum(s: string | number): number {
  if (typeof s === 'number') return s;
  const m = /^[ \t\n\r\f\v]*([+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?))/.exec(s);
  if (m) return Number(m[1]);
  if (/^[ \t\n\r\f\v]*[+-]?(inf(inity)?)/i.test(s)) return /^[ \t\n\r\f\v]*-/.test(s) ? -Infinity : Infinity;
  if (/^[ \t\n\r\f\v]*[+-]?nan/i.test(s)) return NaN;
  return 0;
}

/**
 * split(/(re)/, s) with no limit: fields and captured separators alternate, a positive-width match
 * at the start yields a leading empty field, trailing empty fields are dropped. `re` must hold one
 * capture group and match at least one character.
 */
export function splitCaptured(re: RegExp, s: string): string[] {
  const g = new RegExp(re.source, 'g');
  const out: string[] = [];
  let last = 0;
  for (let m = g.exec(s); m; m = g.exec(s)) {
    if (m[0].length === 0) {
      g.lastIndex++;
      continue;
    }
    out.push(s.slice(last, m.index), m[1] ?? m[0]);
    last = m.index + m[0].length;
  }
  out.push(s.slice(last));
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}

/** split(/,/, s): no captures, no limit; empty string gives no fields. */
export function splitComma(s: string): string[] {
  if (s === '') return [];
  const out = s.split(',');
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}

/** Perl's default number-to-string (%.15g). */
export function numStr(n: number): string {
  if (Number.isNaN(n)) return 'NaN';
  if (!Number.isFinite(n)) return n < 0 ? '-Inf' : 'Inf';
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  let s = n.toPrecision(15);
  if (s.includes('e')) {
    let [m, e] = s.split('e');
    if (m.includes('.')) m = m.replace(/0+$/, '').replace(/\.$/, '');
    const sign = e.startsWith('-') ? '-' : '+';
    e = e.replace(/^[+-]/, '').padStart(2, '0');
    return `${m}e${sign}${e}`;
  }
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}
