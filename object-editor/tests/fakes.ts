// SPDX-License-Identifier: GPL-3.0-or-later
// The reference's two scripted MUSHes (squatClientDaemon capture_sim_test.go "sim" and
// mushobj_props_game_test.go "pgame"), ported, behind a capture that behaves like waypointmu's
// session.Capturer: marker lines, accept, one at a time, timeout. What the capture does not take
// is "shown" to the user.

import assert from 'node:assert/strict';
import { createEditor, type Deps, type Editor } from '../src/ops/index.ts';
import { Call, type CaptureFn, type CaptureOptions, markerLine } from '../src/ops/capture.ts';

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

  editor(extra: Partial<Deps> = {}): Editor {
    return createEditor({ captureFor: (sid) => (sid === 's' ? this.capture : null), ...extra });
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

// ---- a softcode evaluator, just enough (shared by both games) ----

function matchClose(t: string, i: number): number {
  let d = 0;
  for (let j = i; j < t.length; j++) {
    if (t[j] === '[' || t[j] === '(') d++;
    else if (t[j] === ']' || t[j] === ')') {
      if (--d === 0) return j;
    }
  }
  return t.length - 1;
}

function splitArgs(a: string): string[] {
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

function evaluate(t: string, call: (e: string) => string): string {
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

const cut = (s: string, sep: string): [string, string, boolean] => {
  const i = s.indexOf(sep);
  return i < 0 ? [s, '', false] : [s.slice(0, i), s.slice(i + sep.length), true];
};
const words = (s: string) => s.split(/\s+/).filter(Boolean);
const bit = (b: boolean) => (b ? '1' : '0');
const noObj = '#-1 NO MATCH';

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

// ---- pgame ----

export interface PObj {
  name: string;
  typ: string;
  owner: string;
  loc: string;
  home?: string;
  parent?: string;
  zone?: string;
  flags?: string[];
  powers?: string[];
  locks: Record<string, string>;
  money?: number;
  attrs: Record<string, string>;
  aflags?: Record<string, string[]>;
  lflags?: Record<string, string[]>;
  alocked?: Record<string, boolean>;
  aowner?: Record<string, string>;
  warnings?: string;
}

const flagLetters: Record<string, string> = { WIZARD: 'W', ABODE: 'A', DARK: 'D', STICKY: 'S', SAFE: 's', VISUAL: 'V', ROYALTY: 'Z', OPAQUE: 'O' };
const knownFlags = ['ABODE', 'DARK', 'ROYALTY', 'SAFE', 'STICKY', 'VISUAL', 'WIZARD', 'OPAQUE'];
const knownPowers = ['SEE_ALL', 'TPORT_ANYTHING', 'NO_QUOTA'];

const has = (l: string[] | undefined, n: string) => (l ?? []).some((x) => x.toLowerCase() === n.toLowerCase());
const without = (l: string[] | undefined, n: string) => (l ?? []).filter((x) => x.toLowerCase() !== n.toLowerCase());

function wild(s: string, pat: string): boolean {
  s = s.toLowerCase();
  pat = pat.toLowerCase();
  const parts = pat.split('*');
  if (parts.length === 1) return s === pat;
  let i = 0;
  for (let k = 0; k < parts.length; k++) {
    const j = s.slice(i).indexOf(parts[k]);
    if (j < 0 || (k === 0 && j !== 0)) return false;
    i += j + parts[k].length;
  }
  return s.endsWith(parts[parts.length - 1]);
}

/** A PennMUSH-ish game that understands the softcode and commands of the property operations. */
export class PGame extends Game {
  me = '#45';
  wiz = false;
  noLsearch = false;
  catalogFmt: 'table' | 'paren' | 'dash' | 'none' = 'table';
  noReplyCmds = false;
  db: Record<string, PObj> = {
    '#10': { name: 'Lobby', typ: 'ROOM', owner: '#1', loc: '#-1', flags: ['ABODE'], attrs: { DESCRIBE: 'A bright lobby.%rBenches line the walls.' }, locks: {} },
    '#11': { name: 'Garden', typ: 'ROOM', owner: '#45', loc: '#-1', attrs: { DESCRIBE: 'Green.' }, locks: {} },
    '#12': { name: 'Garden Shed', typ: 'ROOM', owner: '#9', loc: '#-1', attrs: {}, locks: {} },
    '#1': { name: 'Wizard', typ: 'PLAYER', owner: '#1', loc: '#10', home: '#10', flags: ['WIZARD'], attrs: {}, locks: {} },
    '#45': { name: 'Nveid', typ: 'PLAYER', owner: '#45', loc: '#10', home: '#10', money: 120, attrs: {}, locks: {} },
    '#123': {
      name: 'Widget', typ: 'THING', owner: '#45', loc: '#10', home: '#10', parent: '#130', zone: '#131', money: 5,
      flags: ['DARK', 'SAFE'], powers: ['SEE_ALL'],
      locks: { Basic: '#45|flag^WIZARD', Use: '=#45' }, lflags: { Basic: ['visual', 'no_inherit'] },
      attrs: { DESC: 'A widget.', CMD: '$x:say hi' }, aflags: { CMD: ['no_command'] },
    },
    '#130': { name: 'Base Widget', typ: 'THING', owner: '#45', loc: '#10', home: '#10', attrs: {}, locks: {} },
    '#131': { name: 'Zone Master', typ: 'THING', owner: '#45', loc: '#10', home: '#10', attrs: {}, locks: {} },
    '#200': { name: 'Vault Key', typ: 'THING', owner: '#1', loc: '#10', home: '#10', flags: ['WIZARD'], attrs: {}, locks: {} },
    '#300': { name: 'North;N', typ: 'EXIT', owner: '#45', loc: '#11', home: '#10', attrs: {}, locks: {} },
    '#301': { name: 'Back', typ: 'EXIT', owner: '#45', loc: '#10', home: '#11', attrs: {}, locks: {} },
  };

  controlsObj(d: string): boolean {
    const o = this.db[d];
    return !!o && (this.wiz || o.owner === this.me);
  }

  private guard(d: string, f: (o: PObj) => string[]): string[] {
    const o = this.db[d];
    if (!o) return ["I don't see that here."];
    if (this.noReplyCmds) return [];
    if (!this.controlsObj(d)) return ['Permission denied.'];
    return f(o);
  }

  reply(cmd: string): string[] {
    if (cmd.startsWith('think ')) return this.eval(cmd.slice(6)).split('\n');
    if (cmd === '@list flags' || cmd === '@list powers') return this.catalogLines(cmd.slice(6));
    const after = (p: string) => (cmd.startsWith(p) ? cmd.slice(p.length) : null);
    let r: string | null;
    if ((r = after('@set ')) !== null) return this.cmdSet(r);
    if ((r = after('@power ')) !== null) return this.cmdPower(r);
    if ((r = after('@name ')) !== null) {
      const [d, v] = cut(r, '=');
      return this.guard(d, (o) => ((o.name = v), ['Name set.']));
    }
    if ((r = after('@chown ')) !== null) {
      const [d, v] = cut(r, '=');
      if (!this.db[v]) return ["I can't find that player."];
      return this.guard(d, (o) => ((o.owner = v), [`Owner changed to ${this.db[v].name}.`]));
    }
    if ((r = after('@parent ')) !== null) {
      const [d, v, eq] = cut(r, '=');
      return this.guard(d, (o) => {
        if (!eq) return (o.parent = ''), ['Parent cleared.'];
        if (!this.db[v]) return ['No such object.'];
        return (o.parent = v), ['Parent changed.'];
      });
    }
    if ((r = after('@chzone ')) !== null) {
      const [d, v] = cut(r, '=');
      return this.guard(d, (o) => {
        if (v === 'none') o.zone = '';
        else if (!this.db[v]) return ['No such object.'];
        else o.zone = v;
        return ['Zone changed.'];
      });
    }
    if ((r = after('@lock/')) !== null) {
      const [h, v] = cut(r, '=');
      const [ty, d] = cut(h, ' ');
      return this.guard(d, (o) => ((o.locks[ty] = v), ['Locked.']));
    }
    if ((r = after('@lset ')) !== null) {
      const [h, v] = cut(r, '=');
      const [d, ty] = cut(h, '/');
      return this.guard(d, (o) => {
        if (!(ty in o.locks)) return ['No such lock.'];
        const neg = v.startsWith('!');
        const f = v.replace(/^!/, '').toLowerCase();
        if (!['visual', 'no_inherit', 'no_clone', 'wizard', 'locked'].includes(f)) return ['Unknown lock flag.'];
        o.lflags ??= {};
        if (neg) return (o.lflags[ty] = without(o.lflags[ty], f)), ['Lock flag reset.'];
        if (!has(o.lflags[ty], f)) o.lflags[ty] = [...(o.lflags[ty] ?? []), f];
        return ['Lock flag set.'];
      });
    }
    if ((r = after('@atrlock ')) !== null) {
      const [h, v] = cut(r, '=');
      const [d, a] = cut(h, '/');
      return this.guard(d, (o) => {
        if (!(a in o.attrs)) return ['No such attribute.'];
        o.alocked ??= {};
        o.alocked[a] = v === 'on';
        return ['Attribute lock changed.'];
      });
    }
    if ((r = after('@atrchown ')) !== null) {
      const [h, v] = cut(r, '=');
      const [d, a] = cut(h, '/');
      return this.guard(d, (o) => {
        if (!this.db[v]) return ["I can't find that player."];
        if (!this.wiz && v !== this.me) return ['Permission denied.'];
        o.aowner ??= {};
        o.aowner[a] = v;
        return ['Attribute owner changed.'];
      });
    }
    if ((r = after('@warnings ')) !== null) {
      const [d, v] = cut(r, '=');
      return this.guard(d, (o) => ((o.warnings = v), ['Warnings set.']));
    }
    if (cmd.startsWith('@wcheck ')) return ["Warning 'exit-unlinked' for Back(#301).", '1 warning.'];
    if (cmd.startsWith('examine')) {
      const d = cut(cmd, ' ')[1];
      const o = this.db[d];
      if (!o) return ["I can't see that here."];
      return [`\x1b[1m${o.name}(${d})\x1b[0m`, 'Owner: ' + o.owner, 'Type: ' + o.typ];
    }
    if ((r = after('&')) !== null) {
      const [a, rest] = cut(r, ' ');
      const [d, v, eq] = cut(rest, '=');
      return this.guard(d, (o) => {
        if (o.alocked?.[a]) return ['Permission denied.'];
        if (eq && v === '') return (o.attrs[a] = ''), ['Set.'];
        if (v === '') return delete o.attrs[a], ['Cleared.'];
        return (o.attrs[a] = v), ['Set.'];
      });
    }
    if ((r = after('@unlock/')) !== null) {
      const [ty, d] = cut(r, ' ');
      return this.guard(d, (o) => (delete o.locks[ty], ['Unlocked.']));
    }
    if ((r = after('@link ')) !== null) {
      const [d, v] = cut(r, '=');
      return this.guard(d, (o) => {
        if (this.db[v]?.typ !== 'ROOM') return ["That's not a room!"];
        if (o.typ === 'EXIT') o.loc = v;
        else o.home = v;
        return ['Linked.'];
      });
    }
    if ((r = after('@tel ')) !== null) {
      const [d, v] = cut(r, '=');
      return this.guard(d, (o) => {
        if (!this.db[v]) return ["I can't find that."];
        if (v === '#200') return ['Permission denied.'];
        if (o.typ === 'EXIT') o.home = v;
        else o.loc = v;
        return ['Teleported.'];
      });
    }
    return ['Huh?  (Type "help" for help.)'];
  }

  private cmdSet(a: string): string[] {
    const [h, v] = cut(a, '=');
    const neg = v.startsWith('!');
    const [obj, attr, isAttr] = cut(h, '/');
    if (isAttr) {
      return this.guard(obj, (o) => {
        const f = v.replace(/^!/, '').toLowerCase();
        if (!(attr in o.attrs)) return ['No such attribute.'];
        if (!['no_command', 'visual', 'safe', 'no_inherit'].includes(f)) return ['Unknown attribute flag.'];
        const cur = o.aflags?.[attr];
        o.aflags ??= {};
        if (neg) return (o.aflags[attr] = without(cur, f)), ['Attribute flag reset.'];
        if (!has(cur, f)) o.aflags[attr] = [...(cur ?? []), f];
        return ['Attribute flag set.'];
      });
    }
    return this.guard(h, (o) => {
      const f = v.replace(/^!/, '').toUpperCase();
      if (!has(knownFlags, f)) return ["I don't recognize that flag."];
      if (f === 'WIZARD' && !this.wiz) return ['Permission denied.'];
      if (neg) return (o.flags = without(o.flags, f)), ['Flag reset.'];
      if (!has(o.flags, f)) o.flags = [...(o.flags ?? []), f];
      return ['Flag set.'];
    });
  }

  private cmdPower(a: string): string[] {
    const [h, v] = cut(a, '=');
    return this.guard(h, (o) => {
      if (!this.wiz) return ['Permission denied.'];
      const neg = v.startsWith('!');
      const f = v.replace(/^!/, '').toUpperCase();
      if (!has(knownPowers, f)) return ["I don't recognize that power."];
      if (neg) return (o.powers = without(o.powers, f)), ['Power removed.'];
      if (!has(o.powers, f)) o.powers = [...(o.powers ?? []), f];
      return ['Power granted.'];
    });
  }

  private catalogLines(kind: string): string[] {
    const names = kind === 'powers' ? knownPowers : knownFlags;
    const letters: Record<string, string> = kind === 'powers' ? {} : flagLetters;
    switch (this.catalogFmt) {
      case 'none':
        return ['Huh?  (Type "help" for help.)'];
      case 'paren':
        return names.map((n) => `${n}(${letters[n] ?? ''}) the ${n.toLowerCase()} thing`);
      case 'dash':
        return names.map((n) => `${n} - does ${n.toLowerCase()}`);
    }
    return ['Name                  Char Type', ...names.map((n) => `${n.padEnd(21)} ${letters[n] || '-'}    ROOM THING`)];
  }

  eval(t: string): string {
    return evaluate(t, (e) => this.fncall(e));
  }

  private evArg(a: string): string {
    const p = a.indexOf('(');
    if (p > 0 && a.endsWith(')') && !/[ /#[\]%~]/.test(a.slice(0, p)) && matchClose(a, p) === a.length - 1)
      return this.fncall(a);
    return this.eval(a);
  }

  private fncall(expr: string): string {
    const p = expr.indexOf('(');
    if (p < 0 || !expr.endsWith(')')) return this.eval(expr);
    const fn = expr.slice(0, p).toLowerCase();
    const raw = splitArgs(expr.slice(p + 1, -1));
    const arg = (i: number) => (i < raw.length ? this.evArg(raw[i]) : '');
    if (fn === 'iter') {
      const items = words(arg(0));
      const osep = raw.length > 3 && raw[3] !== '' ? this.evArg(raw[3]) : ' ';
      return items.map((it) => this.evArg(raw[1].split('##').join(it))).join(osep);
    }
    if (fn === 'if') {
      const c = arg(0);
      return c !== '' && c !== '0' ? arg(1) : arg(2);
    }
    return this.fn(fn, [arg(0), arg(1), arg(2)]);
  }

  private ref(a: string): PObj | undefined {
    if (a === 'me') a = this.me;
    if (a === 'here') a = this.db[this.me].loc;
    return this.db[a];
  }

  private sorted(): string[] {
    return Object.keys(this.db).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  }

  private fn(fn: string, a: string[]): string {
    const o = this.ref(a[0]);
    const [obj, sub, slash] = cut(a[0], '/');
    const attrOf = () => (this.db[obj]?.attrs[sub] ? this.db[obj] : undefined);
    const noAttr = '#-1 NO SUCH ATTRIBUTE';
    switch (fn) {
      case 'num':
        return !o ? noObj : a[0] === 'me' ? this.me : a[0] === 'here' ? this.db[this.me].loc : a[0];
      case 'name':
        return o ? o.name : noObj;
      case 'type':
        return o ? o.typ : noObj;
      case 'owner': {
        if (slash) {
          const x = attrOf();
          return x ? x.aowner?.[sub] || x.owner : noAttr;
        }
        return o ? o.owner : noObj;
      }
      case 'parent':
      case 'zone':
        return !o ? noObj : (fn === 'zone' ? o.zone : o.parent) || '#-1';
      case 'loc':
        return o ? o.loc : noObj;
      case 'home':
        return !o ? noObj : o.home || '#-1';
      case 'money':
        return o ? String(o.money ?? 0) : noObj;
      case 'lattr':
        return o ? Object.keys(o.attrs).sort().join(' ') : noObj;
      case 'words':
        return String(words(a[0]).length);
      case 'ctime':
        return o ? 'Mon Jan 02 03:04:05 2023' : noObj;
      case 'mtime':
        return o ? 'Tue Feb 03 04:05:06 2024' : noObj;
      case 'lflags': {
        if (slash) {
          const x = attrOf();
          if (!x) return noAttr;
          return [...(x.aflags?.[sub] ?? []), ...(x.alocked?.[sub] ? ['locked'] : [])].join(' ');
        }
        return o ? (o.flags ?? []).map((f) => f.toUpperCase()).join(' ') : noObj;
      }
      case 'flags': {
        if (slash) {
          const x = attrOf();
          return x ? (x.aflags?.[sub] ?? []).map((f) => f[0].toUpperCase()).join('') : noAttr;
        }
        if (!o) return noObj;
        const t = ({ ROOM: 'R', PLAYER: 'P', EXIT: 'E' } as Record<string, string>)[o.typ] ?? '';
        return t + (o.flags ?? []).map((f) => flagLetters[f.toUpperCase()] ?? '').join('');
      }
      case 'lpowers':
        return o ? (o.powers ?? []).join(' ') : noObj;
      case 'llocks':
        return o ? Object.keys(o.locks).sort().join(' ') : noObj;
      case 'lockflags': {
        const x = this.db[obj];
        if (!x) return noObj;
        const m: Record<string, string> = { visual: 'v', no_inherit: 'i', no_clone: 'c', wizard: 'w', locked: 'l' };
        return (x.lflags?.[sub] ?? []).map((f) => m[f]).join('');
      }
      case 'elock': {
        const x = this.db[obj];
        if (!x || !this.db[a[1]]) return noObj;
        if (!(sub in x.locks)) return '#-1 NO SUCH LOCK';
        return bit(x.locks[sub].includes(a[1]) || x.locks[sub] === '');
      }
      case 'atrlock':
        return this.db[obj] ? bit(!!this.db[obj].alocked?.[sub]) : noObj;
      case 'warnings':
        return o ? (o.warnings ?? '') : noObj;
      case 'channels':
        return o?.typ === 'PLAYER' ? 'Public Guild' : '#-1 NOT A PLAYER';
      case 'lock':
        return this.db[obj] ? (this.db[obj].locks[sub] ?? '') : noObj;
      case 'lcon':
      case 'lexits': {
        if (!o) return noObj;
        return this.sorted()
          .filter((k) => {
            const x = this.db[k];
            return fn === 'lcon' ? x.typ !== 'EXIT' && x.typ !== 'ROOM' && x.loc === a[0] : x.typ === 'EXIT' && x.home === a[0];
          })
          .join(' ');
      }
      case 'strmatch':
        return bit(wild(a[0], a[1]));
      case 'lsearch': {
        const who = a[0];
        if (who === 'all' && this.noLsearch) return '#-1 PERMISSION DENIED';
        return this.sorted()
          .filter((k) => this.db[k].typ === 'ROOM' && (who === 'all' || (who === 'me' && this.db[k].owner === this.me)))
          .join(' ');
      }
      case 'locate': {
        const here = this.db[this.me].loc;
        const hits = this.sorted().filter((k) => {
          const x = this.db[k];
          return x.typ !== 'EXIT' && x.name.toLowerCase() === a[1].toLowerCase() && (x.loc === here || x.loc === this.me || k === this.me);
        });
        return hits.length === 1 ? hits[0] : hits.length > 1 ? '#-2 AMBIGUOUS' : noObj;
      }
      case 'controls':
        return this.db[a[1]] ? bit(this.controlsObj(a[1])) : noObj;
      case 'hasattr':
        return o ? bit(!!o.attrs[a[1].toUpperCase()]) : '#-1 NO SUCH OBJECT VISIBLE';
      case 'get':
        return this.db[obj] ? (this.db[obj].attrs[sub.toUpperCase()] ?? '') : noObj;
      case 'edit':
        return a[0].split(a[1]).join(a[2]);
      case 'list':
        if (a[0] === 'flags' || a[0] === 'powers') {
          if (this.catalogFmt === 'none') return '#-1 FUNCTION (LIST) NOT FOUND';
          return (a[0] === 'flags' ? knownFlags : knownPowers).join(' ');
        }
    }
    return `#-1 FUNCTION (${fn.toUpperCase()}) NOT FOUND`;
  }
}
