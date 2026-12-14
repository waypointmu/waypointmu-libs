// SPDX-License-Identifier: GPL-3.0-or-later
// The upload: a plan from the parsed commands and a profile, a dry run that shows exactly what would
// be sent, and a runner that sends it through an injected transport, one command at a time, reading
// the game's reply to each. The four ways of acting as another user are here too (docs/UMPP.md).
//
// Passwords: they come from the profile or are given for the run; they appear only in the one
// `connect` line sent at the login screen. Nothing here puts one in an entry, a dry run or an error.
import { splitByUser } from './markers.ts';
import type { Origin, ParseResult } from './types.ts';
import type { Profile, SwitchMode } from './profiles.ts';
import { entryForGame, gameNameFor, userEntry } from './profiles.ts';

export const MASK = '********';

// ---- plan

export interface PlanCommand {
  text: string;
  origin: Origin;
}
export interface PlanChunk {
  /** the name the script gives (marker line); null: no marker or mode 4 */
  user: string | null;
  /** the account used in the game (the profile's mapping of `user`); null: whoever is logged in */
  gameUser: string | null;
  commands: PlanCommand[];
}
export interface PlanMapping {
  script: string;
  game: string;
  /** a saved mapping exists for the script name */
  mapped: boolean;
  /** the reconnect mode has a password (saved or given) for the game account */
  hasPassword: boolean;
}
export interface PlanProblem {
  severity: 'error' | 'warning' | 'info';
  message: string;
  origin?: Origin;
}
export interface UploadPlan {
  mode: SwitchMode;
  chunks: PlanChunk[];
  problems: PlanProblem[];
  /** accounts of the plan that have no password (reconnect mode): ask before running */
  needPasswords: string[];
  /** script name -> game account for every account the plan acts as (empty in mode 4) */
  mapping: PlanMapping[];
  total: number;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0a-\x1f\x7f]/;

export function buildPlan(parsed: Pick<ParseResult, 'commands'>, profile: Profile, supplied: Record<string, string> = {}): UploadPlan {
  const problems: PlanProblem[] = [];
  const chunks: PlanChunk[] = [];
  const raw = splitByUser(parsed.commands, profile.markerPattern);
  const marked = raw.filter((c) => c.user !== null).length;
  if (profile.mode === 'none' && marked > 0) {
    problems.push({ severity: 'info', message: `${marked} user marker line(s) are ignored: everything is uploaded as the logged-in user` });
  }
  for (const ch of raw) {
    let user: string | null = profile.mode === 'none' ? null : ch.user;
    if (user === null && profile.mode !== 'none') user = profile.defaultUser.trim() || null;
    if (user === null && profile.mode === 'launcher') {
      problems.push({
        severity: 'error',
        message: `${ch.commands.length} command(s) come before any user marker and the profile has no default user: the launcher needs an account`,
        origin: ch.commands[0]?.origin,
      });
      continue;
    }
    const gameUser = user === null ? null : gameNameFor(profile, user);
    if (user !== null && gameUser === '') {
      problems.push({ severity: 'error', message: `the game username for ${user} is empty`, origin: ch.commands[0]?.origin });
      continue;
    }
    const commands: PlanCommand[] = [];
    for (const c of ch.commands) {
      if (!/\S/.test(c.text)) continue;
      const text = c.text.replace(/\r+$/, '');
      if (CONTROL.test(text)) {
        problems.push({ severity: 'error', message: 'the command holds a control character the game connection cannot carry; it is not sent', origin: c.origin });
        continue;
      }
      commands.push({ text, origin: c.origin });
    }
    // two chunks for the same account in a row are one
    const last = chunks[chunks.length - 1];
    if (last && last.gameUser === gameUser && last.user === user) last.commands.push(...commands);
    else chunks.push({ user, gameUser, commands });
  }
  const need: string[] = [];
  const mapping: PlanMapping[] = [];
  if (profile.mode !== 'none') {
    for (const ch of chunks) {
      if (ch.user === null || ch.gameUser === null || mapping.some((m) => m.script.toLowerCase() === ch.user!.toLowerCase())) continue;
      const mapped = userEntry(profile, ch.user) !== undefined && userEntry(profile, ch.user)!.gameName !== undefined;
      mapping.push({ script: ch.user, game: ch.gameUser, mapped, hasPassword: !!passwordFor(profile, ch.gameUser, supplied) });
      if (userEntry(profile, ch.user) === undefined) problems.push({ severity: 'warning', message: `no game username is set for ${ch.user}: the same name is used` });
    }
  }
  if (profile.mode === 'reconnect') {
    for (const ch of chunks) {
      if (ch.gameUser && !passwordFor(profile, ch.gameUser, supplied) && !need.includes(ch.gameUser)) need.push(ch.gameUser);
    }
    if (profile.reconnect.restoreUser && !passwordFor(profile, profile.reconnect.restoreUser, supplied) && !need.includes(profile.reconnect.restoreUser)) {
      need.push(profile.reconnect.restoreUser);
    }
    for (const u of need) problems.push({ severity: 'warning', message: `no password for ${u}: it is asked for when the upload starts` });
  }
  return { mode: profile.mode, chunks, problems, needPasswords: need, mapping, total: chunks.reduce((n, c) => n + c.commands.length, 0) };
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function passwordFor(profile: Profile, user: string, supplied: Record<string, string> = {}): string | undefined {
  const key = Object.keys(supplied).find((k) => sameName(k, user));
  if (key && supplied[key]) return supplied[key];
  return entryForGame(profile, user)?.password || undefined;
}

// ---- the four ways, as the lines they send

const fill = (tpl: string, vars: Record<string, string>): string => tpl.replace(/\{(user|password)\}/g, (_m, k: string) => vars[k]);

export const suLine = (p: Profile, user: string): string => fill(p.su.command, { user, password: '' });
/** the login line; with `show`, the password is masked (the only thing a dry run may print) */
export const loginLine = (p: Profile, user: string, password: string): string => fill(p.reconnect.login, { user, password });
export const loginLineMasked = (p: Profile, user: string): string => fill(p.reconnect.login, { user, password: MASK });

export interface ExecSpec {
  /** the profile's launcher path, exactly: the host refuses any other */
  path: string;
  args: string[];
  stdin: string;
  cwd: string;
  timeoutMs: number;
}
export interface ExecResult {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
  error?: string;
}

/** What cobradeploy.pl runs for one chunk: cobralaunch console --user NAME --timeout N --socket DIR/cobraipc.sock */
export function launcherSpec(p: Profile, user: string, commands: string[]): ExecSpec {
  const dir = p.launcher.gameDir.replace(/\/+$/, '');
  return {
    path: p.launcher.path,
    args: ['console', '--user', user, '--timeout', String(p.launcher.timeoutS), '--socket', `${dir}/cobraipc.sock`],
    stdin: `${commands.join('\n')}\n`,
    cwd: p.launcher.gameDir,
    timeoutMs: (p.launcher.timeoutS + 10) * 1000,
  };
}

// ---- dry run

/** Exactly what a run would send, in order, as text. Never holds a password. */
export function dryRun(plan: UploadPlan, profile: Profile): string {
  const out: string[] = [];
  const modeText: Record<SwitchMode, string> = {
    none: 'as the logged-in user (no switching)',
    su: `by @su (${profile.su.command}, back with ${profile.su.logout || 'nothing'})`,
    reconnect: 'by logging in again as each account',
    launcher: `through cobralaunch (${profile.launcher.path || 'no path set'})`,
  };
  out.push(`# upload ${modeText[plan.mode]}: ${plan.total} command(s) in ${plan.chunks.length} part(s)`);
  for (const p of plan.problems) out.push(`# ${p.severity.toUpperCase()}: ${p.message}${p.origin ? ` (${p.origin.file}:${p.origin.line})` : ''}`);
  if (plan.mapping.length) {
    out.push('# users (script name -> game account):');
    for (const m of plan.mapping) {
      out.push(`#   ${m.script} -> ${m.game}${m.mapped ? '' : ' (no mapping saved)'}${plan.mode === 'reconnect' ? (m.hasPassword ? ' (password set)' : ' (PASSWORD MISSING)') : ''}`);
    }
  } else if (plan.mode === 'none') out.push('# the user table is not used in this mode');
  if (plan.needPasswords.length) out.push(`# passwords needed for: ${plan.needPasswords.join(', ')}`);
  if (plan.mode === 'su' && profile.su.verify) out.push(`# after each switch: ${profile.su.whoami} must answer with the account`);
  for (const ch of plan.chunks) {
    const u = ch.gameUser;
    if (u && ch.user && u !== ch.user) out.push(`# part as ${ch.user} -> ${u}`);
    if (plan.mode === 'launcher' && u) {
      const spec = launcherSpec(profile, u, []);
      out.push(`# run: ${[spec.path, ...spec.args].join(' ')}   (commands on stdin)`);
    } else if (u && plan.mode === 'su') out.push(`# switch: ${suLine(profile, u)}`);
    else if (u && plan.mode === 'reconnect') out.push(`# switch: disconnect, then at the login screen: ${loginLineMasked(profile, u)}`);
    else out.push('# as the logged-in user');
    for (const c of ch.commands) out.push(c.text);
  }
  if (plan.mode === 'su' && profile.su.logout) out.push(`# at the end: ${profile.su.logout} back to the first account`);
  if (plan.mode === 'reconnect' && profile.reconnect.restoreUser) out.push(`# at the end: log in again as ${profile.reconnect.restoreUser}`);
  return `${out.join('\n')}\n`;
}

// ---- run

export interface SendResult {
  ok: boolean;
  lines: string[];
  error?: string;
}
export interface UploadDeps {
  /** One command, quietly, with the game's reply lines (wpmu.session.capture). */
  send(text: string, o: { timeoutMs: number }): Promise<SendResult>;
  /** The launcher mode: run the profile's cobralaunch. Absent: that mode is not available. */
  exec?(spec: ExecSpec): Promise<ExecResult>;
  /** The reconnect mode: close the session and log in again. Absent: that mode is not available. */
  reconnect?(user: string, password: string, template: string): Promise<{ ok: boolean; error?: string }>;
  sleep?(ms: number): Promise<void>;
  now?(): number;
}

export type EntryKind = 'command' | 'switch' | 'verify' | 'chunk' | 'note';
export type EntryStatus = 'ok' | 'error' | 'skipped' | 'unverified';
export interface LogEntry {
  id: number;
  kind: EntryKind;
  text: string;
  user: string | null;
  origin?: Origin;
  status: EntryStatus;
  reply: string[];
  error?: string;
  ms: number;
}
export interface UploadResult {
  entries: LogEntry[];
  sent: number;
  ok: number;
  errors: number;
  skipped: number;
  /** stopped by an error (stop on error) */
  stopped: boolean;
  cancelled: boolean;
}
export interface RunControl {
  cancelled: boolean;
}
export interface RunOptions {
  profile: Profile;
  /** passwords asked for this run only (the profile's own are used too) */
  passwords?: Record<string, string>;
  onEntry?(e: LogEntry, done: number, total: number): void;
  control?: RunControl;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function runUpload(plan: UploadPlan, deps: UploadDeps, opts: RunOptions): Promise<UploadResult> {
  const { profile } = opts;
  const control = opts.control ?? { cancelled: false };
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? Date.now;
  const secrets = [...profile.users.map((u) => u.password), ...Object.values(opts.passwords ?? {})].filter((s): s is string => !!s);
  const scrub = (s: string): string => secrets.reduce((acc, p) => acc.split(p).join(MASK), s);
  const patterns = profile.errorPatterns.flatMap((p) => {
    try {
      return [new RegExp(p, 'i')];
    } catch {
      return [];
    }
  });
  const refusal = (lines: string[]): string | undefined => {
    for (const l of lines) if (patterns.some((re) => re.test(l))) return l.trim();
    return undefined;
  };

  const res: UploadResult = { entries: [], sent: 0, ok: 0, errors: 0, skipped: 0, stopped: false, cancelled: false };
  let id = 0;
  let done = 0;
  const record = (e: Omit<LogEntry, 'id'>): LogEntry => {
    const entry: LogEntry = { ...e, id: ++id, text: scrub(e.text), reply: e.reply.map(scrub), ...(e.error !== undefined ? { error: scrub(e.error) } : {}) };
    res.entries.push(entry);
    if (entry.kind === 'command' || entry.kind === 'chunk') {
      done++;
      if (entry.status === 'ok') res.ok++;
      else if (entry.status === 'error') res.errors++;
      else if (entry.status === 'skipped') res.skipped++;
    }
    opts.onEntry?.(entry, done, plan.total);
    return entry;
  };
  const skipRest = (from: number, ch: PlanChunk, why: string): void => {
    for (let i = from; i < ch.commands.length; i++) {
      record({ kind: 'command', text: ch.commands[i].text, user: ch.gameUser, origin: ch.commands[i].origin, status: 'skipped', reply: [], error: why, ms: 0 });
    }
  };
  const skipChunks = (from: number, why: string): void => {
    for (let c = from; c < plan.chunks.length; c++) skipRest(0, plan.chunks[c], why);
  };

  let lastSend = 0;
  const paced = async (): Promise<void> => {
    const wait = lastSend + profile.rateMs - now();
    if (lastSend && wait > 0) await sleep(wait);
  };
  const sendOne = async (text: string): Promise<{ r: SendResult; ms: number }> => {
    await paced();
    const t0 = now();
    let r: SendResult;
    try {
      r = await deps.send(text, { timeoutMs: profile.timeoutMs });
    } catch (e) {
      r = { ok: false, lines: [], error: e instanceof Error ? e.message : String(e) };
    }
    lastSend = now();
    return { r, ms: lastSend - t0 };
  };

  // ---- acting as another user
  let acting: string | null = null; // null: the account the session started as
  let baseName: string | undefined;
  let depth = 0; // @su levels entered

  const whoami = async (): Promise<string | undefined> => {
    const { r } = await sendOne(profile.su.whoami);
    return r.ok ? r.lines.map((l) => l.trim()).find((l) => l !== '') : undefined;
  };

  const suSwitch = async (user: string): Promise<string | null> => {
    if (acting !== null && sameName(acting, user)) return null;
    if (acting === null && baseName !== undefined && sameName(baseName, user)) return null;
    if (depth > 0 && profile.su.logout) {
      const { r, ms } = await sendOne(profile.su.logout);
      record({ kind: 'switch', text: profile.su.logout, user: null, status: r.ok ? 'ok' : 'error', reply: r.lines, ...(r.error ? { error: r.error } : {}), ms });
      if (!r.ok) return `could not leave the previous account: ${r.error ?? 'no answer'}`;
      depth--;
      acting = null;
      if (baseName !== undefined && sameName(baseName, user)) return null;
    }
    const line = suLine(profile, user);
    const { r, ms } = await sendOne(line);
    const bad = !r.ok ? (r.error ?? 'no answer') : refusal(r.lines) ?? r.lines.find((l) => /password:|no such player/i.test(l));
    record({ kind: 'switch', text: line, user, status: bad ? 'error' : 'ok', reply: r.lines, ...(bad ? { error: bad } : {}), ms });
    if (bad) return `${line}: ${bad}`;
    depth++;
    acting = user;
    if (profile.su.verify) {
      const t0 = now();
      const who = await whoami();
      const okName = who !== undefined && sameName(who, user);
      record({ kind: 'verify', text: profile.su.whoami, user, status: okName ? 'ok' : who === undefined ? 'unverified' : 'error', reply: who ? [who] : [], ...(okName ? {} : { error: who === undefined ? 'the game did not say who we are' : `logged in as ${who}, not ${user}` }), ms: now() - t0 });
      if (!okName) return who === undefined ? 'could not confirm the account after @su' : `after @su the game says we are ${who}, not ${user}`;
    }
    return null;
  };

  const suEnd = async (): Promise<void> => {
    while (depth > 0 && profile.su.logout) {
      const { r, ms } = await sendOne(profile.su.logout);
      record({ kind: 'switch', text: profile.su.logout, user: null, status: r.ok ? 'ok' : 'error', reply: r.lines, ...(r.error ? { error: r.error } : {}), ms });
      if (!r.ok) break;
      depth--;
    }
    acting = null;
  };

  const reconnectSwitch = async (user: string): Promise<string | null> => {
    if (acting !== null && sameName(acting, user)) return null;
    if (!deps.reconnect) return 'logging in again is not available in this client yet (docs/UMPP.md, "Reconnect")';
    const pw = passwordFor(profile, user, opts.passwords);
    if (!pw) return `no password for ${user}`;
    const t0 = now();
    let r: { ok: boolean; error?: string };
    try {
      r = await deps.reconnect(user, pw, profile.reconnect.login);
    } catch (e) {
      r = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    record({ kind: 'switch', text: `reconnect as ${user}: ${loginLineMasked(profile, user)}`, user, status: r.ok ? 'ok' : 'error', reply: [], ...(r.ok ? {} : { error: r.error ?? 'failed' }), ms: now() - t0 });
    if (!r.ok) return r.error ?? 'could not log in';
    acting = user;
    lastSend = 0;
    if (profile.su.verify) {
      const t1 = now();
      const who = await whoami();
      const okName = who !== undefined && sameName(who, user);
      record({ kind: 'verify', text: profile.su.whoami, user, status: okName ? 'ok' : who === undefined ? 'unverified' : 'error', reply: who ? [who] : [], ...(okName ? {} : { error: who === undefined ? 'the game did not say who we are' : `logged in as ${who}, not ${user}` }), ms: now() - t1 });
      if (!okName) return who === undefined ? 'could not confirm the account after logging in' : `logged in as ${who}, not ${user}`;
    }
    return null;
  };

  // ---- the run
  if (plan.chunks.length === 0) return res;
  if (plan.mode === 'launcher') {
    if (!deps.exec) {
      record({ kind: 'note', text: 'launcher', user: null, status: 'error', reply: [], error: 'running cobralaunch needs a host capability this client does not have yet (docs/host-exec.md)', ms: 0 });
      skipChunks(0, 'the launcher is not available');
      res.stopped = true;
      return res;
    }
    for (let c = 0; c < plan.chunks.length; c++) {
      const ch = plan.chunks[c];
      if (control.cancelled) {
        res.cancelled = true;
        skipChunks(c, 'cancelled');
        return res;
      }
      const spec = launcherSpec(profile, ch.gameUser ?? '', ch.commands.map((x) => x.text));
      const t0 = now();
      let r: ExecResult;
      try {
        r = await deps.exec(spec);
      } catch (e) {
        r = { ok: false, code: null, stdout: '', stderr: '', error: e instanceof Error ? e.message : String(e) };
      }
      const lines = `${r.stdout}${r.stderr}`.split('\n').filter((l) => l.trim() !== '');
      const refused = refusal(lines);
      // cobralaunch console: 2 cannot connect or refused, 3 timed out
      const bad = !r.ok ? (r.error ?? `exit ${r.code}`) : r.timedOut ? 'timed out' : r.code && r.code !== 0 ? `exit status ${r.code}` : refused ? `refused: ${refused}` : undefined;
      record({ kind: 'chunk', text: `${ch.gameUser}: ${ch.commands.length} command(s) through cobralaunch`, user: ch.gameUser, status: bad ? 'error' : 'ok', reply: lines, ...(bad ? { error: bad } : {}), ms: now() - t0 });
      res.sent += ch.commands.length;
      if (bad && profile.stopOnError) {
        res.stopped = true;
        skipChunks(c + 1, 'stopped after an error');
        return res;
      }
    }
    return res;
  }

  if (plan.mode === 'su' && profile.su.verify) baseName = await whoami();
  for (let c = 0; c < plan.chunks.length; c++) {
    const ch = plan.chunks[c];
    if (control.cancelled) {
      res.cancelled = true;
      skipChunks(c, 'cancelled');
      break;
    }
    if (ch.gameUser && plan.mode !== 'none') {
      const why = plan.mode === 'su' ? await suSwitch(ch.gameUser) : plan.mode === 'reconnect' ? await reconnectSwitch(ch.gameUser) : null;
      if (why) {
        skipRest(0, ch, `not sent: ${why}`);
        if (profile.stopOnError) {
          res.stopped = true;
          skipChunks(c + 1, 'stopped after an error');
          break;
        }
        continue;
      }
    }
    let halted = false;
    for (let i = 0; i < ch.commands.length; i++) {
      if (control.cancelled) {
        res.cancelled = true;
        skipRest(i, ch, 'cancelled');
        skipChunks(c + 1, 'cancelled');
        halted = true;
        break;
      }
      const cmd = ch.commands[i];
      const { r, ms } = await sendOne(cmd.text);
      res.sent++;
      const bad = !r.ok ? (r.error ?? 'no answer') : refusal(r.lines);
      record({ kind: 'command', text: cmd.text, user: ch.gameUser, origin: cmd.origin, status: bad ? 'error' : 'ok', reply: r.lines, ...(bad ? { error: bad } : {}), ms });
      if (bad && profile.stopOnError) {
        res.stopped = true;
        skipRest(i + 1, ch, 'stopped after an error');
        skipChunks(c + 1, 'stopped after an error');
        halted = true;
        break;
      }
    }
    if (halted) break;
  }
  if (plan.mode === 'su') await suEnd();
  if (plan.mode === 'reconnect' && profile.reconnect.restoreUser && !control.cancelled && deps.reconnect) {
    await reconnectSwitch(profile.reconnect.restoreUser);
  }
  return res;
}

export function summary(r: UploadResult): string {
  const parts = [`${r.ok} sent`];
  if (r.errors) parts.push(`${r.errors} with errors`);
  if (r.skipped) parts.push(`${r.skipped} not sent`);
  if (r.cancelled) parts.push('cancelled');
  else if (r.stopped) parts.push('stopped on an error');
  return parts.join(', ');
}
