import { describe, expect, it } from 'vitest';
import { parse } from '../src/lib/umpp/engine';
import { parseWithFiles } from '../src/lib/umpp/resolve';
import { collectUsers } from '../src/lib/umpp/markers';
import { buildPlan, dryRun, runUpload, MASK } from '../src/lib/umpp/uploader';
import type { ExecSpec, UploadDeps } from '../src/lib/umpp/uploader';
import { gameNameFor, newProfile, parseProfiles, redacted, serializeProfiles, defaultProfiles } from '../src/lib/umpp/profiles';
import type { Profile } from '../src/lib/umpp/profiles';

const SRC = ['think pre', '\\COBRALAUNCH_USER: Root', 'think a', '#include "inc.minc"', '\\COBRALAUNCH_USER: taspace', 'think b'].join('\n');
const INC = ['\\COBRALAUNCH_USER: TASpace', 'think from include', '\\COBRALAUNCH_USER: Zed', 'think z'].join('\n');
const parsed = () => parse(SRC, { file: 'm.mush', readFile: (p) => (p === 'inc.minc' ? INC : undefined) });
const prof = (over: Partial<Profile> = {}): Profile => newProfile('p', 'P', { rateMs: 0, ...over });
const users = [{ name: 'Root' }, { name: 'TASpace', gameName: 'TASpace_test', password: 'sekrit' }, { name: 'Zed', gameName: 'Zed2', password: 'zpw' }];

function deps(sent: string[], reconnects: string[] = [], execs: ExecSpec[] = []): UploadDeps {
  let user = 'Admin';
  return {
    sleep: async () => undefined,
    send: async (t) => {
      sent.push(t);
      const su = /^@su (\S+)$/.exec(t);
      if (su) {
        user = su[1];
        return { ok: true, lines: [`You are now ${su[1]} sekrit`] };
      }
      if (t === 'think [name(%#)]') return { ok: true, lines: [user] };
      return { ok: true, lines: ['Set.'] };
    },
    reconnect: async (u, pw) => (reconnects.push(`${u}:${pw}`), (user = u), { ok: true }),
    exec: async (s) => (execs.push(s), { ok: true, code: 0, stdout: 'ok sekrit', stderr: '' }),
  };
}

describe('script users', () => {
  it('collects every marker, includes too, once each, plus the default user', () => {
    expect(collectUsers(parsed().commands)).toEqual(['Root', 'TASpace', 'Zed']);
    expect(collectUsers(parsed().commands, undefined, 'Boss')).toEqual(['Root', 'TASpace', 'Zed', 'Boss']);
    expect(collectUsers(parsed().commands, undefined, 'root')).toEqual(['Root', 'TASpace', 'Zed']);
  });
  it('collects through files supplied by the workbench resolver', async () => {
    const r = await parseWithFiles(SRC, { file: 'm.mush' }, { 'inc.minc': INC });
    expect(collectUsers(r.commands)).toContain('Zed');
  });
  it('honours the profile marker pattern', () => {
    const r = parse('@@ x\nWHO= Bob\nthink 1\n', { file: 'x' });
    expect(collectUsers(r.commands, '^WHO= (\\S+)$')).toEqual(['Bob']);
  });
});

describe('mapping in a profile', () => {
  it('migrates version 1 (users without a game name keep working) and round-trips version 2', () => {
    const v1 = JSON.stringify({ version: 1, activeId: 'a', profiles: [{ id: 'a', name: 'A', mode: 'su', users: [{ name: 'Root', password: 'pw' }] }] });
    const l = parseProfiles(v1);
    expect(l.migrated).toBe(true);
    expect(l.data.version).toBe(2);
    const p = l.data.profiles[0];
    expect(p.users).toEqual([{ name: 'Root', password: 'pw' }]);
    expect(gameNameFor(p, 'root')).toBe('root');
    const f = { ...l.data, profiles: [{ ...p, users }] };
    expect(parseProfiles(serializeProfiles(f)).data).toEqual(f);
    expect(parseProfiles(serializeProfiles(f)).migrated).toBe(false);
  });
  it('each profile has its own mapping', () => {
    const a = prof({ mode: 'su', users });
    const b = prof({ mode: 'su', users: [{ name: 'TASpace', gameName: 'Other' }] });
    expect(gameNameFor(a, 'TASpace')).toBe('TASpace_test');
    expect(gameNameFor(b, 'TASpace')).toBe('Other');
  });
});

describe('every mode uses the mapped name', () => {
  it('@su sends the game name', async () => {
    const sent: string[] = [];
    const p = prof({ mode: 'su', users, su: { command: '@su {user}', logout: 'LOGOUT', verify: true, whoami: 'think [name(%#)]' } });
    const plan = buildPlan(parsed(), p);
    expect(plan.chunks.map((c) => [c.user, c.gameUser])).toEqual([[null, null], ['Root', 'Root'], ['TASpace', 'TASpace_test'], ['Zed', 'Zed2'], ['taspace', 'TASpace_test']]);
    const r = await runUpload(plan, deps(sent), { profile: p });
    expect(sent).toContain('@su TASpace_test');
    expect(sent).toContain('@su Zed2');
    expect(sent).not.toContain('@su taspace');
    expect(r.errors).toBe(0);
  });
  it('reconnect logs in as the game name with its password', async () => {
    const sent: string[] = [];
    const rc: string[] = [];
    const p = prof({ mode: 'reconnect', users, reconnect: { login: 'connect {user} {password}', restoreUser: '' }, su: { command: '', logout: '', verify: false, whoami: 'x' } });
    const plan = buildPlan(parsed(), p, { Root: 'rp' });
    await runUpload(plan, deps(sent, rc), { profile: p, passwords: { Root: 'rp' } });
    expect(rc).toEqual(['Root:rp', 'TASpace_test:sekrit', 'Zed2:zpw', 'TASpace_test:sekrit']);
  });
  it('the launcher gets the game name', async () => {
    const execs: ExecSpec[] = [];
    const p = prof({ mode: 'launcher', users, launcher: { path: '/g/cobralaunch', gameDir: '/g', timeoutS: 30 }, defaultUser: 'Root' });
    await runUpload(buildPlan(parsed(), p), deps([], [], execs), { profile: p });
    expect(execs.map((e) => e.args[2])).toEqual(['Root', 'TASpace_test', 'Zed2', 'TASpace_test']);
  });
  it('mode 4 ignores the table', () => {
    const p = prof({ mode: 'none', users });
    const plan = buildPlan(parsed(), p);
    expect(plan.mapping).toEqual([]);
    expect(plan.chunks.every((c) => c.gameUser === null)).toBe(true);
    expect(dryRun(plan, p)).toContain('not used in this mode');
  });
});

describe('dry run and flags', () => {
  it('shows script -> game for each part and flags what is missing, before anything is sent', () => {
    const p = prof({ mode: 'reconnect', users: [{ name: 'taspace', gameName: 'TASpace_test' }] });
    const plan = buildPlan(parsed(), p);
    const out = dryRun(plan, p);
    expect(out).toContain('taspace -> TASpace_test');
    expect(out).toContain('part as taspace -> TASpace_test');
    expect(out).toContain('Root -> Root (no mapping saved) (PASSWORD MISSING)');
    expect(plan.needPasswords).toEqual(['Root', 'TASpace_test', 'Zed']);
    expect(plan.problems.some((x) => /no game username is set for Zed/.test(x.message))).toBe(true);
    expect(plan.problems.some((x) => /no password for Zed/.test(x.message))).toBe(true);
    // a password given for the run clears the flag
    expect(buildPlan(parsed(), p, { Root: 'a', TASpace_test: 'b', Zed: 'c' }).needPasswords).toEqual([]);
  });
  it('an empty game name is an error and the part is not planned', () => {
    const p = prof({ mode: 'su', users: [{ name: 'Root', gameName: '' }] });
    const plan = buildPlan(parsed(), p);
    expect(plan.problems.some((x) => x.severity === 'error' && /game username for Root is empty/.test(x.message))).toBe(true);
    expect(plan.chunks.some((c) => c.user === 'Root')).toBe(false);
  });
  it('never prints or logs a password', async () => {
    const p = prof({ mode: 'reconnect', users, reconnect: { login: 'connect {user} {password}', restoreUser: '' }, su: { command: '', logout: '', verify: false, whoami: 'x' } });
    const plan = buildPlan(parsed(), p, { Root: 'rootpw' });
    expect(dryRun(plan, p)).not.toMatch(/sekrit|zpw|rootpw/);
    expect(JSON.stringify(redacted({ ...defaultProfiles(), profiles: [p] }))).not.toMatch(/sekrit|zpw/);
    const r = await runUpload(plan, { ...deps([]), send: async () => ({ ok: true, lines: ['echo sekrit zpw rootpw'] }) }, { profile: p, passwords: { Root: 'rootpw' } });
    expect(JSON.stringify(r.entries)).not.toMatch(/sekrit|zpw|rootpw/);
    expect(JSON.stringify(r.entries)).toContain(MASK);
  });
});
