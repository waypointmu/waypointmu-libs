const isWs = (c: string): boolean => c === ' ' || c === '\t' || c === '\n' || c === '\r';

/**
 * Map a cursor offset from `before` to the equivalent offset in `after`, where the two texts differ
 * only in whitespace (a reformat). The offset is matched by the number of non-whitespace characters
 * in front of it, which a reformat never changes.
 */
export function mapOffset(before: string, after: string, offset: number): number {
  const off = Math.max(0, Math.min(offset, before.length));
  let k = 0;
  for (let i = 0; i < off; i++) if (!isWs(before[i])) k++;
  // position right after the k-th non-whitespace character of `after`
  let pos = 0;
  let seen = 0;
  while (pos < after.length && seen < k) {
    if (!isWs(after[pos])) seen++;
    pos++;
  }
  if (seen < k) return after.length;
  // spaces the cursor sat behind in the old text: keep it after them when the new text still has them
  let sp = 0;
  while (sp < off && before[off - 1 - sp] === ' ') sp++;
  if (sp > 0) {
    let q = pos;
    let m = 0;
    while (m < sp && after[q] === ' ') {
      q++;
      m++;
    }
    if (m === sp) pos = q;
  } else if (k > 0 || off === 0) {
    // at a boundary before whitespace in `before`: stay before new whitespace too
  }
  if (k === 0) {
    // cursor in the leading whitespace: leave it where it was, clamped
    return Math.min(off, after.length);
  }
  return pos;
}
