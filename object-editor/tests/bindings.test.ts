// SPDX-License-Identifier: GPL-3.0-or-later
// squatClient internal/app/{edit,edit2,props}_test.go, and what the TypeScript adds around the
// capture: the per-call time limit, the queue and the accept expressions.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGame, Sim } from './fakes.ts';
import { createEditor, ops as defaultOps, type CaptureFn, type Timers } from '../src/ops/index.ts';
import { CHATTER, anyCase, failurePatterns, failureRegex, isChatter, markerLine } from '../../editor-common/ops/capture.ts';

test('editor text with real newlines is stored with %r', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  assert.deepEqual(await ops.editSaveAttr('s', '#123', 'DESC', 'new one\nnew two'), { ok: true });
  assert.equal(sim.db['#123'].attrs.DESC, 'new one%rnew two');
  const amb = await ops.editSaveAttr('s', '#123', 'DESC', '100%\nx');
  assert.equal(amb.code, 'unsafe_value');
});

test('error shapes carry every field', async () => {
  const { ops } = new Sim().editor();
  assert.deepEqual(await ops.editFetchObject('ghost', '#123'), {
    ok: false, code: 'no_session', error: 'engine: no such session',
    dbref: '', name: '', type: '', owner: '', flags: '', location: '', attrs: [],
  });
  assert.equal((await ops.editSaveAttr('ghost', '#123', 'DESC', 'x')).code, 'no_session');
  const c = await ops.editControls('ghost', '#200');
  assert.equal(c.code, 'no_session');
  assert.equal(c.controls, 'unknown');
  const d = await ops.editDetails('ghost', '#123');
  assert.equal(d.code, 'no_session');
  assert.deepEqual(d.details.flags, []);
  assert.equal((await ops.editSearchRooms('ghost', 'x')).items.length, 0);
  assert.equal((await ops.editTestLock('ghost', '#1', 'Basic', 'a;b')).result, 'unknown');
  assert.equal((await ops.editSetAttrLock('ghost', '#1', 'A', true)).locked, 'unknown');
});

test('the default ops use wpmu.session.capture', async () => {
  const g = new PGame();
  assert.equal((await defaultOps.editDetails('any', '#123')).code, 'no_session');
  (globalThis as any).wpmu = { session: { capture: g.capture } };
  try {
    assert.equal((await defaultOps.editDetails('any', '#123')).details.name, 'Widget');
  } finally {
    delete (globalThis as any).wpmu;
  }
});

test('capture rejections map to codes', async () => {
  for (const [message, code] of [
    ['capture timed out waiting for the game', 'timeout'],
    ['the session ended during the capture', 'session_ended'],
    ['invalid capture input: token', 'invalid'],
    ['no session', 'no_session'],
    ['capture is not available in this client', 'error'],
    ['permission denied: session:capture', 'error'],
  ]) {
    const { ops } = createEditor({ capture: () => Promise.reject(new Error(message)) });
    assert.equal((await ops.editFetchObject('s', '#1')).code, code, message);
  }
});

test('one capture at a time, and a call that gives up while queued sends nothing', async () => {
  let now = 0;
  const pending: { fn: () => void; at: number; id: number }[] = [];
  let ids = 0;
  const timers: Timers = {
    now: () => now,
    setTimeout: (fn, ms) => (pending.push({ fn, at: now + ms, id: ++ids }), ids),
    clearTimeout: (h) => {
      const i = pending.findIndex((t) => t.id === h);
      if (i >= 0) pending.splice(i, 1);
    },
  };
  const advance = async (ms: number) => {
    now += ms;
    for (const t of pending.filter((t) => t.at <= now)) {
      timers.clearTimeout(t.id);
      t.fn();
    }
    await new Promise((r) => setImmediate(r));
  };
  const calls: (() => void)[] = [];
  const capture: CaptureFn = () => new Promise((resolve) => calls.push(() => resolve([])));
  const { ops } = createEditor({ capture, timers });
  const a = ops.editFetchAttr('s', '#1', 'A'); // 12 s budget
  const b = ops.editFetchAttr('s', '#1', 'B');
  await advance(0);
  assert.equal(calls.length, 1, 'the second waits its turn');
  await advance(12000);
  assert.equal((await a).code, 'timeout');
  assert.equal((await a).error, 'context deadline exceeded');
  assert.equal((await b).code, 'timeout');
  calls[0]();
  await advance(0);
  assert.equal(calls.length, 1, 'the abandoned call was never sent');
  const c = ops.editFetchAttr('s', '#1', 'C');
  await advance(0);
  assert.equal(calls.length, 2, 'the queue moves on');
  calls[1]();
  assert.equal((await c).code, 'bad_reply');
});

test('accept expressions agree with the reference predicates', () => {
  const re = new RegExp(failureRegex);
  for (const p of failurePatterns) {
    assert.ok(re.test(`xx ${p} yy`), p);
    assert.ok(re.test(p.toUpperCase()), p);
  }
  for (const s of ['Set.', 'Flag set.', 'Bob pages: hi', 'Huhh']) assert.ok(!re.test(s), s);
  assert.equal(anyCase('a?#-1'), '[aA]\\?#-1');
  assert.ok(CHATTER.startsWith('(?i)'));
  for (const s of ['[Public] Bob: hi', '<OOC> x', 'Bob says, "x"', 'Bob pages: x', 'Ann has arrived.', 'From afar, Bob waves.'])
    assert.ok(isChatter(s), s);
  for (const s of ['Flag set.', 'Permission denied.', "Warning 'exit-unlinked' for Back(#301).", 'Set.'])
    assert.ok(!isChatter(s), s);
  assert.equal(markerLine('think %s', 'x'), 'think x');
  assert.equal(markerLine('@pemit me=', 'x'), '@pemit me=x');
});

test('a game that needs @pemit as its marker', async () => {
  const sim = new Sim();
  const { ops } = sim.editor({ marker: '@pemit me=%s' });
  assert.equal((await ops.editFetchObject('s', '#123')).name, 'Test Widget');
  assert.ok(sim.log.every((c) => c.startsWith('@pemit me=SQUATCAP-')));
});
