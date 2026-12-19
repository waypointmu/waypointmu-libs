// SPDX-License-Identifier: GPL-3.0-or-later
// The workbench's file operations (src/ops/files.ts) over a fake wpmu.dialog.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../../editor-common/tests/game.ts';
import { createOfflineEditor } from '../src/ops/index.ts';
import type { FileDialogHost, UmppHost } from '../src/ops/index.ts';

/** A fake disk and a fake panel: what the player picks next, what was asked, what was written. */
function fakeDialog() {
  const disk = new Map<string, string>([
    ['/w/main.mush', '#include "a.minc"\nthink hi\n'],
    ['/w/a.minc', 'think a\n'],
    ['/w/sub/b.minc', 'think b\n'],
  ]);
  const st = { pick: [] as string[], folder: '/w', save: '/w/out.mush', asked: [] as unknown[], granted: new Set<string>(), recent: [] as string[], cancel: false, avail: true, written: [] as [string, string][] };
  const name = (p: string) => p.slice(p.lastIndexOf('/') + 1);
  const d: FileDialogHost = {
    available: async () => st.avail,
    openFile: async (o) => {
      st.asked.push(['openFile', o]);
      if (st.cancel) return null;
      for (const p of st.pick) st.granted.add(p);
      return { files: st.pick.map((p) => ({ path: p, name: name(p), size: disk.get(p)!.length, text: disk.get(p), encoding: 'utf-8' })) };
    },
    openFolder: async (o) => {
      st.asked.push(['openFolder', o]);
      if (st.cancel) return null;
      const files = [...disk.keys()].filter((p) => p.startsWith(st.folder + '/')).map((p) => ({ path: p, relPath: p.slice(st.folder.length + 1), text: disk.get(p)! }));
      return { folder: st.folder, files, truncated: false, skipped: 0 };
    },
    saveFile: async (o) => {
      st.asked.push(['saveFile', o]);
      if (st.cancel) return null;
      disk.set(st.save, o.text);
      st.granted.add(st.save);
      return { path: st.save, name: name(st.save), size: o.text.length };
    },
    readFile: async (p) => {
      if (!disk.has(p)) throw new Error('not found');
      if (!st.recent.includes(p) && !st.granted.has(p)) throw new Error('permission denied: not picked');
      return { path: p, name: name(p), size: disk.get(p)!.length, text: disk.get(p), encoding: 'utf-8' };
    },
    readFolder: async (dir) => {
      if (![...st.granted].some((g) => g.startsWith(dir + '/'))) throw new Error('permission denied: not picked');
      const files = [...disk.keys()].filter((p) => p.startsWith(dir + '/') && !p.slice(dir.length + 1).includes('/')).map((p) => ({ path: p, relPath: name(p), text: disk.get(p)! }));
      return { folder: dir, files, truncated: false };
    },
    writeFile: async (p, text, o) => {
      st.written.push([p, text]);
      if (!st.granted.has(p)) throw new Error('permission denied: that file was not chosen for writing');
      disk.set(p, text);
      st.asked.push(['writeFile', o]);
      return { path: p, name: name(p), size: text.length };
    },
    recent: () => st.recent.map((p) => ({ path: p, name: name(p) })),
    clearRecent: () => void (st.recent = []),
  };
  return { d, st, disk };
}
const ops = (host: UmppHost) => createOfflineEditor({ capture: new Sim().capture }, host).ops;

test('without panels every file operation says unsupported', async () => {
  const o = ops({});
  assert.deepEqual(await o.fileCapabilities('s'), { ok: true, available: false });
  for (const r of [await o.fileOpen('s'), await o.fileOpenFolder('s'), await o.fileOpenRecent('s', '/w/x'), await o.fileSave('s', { path: '/w/x', text: '' }), await o.fileSaveAs('s', { text: '' }), await o.fileRecent('s')]) {
    assert.equal(r.ok, false);
    assert.equal(r.code, 'unsupported');
  }
  const off = fakeDialog();
  off.st.avail = false;
  assert.equal((await ops({ dialog: off.d }).fileOpen('s')).code, 'unsupported');
  assert.equal(off.st.asked.length, 0);
});

test('opening a file reads it and its folder: the include pool', async () => {
  const { d, st } = fakeDialog();
  const o = ops({ dialog: d });
  assert.deepEqual(await o.fileCapabilities('s'), { ok: true, available: true });
  st.pick = ['/w/main.mush'];
  const r = await o.fileOpen('s');
  assert.equal(r.ok, true);
  assert.equal(r.files[0].name, 'main.mush');
  assert.equal(r.files[0].text, '#include "a.minc"\nthink hi\n');
  assert.equal(r.folder, '/w');
  assert.deepEqual(Object.keys(r.pool).sort(), ['a.minc', 'main.mush']); // not the subfolder: it was not granted
  assert.deepEqual((st.asked[0] as any)[1].startKey, 'umpp');
  // several files (include files): no pool, each as given
  st.pick = ['/w/a.minc', '/w/main.mush'];
  const m = await o.fileOpen('s', { multiple: true });
  assert.equal(m.files.length, 2);
  assert.deepEqual(m.pool, {});
  // cancel
  st.cancel = true;
  assert.deepEqual((await o.fileOpen('s')).cancelled, true);
  assert.deepEqual((await o.fileSaveAs('s', { text: 'x' })).cancelled, true);
});

test('a file without text (too large, binary) is reported, not opened', async () => {
  const { d, st } = fakeDialog();
  d.openFile = async () => ({ files: [{ path: '/w/big', name: 'big', size: 9e6, tooLarge: true }, { path: '/w/b', name: 'b', size: 3, binary: true }] });
  const r = await ops({ dialog: d }).fileOpen('s', { multiple: true });
  assert.equal(r.files.length, 0);
  assert.deepEqual(r.left, [{ name: 'big', reason: 'too large' }, { name: 'b', reason: 'binary' }]);
  assert.equal(st.asked.length, 0);
});

test('open folder returns the tree by relative path', async () => {
  const { d } = fakeDialog();
  const r = await ops({ dialog: d }).fileOpenFolder('s');
  assert.equal(r.ok, true);
  assert.equal(r.folder, '/w');
  assert.deepEqual(Object.keys(r.files).sort(), ['a.minc', 'main.mush', 'sub/b.minc']);
});

test('save in place writes through the host; a path nobody picked is denied', async () => {
  const { d, st, disk } = fakeDialog();
  const o = ops({ dialog: d });
  st.pick = ['/w/main.mush'];
  await o.fileOpen('s');
  const ok = await o.fileSave('s', { path: '/w/main.mush', text: 'think new\n', encoding: 'latin1' });
  assert.deepEqual(ok, { ok: true, path: '/w/main.mush', name: 'main.mush' });
  assert.equal(disk.get('/w/main.mush'), 'think new\n');
  assert.deepEqual((st.asked.at(-1) as any)[1], { encoding: 'latin1' });
  const no = await o.fileSave('s', { path: '/w/a.minc', text: 'x' });
  assert.equal(no.ok, false);
  assert.equal(no.code, 'denied');
  assert.equal(disk.get('/w/a.minc'), 'think a\n');
  assert.equal((await o.fileSave('s', { path: 'relative', text: 'x' })).code, 'denied');
  assert.equal(st.written.length, 2); // the relative one never reached the host
});

test('save as shows the panel with a bare suggested name and returns the chosen path', async () => {
  const { d, st, disk } = fakeDialog();
  const o = ops({ dialog: d });
  st.save = '/w/copy.mush';
  const r = await o.fileSaveAs('s', { suggestedName: 'sub/dir/main.mush', text: 'think copy\n' });
  assert.deepEqual(r, { ok: true, path: '/w/copy.mush', name: 'copy.mush' });
  assert.equal(disk.get('/w/copy.mush'), 'think copy\n');
  assert.equal((st.asked[0] as any)[1].suggestedName, 'main.mush');
  assert.equal((st.asked[0] as any)[1].startKey, 'umpp');
  assert.equal((await o.fileSaveAs('s', { text: 'x', suggestedName: '' }).then(() => (st.asked.at(-1) as any)[1].suggestedName)), 'upload.mush');
});

test('recent files list, reopen and clear', async () => {
  const { d, st } = fakeDialog();
  const o = ops({ dialog: d });
  st.recent = ['/w/main.mush', '/w/a.minc'];
  assert.deepEqual((await o.fileRecent('s')).files, [{ path: '/w/main.mush', name: 'main.mush' }, { path: '/w/a.minc', name: 'a.minc' }]);
  const r = await o.fileOpenRecent('s', '/w/main.mush');
  assert.equal(r.ok, true);
  assert.equal(r.files[0].text, '#include "a.minc"\nthink hi\n');
  assert.equal((await o.fileOpenRecent('s', '/etc/passwd')).ok, false);
  assert.equal((await o.fileOpenRecent('s', 'rel')).code, 'denied');
  await o.fileClearRecent('s');
  assert.deepEqual((await o.fileRecent('s')).files, []);
});
