// SPDX-License-Identifier: GPL-3.0-or-later
// The quiet reads the operations are built on, over an injected function of the shape of
// wpmu.session.capture: one capture at a time per session, the reference's per-capture and
// per-call time limits, the probe reader and the reply filters.
//
// The reference decided with a Go predicate which lines belong to a capture; here it is a
// regular expression (Go syntax, written so that JavaScript reads it the same way), and every
// predicate is applied again to the returned lines.

import { captureError, fail } from './errors.ts';
import type { Span } from './types.ts';
import { badLineChar } from './validate.ts';
import { quote, trimSpace } from './text.ts';

/** wpmu.session.capture's options, plus `reject` (see CHATTER). */
export interface CaptureOptions {
  timeout?: number;
  accept?: string;
  visible?: boolean;
  marker?: string;
  /**
   * Lines matching this are left to the user even if `accept` matches. An engine too old to know
   * it (a relay) takes them too: they are then handed to Deps.onChatter.
   */
  reject?: string;
  /** Resolve with each line's styled runs instead of its text; an older engine ignores it. */
  color?: boolean;
}

export type CaptureFn = (cmds: string | string[], opts?: CaptureOptions) => Promise<string[]>;

export interface Timers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const defaultTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => (globalThis as any).setTimeout(fn, ms),
  clearTimeout: (h) => (globalThis as any).clearTimeout(h),
};

export interface Deps {
  /** The capture of the one session this editor serves (wpmu.session.capture). */
  capture?: CaptureFn;
  /** Or one per session id; null or undefined: no such session. */
  captureFor?: (sessionId: string) => CaptureFn | null | undefined;
  /** The marker command template ("think %s"); set it only for a game without `think`. */
  marker?: string;
  /** Chatter a capture hid although it should have stayed visible (engines without `reject`). */
  onChatter?: (sessionId: string, lines: string[]) => void;
  timers?: Timers;
}

export const failurePatterns = [
  '#-1', 'permission denied', "you can't", 'you cannot', "you don't have permission",
  "i don't see that here", 'huh?', 'invalid attribute', 'not a valid attribute', 'bad attribute',
  "i can't see that", "i can't find", "couldn't find that", "i don't know which one", "i don't know what you mean",
];

/** Traffic that is not a command reply: pages, speech, channel lines, arrivals and departures. */
export const CHATTER =
  '(?i)^\\s*(\\[[^\\]]{1,40}\\]|<[^>]{1,40}>)|\\b(says|say|whispers|pages|paged|asks|exclaims|emits)\\b\\s*[,:"]|(^|\\s)(has|have) (arrived|left|connected|disconnected|joined|departed)\\b|^(from afar|long distance|you paged|you sense)';
// Go's \s is ASCII only.
const chatterRe = new RegExp(CHATTER.slice(4).split('\\s').join('[\\t\\n\\f\\r ]'), 'i');
export const isChatter = (s: string): boolean => chatterRe.test(s);

export function matchesFailure(plain: string): boolean {
  const l = plain.toLowerCase();
  return failurePatterns.some((p) => l.includes(p));
}

/** A case-insensitive literal in syntax both Go and JavaScript read: [hH][uU][hH]\? */
export function anyCase(s: string): string {
  let out = '';
  for (const c of s) {
    const lo = c.toLowerCase();
    const up = c.toUpperCase();
    if (lo !== up) out += `[${lo}${up}]`;
    else out += '.*+?()|[]{}^$\\'.includes(c) ? '\\' + c : c;
  }
  return out;
}

export const failureRegex = failurePatterns.map(anyCase).join('|');

export function newToken(): string {
  let h = '';
  while (h.length < 12) h += Math.floor(Math.random() * 16).toString(16);
  return 'SQUATCAP-' + h;
}

/** The marker command for one argument (session.markerLine). */
export function markerLine(template: string, arg: string): string {
  if (template.includes('%s')) return template.replace('%s', () => arg);
  return template.endsWith('=') ? template + arg : `${template} ${arg}`;
}

const DEFAULT_MARKER = 'think %s';
const CAPTURE_TIMEOUT = 5000;
const MAX_REPLY_LINES = 4;

/** Per-session queue tails: the reference ran one capture at a time, first come first served. */
export type Queues = Map<string, Promise<void>>;

/** One editor call: its session and the time it must be done by. */
export class Call {
  readonly sid: string;
  private readonly deps: Deps;
  private readonly queues: Queues;
  private readonly timers: Timers;
  private readonly deadline: number;

  constructor(deps: Deps, queues: Queues, sid: string, budget: number) {
    this.deps = deps;
    this.queues = queues;
    this.sid = sid;
    this.timers = deps.timers ?? defaultTimers;
    this.deadline = this.timers.now() + budget;
  }

  private captureFn(): CaptureFn {
    const f = this.deps.captureFor ? this.deps.captureFor(this.sid) : this.deps.capture;
    if (!f) throw fail('noSession');
    return f;
  }

  hasSession(): void {
    this.captureFn();
  }

  /** p, or "context deadline exceeded" when this call's time is up first. */
  private within<T>(p: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const t = this.timers.setTimeout(() => reject(fail('deadline')), Math.max(0, this.deadline - this.timers.now()));
      p.then(
        (v) => {
          this.timers.clearTimeout(t);
          resolve(v);
        },
        (e) => {
          this.timers.clearTimeout(t);
          reject(e);
        },
      );
    });
  }

  async capture(cmds: string[], opts: { accept: string; reject?: string; timeout?: number; color?: boolean }): Promise<string[]> {
    const fn = this.captureFn();
    for (const c of cmds) {
      const bad = badLineChar(c);
      if (bad !== null) throw fail('captureInput', `control character ${quote(bad).replace(/"/g, "'")}`);
    }
    const o: CaptureOptions = { timeout: opts.timeout ?? CAPTURE_TIMEOUT, accept: opts.accept };
    if (opts.reject !== undefined) o.reject = opts.reject;
    if (this.deps.marker) o.marker = this.deps.marker;
    if (opts.color) o.color = true;

    const prev = this.queues.get(this.sid) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    this.queues.set(this.sid, prev.then(() => mine));
    try {
      if (this.deadline <= this.timers.now()) throw fail('deadline');
      await this.within(prev); // a call that gives up while waiting sends nothing
    } catch (e) {
      release();
      throw e;
    }
    let p: Promise<string[]>;
    try {
      p = fn(cmds, o);
    } catch (e) {
      release();
      throw captureError(e);
    }
    p.then(release, release);
    try {
      return await this.within(p);
    } catch (e) {
      throw captureError(e);
    }
  }

  /**
   * Runs `think <token>-<TAG>:<expr>` for each tag and returns the payloads by tag, plus the
   * unprefixed lines the capture took (the game's refusals, which are always swallowed with it).
   */
  async probe(exprs: [tag: string, expr: string][]): Promise<{ got: Map<string, string>; other: string[] }> {
    const base = newToken();
    const marker = this.deps.marker || DEFAULT_MARKER;
    const lines = await this.capture(
      exprs.map(([tag, expr]) => markerLine(marker, `${base}-${tag}:${expr}`)),
      { accept: `^${base}-|${failureRegex}` },
    );
    const got = new Map<string, string>();
    const other: string[] = [];
    for (const p of lines) {
      if (p.startsWith(base + '-')) {
        const rest = p.slice(base.length + 1);
        const i = rest.indexOf(':');
        if (i > 0) {
          got.set(rest.slice(0, i), rest.slice(i + 1));
          continue;
        }
      }
      other.push(p);
    }
    return { got, other };
  }

  /** The lines of a command's window that are not chatter or blank. */
  async replyLines(cmd: string, timeout?: number): Promise<string[]> {
    const lines = await this.capture([cmd], { accept: '\\S', reject: CHATTER, timeout });
    const hidden = lines.filter(isChatter);
    if (hidden.length > 0) this.deps.onChatter?.(this.sid, hidden);
    return lines.filter((l) => trimSpace(l) !== '' && !isChatter(l));
  }

  /** replyLines with the game's colours, for viewing. A plain line is one run. */
  async replySpans(cmd: string, timeout?: number): Promise<Span[][]> {
    const got: unknown[] = await this.capture([cmd], { accept: '\\S', reject: CHATTER, timeout, color: true });
    const lines = got.map((l) => (typeof l === 'string' ? [{ s: l }] : (l as Span[])));
    const text = (l: Span[]): string => l.map((r) => r.s).join('');
    const hidden = lines.map(text).filter(isChatter);
    if (hidden.length > 0) this.deps.onChatter?.(this.sid, hidden);
    return lines.filter((l) => trimSpace(text(l)) !== '' && !isChatter(text(l)));
  }

  /** Sends a changing command and returns its reply lines. */
  async mutate(cmd: string, max = MAX_REPLY_LINES): Promise<string[]> {
    const out = await this.replyLines(cmd);
    return out.map(trimSpace).slice(0, max);
  }
}
