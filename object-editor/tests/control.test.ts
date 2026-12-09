// SPDX-License-Identifier: GPL-3.0-or-later
// squatClientDaemon mushobj_ctl_test.go.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, ctlSim } from './fakes.ts';

test('resolve object', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  ctlSim(sim, {}, {}, { Widget: ['#123'], Dup: ['#10', '#123'] });
  for (const [t, dbref, name] of [['#123', '#123', 'Test Widget'], ['me', '#123', 'Test Widget'], ['here', '#123', 'Test Widget'], ['Widget', '#123', 'N#123'], ['  me  ', '#123', 'Test Widget']])
    assert.deepEqual(await ops.editResolve('s', t), { ok: true, dbref, name }, t);
  assert.equal((await ops.editResolve('s', '#999')).code, 'no_such_object');
  assert.equal((await ops.editResolve('s', 'Nobody')).code, 'no_such_object');
  const dup = await ops.editResolve('s', 'Dup');
  assert.equal(dup.code, 'ambiguous');
  assert.equal(dup.error, 'engine: more than one object matches: Dup');
  sim.clean();
});

test('resolve injection', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  for (const bad of ['x],think pwned[', 'a;b', 'a\nb', '[num(me)]', '', '#12x', 'a=b', '100%'])
    assert.equal((await ops.editResolve('s', bad)).code, 'invalid', bad);
  assert.deepEqual(sim.log, []);
});

test('controls', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  ctlSim(sim, { '#123': '1', '#200': '0', '#10': '#-1 FUNCTION (CONTROLS) NOT FOUND' });
  for (const [d, want] of [['#123', 'true'], ['#200', 'false'], ['#10', 'unknown']])
    assert.deepEqual(await ops.editControls('s', d), { ok: true, controls: want }, d);
  assert.equal((await ops.editControls('s', 'a;b')).code, 'invalid');
  sim.clean();
});

test('controls falls back to equal owners', async () => {
  const sim = new Sim();
  ctlSim(sim, { '#123': 'Huh?' });
  assert.equal((await sim.editor().ops.editControls('s', '#123')).controls, 'true');
});

test('attribute info', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  ctlSim(sim, {}, { '#123/DESC': ['v', 'visual', '#45'], '#123/PROT': ['+S', 'locked safe', '#1'] });
  assert.deepEqual(await ops.editAttrInfo('s', '#123', 'DESC'), { ok: true, known: true, flags: 'v', flagNames: 'visual', owner: '#45', writable: 'unknown' });
  const p = await ops.editAttrInfo('s', '#123', 'PROT');
  assert.equal(p.writable, 'false');
  assert.equal(p.flagNames, 'locked safe');
  assert.deepEqual(await ops.editAttrInfo('s', '#123', 'NOPE'), { ok: true, known: false, flags: '', flagNames: '', owner: '', writable: 'unknown' });
  assert.equal((await ops.editAttrInfo('s', '#123', 'A/B')).code, 'invalid');
  sim.clean();
});
