// SPDX-License-Identifier: GPL-3.0-or-later
// The UMPP upload operations (src/ops/upload.ts) over the scripted game, with a fake host.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../editor-common/tests/game.ts';
import { createOfflineEditor } from '../src/ops/index.ts';
import type { UmppHost } from '../src/ops/index.ts';

const withHost = (sim: Sim, host: UmppHost) => createOfflineEditor({ capture: sim.capture }, host).ops;

test('umppSend sends one command quietly and returns the game reply', async () => {
  const sim = new Sim();
  sim.db['#123'].attrs.X = 'y';
  const ops = withHost(sim, {});
  const r = await ops.umppSend('s', '&NEW #123=hello', 2000);
  assert.deepEqual(r, { ok: true, lines: ['Set.'] });
  assert.equal(sim.db['#123'].attrs.NEW, 'hello');
  const bad = await ops.umppSend('s', '&NEW #999=x', 2000);
  assert.deepEqual(bad.lines, ["I don't see that here."]);
  assert.equal(bad.ok, true); // the reply is the uploader's to judge
  sim.clean?.();
});

test('umppSend refuses what the connection cannot carry', async () => {
  const sim = new Sim();
  const ops = withHost(sim, {});
  assert.equal((await ops.umppSend('s', 'a\nb', 2000)).ok, false);
  assert.equal((await ops.umppSend('s', '', 2000)).ok, false);
});

test('capabilities say what the host offers', async () => {
  const sim = new Sim();
  assert.deepEqual(await withHost(sim, {}).umppCapabilities('s'), { ok: true, exec: false, reconnect: false, readFile: false, profiles: 'none', character: '' });
  const full = await withHost(sim, {
    character: () => 'Admin',
    profiles: { kind: 'shared', load: async () => undefined, save: async () => {} },
    readFile: async () => undefined,
    exec: async () => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false }),
    reconnect: async () => {},
  }).umppCapabilities('s');
  assert.deepEqual(full, { ok: true, exec: true, reconnect: true, readFile: true, profiles: 'shared', character: 'Admin' });
});

test('profiles load, save and set aside through the host', async () => {
  const sim = new Sim();
  let text: string | undefined;
  const aside: string[] = [];
  const ops = withHost(sim, { profiles: { kind: 'file', load: async () => text, save: async (t) => void (text = t), aside: async (t) => void aside.push(t) } });
  assert.deepEqual(await ops.umppProfilesLoad('s'), { ok: true, text: '', exists: false });
  assert.equal((await ops.umppProfilesSave('s', '{"a":1}')).ok, true);
  assert.deepEqual(await ops.umppProfilesLoad('s'), { ok: true, text: '{"a":1}', exists: true });
  await ops.umppProfilesAside('s', 'broken');
  assert.deepEqual(aside, ['broken']);
  const none = withHost(sim, {});
  assert.equal((await none.umppProfilesSave('s', 'x')).code, 'unsupported');
});

test('exec is refused without the capability, for a relative path, and passes the spec through', async () => {
  const sim = new Sim();
  const spec = { path: '/g/cobralaunch', args: ['console', '--user', 'Root'], stdin: 'think a\n', cwd: '/g', timeoutMs: 1000 };
  assert.equal((await withHost(sim, {}).umppExec('s', spec)).code, 'unsupported');
  const seen: unknown[] = [];
  const ops = withHost(sim, { exec: async (s) => (seen.push(s), { exitCode: 0, stdout: 'ok\n', stderr: '', timedOut: false }) });
  assert.equal((await ops.umppExec('s', { ...spec, path: 'cobralaunch' })).code, 'denied');
  const r = await ops.umppExec('s', spec);
  assert.equal(r.ok, true);
  assert.equal(r.stdout, 'ok\n');
  assert.deepEqual(seen, [spec]);
  const denied = withHost(sim, { exec: async () => { throw new Error('permission denied'); } });
  assert.equal((await denied.umppExec('s', spec)).code, 'denied');
});

test('a failing reconnect never repeats the password', async () => {
  const sim = new Sim();
  const ops = withHost(sim, { reconnect: async (_u, pw) => { throw new Error(`login refused for ${pw}`); } });
  const r = await ops.umppReconnect('s', 'Root', 'hunter2');
  assert.equal(r.ok, false);
  assert.ok(!r.error!.includes('hunter2'));
  assert.equal((await withHost(sim, {}).umppReconnect('s', 'Root', 'x')).code, 'unsupported');
});

test('reconnect hands the profile login line to the host', async () => {
  const sim = new Sim();
  const seen: unknown[][] = [];
  const ops = withHost(sim, { reconnect: async (...a: unknown[]) => void seen.push(a) });
  await ops.umppReconnect('s', 'Root', 'pw', 'cd {user} {password}');
  await ops.umppReconnect('s', 'Root', 'pw');
  assert.deepEqual(seen, [['s', 'Root', 'pw', 'cd {user} {password}'], ['s', 'Root', 'pw', '']]);
});

test('readFile reports found and not found', async () => {
  const sim = new Sim();
  const ops = withHost(sim, { readFile: async (p) => (p === '/a/b.inc' ? 'think b' : undefined) });
  assert.deepEqual(await ops.umppReadFile('s', '/a/b.inc'), { ok: true, found: true, text: 'think b' });
  assert.deepEqual(await ops.umppReadFile('s', '/a/c.inc'), { ok: true, found: false, text: '' });
});
