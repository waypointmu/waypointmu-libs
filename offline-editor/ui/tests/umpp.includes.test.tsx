import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UmppWorkbench from '../src/components/umpp/UmppWorkbench';
import { resetStores, useSessions, useUi } from '../../../editor-common/ui/src/state/stores';
import { fromDrop, resetSessionPool } from '../src/lib/umpp/pool';
import { parseWithFiles } from '../src/lib/umpp/resolve';
import type { EngineAPI } from '../src/api/types';

const MAIN = '#include "inc.minc"\nthink main\n';
const INC = 'think from inc\n';

const file = (name: string, text: string, rel?: string): File => {
  const f = new File([text], name, { type: 'text/plain' });
  if (rel !== undefined) Object.defineProperty(f, 'webkitRelativePath', { value: rel });
  return f;
};

function setup() {
  const engine = {
    umppCapabilities: vi.fn(async () => ({ ok: true, exec: false, reconnect: false, readFile: false, profiles: 'file', character: 'A' })),
    umppProfilesLoad: vi.fn(async () => ({ ok: true, text: '', exists: false })),
    umppProfilesSave: vi.fn(async () => ({ ok: true })),
    umppProfilesAside: vi.fn(async () => ({ ok: true })),
    umppReadFile: vi.fn(async () => ({ ok: true, found: false, text: '' })),
  } as unknown as EngineAPI;
  useUi.getState().setEngine(engine);
  useSessions.setState({
    sessions: { w1: { id: 'w1', name: 'W', host: 'h', port: 1, tls: false, state: 'connected', startedAt: 0, firstSeq: 0, lastSeq: 0, unread: 0, attached: 1, remoteEcho: false, via: 'direct', gameType: 'cobramush', gameFamily: 'mush' } },
    order: ['w1'],
    fg: 'w1',
  });
}
beforeEach(() => {
  resetStores();
  resetSessionPool();
  setup();
});

describe('include resolution order (library)', () => {
  const run = (files: Record<string, string>, text: string, file = 'main.mush', includePaths: string[] = []) => parseWithFiles(text, { file, includePaths }, files);
  it('uses the path relative to the including file first', async () => {
    const r = await run({ 'd/x.minc': 'think near', 'lib/x.minc': 'think lib', 'x.minc': 'think root' }, '#include "x.minc"\n', 'd/main.mush', ['lib']);
    expect(r.commands.map((c) => c.text)).toEqual(['think near']);
    expect(r.includes[0]).toMatchObject({ name: 'x.minc', resolved: 'd/x.minc' });
  });
  it('resolves nested includes relative to the includer', async () => {
    const r = await run({ 'd/sub/a.minc': '#include "b.minc"\nthink a', 'd/sub/b.minc': 'think b' }, '#include "sub/a.minc"\n', 'd/main.mush');
    expect(r.commands.map((c) => c.text)).toEqual(['think b', 'think a']);
  });
  it('then -I paths', async () => {
    const r = await run({ 'lib/x.minc': 'think lib' }, '#include "x.minc"\n', 'main.mush', ['lib']);
    expect(r.commands.map((c) => c.text)).toEqual(['think lib']);
  });
  it('an -I path wins over a same-named file elsewhere', async () => {
    const r = await run({ 'lib/x.minc': 'think lib', 'other/x.minc': 'think other' }, '#include "x.minc"\n', 'main.mush', ['lib']);
    expect(r.commands.map((c) => c.text)).toEqual(['think lib']);
  });
  it('then a unique name among the files given, wherever it sits', async () => {
    const r = await run({ 'elsewhere/deep/x.minc': 'think found' }, '#include "x.minc"\n');
    expect(r.commands.map((c) => c.text)).toEqual(['think found']);
    expect(r.diagnostics).toEqual([]);
  });
  it('an ambiguous name is not guessed: a warning that lists the candidates', async () => {
    const r = await run({ 'a/x.minc': 'think a', 'b/x.minc': 'think b' }, '#include "x.minc"\nthink end\n');
    expect(r.commands.map((c) => c.text)).toEqual(['think end']);
    expect(r.diagnostics[0].message).toMatch(/ambiguous: a\/x\.minc, b\/x\.minc/);
    expect(r.includes[0].ambiguous).toEqual(['a/x.minc', 'b/x.minc']);
  });
  it('a missing one stays a warning', async () => {
    const r = await run({}, '#include "nope.minc"\n');
    expect(r.diagnostics[0].message).toBe('Include file "nope.minc" not found');
    expect(r.includes[0].resolved).toBeUndefined();
  });
});

describe('Open folder', () => {
  it('loads the folder tree; the includes beside the main file resolve and show as found', async () => {
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a folder'), [file('main.mush', MAIN, 'proj/main.mush'), file('inc.minc', INC, 'proj/inc.minc')]);
    await screen.findByText('proj/main.mush');
    expect(await screen.findByText('think from inc')).toBeInTheDocument();
    const strip = screen.getByRole('group', { name: 'Includes' });
    expect(within(strip).getByText('inc.minc')).toBeInTheDocument();
    expect(within(strip).getByText(/found/)).toBeInTheDocument();
    expect(screen.getByText(/2 file\(s\) read/)).toBeInTheDocument();
  });
  it('with several candidates it asks which is the main file', async () => {
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a folder'), [file('a.mush', 'think a\n', 'p/a.mush'), file('b.mush', MAIN, 'p/b.mush'), file('inc.minc', INC, 'p/inc.minc')]);
    const sel = await screen.findByLabelText('Main file');
    await user.selectOptions(sel, 'p/b.mush');
    expect(await screen.findByText('think from inc')).toBeInTheDocument();
  });
  it('leaves out hidden folders', async () => {
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a folder'), [file('main.mush', 'think 1\n', 'p/main.mush'), file('x.mush', 'think 2\n', 'p/.git/x.mush')]);
    expect(await screen.findByText(/1 file\(s\) read, 1 left out/)).toBeInTheDocument();
  });
});

describe('a missing include', () => {
  it('shows Choose file... in Problems, accepts several files, re-parses and lists them in Includes', async () => {
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('main.mush', '#include "one.minc"\n#include "two.minc"\nthink end\n'));
    await screen.findByText('main.mush');
    await user.click(await screen.findByRole('tab', { name: /Problems/ }));
    expect(await screen.findByText('warning: Include file "one.minc" not found')).toBeInTheDocument();
    const strip = screen.getByRole('group', { name: 'Includes' });
    expect(within(strip).getAllByText('missing')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Choose file... for one.minc' }).length).toBeGreaterThanOrEqual(1);
    await user.upload(screen.getByLabelText('Choose include files'), [file('one.minc', 'think one\n'), file('two.minc', 'think two\n')]);
    await user.click(screen.getByRole('tab', { name: /Commands/ }));
    expect(await screen.findByText('think two')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Includes' })).queryByText('missing')).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Includes' })).getAllByText(/found/)).toHaveLength(2);
  });
  it('remembers the chosen files for the session', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('main.mush', MAIN));
    await user.upload(screen.getByLabelText('Add include files'), file('inc.minc', INC));
    expect(await screen.findByText('think from inc')).toBeInTheDocument();
    unmount();
    render(<UmppWorkbench />);
    expect(await screen.findByText('think from inc')).toBeInTheDocument();
  });
  it('Choose File for the main file keeps the include pool of an opened folder', async () => {
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a folder'), [file('other.mush', 'think o\n', 'p/other.mush'), file('inc.minc', INC, 'p/inc.minc'), file('b.mush', 'think b\n', 'p/b.mush')]);
    await screen.findByLabelText('Main file');
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('main.mush', MAIN));
    expect(await screen.findByText('think from inc')).toBeInTheDocument();
  });
});

describe('drag and drop', () => {
  it('a drop of files becomes the main file and the include pool', async () => {
    render(<UmppWorkbench />);
    const root = screen.getByRole('main');
    fireEvent.drop(root, { dataTransfer: { types: ['Files'], items: [], files: [file('main.mush', MAIN), file('inc.minc', INC)] } });
    expect(await screen.findByText('think from inc')).toBeInTheDocument();
  });
  it('a drop that is not files is left alone', () => {
    render(<UmppWorkbench />);
    const ev = fireEvent.drop(screen.getByRole('main'), { dataTransfer: { types: ['text/plain'], items: [], files: [] } });
    expect(ev).toBe(true);
  });
  it('walks dropped folders through webkitGetAsEntry', async () => {
    const f = file('x.minc', INC);
    const dir = {
      isFile: false, isDirectory: true, name: 'proj',
      createReader() {
        let done = false;
        return { readEntries: (ok: (e: unknown[]) => void) => { ok(done ? [] : [{ isFile: true, isDirectory: false, name: 'x.minc', file: (cb: (f: File) => void) => cb(f) }]); done = true; } };
      },
    };
    const got = await fromDrop({ items: [{ webkitGetAsEntry: () => dir }], files: [] } as unknown as DataTransfer);
    expect(got.map((g) => g.path)).toEqual(['proj/x.minc']);
  });
});
