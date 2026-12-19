// SPDX-License-Identifier: GPL-3.0-or-later
// mushobj_props.go: everything the details panel shows, in one capture. A field the game cannot
// answer is left empty, never guessed.

import type { Call } from '../../../editor-common/ops/capture.ts';
import { fail } from '../../../editor-common/ops/errors.ts';
import { fields, quote, trimSpace } from '../../../editor-common/ops/text.ts';
import type { EditDetails, EditLock, EditObjRef } from './types.ts';
import { reDbref, validateObject } from '../../../editor-common/ops/validate.ts';
import { cutAlias, fieldSep, isErrValue, noneDbref, okVal, parseRecords, recSep, replyErr, subSep } from './reply.ts';

export const maxListedObjs = 200;

const lockFlagLetters: Record<string, string> = { v: 'visual', i: 'no_inherit', c: 'no_clone', w: 'wizard', l: 'locked' };

/** lockflags(): letters ("vi") or names separated by spaces. */
export function parseLockFlags(s: string): string[] {
  s = trimSpace(s);
  if (s === '' || isErrValue(s)) return [];
  if (!s.includes(' ')) {
    const names = [...s].map((c) => (Object.prototype.hasOwnProperty.call(lockFlagLetters, c) ? lockFlagLetters[c] : ''));
    if (names.every((n) => n !== '')) return names;
  }
  return fields(s).map((f) => f.toLowerCase());
}

/** The reference's zero Details: what a result carries when nothing could be read. */
export const zeroDetails = (dbref = '', attrCount = 0): EditDetails => ({
  dbref, name: '', type: '', owner: '', parent: '', zone: '', location: '', home: '', destination: '',
  pennies: null, created: '', modified: '', flags: [], flagLetters: '', powers: [], locks: [],
  contents: [], exits: [], attrCount, names: {}, warnings: '', parentChain: [], extra: {},
});

function objRefs(s: string): EditObjRef[] {
  const out: EditObjRef[] = [];
  for (const f of parseRecords(s, 2)) {
    const d = trimSpace(f[0]);
    if (!reDbref.test(d)) continue;
    out.push({ dbref: d, name: cutAlias(f[1]) });
    if (out.length >= maxListedObjs) break;
  }
  return out;
}

export async function fetchDetails(c: Call, d: string): Promise<EditDetails> {
  validateObject(d);
  const join = (...x: string[]) => x.join(fieldSep);
  const { got, other } = await c.probe([
    ['H', join(`[num(${d})]`, `[name(${d})]`, `[type(${d})]`, `[owner(${d})]`, `[parent(${d})]`, `[zone(${d})]`,
      `[loc(${d})]`, `[home(${d})]`, `[money(${d})]`, `[words(lattr(${d}))]`)],
    ['N', join(`[name(owner(${d}))]`, `[name(parent(${d}))]`, `[name(zone(${d}))]`, `[name(loc(${d}))]`, `[name(home(${d}))]`)],
    ['T', join(`[ctime(${d})]`, `[created(${d})]`, `[mtime(${d})]`)],
    ['F', join(`[lflags(${d})]`, `[flags(${d})]`)],
    ['P', join(`[lpowers(${d})]`, `[powers(${d})]`)],
    ['K', `[iter(llocks(${d}),##${subSep}[lock(${d}/##)]${subSep}[lockflags(${d}/##)],,~|~)]`],
    ['W', `[warnings(${d})]`],
    ['Y', `[parent(parent(${d}))]${subSep}[name(parent(parent(${d})))]${recSep}[parent(parent(parent(${d})))]${subSep}[name(parent(parent(parent(${d}))))]`],
    ['E', join(`[get(${d}/ALIAS)]`, `[channels(${d})]`, `[quota(${d})]`)],
    ['C', `[iter(lcon(${d}),##${subSep}[name(##)],,~|~)]`],
    ['X', `[iter(lexits(${d}),##${subSep}[name(##)],,~|~)]`],
  ]);
  const val = (tag: string) => got.get(tag) ?? '';
  const h = got.get('H');
  if (h === undefined) {
    if (other.length > 0) throw replyErr(other[0]);
    throw fail('badReply', 'no answer to think (does this game support it?)');
  }
  const f = h.split(fieldSep);
  if (f.length !== 10) throw fail('badReply', quote(h));
  if (isErrValue(f[0])) throw replyErr(f[0]);
  if (isErrValue(f[1])) throw replyErr(f[1]);
  const t = isErrValue(f[2]) ? '' : trimSpace(f[2]).toLowerCase();
  const dt = zeroDetails(f[0], -1);
  dt.name = f[1];
  dt.type = t;
  dt.owner = noneDbref(f[3]);
  dt.parent = noneDbref(f[4]);
  dt.zone = noneDbref(f[5]);
  const loc = noneDbref(f[6]);
  const home = noneDbref(f[7]);
  if (t === 'exit') {
    // Penn: loc(exit) is its destination, home(exit) its source room.
    dt.destination = loc;
    dt.location = home;
  } else {
    dt.location = loc;
    dt.home = home;
  }
  const nf = val('N').split(fieldSep);
  if (nf.length === 5) {
    [dt.owner, dt.parent, dt.zone, loc, home].forEach((ref, i) => {
      const n = trimSpace(nf[i]);
      if (ref !== '' && okVal(n)) dt.names[ref] = cutAlias(n);
    });
  }
  const int = (s: string) => (/^[+-]?\d+$/.test(trimSpace(s)) ? Number(trimSpace(s)) : null);
  if (t === 'thing' || t === 'player') dt.pennies = int(f[8]);
  const count = int(f[9]);
  if (count !== null && count >= 0) dt.attrCount = count;
  const tf = val('T').split(fieldSep);
  if (tf.length === 3) {
    dt.created = [tf[0], tf[1]].map(trimSpace).find(okVal) ?? '';
    if (okVal(trimSpace(tf[2]))) dt.modified = trimSpace(tf[2]);
  }
  const ff = val('F').split(fieldSep);
  if (ff.length === 2) {
    if (okVal(ff[0])) dt.flags = fields(ff[0]);
    if (okVal(ff[1])) {
      dt.flagLetters = trimSpace(ff[1]);
      if (dt.flags.length === 0) dt.flags = [...dt.flagLetters]; // the letters as names
    }
  }
  const pf = val('P').split(fieldSep);
  if (pf.length === 2) {
    if (okVal(pf[0])) dt.powers = fields(pf[0]);
    else if (okVal(pf[1])) dt.powers = fields(pf[1]);
  }
  for (const r of parseRecords(val('K'), 2, 3)) {
    const type = trimSpace(r[0]);
    if (type === '') continue;
    const lock: EditLock = { type, expr: trimSpace(r[1]), flags: r.length > 2 ? parseLockFlags(r[2]) : [] };
    dt.locks.push(lock);
  }
  const w = trimSpace(val('W'));
  if (okVal(w)) dt.warnings = w;
  if (dt.parent !== '') {
    dt.parentChain.push({ dbref: dt.parent, name: dt.names[dt.parent] ?? '' });
    for (const r of parseRecords(val('Y'), 2)) {
      const p = noneDbref(r[0]);
      if (p !== '' && dt.parentChain.length < 4 && okVal(r[1])) dt.parentChain.push({ dbref: p, name: trimSpace(r[1]) });
    }
  }
  if (t === 'player') {
    const ef = val('E').split(fieldSep);
    if (ef.length === 3) {
      ['alias', 'channels', 'quota'].forEach((k, i) => {
        const v = trimSpace(ef[i]);
        if (okVal(v)) dt.extra[k] = v;
      });
    }
  }
  dt.contents = objRefs(val('C'));
  dt.exits = objRefs(val('X'));
  return dt;
}
