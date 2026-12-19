// SPDX-License-Identifier: GPL-3.0-or-later
// squatClientDaemon mushobj_test.go.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from './fakes.ts';
import { compressEscapes, expandEscapes } from '../src/ops/escapes.ts';
import { fetchAttr, fetchObject, saveAttr } from '../src/ops/object.ts';
import { isKind, type Kind } from '../../editor-common/ops/errors.ts';

const rejectsKind = (p: Promise<unknown>, kind: Kind, what = '') =>
  assert.rejects(p, (e) => isKind(e, kind) || assert.fail(`${what}: want ${kind}, got ${e}`));

test('fetch object', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  assert.deepEqual(await ops.editFetchObject('s', '#123'), {
    ok: true, dbref: '#123', name: 'Test Widget', owner: '#45', flags: 'WD', type: 'THING', location: '#10',
    attrs: ['CMD', 'DESC', 'EMPTY', 'MULTI', 'REALNL'].map((name) => ({ name })),
  });
  assert.equal((await ops.editFetchObject('s', 'me')).dbref, '#123');
  const room = await ops.editFetchObject('s', '#10');
  assert.equal(room.location, '');
  assert.equal(room.type, 'ROOM');
  assert.deepEqual(room.attrs, []);
  sim.clean();
});

test('fetch object errors', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  let r = await ops.editFetchObject('s', '#999');
  assert.equal(r.code, 'no_such_object');
  assert.equal(r.error, 'engine: no such object: #-1 NO MATCH');
  // the game answers the data command with an unprefixed error
  sim.override = (cmd) => (cmd.includes('-O:') ? ['Huh?  (Type "help" for help.)'] : null);
  assert.equal((await ops.editFetchObject('s', '#123')).code, 'bad_reply');
  sim.override = undefined;
  // a game without think never echoes our markers: timeout, nothing leaks
  const bogus = sim.editor({ marker: 'bogus %s' });
  r = await bogus.ops.editFetchObject('s', '#123');
  assert.equal(r.code, 'timeout');
  assert.equal(r.error, 'engine: capture timed out waiting for the game');
  sim.clean();
});

test('fetch attribute', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  const cases: [string, string, boolean][] = [
    ['DESC', 'A shiny widget.', true],
    ['MULTI', 'line one%rline two%tindented', true],
    ['REALNL', 'first\nsecond', true],
    ['EMPTY', '', true],
    ['CMD', '$go:@pemit %#=ok;@pemit %#=again', true],
    ['NOPE', '', false],
    ['desc', 'A shiny widget.', true],
  ];
  for (const [attr, value, exists] of cases) {
    const a = await ops.editFetchAttr('s', '#123', attr);
    assert.deepEqual(a, { ok: true, dbref: '#123', name: attr, exists, value, editable: expandEscapes(value) });
  }
  assert.equal((await ops.editFetchAttr('s', '#123', 'MULTI')).editable, 'line one\nline two\tindented');
  assert.equal((await ops.editFetchAttr('s', '#200', 'SECRET')).code, 'permission');
  assert.equal((await ops.editFetchAttr('s', '#999', 'DESC')).code, 'no_such_object');
  sim.clean();
});

test('save attribute', async () => {
  const sim = new Sim();
  const save = (v: string) => saveAttr(sim.call(), '#123', 'NEWATTR', v);
  for (const v of ['plain', 'with%rescape', 'a, b (c) [d]', '50%% done', '$x:@pemit %#=hi', 'tab\there', '{braced}',
    'semi;colon;{ok}', 'back\\{escaped', 'x;y}', '}{;', 'a;{b', 'a;\\',
    '[format(figure,u,a,b,left,wrap({top; bottom.},48))]']) {
    await save(v);
    assert.equal(sim.db['#123'].attrs.NEWATTR, v);
  }
  // the game drops leading and trailing spaces: reported, not hidden
  for (const v of ['  padded', 'trailing  ']) await rejectsKind(save(v), 'saveMismatch', v);
  await save(''); // clears
  assert.ok(!('NEWATTR' in sim.db['#123'].attrs));
  sim.clean();
});

test('save attribute errors', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  let r = await ops.editSaveAttr('s', '#200', 'X', 'v');
  assert.equal(r.code, 'rejected');
  assert.equal(r.error, 'engine: the game rejected the attribute: Permission denied.');
  assert.equal((await ops.editSaveAttr('s', '#999', 'X', 'v')).code, 'rejected');
  sim.mangle = (v) => v.toUpperCase();
  r = await ops.editSaveAttr('s', '#123', 'X', 'lower');
  assert.equal(r.code, 'mismatch');
  assert.equal(r.error, 'engine: the game stored a different value: sent "lower", game has "LOWER"');
  sim.clean();
});

test('save rejects injection and bad input, sending nothing', async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  for (const v of ['a\nquit', 'a\r\n@shutdown', 'x\ry']) await rejectsKind(saveAttr(sim.call(), '#123', 'A', v), 'newline', v);
  for (const v of ['\x00', '\x1b[1m']) {
    await rejectsKind(saveAttr(sim.call(), '#123', 'A', v), 'unsafeValue', v);
    assert.equal((await ops.editSaveAttr('s', '#123', 'A', v)).code, 'unsafe_value');
  }
  for (const o of ['', '#12a', '#', '#-', '#123\n@shutdown', 'a,b', 'a;b', 'me]', 'x=y', '%q0', 'a\\b', '(x)', ' lead', 'bad\x00']) {
    assert.equal((await ops.editSaveAttr('s', o, 'A', 'v')).code, 'invalid', o);
    assert.equal((await ops.editFetchObject('s', o)).code, 'invalid', o);
  }
  for (const a of ['', 'A B', 'A/B', 'A;B', 'A=B', 'A\nB', 'A[x]', 'A,B', '%A']) {
    assert.equal((await ops.editSaveAttr('s', '#123', a, 'v')).code, 'invalid', a);
    await rejectsKind(fetchAttr(sim.call(), '#123', a), 'invalidInput', a);
  }
  await rejectsKind(fetchObject(sim.call(), 'a;b'), 'invalidInput');
  assert.deepEqual(sim.log, []);
});

test('escapes round trip', () => {
  const fixed: [string, string][] = [
    ['a%rb', 'a\nb'], ['a%tb', 'a\tb'], ['%%r', '%%r'], ['%%%r', '%%\n'], ['%b%R%q0', '%b%R%q0'], ['100%', '100%'], ['%', '%'], ['', ''],
  ];
  for (const [x, want] of fixed) assert.equal(expandEscapes(x), want);
  const alpha = ['a', 'b', '%', '%', 'r', 't', ' ', '\\', '{', 'q', '0', 'R', '$'];
  let seed = 1;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 20000; i++) {
    let x = '';
    for (let n = rnd(14); n > 0; n--) x += alpha[rnd(alpha.length)];
    assert.equal(compressEscapes(expandEscapes(x)), x);
  }
  for (const y of ['one\ntwo', 'a\n\nb', 'tab\tx', 'win\r\nline', '%%\nx']) {
    const c = compressEscapes(y);
    assert.ok(!/[\r\n\t]/.test(c));
    assert.equal(expandEscapes(c), y.replace('\r\n', '\n'));
  }
  assert.throws(() => compressEscapes('100%\nx'), (e) => isKind(e, 'ambiguousEscape'));
});

test("the game's refusal messages are swallowed with the capture", async () => {
  const sim = new Sim();
  const { ops } = sim.editor();
  sim.override = (cmd) => {
    const i = cmd.indexOf(':');
    if (!cmd.startsWith('think ') || i < 0 || !cmd.includes('#999')) return null;
    const tag = cmd.slice('think '.length, i);
    if (cmd.includes('num(#999)'))
      return ["I can't see that here.", "I can't see that here.", `${tag}:#-1^|^#-1^|^#-1 NOT FOUND^|^#-1 NOT FOUND`];
    if (cmd.includes('controls(me,#999)')) return ["I can't see that here.", `${tag}:#-1 NO SUCH OBJECT`];
    return ["Couldn't find that player.", `${tag}:#-1`];
  };
  assert.equal((await ops.editResolve('s', '#999')).code, 'no_such_object');
  assert.equal((await ops.editControls('s', '#999')).ok, true);
  sim.clean();
  for (const l of sim.shown) assert.ok(!/can't see|Couldn't find/.test(l), l);
});
