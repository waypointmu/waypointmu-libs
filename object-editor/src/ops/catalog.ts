// SPDX-License-Identifier: GPL-3.0-or-later
// mushobj_props.go: the flags and powers a game offers, from list(<kind>) and `@list <kind>`.

import { Call, markerLine, matchesFailure, newToken } from '../../../editor-common/ops/capture.ts';
import { cut, equalFold, fields, trimSpace } from '../../../editor-common/ops/text.ts';
import type { EditCatalogItem } from './types.ts';
import { reFlagName } from '../../../editor-common/ops/validate.ts';
import { okVal } from './reply.ts';

export interface Catalog {
  known: boolean;
  items: EditCatalogItem[];
}

// Go's \s is ASCII only.
const S = '[\\t\\n\\f\\r ]';
const catHead = `^[A-Za-z_]+${S}*:`;
const catLine = `^[A-Z][A-Z0-9_-]+(${S}|$|\\()`;
const reCatHead = new RegExp(catHead);
const reCatLine = new RegExp(catLine);
const reCatParen = new RegExp(`^([A-Za-z][A-Za-z0-9_-]*)\\((.)\\)${S}*(.*)$`, 'u');
const reCatTable = new RegExp(`^([A-Za-z][A-Za-z0-9_-]*)${S}+([^\\t\\n\\f\\r ])(?:${S}+(.*))?$`, 'u');
const reCatDash = new RegExp(`^([A-Za-z][A-Za-z0-9_-]*)${S}+-${S}+(.*)$`);

export async function readCatalog(c: Call, kind: 'flags' | 'powers', marker = 'think %s'): Promise<Catalog> {
  const base = newToken();
  const lines = await c.capture([markerLine(marker, `${base}-N:[list(${kind})]`), `@list ${kind}`], {
    accept: `^${base}-|${catLine}|${catHead}`,
  });
  let names = '';
  const rest: string[] = [];
  for (const l of lines) {
    // a "Word: ..." line that is a refusal does not belong to the list
    if (!l.startsWith(base + '-') && !reCatLine.test(l) && reCatHead.test(l) && matchesFailure(l)) continue;
    const p = l.replace(/ +$/, '');
    if (p.startsWith(base + '-N:')) names = p.slice(base.length + 3);
    else rest.push(p);
  }
  return parseCatalog(names, rest);
}

export function parseCatalog(names: string, lines: string[]): Catalog {
  const idx = new Map<string, EditCatalogItem>();
  const add = (n: string, letter: string, desc: string) => {
    n = n.replace(/^[ ,.:]+|[ ,.:]+$/g, '').toUpperCase();
    if (!reFlagName.test(n)) return;
    let it = idx.get(n);
    if (!it) {
      it = { name: n, letter: '', desc: '' };
      idx.set(n, it);
    }
    if (letter !== '' && it.letter === '') it.letter = letter;
    if (desc !== '' && it.desc === '') it.desc = trimSpace(desc);
  };
  if (okVal(names)) for (const n of fields(names)) add(n, '', '');
  for (let l of lines) {
    l = trimSpace(l);
    if (l === '') continue;
    const low = l.toLowerCase();
    if ((reCatHead.test(l) && !reCatLine.test(l)) || low.startsWith('flags:') || low.startsWith('powers:')) {
      for (const n of cut(l, ':')[1].split(/[ ,]+/)) if (n !== '') add(n, '', '');
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = reCatParen.exec(l))) add(m[1], m[2], m[3]);
    else if ((m = reCatDash.exec(l))) add(m[1], '', m[2]);
    else if ((m = reCatTable.exec(l))) {
      if (equalFold(m[1], 'name') || equalFold(m[1], 'flag') || equalFold(m[1], 'power')) continue; // header
      add(m[1], m[2], m[3] ?? '');
    } else {
      const f = fields(l);
      if (f.length === 1) add(f[0], '', '');
    }
  }
  const items = [...idx.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { known: items.length > 0, items };
}
