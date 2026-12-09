import { describe, expect, it } from 'vitest';
import { parse } from '../src/lib/umpp/engine';
import { buildPlan, dryRun, loginLine, runUpload, passwordFor, MASK } from '../src/lib/umpp/uploader';
import type { ExecSpec, UploadDeps } from '../src/lib/umpp/uploader';
import { newProfile } from '../src/lib/umpp/profiles';
import type { Profile } from '../src/lib/umpp/profiles';
import { markerUser, splitByUser } from '../src/lib/umpp/markers';

const SRC = [
  'think before any marker',
  '\\COBRALAUNCH_USER: Root',
  'think as root',
  '@set me=SAFE',
  '\\COBRALAUNCH_USER: TASpace',
  '&FN.TEST Obj=[add(1,2)]',
  '  continued',
  '\\COBRALAUNCH_USER: Root',
  'think root again',
].join('\n');
const cmds = (src = SRC) => parse(src, { file: 'f.mush' }).commands;

/** A scripted game: who is logged in, an @su stack, what each user was sent. */
class FakeGame {
  user = 'Admin';
  stack: string[] = [];
  sent: { user: string; line: string }[] = [];
  suAllowed = new Set(['Root', 'TASpace']);
  passwords: Record<string, string> = { Root: 'rootpw', TASpace: 'spacepw', Admin: 'adminpw' };
  reconnects: string[] = [];
  now = 0;
  delays: number[] = [];

  deps(extra: Partial<UploadDeps> = {}): UploadDeps {
    return {
      now: () => this.now,
      sleep: async (ms) => {
        this.delays.push(ms);
        this.now += ms;
      },
      send: async (text) => {
        this.now += 5;
        this.sent.push({ user: this.user, line: text });
        const su = /^@su (\S+)$/.exec(text);
        if (su) {
          if (!this.suAllowed.has(su[1])) return { ok: true, lines: ['No such player.'] };
          this.stack.push(this.user);
          this.user = su[1];
          return { ok: true, lines: [`You are now ${su[1]}.`] };
        }
        if (text === 'LOGOUT') {
          this.user = this.stack.pop() ?? this.user;
          return { ok: true, lines: [`Back to ${this.user}.`] };
        }
        if (text === 'think [name(%#)]') return { ok: true, lines: [this.user] };
        if (text.includes('DENY')) return { ok: true, lines: ['Permission denied.'] };
        if (text.includes('HANG')) return { ok: false, lines: [], error: 'capture timed out waiting for the game' };
        return { ok: true, lines: ['Set.'] };
      },
      reconnect: async (user, password) => {
        this.reconnects.push(user);
        if (this.passwords[user] !== password) return { ok: false, error: 'Either that player does not exist, or has a different password.' };
        this.user = user;
        this.stack = [];
        return { ok: true };
      },
      ...extra,
    };
  }
}
const prof = (over: Partial<Profile> = {}): Profile => newProfile('p', 'P', { rateMs: 0, ...over });

describe('markers', () => {
  it('reads the account from a marker line, as cobradeploy.pl does', () => {
    expect(markerUser('\\COBRALAUNCH_USER: TASpace')).toBe('TASpace');
    expect(markerUser('\\COBRALAUNCH_USER:Root  ')).toBe('Root');
    expect(markerUser('\\USERNAME: Bob')).toBe('Bob');
    expect(markerUser('\\COBRALAUNCH_USER: Two Words')).toBeNull();
    expect(markerUser('think \\COBRALAUNCH_USER: x')).toBeNull();
    expect(markerUser('# \\COBRALAUNCH_USER: x')).toBeNull();
  });
  it('splits like cobradeploy.pl: markers open chunks, empty chunks go', () => {
    const ch = splitByUser(cmds());
    expect(ch.map((c) => [c.user, c.commands.map((x) => x.text)])).toEqual([
      [null, ['think before any marker']],
      ['Root', ['think as root', '@set me=SAFE']],
      ['TASpace', ['&FN.TEST Obj=[add(1,2)]continued']],
      ['Root', ['think root again']],
    ]);
    expect(splitByUser(cmds('\\COBRALAUNCH_USER: A\n\\COBRALAUNCH_USER: B\nthink x'))).toHaveLength(1);
  });
});

describe('plan and dry run', () => {
  it('mode none ignores the markers and says so', () => {
    const plan = buildPlan({ commands: cmds() }, prof());
    expect(plan.chunks).toHaveLength(1);
    expect(plan.total).toBe(5);
    expect(plan.problems[0].message).toMatch(/3 user marker/);
    expect(dryRun(plan, prof())).not.toContain('COBRALAUNCH_USER');
  });
  it('the launcher refuses code with no account, unless there is a default user', () => {
    const p = prof({ mode: 'launcher', launcher: { path: '/g/cobralaunch', gameDir: '/g', timeoutS: 30 } });
    expect(buildPlan({ commands: cmds() }, p).problems.some((x) => x.severity === 'error')).toBe(true);
    const ok = buildPlan({ commands: cmds() }, { ...p, defaultUser: 'Root' });
    expect(ok.problems.filter((x) => x.severity === 'error')).toEqual([]);
    expect(ok.chunks[0].user).toBe('Root');
  });
  it('strips a CRLF and refuses control characters', () => {
    const plan = buildPlan({ commands: parse('think a\r\nthink b\u0007c\n', { file: 'x' }).commands }, prof());
    expect(plan.chunks[0].commands.map((c) => c.text)).toEqual(['think a']);
    expect(plan.problems.filter((p) => p.severity === 'error')).toHaveLength(1);
  });
  it('a dry run never shows a password', () => {
    const p = prof({ mode: 'reconnect', users: [{ name: 'Root', password: 'rootpw' }, { name: 'TASpace', password: 'spacepw' }], reconnect: { login: 'connect {user} {password}', restoreUser: 'Root' } });
    const text = dryRun(buildPlan({ commands: cmds() }, p), p);
    expect(text).not.toContain('rootpw');
    expect(text).not.toContain('spacepw');
    expect(text).toContain(`connect Root ${MASK}`);
    expect(loginLine(p, 'Root', 'rootpw')).toBe('connect Root rootpw');
  });
  it('asks for the passwords it lacks', () => {
    const p = prof({ mode: 'reconnect', users: [{ name: 'Root', password: 'x' }] });
    expect(buildPlan({ commands: cmds() }, p).needPasswords).toEqual(['TASpace']);
    expect(buildPlan({ commands: cmds() }, p, { taspace: 'pw' }).needPasswords).toEqual([]);
    expect(passwordFor(p, 'ROOT')).toBe('x');
  });
  it('the su dry run lists the switches', () => {
    const p = prof({ mode: 'su' });
    const t = dryRun(buildPlan({ commands: cmds() }, p), p);
    expect(t).toContain('# switch: @su Root');
    expect(t).toContain('# switch: @su TASpace');
    expect(t).toContain('# at the end: LOGOUT');
  });
});

describe('upload as the logged-in user (mode 4)', () => {
  it('sends every command in order, one at a time, and logs the replies', async () => {
    const g = new FakeGame();
    const p = prof();
    const r = await runUpload(buildPlan({ commands: cmds() }, p), g.deps(), { profile: p });
    expect(g.sent.map((s) => s.line)).toEqual(['think before any marker', 'think as root', '@set me=SAFE', '&FN.TEST Obj=[add(1,2)]continued', 'think root again']);
    expect(g.sent.every((s) => s.user === 'Admin')).toBe(true);
    expect(r).toMatchObject({ ok: 5, errors: 0, stopped: false });
    expect(r.entries[0]).toMatchObject({ status: 'ok', reply: ['Set.'], origin: { file: 'f.mush', line: 1 } });
  });
  it('waits between commands (rate limit)', async () => {
    const g = new FakeGame();
    const p = prof({ rateMs: 200 });
    await runUpload(buildPlan({ commands: cmds('think a\nthink b\nthink c') }, p), g.deps(), { profile: p });
    expect(g.delays).toHaveLength(2);
    expect(g.delays.every((d) => d > 150 && d <= 200)).toBe(true);
  });
  it('stops on the first error and says what was not sent', async () => {
    const g = new FakeGame();
    const p = prof({ stopOnError: true });
    const r = await runUpload(buildPlan({ commands: cmds('think a\nthink DENY\nthink c\nthink d') }, p), g.deps(), { profile: p });
    expect(g.sent.map((s) => s.line)).toEqual(['think a', 'think DENY']);
    expect(r).toMatchObject({ ok: 1, errors: 1, skipped: 2, stopped: true });
    expect(r.entries[1]).toMatchObject({ status: 'error', error: 'Permission denied.' });
    expect(r.entries[2].status).toBe('skipped');
  });
  it('carries on past errors when told to', async () => {
    const g = new FakeGame();
    const p = prof({ stopOnError: false });
    const r = await runUpload(buildPlan({ commands: cmds('think a\nthink DENY\nthink HANG\nthink d') }, p), g.deps(), { profile: p });
    expect(g.sent).toHaveLength(4);
    expect(r).toMatchObject({ ok: 2, errors: 2, skipped: 0, stopped: false });
  });
  it('can be cancelled between commands', async () => {
    const g = new FakeGame();
    const p = prof();
    const control = { cancelled: false };
    const r = await runUpload(buildPlan({ commands: cmds('think a\nthink b\nthink c') }, p), g.deps(), {
      profile: p,
      control,
      onEntry: (e) => e.text === 'think a' && (control.cancelled = true),
    });
    expect(g.sent).toHaveLength(1);
    expect(r).toMatchObject({ cancelled: true, ok: 1, skipped: 2 });
  });
});

describe('@su (mode 2)', () => {
  it('switches, verifies, uploads as each account and returns to the first', async () => {
    const g = new FakeGame();
    const p = prof({ mode: 'su', defaultUser: '' });
    const r = await runUpload(buildPlan({ commands: cmds() }, p), g.deps(), { profile: p });
    const as = (u: string) => g.sent.filter((s) => s.user === u && !/^(@su|LOGOUT|think \[name)/.test(s.line)).map((s) => s.line);
    expect(as('Admin')).toEqual(['think before any marker']);
    expect(as('Root')).toEqual(['think as root', '@set me=SAFE', 'think root again']);
    expect(as('TASpace')).toEqual(['&FN.TEST Obj=[add(1,2)]continued']);
    expect(g.user).toBe('Admin');
    expect(g.stack).toEqual([]);
    expect(r.errors).toBe(0);
    // a switch to the next account leaves the previous one first, so @su levels never pile up
    expect(g.sent.map((s) => s.line).filter((l) => /^(@su|LOGOUT)/.test(l))).toEqual(['@su Root', 'LOGOUT', '@su TASpace', 'LOGOUT', '@su Root', 'LOGOUT']);
  });
  it('does not send the code when the account cannot be switched to', async () => {
    const g = new FakeGame();
    g.suAllowed.delete('TASpace');
    const p = prof({ mode: 'su', stopOnError: true });
    const r = await runUpload(buildPlan({ commands: cmds() }, p), g.deps(), { profile: p });
    expect(g.sent.some((s) => s.line.startsWith('&FN.TEST'))).toBe(false);
    expect(g.sent.some((s) => s.line === 'think root again')).toBe(false);
    expect(r.stopped).toBe(true);
    expect(g.user).toBe('Admin');
  });
  it('refuses to send as the wrong account (verify)', async () => {
    const g = new FakeGame();
    const base = g.deps();
    const deps: UploadDeps = { ...base, send: async (t, o) => (t === 'think [name(%#)]' && g.user === 'TASpace' ? { ok: true, lines: ['Someone'] } : base.send(t, o)) };
    const p = prof({ mode: 'su', stopOnError: false });
    const r = await runUpload(buildPlan({ commands: cmds() }, p), deps, { profile: p });
    expect(g.sent.some((s) => s.line.startsWith('&FN.TEST'))).toBe(false);
    expect(r.entries.find((e) => e.kind === 'verify' && e.status === 'error')?.error).toMatch(/Someone/);
  });
  it('uses the template from the profile and never sends a password', async () => {
    const g = new FakeGame();
    const p = prof({ mode: 'su', su: { command: '@sudo {user}', logout: '', verify: false, whoami: 'x' }, users: [{ name: 'Root', password: 'rootpw' }] });
    const deps = g.deps();
    const send = deps.send;
    deps.send = async (t, o) => (t.startsWith('@sudo') ? (g.sent.push({ user: g.user, line: t }), (g.user = t.slice(6)), { ok: true, lines: ['ok'] }) : send(t, o));
    await runUpload(buildPlan({ commands: cmds('\\COBRALAUNCH_USER: Root\nthink x') }, p), deps, { profile: p });
    expect(g.sent[0].line).toBe('@sudo Root');
    expect(g.sent.some((s) => s.line.includes('rootpw'))).toBe(false);
  });
});

describe('log in again (mode 3)', () => {
  const users = [{ name: 'Root', password: 'rootpw' }, { name: 'TASpace', password: 'spacepw' }];
  it('logs in as each account, uploads, and restores the first', async () => {
    const g = new FakeGame();
    const p = prof({ mode: 'reconnect', users, reconnect: { login: 'connect {user} {password}', restoreUser: 'Admin' } });
    g.passwords.Admin = 'adminpw';
    const r = await runUpload(buildPlan({ commands: cmds() }, p, { Admin: 'adminpw' }), g.deps(), { profile: p, passwords: { Admin: 'adminpw' } });
    expect(g.reconnects).toEqual(['Root', 'TASpace', 'Root', 'Admin']);
    expect(g.sent.filter((s) => s.user === 'TASpace' && s.line.startsWith('&FN')).length).toBe(1);
    expect(r.errors).toBe(0);
    expect(g.user).toBe('Admin');
  });
  it('a wrong password stops the run before any code is sent as that account, and is not logged', async () => {
    const g = new FakeGame();
    g.passwords.Root = 'different';
    const p = prof({ mode: 'reconnect', users });
    const r = await runUpload(buildPlan({ commands: cmds() }, p), g.deps(), { profile: p });
    expect(r.stopped).toBe(true);
    expect(g.sent.some((s) => s.line === 'think as root')).toBe(false);
    expect(JSON.stringify(r)).not.toContain('rootpw');
    expect(JSON.stringify(r)).not.toContain('spacepw');
  });
  it('scrubs a password a game echoes back', async () => {
    const g = new FakeGame();
    const base = g.deps();
    const p = prof({ mode: 'none', users: [{ name: 'Root', password: 'hunter2' }] });
    const r = await runUpload(buildPlan({ commands: cmds('think x') }, p), { ...base, send: async () => ({ ok: true, lines: ['you typed hunter2'] }) }, { profile: p });
    expect(JSON.stringify(r)).not.toContain('hunter2');
  });
  it('says so when the client cannot log in again', async () => {
    const g = new FakeGame();
    const p = prof({ mode: 'reconnect', users });
    const d = g.deps();
    delete d.reconnect;
    const r = await runUpload(buildPlan({ commands: cmds() }, p), d, { profile: p });
    expect(r.errors).toBe(0);
    expect(r.entries.some((e) => /not available in this client/.test(e.error ?? ''))).toBe(true);
    expect(r.skipped).toBeGreaterThan(0);
    expect(g.sent).toHaveLength(1); // only the code before the first marker
  });
});

describe('cobralaunch (mode 1)', () => {
  const p = prof({ mode: 'launcher', launcher: { path: '/games/c/cobralaunch', gameDir: '/games/c/game', timeoutS: 30 } });
  it('runs one console per account chunk with the commands on stdin, like cobradeploy.pl', async () => {
    const specs: ExecSpec[] = [];
    const deps: UploadDeps = {
      send: async () => ({ ok: false, lines: [], error: 'must not be used' }),
      exec: async (s) => (specs.push(s), { ok: true, code: 0, stdout: 'done\n', stderr: '' }),
    };
    const src = '\\COBRALAUNCH_USER: Root\nthink a\n\\COBRALAUNCH_USER: TASpace\nthink b\nthink c\n';
    const r = await runUpload(buildPlan({ commands: cmds(src) }, p), deps, { profile: p });
    expect(specs.map((s) => [s.path, s.args, s.stdin])).toEqual([
      ['/games/c/cobralaunch', ['console', '--user', 'Root', '--timeout', '30', '--socket', '/games/c/game/cobraipc.sock'], 'think a\n'],
      ['/games/c/cobralaunch', ['console', '--user', 'TASpace', '--timeout', '30', '--socket', '/games/c/game/cobraipc.sock'], 'think b\nthink c\n'],
    ]);
    expect(r).toMatchObject({ errors: 0, sent: 3 });
  });
  it('stops after a refusal in the reply, or a failing exit status', async () => {
    let n = 0;
    const deps: UploadDeps = { send: async () => ({ ok: true, lines: [] }), exec: async () => (n++ === 0 ? { ok: true, code: 0, stdout: 'Permission denied.\n', stderr: '' } : { ok: true, code: 0, stdout: '', stderr: '' }) };
    const src = '\\COBRALAUNCH_USER: Root\nthink a\n\\COBRALAUNCH_USER: TASpace\nthink b\n';
    const r = await runUpload(buildPlan({ commands: cmds(src) }, p), deps, { profile: p });
    expect(n).toBe(1);
    expect(r.stopped).toBe(true);
    expect(r.entries[0].error).toMatch(/refused: Permission denied/);
    const d2: UploadDeps = { send: deps.send, exec: async () => ({ ok: true, code: 2, stdout: '', stderr: 'cannot connect' }) };
    expect((await runUpload(buildPlan({ commands: cmds(src) }, p), d2, { profile: p })).entries[0].error).toBe('exit status 2');
  });
  it('is reported as unavailable without the host capability', async () => {
    const r = await runUpload(buildPlan({ commands: cmds('\\COBRALAUNCH_USER: Root\nthink a') }, p), { send: async () => ({ ok: true, lines: [] }) }, { profile: p });
    expect(r.entries[0].error).toMatch(/host capability/);
    expect(r.skipped).toBe(1);
  });
});
