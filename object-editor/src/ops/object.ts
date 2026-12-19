// SPDX-License-Identifier: GPL-3.0-or-later
// mushobj.go and mushobj_ctl.go: read an object and its attributes, save with a read-back,
// resolve a typed target, ask about control and attribute flags.

import { Call, failureRegex, matchesFailure, newToken } from '../../../editor-common/ops/capture.ts';
import { fail, isKind } from '../../../editor-common/ops/errors.ts';
import { cut, fields, quote, replaceAll, trimSpace } from '../../../editor-common/ops/text.ts';
import type { Tri } from './types.ts';
import { badLineChar, reDbref, validateAttrName, validateObject } from '../../../editor-common/ops/validate.ts';
import { fieldSep, isErrValue, parseTri, replyErr } from './reply.ts';

export interface MushObject {
  dbref: string;
  name: string;
  type: string;
  owner: string;
  flags: string;
  location: string;
  attrs: { name: string }[];
}

export async function fetchObject(c: Call, d: string): Promise<MushObject> {
  validateObject(d);
  const { got, other } = await c.probe([
    ['O', [`[num(${d})]`, `[name(${d})]`, `[owner(${d})]`, `[flags(${d})]`, `[type(${d})]`, `[loc(${d})]`].join(fieldSep)],
    ['L', `[lattr(${d})]`],
  ]);
  const o = got.get('O');
  if (o === undefined) {
    if (other.length > 0) throw replyErr(other[0]);
    throw fail('badReply', 'no answer to think (does this game support it?)');
  }
  const f = o.split(fieldSep);
  if (f.length !== 6) throw fail('badReply', quote(o));
  if (isErrValue(f[0])) throw replyErr(f[0]);
  const ob: MushObject = {
    dbref: f[0], name: f[1], owner: f[2], flags: f[3], type: f[4],
    location: isErrValue(f[5]) ? '' : f[5],
    attrs: [],
  };
  const l = got.get('L') ?? '';
  if (l !== '') {
    if (isErrValue(l)) {
      if (l.toLowerCase().includes('permission')) throw fail('permission', l);
    } else {
      ob.attrs = fields(l).map((name) => ({ name }));
    }
  }
  return ob;
}

export interface Attr {
  dbref: string;
  name: string;
  value: string;
  exists: boolean;
}

/** A missing attribute is exists=false, not an error. value is the stored text (literal %r). */
export async function fetchAttr(c: Call, dbref: string, attr: string): Promise<Attr> {
  validateObject(dbref);
  validateAttrName(attr);
  const nl = newToken() + 'NL';
  const { got, other } = await c.probe([
    ['V', `[hasattr(${dbref},${attr})]${fieldSep}[edit(get(${dbref}/${attr}),%r,${nl})]`],
  ]);
  const v = got.get('V');
  if (v === undefined) {
    if (other.length > 0) throw replyErr(other[0]);
    throw fail('badReply', 'no answer to think');
  }
  const [has, val] = cut(v, fieldSep);
  if (isErrValue(has)) throw replyErr(has);
  if (has === '0') return { dbref, name: attr, value: '', exists: false };
  if (has !== '1') throw fail('badReply', quote(v));
  if (isErrValue(val) && val.toLowerCase().includes('permission')) throw fail('permission', val);
  return { dbref, name: attr, value: replaceAll(val, nl, '\n'), exists: true };
}

/** `&ATTR dbref=value`, sent exactly as given, then read back and compared. */
export async function saveAttr(c: Call, dbref: string, attr: string, value: string): Promise<void> {
  validateObject(dbref);
  validateAttrName(attr);
  if (/[\r\n]/.test(value)) throw fail('newline');
  const bad = badLineChar(value);
  if (bad !== null)
    throw fail('unsafeValue', `${fail('captureInput').message}: control character ${quote(bad).replace(/"/g, "'")}`);
  const lines = await c.capture([`&${attr} ${dbref}=${value}`], {
    accept: `^(Set\\.|Cleared\\.)$|${failureRegex}`,
  });
  const reply = lines.find(matchesFailure) ?? '';
  let got: Attr;
  try {
    got = await fetchAttr(c, dbref, attr);
  } catch (err) {
    if (reply !== '' && !isKind(err, 'captureTimeout', 'sessionEnded')) throw fail('saveRejected', reply);
    throw err;
  }
  if (got.value === value) return; // stored exactly (a pattern matched in chatter does no harm)
  if (reply !== '') throw fail('saveRejected', reply);
  throw fail('saveMismatch', `sent ${quote(value)}, game has ${quote(got.value)}`);
}

export async function resolveObject(c: Call, target: string): Promise<{ dbref: string; name: string }> {
  const t = trimSpace(target);
  validateObject(t);
  const { got, other } = await c.probe([
    ['R', [`[num(${t})]`, `[locate(me,${t},*)]`, `[name(num(${t}))]`, `[name(locate(me,${t},*))]`].join(fieldSep)],
  ]);
  const r = got.get('R');
  if (r === undefined) {
    if (other.length > 0) throw replyErr(other[0]);
    throw fail('badReply', 'no answer to think (does this game support it?)');
  }
  const f = r.split(fieldSep);
  if (f.length !== 4) throw fail('badReply', quote(r));
  if (f[1].startsWith('#-2') || f[0].startsWith('#-2')) throw fail('ambiguous', t);
  if (reDbref.test(f[0]) && !isErrValue(f[0]) && !isErrValue(f[2])) return { dbref: f[0], name: f[2] };
  if (reDbref.test(f[1]) && !isErrValue(f[1]) && !isErrValue(f[3])) return { dbref: f[1], name: f[3] };
  for (const v of f) if (isErrValue(v) && v.toLowerCase().includes('permission')) throw fail('permission', v);
  throw fail('noSuchObject', t);
}

/** controls(me,obj); without it, equal owners mean true and anything else unknown. */
export async function controls(c: Call, dbref: string): Promise<Tri> {
  validateObject(dbref);
  const { got } = await c.probe([
    ['C', `[controls(me,${dbref})]`],
    ['W', `[owner(${dbref})]${fieldSep}[owner(me)]`],
  ]);
  const t = parseTri(got.get('C') ?? '');
  if (t !== 'unknown') return t;
  const [a, b] = cut(got.get('W') ?? '', fieldSep);
  return reDbref.test(a) && a === b ? 'true' : 'unknown';
}

export interface AttrDetail {
  known: boolean;
  flags: string;
  flagNames: string;
  owner: string;
  writable: Tri;
}

export async function attrInfo(c: Call, dbref: string, attr: string): Promise<AttrDetail> {
  validateObject(dbref);
  validateAttrName(attr);
  const p = `${dbref}/${attr}`;
  const { got } = await c.probe([['A', `[flags(${p})]${fieldSep}[lflags(${p})]${fieldSep}[owner(${p})]`]]);
  const d: AttrDetail = { known: false, flags: '', flagNames: '', owner: '', writable: 'unknown' };
  const f = (got.get('A') ?? '').split(fieldSep);
  if (f.length !== 3) return d;
  if (!isErrValue(f[0])) {
    d.flags = trimSpace(f[0]);
    d.known = true;
  }
  if (!isErrValue(f[1])) {
    d.flagNames = trimSpace(f[1]);
    d.known = true;
  }
  if (!isErrValue(f[2]) && reDbref.test(trimSpace(f[2]))) {
    d.owner = trimSpace(f[2]);
    d.known = true;
  }
  if (fields(d.flagNames.toLowerCase()).some((n) => n === 'locked' || n === 'safe')) d.writable = 'false';
  return d;
}
