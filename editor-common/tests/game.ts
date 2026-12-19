// SPDX-License-Identifier: GPL-3.0-or-later
// The scripted MUSH of the reference (squatClientDaemon capture_sim_test.go "sim"), ported, behind a capture that behaves like waypointmu's
// session.Capturer: marker lines, accept, one at a time, timeout. What the capture does not take
// is "shown" to the user.

import assert from 'node:assert/strict';
import { Call, type CaptureFn, type CaptureOptions, markerLine } from '../ops/capture.ts';

export abstract class Game {
  log: string[] = [];
  /** Plain game lines the user would see. */
  shown: string[] = [];
  onCmd?: (cmd: string) => string[];
  override?: (cmd: string) => string[] | null;
  /** An engine whose capture reads the `reject` option (today's wpmu.session.capture does not). */
  supportsReject = true;
  /** The longest a capture really waits in a test. */
  maxWait = 100;
  captures: CaptureOptions[] = [];
  private tail: Promise<unknown> = Promise.resolve();
  private serial = 0;

  abstract reply(cmd: string): string[];

  private handle(cmd: string): string[] {
    this.log.push(cmd);
    const before = this.onCmd?.(cmd) ?? [];
    const out = this.override?.(cmd) ?? this.reply(cmd);
    // eslint-disable-next-line no-control-regex
    return [...before, ...out].map((l) => l.replace(/\x1b\[[0-9;]*m/g, ''));
  }

  capture: CaptureFn = (cmds, opts = {}) => {
    const run = () => this.run(typeof cmds === 'string' ? [cmds] : cmds, opts);
    const p = this.tail.then(run, run);
    this.tail = p.catch(() => {});
    return p;
  };

  private async run(cmds: string[], opts: CaptureOptions): Promise<string[]> {
    this.captures.push(opts);
    const compile = (s?: string) =>
      s === undefined ? null : s.startsWith('(?i)') ? new RegExp(s.slice(4), 'i') : new RegExp(s);
    const accept = compile(opts.accept);
    const reject = this.supportsReject ? compile(opts.reject) : null;
    const token = `SQUATCAP-engine${++this.serial}`;
    const marker = opts.marker ?? 'think %s';
    const all = [markerLine(marker, token + '-BEGIN'), ...cmds, markerLine(marker, token + '-END')];
    await new Promise((r) => setImmediate(r));
    const got: string[] = [];
    let collecting = false;
    let done = false;
    for (const cmd of all) {
      for (const line of this.handle(cmd)) {
        if (!done && line.includes(token + '-BEGIN')) collecting = true;
        else if (!done && line.includes(token + '-END')) done = collecting;
        else if (!done && collecting && (!accept || accept.test(line)) && !reject?.test(line)) got.push(line);
        else this.shown.push(line);
      }
    }
    if (done) return got;
    await new Promise((r) => setTimeout(r, Math.min(opts.timeout ?? 10000, this.maxWait)));
    throw new Error('capture timed out waiting for the game');
  }

  /** For the engine-level operations that have no edit* method of their own. */
  call(): Call {
    return new Call({ capture: this.capture }, new Map(), 's', 20000);
  }

  /** No capture text reached the user. */
  clean(): void {
    for (const l of this.shown) assert.ok(!l.includes('SQUATCAP'), `capture leaked to the user: ${l}`);
  }
}

// ---- a softcode evaluator, just enough (shared by every game here) ----

export function matchClose(t: string, i: number): number {
  let d = 0;
  for (let j = i; j < t.length; j++) {
    if (t[j] === '[' || t[j] === '(') d++;
    else if (t[j] === ']' || t[j] === ')') {
      if (--d === 0) return j;
    }
  }
  return t.length - 1;
}

export function splitArgs(a: string): string[] {
  const out: string[] = [];
  let d = 0;
  let start = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '(' || a[i] === '[') d++;
    else if (a[i] === ')' || a[i] === ']') d--;
    else if (a[i] === ',' && d === 0) {
      out.push(a.slice(start, i));
      start = i + 1;
    }
  }
  out.push(a.slice(start));
  return out;
}

export function evaluate(t: string, call: (e: string) => string): string {
  let b = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '[') {
      const j = matchClose(t, i);
      b += call(t.slice(i + 1, j));
      i = j;
    } else if (t[i] === '%') {
      if (i + 1 < t.length) {
        const c = t[++i];
        b += c === 'r' ? '\n' : c === 't' ? '\t' : c === 'b' ? ' ' : c;
      }
    } else b += t[i];
  }
  return b;
}

export const cut = (s: string, sep: string): [string, string, boolean] => {
  const i = s.indexOf(sep);
  return i < 0 ? [s, '', false] : [s.slice(0, i), s.slice(i + sep.length), true];
};
export const words = (s: string) => s.split(/\s+/).filter(Boolean);
export const bit = (b: boolean) => (b ? '1' : '0');
export const noObj = '#-1 NO MATCH';

// ---- sim ----

export interface SimObj {
  name: string;
  owner: string;
  flags: string;
  typ: string;
  loc: string;
  attrs: Record<string, string>;
  noRead?: boolean;
  noWrite?: boolean;
}

export class Sim extends Game {
  blackhole = false;
  mangle?: (v: string) => string;
  db: Record<string, SimObj> = {
    '#123': {
      name: 'Test Widget', owner: '#45', flags: 'WD', typ: 'THING', loc: '#10',
      attrs: {
        DESC: 'A shiny widget.', MULTI: 'line one%rline two%tindented', REALNL: 'first\nsecond', EMPTY: '',
        CMD: '$go:@pemit %#=ok;@pemit %#=again',
      },
    },
    '#200': { name: 'Vault', owner: '#1', flags: 'WIZARD', typ: 'THING', loc: '#10', noRead: true, noWrite: true, attrs: { SECRET: 'x' } },
    '#10': { name: 'Lobby', owner: '#1', flags: 'R', typ: 'ROOM', loc: '#-1', attrs: {} },
  };

  reply(cmd: string): string[] {
    for (const pre of ['think ', 'say ', '@pemit me=']) {
      if (!cmd.startsWith(pre)) continue;
      if (this.blackhole) return [];
      const out = this.eval(cmd.slice(pre.length)).split('\n');
      return pre === 'say ' ? [`You say, "${out.join(' ')}"`] : out;
    }
    if (cmd.startsWith('&')) return this.set(cmd);
    return ['Huh?  (Type "help" for help.)'];
  }

  private set(cmd: string): string[] {
    const [head, rest] = cut(cmd.slice(1), '=');
    const [attr, obj] = cut(head, ' ');
    // one typed line is one command; the value is stored literally; edge spaces go
    let val = rest.replace(/^ +| +$/g, '');
    const o = this.db[obj];
    if (!o) return ["I don't see that here."];
    if (o.noWrite) return ['Permission denied.'];
    if (this.mangle) val = this.mangle(val);
    if (val === '') {
      delete o.attrs[attr.toUpperCase()];
      return ['Cleared.'];
    }
    o.attrs[attr.toUpperCase()] = val;
    return ['Set.'];
  }

  eval(t: string): string {
    return evaluate(t, (e) => this.fncall(e));
  }

  private fncall(expr: string): string {
    const p = expr.indexOf('(');
    if (p < 0 || !expr.endsWith(')')) return this.eval(expr);
    const fn = expr.slice(0, p).toLowerCase();
    const args = splitArgs(expr.slice(p + 1, -1)).map((a) => {
      const q = a.indexOf('(');
      return q > 0 && a.endsWith(')') && !/[ /#]/.test(a.slice(0, q)) ? this.fncall(a) : this.eval(a);
    });
    while (args.length < 3) args.push('');
    const ref = (a: string): SimObj | undefined => this.db[a === 'me' || a === 'here' ? '#123' : a];
    switch (fn) {
      case 'num':
        return !ref(args[0]) ? noObj : args[0] === 'me' || args[0] === 'here' ? '#123' : args[0];
      case 'name':
      case 'owner':
      case 'flags':
      case 'type':
      case 'loc': {
        const o = ref(args[0]);
        return !o ? noObj : fn === 'type' ? o.typ : o[fn];
      }
      case 'lattr': {
        const o = ref(args[0]);
        return !o ? noObj : Object.keys(o.attrs).sort().join(' ');
      }
      case 'hasattr': {
        const o = ref(args[0]);
        return !o ? '#-1 NO SUCH OBJECT VISIBLE' : bit(args[1].toUpperCase() in o.attrs);
      }
      case 'get': {
        const [obj, at] = cut(args[0], '/');
        const o = ref(obj);
        return !o ? noObj : o.noRead ? '#-1 PERMISSION DENIED' : (o.attrs[at.toUpperCase()] ?? '');
      }
      case 'edit':
        return args[0].split(args[1]).join(args[2]);
    }
    return `#-1 FUNCTION (${fn}) NOT FOUND`;
  }
}

/** ctlSim: the sim with locate, controls and attribute flags. */
export function ctlSim(
  s: Sim,
  controls: Record<string, string> = {},
  attrFlags: Record<string, [string, string, string]> = {},
  names: Record<string, string[]> = {},
): void {
  s.override = (cmd) => {
    const m = /^think (\S+-[A-Z]):(.*)$/.exec(cmd);
    if (!m) return null;
    const [, tok, body] = m;
    const between = (from: string, to: string) => {
      const i = body.indexOf(from) + from.length;
      return body.slice(i, i + body.slice(i).indexOf(to));
    };
    if (body.includes('[locate(me,')) {
      const t = between('[locate(me,', ',*)]');
      const ms = names[t] ?? [];
      const loc = ms.length === 1 ? ms[0] : ms.length > 1 ? '#-2' : '#-1';
      const nm = ms.length === 1 ? 'N' + ms[0] : noObj;
      return [`${tok}:${s.eval(`[num(${t})]`)}^|^${loc}^|^${s.eval(`[name(num(${t}))]`)}^|^${nm}`];
    }
    if (body.startsWith('[controls(me,')) return [`${tok}:${controls[between('[controls(me,', ')]')] ?? ''}`];
    if (body.startsWith('[owner(') && body.includes('^|^[owner(me)]'))
      return [`${tok}:${s.eval(`[owner(${between('[owner(', ')]')})]`)}^|^#45`];
    if (body.startsWith('[flags(')) {
      const f = attrFlags[between('[flags(', ')]')];
      const e = '#-1 NO SUCH ATTRIBUTE';
      return [`${tok}:${(f ?? [e, e, e]).join('^|^')}`];
    }
    return null;
  };
}

