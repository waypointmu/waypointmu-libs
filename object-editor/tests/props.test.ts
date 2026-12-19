// SPDX-License-Identifier: GPL-3.0-or-later
// squatClientDaemon mushobj_props_test.go.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGame } from './fakes.ts';
import { validateLockType } from '../../editor-common/ops/validate.ts';

const setup = () => {
  const g = new PGame();
  return { g, ops: g.editor().ops };
};
const begins = (log: string[]) => log.filter((c) => /^think SQUATCAP-.*-BEGIN$/.test(c)).length;

test('details', async () => {
  const { g, ops } = setup();
  const r = await ops.editDetails('s', '#123');
  assert.equal(begins(g.log), 1, 'one capture');
  assert.deepEqual(r, {
    ok: true, reply: '',
    details: {
      dbref: '#123', name: 'Widget', type: 'thing', owner: '#45', parent: '#130', zone: '#131', location: '#10', home: '#10', destination: '',
      pennies: 5, created: 'Mon Jan 02 03:04:05 2023', modified: 'Tue Feb 03 04:05:06 2024',
      flags: ['DARK', 'SAFE'], flagLetters: 'Ds', powers: ['SEE_ALL'],
      locks: [{ type: 'Basic', expr: '#45|flag^WIZARD', flags: ['visual', 'no_inherit'] }, { type: 'Use', expr: '=#45', flags: [] }],
      contents: [], exits: [], attrCount: 2,
      names: { '#45': 'Nveid', '#130': 'Base Widget', '#131': 'Zone Master', '#10': 'Lobby' },
      warnings: '', parentChain: [{ dbref: '#130', name: 'Base Widget' }], extra: {},
    },
  });
  const room = (await ops.editDetails('s', '#10')).details;
  assert.equal(room.type, 'room');
  assert.ok(room.contents.length >= 4);
  assert.deepEqual(room.exits, [{ dbref: '#300', name: 'North' }]);
  assert.equal(room.pennies, null);
  const x = (await ops.editDetails('s', '#300')).details;
  assert.equal(x.type, 'exit');
  assert.equal(x.destination, '#11');
  assert.equal(x.location, '#10');
  assert.equal(x.names['#11'], 'Garden');
  assert.equal(x.names['#10'], 'Lobby');
  g.clean();
});

test('details errors', async () => {
  const { g, ops } = setup();
  assert.equal((await ops.editDetails('s', '#999')).code, 'no_such_object');
  const n = g.log.length;
  for (const bad of ['a;b', '[x]', '#1x', 'a\nb', '']) assert.equal((await ops.editDetails('s', bad)).code, 'invalid', bad);
  assert.equal(g.log.length, n);
  g.override = (cmd) => (cmd.startsWith('think SQUATCAP-') && cmd.includes('-H:') ? ['Huh?  (Type "help" for help.)'] : null);
  assert.equal((await ops.editDetails('s', '#123')).code, 'bad_reply');
  g.override = (cmd) => (cmd.includes('-H:') ? [] : null);
  const r = await ops.editDetails('s', '#123');
  assert.equal(r.code, 'bad_reply');
  assert.equal(r.details.attrCount, -1);
  assert.equal(r.details.dbref, '#123');
  g.clean();
});

test('details tolerate missing functions', async () => {
  const { g, ops } = setup();
  g.override = (cmd) => {
    for (const [tag, answer] of [['-K:', '#-1 FUNCTION (LLOCKS) NOT FOUND'], ['-F:', '#-1 FUNCTION (LFLAGS) NOT FOUND^|^WD']]) {
      const i = cmd.indexOf(tag);
      if (cmd.startsWith('think SQUATCAP-') && i > 0) return [cmd.slice('think '.length, i) + tag + answer];
    }
    return null;
  };
  const d = (await ops.editDetails('s', '#123')).details;
  assert.deepEqual(d.locks, []);
  assert.equal(d.flagLetters, 'WD');
  assert.deepEqual(d.flags, ['W', 'D']);
});

for (const format of ['table', 'paren', 'dash'] as const) {
  test(`flag and power catalogues: ${format}`, async () => {
    const { g, ops } = setup();
    g.catalogFmt = format;
    const cat = await ops.editListFlags('s');
    assert.equal(cat.ok, true);
    assert.equal(cat.known, true);
    assert.equal(cat.items.length, 8);
    const w = cat.items.find((i) => i.name === 'WIZARD')!;
    if (format !== 'dash') assert.equal(w.letter, 'W');
    if (format !== 'table') assert.notEqual(w.desc, '');
    const n = g.log.length;
    assert.equal((await ops.editListFlags('s')).items.length, 8);
    assert.equal(g.log.length, n, 'cached');
    const p = await ops.editListPowers('s');
    assert.equal(p.known, true);
    assert.equal(p.items.length, 3);
    g.clean();
  });
}

test('unknown catalogue', async () => {
  const { g, ops } = setup();
  g.catalogFmt = 'none';
  assert.deepEqual(await ops.editListFlags('s'), { ok: true, known: false, items: [] });
  g.clean();
});

test('catalogue is forgotten on request; no session', async () => {
  const g = new PGame();
  const { ops, forget } = g.editor();
  await ops.editListFlags('s');
  const n = g.log.length;
  forget('s');
  await ops.editListFlags('s');
  assert.ok(g.log.length > n);
  assert.equal((await ops.editListFlags('ghost')).code, 'no_session');
});

test('set flag', async () => {
  const { g, ops } = setup();
  let r = await ops.editSetFlag('s', '#123', 'VISUAL', true);
  assert.equal(r.ok, true);
  assert.ok(r.details.flags.includes('VISUAL'));
  assert.equal(r.reply, 'Flag set.');
  r = await ops.editSetFlag('s', '#123', 'visual', false);
  assert.equal(r.ok, true);
  assert.ok(!r.details.flags.includes('VISUAL'));
  assert.equal(r.reply, 'Flag reset.');
  assert.equal((await ops.editSetFlag('s', '#123', 'VISUAL', false)).ok, true);
  r = await ops.editSetFlag('s', '#123', 'WIZARD', true);
  assert.equal(r.code, 'permission');
  assert.equal(r.reply, 'Permission denied.');
  assert.equal(r.error, 'engine: permission denied: Permission denied.');
  assert.ok(!r.details.flags.includes('WIZARD'));
  assert.equal(r.details.dbref, '#123');
  r = await ops.editSetFlag('s', '#123', 'NOSUCH', true);
  assert.equal(r.code, 'rejected');
  assert.ok(r.error!.includes("I don't recognize that flag."));
  assert.equal((await ops.editSetFlag('s', '#200', 'DARK', true)).code, 'permission');
  g.wiz = true;
  r = await ops.editSetFlag('s', '#200', 'DARK', true);
  assert.equal(r.ok, true);
  assert.ok(r.details.flags.includes('DARK'));
  g.clean();
});

test('a silent no-op is a mismatch', async () => {
  const { g, ops } = setup();
  g.noReplyCmds = true;
  let r = await ops.editSetFlag('s', '#123', 'VISUAL', true);
  assert.equal(r.code, 'mismatch');
  assert.equal(r.reply, 'the game did not answer, and the value is unchanged');
  g.noReplyCmds = false;
  g.override = (cmd) => (cmd.startsWith('@set ') ? ['Huh?  (Type "help" for help.)'] : null);
  r = await ops.editSetFlag('s', '#123', 'VISUAL', true);
  assert.ok(r.error!.includes('Huh?'));
});

test('set power', async () => {
  const { g, ops } = setup();
  assert.equal((await ops.editSetPower('s', '#123', 'NO_QUOTA', true)).code, 'permission');
  g.wiz = true;
  let r = await ops.editSetPower('s', '#123', 'NO_QUOTA', true);
  assert.equal(r.ok, true);
  assert.equal(r.details.powers.length, 2);
  r = await ops.editSetPower('s', '#123', 'SEE_ALL', false);
  assert.deepEqual(r.details.powers, ['NO_QUOTA']);
  g.clean();
});

test('set attribute flag', async () => {
  const { g, ops } = setup();
  assert.deepEqual(await ops.editSetAttrFlag('s', '#123', 'DESC', 'visual', true), { ok: true, reply: 'Attribute flag set.', known: true, flags: 'V', flagNames: 'visual' });
  const r = await ops.editSetAttrFlag('s', '#123', 'CMD', 'no_command', false);
  assert.equal(r.ok, true);
  assert.equal(r.flagNames, '');
  assert.equal(r.known, true);
  const bad = await ops.editSetAttrFlag('s', '#123', 'DESC', 'bogus', true);
  assert.ok(bad.error!.includes('Unknown attribute flag.'));
  assert.equal((await ops.editSetAttrFlag('s', '#200', 'DESC', 'visual', true)).ok, false);
  g.clean();
});

test('rename, chown, parent, zone', async () => {
  const { g, ops } = setup();
  let r = await ops.editRename('s', '#123', 'Gadget 2');
  assert.equal(r.details.name, 'Gadget 2');
  assert.equal((await ops.editRename('s', '#200', 'Mine')).code, 'permission');
  g.wiz = true;
  r = await ops.editChown('s', '#123', '#1');
  assert.equal(r.details.owner, '#1');
  assert.ok(r.reply.includes('Owner changed'));
  r = await ops.editChown('s', '#123', 'Nveid'); // by name, through locate()
  assert.equal(r.details.owner, '#45');
  assert.ok(g.log.includes('@chown #123=#45'));
  assert.equal((await ops.editSetParent('s', '#123', '#131')).details.parent, '#131');
  assert.equal((await ops.editSetParent('s', '#123', 'none')).details.parent, '');
  assert.ok(g.log.includes('@parent #123'));
  assert.equal((await ops.editSetParent('s', '#123', '#9999')).ok, false);
  assert.equal((await ops.editSetZone('s', '#123', '#130')).details.zone, '#130');
  r = await ops.editSetZone('s', '#123', '');
  assert.equal(r.ok, true);
  assert.equal(r.details.zone, '');
  assert.ok(g.log.includes('@chzone #123=none'));
  g.clean();
});

test('set lock', async () => {
  const { g, ops } = setup();
  let r = await ops.editSetLock('s', '#123', 'Enter', '!#200 & flag^DARK');
  assert.equal(r.ok, true);
  assert.equal(r.details.locks.length, 3);
  r = await ops.editSetLock('s', '#123', 'Basic', 'none');
  assert.equal(r.details.locks.length, 2);
  assert.equal((await ops.editSetLock('s', '#200', 'Basic', '#45')).code, 'permission');
  assert.ok(g.log.includes('@lock/Enter #123=!#200 & flag^DARK'));
  assert.ok(g.log.includes('@unlock/Basic #123'));
  g.clean();
});

test('home, destination, move', async () => {
  const { g, ops } = setup();
  assert.equal((await ops.editSetHome('s', '#123', '#11')).details.home, '#11');
  assert.ok((await ops.editSetHome('s', '#123', '#130')).error!.includes("That's not a room!"));
  assert.equal((await ops.editSetDestination('s', '#300', '#12')).details.destination, '#12');
  let r = await ops.editMove('s', '#123', '#11');
  assert.equal(r.details.location, '#11');
  assert.equal(r.reply, 'Teleported.');
  r = await ops.editMove('s', '#300', '#11'); // an exit moves its source room
  assert.equal(r.ok, true);
  assert.equal(r.details.location, '#11');
  assert.equal(r.details.destination, '#12');
  r = await ops.editMove('s', '#123', '#200');
  assert.equal(r.code, 'permission');
  assert.equal(r.details.location, '#11');
  r = await ops.editMove('s', '#123', '#123');
  assert.equal(r.code, 'invalid');
  assert.equal(r.details.dbref, '');
  g.clean();
});

test('mutations reject injection and send nothing', async () => {
  const { g, ops } = setup();
  const check = async (what: string, p: Promise<{ code?: string }>) => assert.equal((await p).code, 'invalid', what);
  for (const b of ['a;b', 'x\ny', '[num(me)]', 'a=b', '100%', 'x,y', '{x}', 'a|b', 'a^b', 'a\\b', '(x)']) {
    await check('rename ' + b, ops.editRename('s', '#123', b));
    await check('chown ' + b, ops.editChown('s', '#123', b));
    await check('flag ' + b, ops.editSetFlag('s', '#123', b, true));
    await check('power ' + b, ops.editSetPower('s', '#123', b, true));
    await check('attrflag ' + b, ops.editSetAttrFlag('s', '#123', 'DESC', b, true));
    await check('attr ' + b, ops.editSetAttrFlag('s', '#123', b, 'visual', true));
    await check('parent ' + b, ops.editSetParent('s', '#123', b));
    await check('zone ' + b, ops.editSetZone('s', '#123', b));
    await check('locktype ' + b, ops.editSetLock('s', '#123', b, '#1'));
    await check('home ' + b, ops.editSetHome('s', '#123', b));
    await check('dest ' + b, ops.editSetDestination('s', b, '#10'));
    await check('move obj ' + b, ops.editMove('s', b, '#10'));
    await check('move dest ' + b, ops.editMove('s', '#123', b));
    await check('search ' + b, ops.editSearchRooms('s', b));
    await check('nearby ' + b, ops.editNearby('s', b));
  }
  for (const x of ['#1; @shutdown', '[x]', 'a\nb', 'x{y', '50%', 'a\\b', 'a'.repeat(600)])
    await check('lockexpr ' + x, ops.editSetLock('s', '#123', 'Basic', x));
  for (const o of ['#-1', '#12x', 'me', 'Widget', '']) await check('object ' + o, ops.editSetFlag('s', o, 'DARK', true));
  assert.deepEqual(g.log, []);
});

test('search rooms', async () => {
  const { g, ops } = setup();
  let r = await ops.editSearchRooms('s', 'garden');
  assert.equal(r.restricted, false);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0], { dbref: '#11', name: 'Garden', type: 'room', owner: '#45' });
  r = await ops.editSearchRooms('s', '#12');
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].name, 'Garden Shed');
  r = await ops.editSearchRooms('s', '#999');
  assert.deepEqual(r, { ok: true, items: [], restricted: false, truncated: false });
  r = await ops.editSearchRooms('s', 'Widget'); // locate() finds things nearby
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].type, 'thing');
  g.noLsearch = true;
  r = await ops.editSearchRooms('s', 'garden');
  assert.equal(r.restricted, true);
  assert.deepEqual(r.items.map((i) => i.dbref), ['#11']);
  assert.equal((await ops.editSearchRooms('s', 'ga*den')).code, 'invalid');
  g.clean();
});

test('search is capped', async () => {
  const { g, ops } = setup();
  for (let i = 0; i < 80; i++) g.db['#' + (1000 + i)] = { name: 'Cell ' + i, typ: 'ROOM', owner: '#45', loc: '#-1', attrs: {}, locks: {} };
  const r = await ops.editSearchRooms('s', 'cell');
  assert.equal(r.items.length, 50);
  assert.equal(r.truncated, true);
});

test('nearby', async () => {
  const { g, ops } = setup();
  const n = await ops.editNearby('s', '#123');
  assert.deepEqual(n.room, { dbref: '#10', name: 'Lobby', type: 'room', owner: '#1' });
  assert.equal(n.desc, 'A bright lobby. Benches line the walls.');
  assert.deepEqual(n.exits, [{ dbref: '#300', name: 'North', destDbref: '#11', destName: 'Garden' }]);
  assert.ok(n.contents.length >= 4);
  const garden = await ops.editNearby('s', '#11');
  assert.equal(garden.room.name, 'Garden');
  assert.equal(garden.exits[0].destName, 'Lobby');
  assert.equal((await ops.editNearby('s', '#999')).code, 'no_such_object');
  g.clean();
});

for (const supportsReject of [true, false]) {
  test(`interleaved chatter, capture ${supportsReject ? 'with' : 'without'} reject`, async () => {
    const g = new PGame();
    g.supportsReject = supportsReject;
    const chatter = ['Bob pages: lunch at noon?', 'Bob says, "set. it is done."'];
    const handed: string[] = [];
    const { ops } = g.editor({ onChatter: (_, l) => handed.push(...l) });
    g.onCmd = (cmd) => (cmd.startsWith('@set #123=') || cmd.endsWith('-BEGIN') ? chatter : []);
    const r = await ops.editSetFlag('s', '#123', 'VISUAL', true);
    assert.equal(r.ok, true);
    assert.equal(r.reply, 'Flag set.');
    for (const l of chatter) assert.ok(g.shown.includes(l) || handed.includes(l), l);
    // with reject nothing is hidden; without it the hidden lines come back through onChatter
    assert.equal(handed.length, supportsReject ? 0 : 2);
    assert.ok(!g.shown.includes('Flag set.'), "the game's reply leaked into the terminal");
    g.clean();
  });
}

test('mutation timeout', async () => {
  const { g, ops } = setup();
  g.override = (cmd) => (cmd.startsWith('@set ') ? [] : null);
  assert.equal((await ops.editSetFlag('s', '#123', 'VISUAL', true)).code, 'mismatch');
  g.override = (cmd) => (cmd.startsWith('think ') ? [] : null);
  assert.equal((await ops.editSetFlag('s', '#123', 'VISUAL', true)).code, 'timeout');
  g.clean();
});

test('lock types', () => {
  for (const ok of ['user:gate', 'User:x_1', 'Basic']) validateLockType(ok);
  for (const bad of ['user:', 'user:a b', 'user:a;b', 'x:y', '', '1a', 'user:a/b']) assert.throws(() => validateLockType(bad), bad);
});

test('lock flags and lock test', async () => {
  const { g, ops } = setup();
  let r = await ops.editSetLockFlag('s', '#123', 'Use', 'visual', true);
  assert.deepEqual(r.details.locks[1].flags, ['visual']);
  r = await ops.editSetLockFlag('s', '#123', 'Basic', 'no_inherit', false);
  assert.deepEqual(r.details.locks[0].flags, ['visual']);
  assert.ok((await ops.editSetLockFlag('s', '#123', 'Basic', 'bogus', true)).error!.includes('Unknown lock flag.'));
  assert.equal((await ops.editSetLockFlag('s', '#200', 'Basic', 'visual', true)).code, 'permission');
  assert.deepEqual(await ops.editTestLock('s', '#123', 'Basic', '#45'), { ok: true, result: 'true', raw: '1' });
  assert.equal((await ops.editTestLock('s', '#123', 'Basic', '#1')).result, 'false');
  const nope = await ops.editTestLock('s', '#123', 'Nope', '#1');
  assert.equal(nope.result, 'unknown');
  assert.ok(nope.raw.includes('#-1'));
  const n = g.log.length;
  for (const bad of ['a;b', '[x]', '#1,#2', 'a\nb']) assert.equal((await ops.editTestLock('s', '#123', 'Basic', bad)).code, 'invalid', bad);
  assert.equal(g.log.length, n);
  g.clean();
});

test('attribute lock, chown, rename, delete', async () => {
  const { g, ops } = setup();
  assert.deepEqual(await ops.editSetAttrLock('s', '#123', 'DESC', true), { ok: true, locked: 'true', reply: 'Attribute lock changed.' });
  const locked = await ops.editDeleteAttr('s', '#123', 'DESC');
  assert.equal(locked.ok, false);
  assert.equal(locked.code, 'permission');
  assert.equal(locked.reply, 'Permission denied.');
  assert.equal((await ops.editSetAttrLock('s', '#123', 'DESC', false)).locked, 'false');
  assert.equal((await ops.editSetAttrLock('s', '#200', 'DESC', true)).ok, false);
  let c = await ops.editAttrChown('s', '#123', 'DESC', '#1');
  assert.equal(c.code, 'permission');
  assert.notEqual(c.owner, '#1');
  g.wiz = true;
  c = await ops.editAttrChown('s', '#123', 'DESC', '#1');
  assert.equal(c.ok, true);
  assert.equal(c.owner, '#1');
  assert.deepEqual(await ops.editRenameAttr('s', '#123', 'DESC', 'SHORT_DESC'), { ok: true, reply: '' });
  const a = await ops.editFetchAttr('s', '#123', 'SHORT_DESC');
  assert.equal(a.value, 'A widget.');
  assert.equal((await ops.editFetchAttr('s', '#123', 'DESC')).exists, false);
  const onto = await ops.editRenameAttr('s', '#123', 'SHORT_DESC', 'CMD');
  assert.equal(onto.code, 'rejected');
  assert.equal(onto.reply, 'CMD already exists');
  assert.equal((await ops.editRenameAttr('s', '#123', 'NOPE', 'OTHER')).reply, 'no attribute NOPE');
  assert.equal((await ops.editRenameAttr('s', '#123', 'CMD', 'cmd')).code, 'invalid');
  assert.equal((await ops.editDeleteAttr('s', '#123', 'CMD')).ok, true);
  assert.equal((await ops.editFetchAttr('s', '#123', 'CMD')).exists, false);
  for (const bad of ['A/B', 'a;b', '']) {
    assert.equal((await ops.editDeleteAttr('s', '#123', bad)).code, 'invalid', bad);
    assert.equal((await ops.editRenameAttr('s', '#123', 'SHORT_DESC', bad)).code, 'invalid', bad);
  }
  g.clean();
});

test('warnings, parent chain, player facts, examine', async () => {
  const { g, ops } = setup();
  const w = await ops.editSetWarnings('s', '#123', 'exit-unlinked thing-desc');
  assert.equal(w.details.warnings, 'exit-unlinked thing-desc');
  assert.equal((await ops.editSetWarnings('s', '#123', 'a;b')).code, 'invalid');
  const lines = await ops.editWCheck('s', '#123');
  assert.equal(lines.lines.length, 2);
  assert.ok(lines.lines[0].includes('exit-unlinked'));
  assert.deepEqual((await ops.editDetails('s', '#123')).details.parentChain, [{ dbref: '#130', name: 'Base Widget' }]);
  assert.equal((await ops.editDetails('s', '#45')).details.extra.channels, 'Public Guild');
  const ex = await ops.editExamine('s', '#123', 'all');
  assert.deepEqual(ex, { ok: true, lines: [[{ s: 'Widget(#123)' }], [{ s: 'Owner: #45' }], [{ s: 'Type: THING' }]] });
  assert.ok(g.log.includes('examine/all #123'));
  assert.equal((await ops.editExamine('s', '#123', 'x;y')).code, 'invalid');
  assert.equal((await ops.editExamine('s', 'me', '')).code, 'invalid');
  assert.equal(g.captures.find((o) => o.timeout === 8000) !== undefined, true);
  g.clean();
});

test('delete sends only `&ATTR obj` when it works, then falls back to @wipe', async () => {
  const { g, ops } = setup();
  assert.equal((await ops.editDeleteAttr('s', '#123', 'CMD')).ok, true);
  assert.deepEqual(g.log.filter((c) => c.startsWith('&') || c.startsWith('@wipe')), ['&CMD #123']);
  g.override = (cmd) => (cmd === '&DESC #123' ? ['Set.'] : cmd.startsWith('@wipe') ? ['Wiped.'] : null);
  const r = await ops.editDeleteAttr('s', '#123', 'DESC');
  assert.equal(r.code, 'mismatch');
  assert.equal(r.reply, 'the attribute still exists: Wiped.');
  assert.ok(g.log.includes('@wipe #123/DESC'));
});

test('raw examine keeps the game colours, and takes plain lines from an older engine', async () => {
  const { createEditor } = await import('../src/ops/index.ts');
  for (const [reply, want] of [
    [[[{ s: 'Sword', fg: 1, b: true }, { s: '(#12)' }]], [[{ s: 'Sword', fg: 1, b: true }, { s: '(#12)' }]]],
    [['Sword(#12)'], [[{ s: 'Sword(#12)' }]]],
  ]) {
    let asked: any;
    const editor = createEditor({
      captureFor: () => async (_cmds: any, opts: any) => {
        asked = opts;
        return reply as any;
      },
    });
    const got = await editor.ops.editExamine('s', '#12', '');
    assert.equal(asked.color, true);
    assert.deepEqual(got, { ok: true, lines: want });
  }
});
