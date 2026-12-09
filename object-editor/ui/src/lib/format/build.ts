/**
 * Parse tree -> Doc. All layout decisions live here (see FORMAT.md).
 *
 * Invariants the round-trip depends on:
 *  1. The flat rendering of the doc is the CANONICAL COMPACT FORM. Normalisation (dropping whitespace
 *     the game ignores) is part of building the doc, never of layout, so it is identical in flat and
 *     broken mode.
 *  2. Layout only inserts "\n" + indent. A line break is only ever placed directly before a
 *     non-whitespace character (leading-comma style: before `,` and `)`), or after whitespace the
 *     normaliser has removed, because the transport strips the leading whitespace of a continuation line.
 */
import { isKnownFunction } from '../mushcode/functions';
import { HARD, SOFT, nest } from './doc';
import type { Doc } from './doc';
import type { ResolvedOptions } from './options';
import type { Node } from './parse';

/** A built piece: its doc plus the facts layout decisions need. */
interface R {
  d: Doc;
  /** width of the flat rendering */
  w: number;
  /** call nesting depth (brackets and parens are transparent) */
  depth: number;
  /** contains no call / bracket / group: plain text only */
  simple: boolean;
  /** contains a forced break (propagates to every enclosing group) */
  forced: boolean;
}

const str = (s: string): R => ({ d: s, w: s.length, depth: 0, simple: true, forced: false });
const EMPTY: R = str('');

function cat(parts: R[], extra?: Doc[]): R {
  let w = 0;
  let depth = 0;
  let simple = true;
  let forced = false;
  for (const p of parts) {
    w += p.w;
    if (p.depth > depth) depth = p.depth;
    if (!p.simple) simple = false;
    if (p.forced) forced = true;
  }
  return { d: extra ?? parts.map((p) => p.d), w, depth, simple, forced };
}

/** Functions whose arguments the game does not whitespace-compress: never trim inside them. */
const NO_TRIM = /^(?:lit|@@|regedit(?:all)?i?|reswitch(?:all)?i?|wait)$/;

/** Commands whose `=`-arguments are commands/expressions the game strips and re-parses. */
type ArmKind = 'switch' | 'one' | 'list';
const ACTION_COMMANDS: { names: string[]; min: number; kind: ArmKind }[] = [
  { names: ['switch'], min: 2, kind: 'switch' },
  { names: ['select'], min: 3, kind: 'switch' },
  { names: ['case'], min: 3, kind: 'switch' },
  { names: ['dolist'], min: 3, kind: 'one' },
  { names: ['wait'], min: 2, kind: 'one' },
  { names: ['force'], min: 2, kind: 'one' },
  { names: ['break'], min: 3, kind: 'one' },
  { names: ['assert'], min: 3, kind: 'one' },
  { names: ['if', 'ifelse'], min: 2, kind: 'list' },
];

export function actionKind(head: string): ArmKind | null {
  const m = /^@([A-Za-z]+)(?:\/.*)?$/.exec(head);
  if (!m) return null;
  const name = m[1].toLowerCase();
  for (const c of ACTION_COMMANDS)
    for (const full of c.names) if (name.length >= c.min && full.startsWith(name)) return c.kind;
  return null;
}

const trimWs = (nodes: Node[]): Node[] => {
  let a = 0;
  let b = nodes.length;
  while (a < b && nodes[a].k === 'ws') a++;
  while (b > a && nodes[b - 1].k === 'ws') b--;
  return a === 0 && b === nodes.length ? nodes : nodes.slice(a, b);
};
const trimStart = (nodes: Node[]): Node[] => {
  let a = 0;
  while (a < nodes.length && nodes[a].k === 'ws') a++;
  return a === 0 ? nodes : nodes.slice(a);
};
/** Would a line break in front of these nodes lose their first character to the transport? */
const unsafeStart = (nodes: Node[]): boolean => nodes.length > 0 && (nodes[0].k === 'ws' || nodes[0].k === 'tab');
const isBlank = (nodes: Node[]): boolean => nodes.every((n) => n.k === 'ws');

export class Builder {
  constructor(private o: ResolvedOptions) {}

  // ---------------------------------------------------------------- generic text / calls

  seq(nodes: Node[]): R {
    if (nodes.length === 0) return EMPTY;
    const parts: R[] = [];
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].k === 'brk' && nodes[i + 1]?.k === 'brk') {
        // `[a][b][c]`: when the run does not fit, each bracket goes on its own line
        let j = i;
        while (nodes[j + 1]?.k === 'brk') j++;
        const items = nodes.slice(i, j + 1).map((n) => this.node(n));
        const d: Doc[] = [];
        items.forEach((it, k) => d.push(...(k ? [SOFT] : []), it.d));
        const forced = items.some((it) => it.forced);
        const run = cat(items, [{ t: 'group', brk: false, hard: forced, d }]);
        parts.push(run);
        i = j;
      } else parts.push(this.node(nodes[i]));
    }
    return cat(parts);
  }

  private node(n: Node): R {
    switch (n.k) {
      case 'ws':
      case 'tab':
      case 'w':
      case 'pat':
        return str(n.s);
      case 'eq':
        return str('=');
      case 'comma':
        return str(',');
      case 'semi':
        return str(';');
      case 'par': {
        const b = this.seq(n.body);
        return { ...cat([str('('), b, str(')')]), simple: false };
      }
      case 'brk': {
        const b = this.seq(n.body);
        return { ...cat([str('['), b, str(']')]), simple: false };
      }
      case 'grp':
        return { ...str(n.raw), simple: false };
      case 'call':
        return this.call(n.name, n.args);
    }
  }

  private call(name: string, rawArgs: Node[][]): R {
    const o = this.o;
    const lname = name.toLowerCase();
    const trim = o.normalize && isKnownFunction(name) && !NO_TRIM.test(lname);
    const args = rawArgs.map((a) => this.seq(trim ? trimWs(a) : a));
    const startsWs = rawArgs.some((a) => unsafeStart(trim ? trimWs(a) : a));
    const nargs = args.length;
    let w = name.length + 2 + (nargs - 1);
    let depth = 0;
    let simple = true;
    let forced = false;
    for (const a of args) {
      w += a.w;
      if (a.depth > depth) depth = a.depth;
      if (!a.simple) simple = false;
      if (a.forced) forced = true;
    }
    depth += 1;
    const nonEmpty = args.filter((a) => a.w > 0).length;

    let force = false;
    if (nargs >= 2 && nonEmpty >= 1) {
      if (o.alwaysBreak.has(lname)) force = !(o.trivialInline > 0 && simple && w <= o.trivialInline);
      else if (w > o.breakMinWidth && (depth >= o.breakDepth || nargs > o.maxInlineArgs)) force = true;
    }
    const open = name + '(';
    if (nargs === 1 && !force) {
      // one argument: nothing to put on separate lines, but a long argument may still break inside
      const d: Doc = [open, args[0].d, ')'];
      return { d, w, depth, simple: false, forced };
    }
    const trailing = o.commaStyle === 'trailing' && !startsWs;
    let inner: Doc[];
    if (!trailing) {
      inner = [args[0].d];
      for (let i = 1; i < nargs; i++) inner.push(SOFT, ',', args[i].d);
    } else {
      inner = [SOFT, args[0].d];
      for (let i = 1; i < nargs; i++) inner.push(',', SOFT, args[i].d);
    }
    const d: Doc = {
      t: 'group',
      brk: force,
      hard: force || forced,
      d: [open, nest(inner), SOFT, ')'],
    };
    return { d, w, depth, simple: false, forced: force || forced };
  }

  // ---------------------------------------------------------------- command level

  /** Whether the line is a command list (so `;` separates commands). */
  commandish(nodes: Node[]): boolean {
    if (this.o.semicolons === 'always') return true;
    if (this.o.semicolons === 'never') return false;
    const first = trimStart(nodes)[0];
    if (!first) return false;
    if (first.k === 'pat') return true;
    if (first.k === 'w') {
      if (/^@@/.test(first.s)) return false;
      if (/^@[A-Za-z]/.test(first.s)) return true;
      if (/^(?:think|th)$/i.test(first.s)) return true;
    }
    return false;
  }

  /** The whole logical line. */
  line(nodes: Node[]): R {
    const lead = nodes.length > 0 && nodes[0].k === 'ws' ? nodes[0] : null;
    const rest = lead ? nodes.slice(1) : nodes;
    if (!this.commandish(nodes)) return this.seq(nodes);
    const head = lead ? str(lead.s) : EMPTY;
    if (rest.length > 0 && rest[0].k === 'pat') {
      const pat = str((rest[0] as { s: string }).s);
      let after = rest.slice(1);
      if (this.o.normalize) after = trimStart(after);
      const canBreak = !unsafeStart(after);
      if (after.length === 0) return cat([head, pat]);
      const list = this.cmdList(after);
      if (!canBreak) return cat([head, pat, list]);
      const g: Doc = { t: 'group', brk: false, hard: list.forced, d: [SOFT, list.d] };
      const r = cat([head, pat, list], [head.d, pat.d, g]);
      return r;
    }
    return cat([head, this.cmdList(rest)]);
  }

  /** Commands separated by `;`, one per line. */
  private cmdList(nodes: Node[]): R {
    const segs: Node[][] = [[]];
    for (const n of nodes) {
      if (n.k === 'semi') segs.push([]);
      else segs[segs.length - 1].push(n);
    }
    if (segs.length === 1) return this.command(segs[0]);
    const o = this.o;
    const norm = o.normalize;
    // a break is only safe where the next command does not start with a space the transport would eat
    let leading = o.semicolonStyle === 'leading';
    if (segs.slice(1).some((s) => unsafeStart(norm ? trimStart(s) : s))) leading = true;
    const items: R[] = [];
    const parts: Doc[] = [];
    let w = 0;
    let depth = 0;
    let simple = false;
    let i = 0;
    for (const raw of segs) {
      const first = i === 0;
      const last = i === segs.length - 1;
      const seg = norm ? (first ? raw : trimStart(raw)) : raw;
      const blank = norm && isBlank(seg);
      const r = blank ? EMPTY : this.command(seg);
      items.push(r);
      w += r.w + (last ? 0 : 1);
      if (r.depth > depth) depth = r.depth;
      if (!leading) {
        parts.push(r.d);
        if (!last) {
          parts.push(';');
          // nothing follows a trailing `;`
          if (!(i === segs.length - 2 && (norm ? isBlank(segs[i + 1]) : false))) parts.push(HARD);
        }
      } else {
        if (!first) parts.push(HARD, ';');
        parts.push(r.d);
      }
      i++;
    }
    simple = false;
    const real = items.filter((r) => r.w > 0).length;
    return { d: parts, w, depth, simple, forced: real > 1 || items.some((r) => r.forced) };
  }

  /** One command (no top-level `;`). */
  private command(seg: Node[]): R {
    const o = this.o;
    const nodes = o.normalize ? trimStart(seg) : seg;
    const first = nodes[0];
    if (!first) return this.seq(nodes);
    // a braced command group: { a; b }
    if (first.k === 'grp' && isBlank(nodes.slice(1))) return cat([this.actionGroup(first), this.seq(nodes.slice(1))]);
    if (first.k !== 'w') return this.seq(nodes);
    const kind = actionKind(first.s);
    const eq = nodes.findIndex((n) => n.k === 'eq');
    if (!kind || eq < 0) return this.seq(nodes);
    return this.actionCommand(first.s, nodes.slice(1, eq), nodes.slice(eq + 1), kind);
  }

  private actionCommand(head: string, lhsNodes: Node[], rhsNodes: Node[], kind: ArmKind): R {
    const o = this.o;
    const norm = o.normalize;
    // spaces after the command word are kept as typed; those before `=` are dropped
    let lhs = lhsNodes;
    if (norm) {
      let b = lhs.length;
      while (b > 0 && lhs[b - 1].k === 'ws') b--;
      lhs = lhs.slice(0, b);
    }
    const prefix = cat([str(head), this.seq(lhs), str('=')]);
    let armNodes: Node[][];
    if (kind === 'one') armNodes = [rhsNodes];
    else {
      armNodes = [[]];
      for (const n of rhsNodes) {
        if (n.k === 'comma') armNodes.push([]);
        else armNodes[armNodes.length - 1].push(n);
      }
    }
    const n = armNodes.length;
    const isAction = (i: number): boolean =>
      kind === 'switch' ? i % 2 === 1 || (i === n - 1 && n >= 2) : true;
    const arms: R[] = armNodes.map((a, i) => {
      const t = norm ? trimWs(a) : a;
      if (isAction(i) && t.length === 1 && t[0].k === 'grp') return this.actionGroup(t[0]);
      return this.seq(t);
    });
    // items are separated by leading commas; for @switch an item is a pattern,action pair
    const items: R[] = [];
    if (kind === 'switch') {
      for (let i = 0; i < n; i += 2) {
        if (i + 1 < n) items.push(cat([arms[i], str(','), arms[i + 1]]));
        else items.push(arms[i]);
      }
    } else items.push(...arms);
    const inner: Doc[] = [items[0].d];
    for (let i = 1; i < items.length; i++) inner.push(SOFT, ',', items[i].d);
    const all = cat([prefix, ...items.flatMap((it, i) => (i === 0 ? [it] : [str(','), it]))]);
    const forced = items.some((it) => it.forced);
    const body: Doc = items.length === 1 ? items[0].d : { t: 'group', brk: false, hard: forced, d: inner };
    return { d: [prefix.d, body], w: all.w, depth: all.depth, simple: false, forced };
  }

  /** `{ commands }` : the braces of an action list are formatted like a block. */
  private actionGroup(g: Node): R {
    if (g.k !== 'grp') return this.seq([g]);
    const o = this.o;
    let body = g.body;
    if (o.normalize) body = trimStart(body);
    if (isBlank(body)) return str('{}');
    const canBreak = !unsafeStart(body);
    const list = this.cmdList(body);
    const w = list.w + 2;
    if (!canBreak) return { d: ['{', list.d, '}'], w, depth: list.depth, simple: false, forced: list.forced };
    const d: Doc = { t: 'group', brk: false, hard: list.forced, d: ['{', nest([SOFT, list.d]), SOFT, '}'] };
    return { d, w, depth: list.depth, simple: false, forced: list.forced };
  }
}
