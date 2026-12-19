// SPDX-License-Identifier: GPL-3.0-or-later
// pkg/engine/mushobj_escapes.go: %r / %t <-> newline / tab, "%%" being a literal percent.

import { fail } from '../../../editor-common/ops/errors.ts';

export function expandEscapes(s: string): string {
  if (!s.includes('%')) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '%' || i + 1 >= s.length) {
      out += s[i];
      continue;
    }
    const n = s[i + 1];
    out += n === 'r' ? '\n' : n === 't' ? '\t' : '%' + n;
    i++;
  }
  return out;
}

export function compressEscapes(s: string): string {
  if (!/[\r\n\t]/.test(s)) return s;
  let out = '';
  let pct = 0; // length of the run of '%' just written
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\r' || c === '\n' || c === '\t') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      if (pct % 2 === 1) throw fail('ambiguousEscape');
      out += c === '\t' ? '%t' : '%r';
      pct = 0;
    } else {
      pct = c === '%' ? pct + 1 : 0;
      out += c;
    }
  }
  return out;
}
