// SPDX-License-Identifier: GPL-3.0-or-later
// umpp.pl evaluates `#if` / `#elif` with Perl's eval(). This is a evaluator for the part of Perl
// those expressions use in practice: numbers, strings, the comparison, logical and arithmetic
// operators with Perl's precedence and value semantics (`||` yields its operand, comparisons
// yield 1 or ""). Anything else (a bareword under `use strict`, a variable, a function call, a
// syntax error) behaves as Perl's eval does for it: no value and an error message, which umpp.pl
// reports as a warning and treats as false.
import { numStr, perlNum } from './perl.ts';

export type PerlValue = string | number;
export interface EvalResult {
  /** undefined when eval would have returned undef (an error, or an empty expression) */
  value: PerlValue | undefined;
  error: string;
}

type Tok = { k: 'num' | 'str' | 'op' | 'word' | 'bad'; v: string };

const OPS = [
  '<=>', '**=', '||=', '&&=', '//=', '<<=', '>>=', '...',
  '**', '==', '!=', '<=', '>=', '&&', '||', '//', '<<', '>>', '=~', '!~', '..', '=>',
  '+', '-', '*', '/', '%', '<', '>', '!', '~', '&', '|', '^', '?', ':', '(', ')', ',', '.', '=',
];

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/[ \t\n\r\f\v]/.test(c)) {
      i++;
      continue;
    }
    const rest = src.slice(i);
    let m = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)/.exec(rest);
    if (m) {
      out.push({ k: 'num', v: m[1] });
      i += m[1].length;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) {
          const n = src[j + 1];
          if (c === "'") {
            s += n === "'" || n === '\\' ? n : `\\${n}`;
          } else {
            s += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n === '0' ? '\0' : n;
          }
          j += 2;
        } else {
          if (c === '"' && (src[j] === '$' || src[j] === '@')) out.push({ k: 'bad', v: src[j] });
          s += src[j++];
        }
      }
      if (j >= src.length) out.push({ k: 'bad', v: 'string' });
      out.push({ k: 'str', v: s });
      i = j + 1;
      continue;
    }
    m = /^([A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)/.exec(rest);
    if (m) {
      out.push({ k: 'word', v: m[1] });
      i += m[1].length;
      continue;
    }
    const op = OPS.find((o) => rest.startsWith(o));
    if (op) {
      out.push({ k: 'op', v: op });
      i += op.length;
      continue;
    }
    out.push({ k: 'bad', v: c });
    i++;
  }
  return out;
}

class PerlError extends Error {}

const truth = (v: PerlValue): boolean => (typeof v === 'number' ? v !== 0 : v !== '' && v !== '0');
const bool = (b: boolean): PerlValue => (b ? 1 : '');
const str = (v: PerlValue): string => (typeof v === 'number' ? numStr(v) : v);

function numLit(s: string): number {
  const t = s.replace(/_/g, '');
  if (/^0[xX]/.test(t)) return parseInt(t.slice(2), 16);
  if (/^0[bB]/.test(t)) return parseInt(t.slice(2), 2);
  if (/^0\d+$/.test(t)) return parseInt(t, 8);
  return Number(t);
}

class Parser {
  i = 0;
  t: Tok[];
  constructor(t: Tok[]) {
    this.t = t;
  }
  peek(): Tok | undefined {
    return this.t[this.i];
  }
  isOp(...ops: string[]): boolean {
    const t = this.peek();
    return !!t && (t.k === 'op' || t.k === 'word') && ops.includes(t.v);
  }
  next(): Tok {
    const t = this.t[this.i++];
    if (!t) throw new PerlError('syntax error, unexpected end of expression');
    return t;
  }
  // lowest first: or xor / and / not / ?: / .. / || // / && / | ^ / & / equality / relational / shift / + - . / * / % x / ! ~ unary / **
  low(): PerlValue {
    let l = this.and();
    while (this.isOp('or', 'xor')) {
      const op = this.next().v;
      const r = this.and();
      l = op === 'or' ? (truth(l) ? l : r) : bool(truth(l) !== truth(r));
    }
    return l;
  }
  and(): PerlValue {
    let l = this.not();
    while (this.isOp('and')) {
      this.next();
      const r = this.not();
      l = truth(l) ? r : l;
    }
    return l;
  }
  not(): PerlValue {
    if (this.isOp('not')) {
      this.next();
      return bool(!truth(this.not()));
    }
    return this.comma();
  }
  comma(): PerlValue {
    let l = this.tern();
    while (this.isOp(',', '=>')) {
      this.next();
      if (!this.peek()) break;
      l = this.tern();
    }
    return l;
  }
  tern(): PerlValue {
    const c = this.oror();
    if (this.isOp('?')) {
      this.next();
      const a = this.tern();
      if (!this.isOp(':')) throw new PerlError('syntax error near ":"');
      this.next();
      const b = this.tern();
      return truth(c) ? a : b;
    }
    return c;
  }
  oror(): PerlValue {
    let l = this.andand();
    while (this.isOp('||', '//')) {
      const op = this.next().v;
      const r = this.andand();
      l = op === '||' ? (truth(l) ? l : r) : l;
    }
    return l;
  }
  andand(): PerlValue {
    let l = this.bitor();
    while (this.isOp('&&')) {
      this.next();
      const r = this.bitor();
      l = truth(l) ? r : l;
    }
    return l;
  }
  bitor(): PerlValue {
    let l = this.bitand();
    while (this.isOp('|', '^')) {
      const op = this.next().v;
      const r = this.bitand();
      l = op === '|' ? Number(BigInt.asUintN(64, BigInt(Math.trunc(perlNum(l)))) | BigInt.asUintN(64, BigInt(Math.trunc(perlNum(r))))) : Number(BigInt.asUintN(64, BigInt(Math.trunc(perlNum(l)))) ^ BigInt.asUintN(64, BigInt(Math.trunc(perlNum(r)))));
    }
    return l;
  }
  bitand(): PerlValue {
    let l = this.equality();
    while (this.isOp('&')) {
      this.next();
      const r = this.equality();
      l = Number(BigInt.asUintN(64, BigInt(Math.trunc(perlNum(l)))) & BigInt.asUintN(64, BigInt(Math.trunc(perlNum(r)))));
    }
    return l;
  }
  equality(): PerlValue {
    let l = this.relational();
    while (this.isOp('==', '!=', '<=>', 'eq', 'ne', 'cmp')) {
      const op = this.next().v;
      const r = this.relational();
      switch (op) {
        case '==': l = bool(perlNum(l) === perlNum(r)); break;
        case '!=': l = bool(perlNum(l) !== perlNum(r)); break;
        case '<=>': { const a = perlNum(l), b = perlNum(r); l = Number.isNaN(a) || Number.isNaN(b) ? '' : a < b ? -1 : a > b ? 1 : 0; break; }
        case 'eq': l = bool(str(l) === str(r)); break;
        case 'ne': l = bool(str(l) !== str(r)); break;
        default: { const a = str(l), b = str(r); l = a < b ? -1 : a > b ? 1 : 0; }
      }
    }
    return l;
  }
  relational(): PerlValue {
    let l = this.shift();
    while (this.isOp('<', '>', '<=', '>=', 'lt', 'gt', 'le', 'ge')) {
      const op = this.next().v;
      const r = this.shift();
      const a = perlNum(l), b = perlNum(r), sa = str(l), sb = str(r);
      switch (op) {
        case '<': l = bool(a < b); break;
        case '>': l = bool(a > b); break;
        case '<=': l = bool(a <= b); break;
        case '>=': l = bool(a >= b); break;
        case 'lt': l = bool(sa < sb); break;
        case 'gt': l = bool(sa > sb); break;
        case 'le': l = bool(sa <= sb); break;
        default: l = bool(sa >= sb);
      }
    }
    return l;
  }
  shift(): PerlValue {
    let l = this.additive();
    while (this.isOp('<<', '>>')) {
      const op = this.next().v;
      const r = this.additive();
      const a = BigInt.asUintN(64, BigInt(Math.trunc(perlNum(l))));
      const n = BigInt(Math.trunc(perlNum(r)));
      l = Number(BigInt.asUintN(64, op === '<<' ? a << n : a >> n));
    }
    return l;
  }
  additive(): PerlValue {
    let l = this.mult();
    while (this.isOp('+', '-', '.')) {
      const op = this.next().v;
      const r = this.mult();
      l = op === '+' ? perlNum(l) + perlNum(r) : op === '-' ? perlNum(l) - perlNum(r) : str(l) + str(r);
    }
    return l;
  }
  mult(): PerlValue {
    let l = this.unary();
    while (this.isOp('*', '/', '%', 'x')) {
      const op = this.next().v;
      const rv = this.unary();
      if (op === '*') l = perlNum(l) * perlNum(rv);
      else if (op === '/') {
        if (perlNum(rv) === 0) throw new PerlError('Illegal division by zero');
        l = perlNum(l) / perlNum(rv);
      } else if (op === '%') {
        const b = Math.trunc(perlNum(rv));
        if (b === 0) throw new PerlError('Illegal modulus zero');
        const a = Math.trunc(perlNum(l));
        let r = a % b;
        if (r !== 0 && r < 0 !== b < 0) r += b;
        l = r;
      } else l = str(l).repeat(Math.max(0, Math.trunc(perlNum(rv))));
    }
    return l;
  }
  unary(): PerlValue {
    if (this.isOp('!')) {
      this.next();
      return bool(!truth(this.unary()));
    }
    if (this.isOp('-')) {
      this.next();
      const v = this.unary();
      if (typeof v === 'string' && /^[A-Za-z_]/.test(v)) return `-${v}`;
      return -perlNum(v);
    }
    if (this.isOp('+')) {
      this.next();
      return this.unary();
    }
    if (this.isOp('~')) {
      this.next();
      return Number(BigInt.asUintN(64, ~BigInt.asUintN(64, BigInt(Math.trunc(perlNum(this.unary()))))));
    }
    return this.power();
  }
  power(): PerlValue {
    const l = this.primary();
    if (this.isOp('**')) {
      this.next();
      return Math.pow(perlNum(l), perlNum(this.unary()));
    }
    return l;
  }
  primary(): PerlValue {
    const t = this.next();
    if (t.k === 'num') return numLit(t.v);
    if (t.k === 'str') return t.v;
    if (t.k === 'op' && t.v === '(') {
      if (this.isOp(')')) {
        this.next();
        return '';
      }
      const v = this.low();
      if (!this.isOp(')')) throw new PerlError('syntax error, missing ")"');
      this.next();
      return v;
    }
    if (t.k === 'word') {
      const fn = this.func(t.v);
      if (fn !== undefined) return fn;
      throw new PerlError(`Bareword "${t.v}" not allowed while "strict subs" in use`);
    }
    if (t.k === 'bad') throw new PerlError(`unsupported in this evaluator: ${t.v}`);
    throw new PerlError(`syntax error near "${t.v}"`);
  }
  func(name: string): PerlValue | undefined {
    const unary = ['int', 'abs', 'length', 'lc', 'uc', 'sqrt', 'hex', 'oct', 'defined', 'ord', 'chr'];
    if (!unary.includes(name)) return undefined;
    let arg: PerlValue;
    if (this.isOp('(')) {
      this.next();
      arg = this.isOp(')') ? '' : this.low();
      if (!this.isOp(')')) throw new PerlError('syntax error, missing ")"');
      this.next();
    } else arg = this.unary();
    switch (name) {
      case 'int': return Math.trunc(perlNum(arg));
      case 'abs': return Math.abs(perlNum(arg));
      case 'length': return str(arg).length;
      case 'lc': return str(arg).toLowerCase();
      case 'uc': return str(arg).toUpperCase();
      case 'sqrt': return Math.sqrt(perlNum(arg));
      case 'hex': return parseInt(str(arg).replace(/^0[xX]/, ''), 16) || 0;
      case 'oct': return parseInt(str(arg), 8) || 0;
      case 'ord': return str(arg).charCodeAt(0) || 0;
      case 'chr': return String.fromCharCode(perlNum(arg));
      default: return bool(str(arg) !== '');
    }
  }
}

/** eval($expr) for a #if expression. */
export function evalPerlExpr(src: string): EvalResult {
  try {
    const toks = lex(src);
    if (toks.length === 0) return { value: undefined, error: '' };
    const bad = toks.find((t) => t.k === 'bad');
    if (bad) throw new PerlError(`unsupported in this evaluator: ${bad.v}`);
    const p = new Parser(toks);
    const v = p.low();
    if (p.peek()) throw new PerlError(`syntax error near "${p.peek()!.v}"`);
    return { value: v, error: '' };
  } catch (e) {
    return { value: undefined, error: e instanceof PerlError ? e.message : String(e) };
  }
}

export const perlTruth = truth;
