/**
 * A tiny pretty-printer (Wadler style) specialised for the formatter.
 *  - `soft`: a line break when the enclosing group is broken, nothing when it is flat.
 *  - `hard`: always a line break; forces every enclosing group to break (collapsed form: nothing).
 *  - `nest`: indent the breaks inside by the indent width.
 *  - `group`: flat when it fits the remaining width (and is not `brk` / does not contain `hard`).
 */
export type Doc = string | Doc[] | { t: 'nest'; d: Doc } | { t: 'soft' } | { t: 'hard' } | { t: 'group'; d: Doc; brk: boolean; hard: boolean };

export const SOFT: Doc = { t: 'soft' };
export const HARD: Doc = { t: 'hard' };
export const nest = (d: Doc): Doc => ({ t: 'nest', d });

/** The flat (single line) text of a doc: the collapsed form. */
export function flat(doc: Doc): string {
  const out: string[] = [];
  const stack: Doc[] = [doc];
  while (stack.length) {
    const d = stack.pop() as Doc;
    if (typeof d === 'string') out.push(d);
    else if (Array.isArray(d)) for (let i = d.length - 1; i >= 0; i--) stack.push(d[i]);
    else if (d.t === 'nest' || d.t === 'group') stack.push(d.d);
  }
  return out.join('');
}

const CLOSERS = ')]},;';
type Mode = 0 | 1; // 0 = flat, 1 = break
interface Cmd {
  ind: number;
  mode: Mode;
  d: Doc;
}

export function print(doc: Doc, width: number, indent: number): string {
  const out: string[] = [];
  let col = 0;
  const stack: Cmd[] = [{ ind: 0, mode: 1, d: doc }];

  const fits = (rest: number, first: Cmd): boolean => {
    let remaining = rest;
    const local: Cmd[] = [first];
    let ri = stack.length - 1;
    let inRest = false;
    while (remaining >= 0) {
      let c = local.pop();
      if (!c) {
        if (ri < 0) return true;
        c = stack[ri--];
        inRest = true;
      }
      const d = c.d;
      if (typeof d === 'string') {
        if (!inRest) remaining -= d.length;
        else {
          // after the group only the closers that must stay glued to it count: text that cannot be
          // broken anyway must not make an earlier call break for nothing
          for (let k = 0; k < d.length; k++) {
            if (!CLOSERS.includes(d[k])) return remaining >= 0;
            remaining--;
          }
        }
      } else if (Array.isArray(d)) for (let i = d.length - 1; i >= 0; i--) local.push({ ind: c.ind, mode: c.mode, d: d[i] });
      else if (d.t === 'nest') local.push({ ind: c.ind + indent, mode: c.mode, d: d.d });
      else if (d.t === 'group') local.push({ ind: c.ind, mode: d.brk || d.hard ? 1 : c.mode, d: d.d });
      else if (d.t === 'soft') {
        if (c.mode === 1) return true;
      } else if (d.t === 'hard') {
        return c.mode === 1;
      }
    }
    return false;
  };

  while (stack.length) {
    const c = stack.pop() as Cmd;
    const d = c.d;
    if (typeof d === 'string') {
      out.push(d);
      col += d.length;
    } else if (Array.isArray(d)) {
      for (let i = d.length - 1; i >= 0; i--) stack.push({ ind: c.ind, mode: c.mode, d: d[i] });
    } else if (d.t === 'nest') {
      stack.push({ ind: c.ind + indent, mode: c.mode, d: d.d });
    } else if (d.t === 'soft') {
      if (c.mode === 1) {
        out.push('\n' + ' '.repeat(c.ind));
        col = c.ind;
      }
    } else if (d.t === 'hard') {
      out.push('\n' + ' '.repeat(c.ind));
      col = c.ind;
    } else {
      // group
      let mode: Mode = 1;
      if (!d.brk && !d.hard && fits(width - col, { ind: c.ind, mode: 0, d: d.d })) mode = 0;
      stack.push({ ind: c.ind, mode, d: d.d });
    }
  }
  return out.join('');
}
