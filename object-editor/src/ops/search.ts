// SPDX-License-Identifier: GPL-3.0-or-later
// mushobj_props_search.go: find rooms to move to and look around a room, moving nothing.

import { type Call, newToken } from '../../../editor-common/ops/capture.ts';
import { fail } from '../../../editor-common/ops/errors.ts';
import { expandEscapes } from './escapes.ts';
import { byteLength, containsAny, equalFold, fields, quote, replaceAll, splitN, trimSpace } from '../../../editor-common/ops/text.ts';
import type { EditNearbyExit, EditPlace } from './types.ts';
import { reDbref, validDbref, validateObject } from '../../../editor-common/ops/validate.ts';
import { cutAlias, fieldSep, isErrValue, noneDbref, okVal, parseRecords, replyErr, subSep } from './reply.ts';
import { maxListedObjs } from './details.ts';

const maxSearchResults = 50;
const maxDescLen = 240;

function placeRecords(s: string): EditPlace[] {
  const out: EditPlace[] = [];
  for (const f of parseRecords(s, 4)) {
    const d = noneDbref(f[0]);
    if (d === '' || isErrValue(f[1])) continue;
    out.push({ dbref: d, name: cutAlias(f[1]), type: trimSpace(f[2]).toLowerCase(), owner: noneDbref(f[3]) });
  }
  return out;
}

const placeRecordsOne = (s: string): EditPlace[] => (splitN(s, subSep, 4).length === 4 ? placeRecords(s) : []);

export interface Search {
  items: EditPlace[];
  restricted: boolean;
  truncated: boolean;
}

export async function searchRooms(c: Call, query: string): Promise<Search> {
  const q = trimSpace(query);
  validateObject(q);
  if (containsAny(q, '*?')) throw fail('invalidInput', 'wildcards are not allowed in a search');
  const place = (x: string) => [`[name(${x})]`, `[type(${x})]`, `[owner(${x})]`].join(subSep);
  const rec = '##' + subSep + place('##');
  const filt = (who: string) => `[iter(lsearch(${who},type,room),if(strmatch(name(##),*${q}*),${rec}),,~|~)]`;
  const byDbref = reDbref.test(q);
  const { got } = await c.probe(
    byDbref
      ? [['D', `[num(${q})]${subSep}${place(q)}`]]
      : [
          ['E', '[strmatch(lsearch(all,type,room),#-1*)]'],
          ['A', filt('all')],
          ['M', filt('me')],
          ['N', `[locate(me,${q},*)]${subSep}${place(`locate(me,${q},*)`)}`],
        ],
  );
  const res: Search = { items: [], restricted: false, truncated: false };
  const seen = new Set<string>();
  const add = (ps: EditPlace[]) => {
    for (const p of ps) {
      if (seen.has(p.dbref)) continue;
      if (res.items.length >= maxSearchResults) {
        res.truncated = true;
        return;
      }
      seen.add(p.dbref);
      res.items.push(p);
    }
  };
  const val = (tag: string) => got.get(tag) ?? '';
  if (byDbref) {
    add(placeRecordsOne(val('D')));
    return res;
  }
  const a = got.get('A');
  if (a === undefined || isErrValue(trimSpace(a)) || trimSpace(val('E')) !== '0') res.restricted = true;
  else add(placeRecords(a));
  add(placeRecords(val('M')));
  add(placeRecordsOne(val('N')));
  if (byteLength(a ?? '') >= 7500) res.truncated = true; // near the game's reply buffer: probably cut
  return res;
}

export interface Nearby {
  room: EditPlace;
  desc: string;
  exits: EditNearbyExit[];
  contents: EditPlace[];
}

export async function nearby(c: Call, dbref: string): Promise<Nearby> {
  validDbref(dbref);
  // the room: the object itself when it is a room, else its location
  const pre = await c.probe([['R', `[num(${dbref})]${fieldSep}[type(${dbref})]${fieldSep}[loc(${dbref})]`]]);
  const rf = (pre.got.get('R') ?? '').split(fieldSep);
  if (rf.length !== 3 || isErrValue(rf[0])) throw replyErr(rf.join(' '));
  let room = dbref;
  if (!equalFold(trimSpace(rf[1]), 'room')) {
    room = noneDbref(rf[2]);
    if (room === '') throw fail('noSuchObject', 'the object has no location');
  }
  const nl = newToken() + 'NL';
  const { got } = await c.probe([
    ['I', [`[num(${room})]`, `[name(${room})]`, `[type(${room})]`, `[owner(${room})]`].join(subSep)],
    ['D', `[edit(get(${room}/DESCRIBE),%r,${nl})]`],
    ['X', `[iter(lexits(${room}),##${subSep}[name(##)]${subSep}[loc(##)]${subSep}[name(loc(##))],,~|~)]`],
    ['C', `[iter(lcon(${room}),##${subSep}[name(##)]${subSep}[type(##)]${subSep}[owner(##)],,~|~)]`],
  ]);
  const val = (tag: string) => got.get(tag) ?? '';
  const ps = placeRecordsOne(val('I'));
  if (ps.length !== 1) throw fail('badReply', quote(val('I')));
  const info: Nearby = { room: ps[0], desc: '', exits: [], contents: [] };
  let d = val('D');
  if (okVal(d)) {
    d = fields(replaceAll(expandEscapes(replaceAll(d, nl, '%r')), '\n', ' ')).join(' ');
    const r = Array.from(d);
    if (r.length > maxDescLen) d = r.slice(0, maxDescLen).join('') + '...';
    info.desc = d;
  }
  for (const f of parseRecords(val('X'), 4)) {
    const x: EditNearbyExit = { dbref: trimSpace(f[0]), name: cutAlias(f[1]), destDbref: '', destName: '' };
    if (!reDbref.test(x.dbref)) continue;
    const dest = noneDbref(f[2]);
    if (dest !== '' && !isErrValue(f[3])) {
      x.destDbref = dest;
      x.destName = f[3];
    }
    info.exits.push(x);
    if (info.exits.length >= maxListedObjs) break;
  }
  info.contents = placeRecords(val('C')).slice(0, maxListedObjs);
  return info;
}
