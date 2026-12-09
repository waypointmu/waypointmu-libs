// SPDX-License-Identifier: GPL-3.0-or-later
// Everything user supplied is checked here before it becomes part of a command (mushobj.go,
// mushobj_props.go). A failure means nothing was sent.

import { fail } from './errors.ts';
import { byteLength, containsAny, quote, trimSpace } from './text.ts';

export const reDbref = /^#-?\d+$/;
const reRealDbref = /^#\d+$/;
const reAttr = /^[A-Za-z0-9_.~`-]{1,128}$/;
export const reFlagName = /^[A-Za-z0-9_-]{1,64}$/;
const reLockType = /^([A-Za-z][A-Za-z0-9_]{0,31}|[Uu][Ss][Ee][Rr]:[A-Za-z0-9_]{1,31})$/;

const maxName = 128;
const maxLockExpr = 512;
const FORBIDDEN = '[](){},;%\\=^|';

/** Text that would not be exactly one game line: the offending character, or null. */
export function badLineChar(t: string): string | null {
  // eslint-disable-next-line no-control-regex
  const m = /[\x00-\x08\x0a-\x1f\x7f]/.exec(t);
  return m ? m[0] : null;
}

/** A dbref ("#123") or a plain object name or keyword ("me", "here", "*Player"). */
export function validateObject(o: string): void {
  if (reDbref.test(o)) return;
  if (o.startsWith('#')) throw fail('invalidInput', `object ${quote(o)} is not a dbref`);
  if (o === '' || byteLength(o) > maxName || o !== trimSpace(o) || containsAny(o, FORBIDDEN))
    throw fail('invalidInput', `object ${quote(o)}`);
  if (badLineChar(o) !== null) throw fail('invalidInput', 'object has a control character');
}

export function validateAttrName(a: string): void {
  if (!reAttr.test(a)) throw fail('invalidInput', `attribute ${quote(a)}`);
}

export function validDbref(d: string): void {
  if (!reRealDbref.test(d)) throw fail('invalidInput', `${quote(d)} is not a dbref`);
}

export function validAttr(obj: string, attr: string): void {
  validDbref(obj);
  validateAttrName(attr);
}

export function validateFlagName(n: string): void {
  if (!reFlagName.test(n)) throw fail('invalidInput', `flag or power name ${quote(n)}`);
}

export function validateLockType(n: string): void {
  if (!reLockType.test(n)) throw fail('invalidInput', `lock type ${quote(n)}`);
}

export function validateLockExpr(x: string): void {
  if (x === '' || byteLength(x) > maxLockExpr || x !== trimSpace(x) || containsAny(x, '[]{};%\\') || badLineChar(x) !== null)
    throw fail('invalidInput', 'lock expression');
}

export function validateName(n: string): void {
  if (n === '' || byteLength(n) > maxName || n !== trimSpace(n) || containsAny(n, FORBIDDEN) || badLineChar(n) !== null)
    throw fail('invalidInput', `name ${quote(n)}`);
}

export const warningListOK = (s: string): boolean => s.length <= 200 && /^[A-Za-z_ !-]+$/.test(s);
