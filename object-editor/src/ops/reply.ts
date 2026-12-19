// SPDX-License-Identifier: GPL-3.0-or-later
// Reading what the game answered: the field and record separators, error strings, refusals.

import { EditError, fail, mutationError } from '../../../editor-common/ops/errors.ts';
import { splitN, trimSpace } from '../../../editor-common/ops/text.ts';
import { reDbref } from '../../../editor-common/ops/validate.ts';
import type { Tri } from './types.ts';

export const fieldSep = '^|^'; // between the fields of one softcode reply line
export const recSep = '~|~'; // between records of a list
export const subSep = '~:~'; // between the fields of a record

export const isErrValue = (v: string): boolean => v.startsWith('#-1') || v.startsWith('#-2') || v.startsWith('#-3');

export const okVal = (v: string): boolean => v !== '' && !isErrValue(v);

/** "#-1", errors and empty become "". */
export function noneDbref(v: string): string {
  v = trimSpace(v);
  return reDbref.test(v) && !isErrValue(v) ? v : '';
}

/** Exit aliases dropped: "North;N" -> "North". */
export function cutAlias(n: string): string {
  const i = n.indexOf(';');
  return i > 0 ? n.slice(0, i) : n;
}

/** "a~:~b~|~c~:~d" as records of min..max fields; shorter ones are dropped. */
export function parseRecords(s: string, min: number, max = min): string[][] {
  if (s === '' || isErrValue(s)) return [];
  const out: string[][] = [];
  for (const r of s.split(recSep)) {
    if (trimSpace(r) === '') continue;
    const f = splitN(r, subSep, max);
    if (f.length >= min) out.push(f);
  }
  return out;
}

export function parseTri(v: string): Tri {
  const t = trimSpace(v);
  return t === '1' ? 'true' : t === '0' ? 'false' : 'unknown';
}

/** A game error text as a typed error. */
export function replyErr(text: string): EditError {
  const l = text.toLowerCase();
  if (l.includes('permission') || l.includes("can't") || l.includes('cannot')) return fail('permission', text);
  if (['#-1', '#-2', "don't see", 'no match', 'no such'].some((p) => l.includes(p))) return fail('noSuchObject', text);
  return fail('badReply', text);
}

export const joinReply = (lines: string[]): string => lines.join(' / ');

/** The error for a change the re-read state does not show. */
export function refusal(reply: string[]): EditError {
  const r = joinReply(reply);
  if (r === '') return mutationError('mismatch', 'the game did not answer, and the value is unchanged');
  const l = r.toLowerCase();
  if (['permission', "can't", 'cannot', 'not allowed', "don't have"].some((p) => l.includes(p)))
    return mutationError('permission', r);
  if (['#-1', "don't see", 'no such', 'no match'].some((p) => l.includes(p))) return mutationError('noSuchObject', r);
  return mutationError('rejected', r);
}
