import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import UmppWorkbench from '../src/components/umpp/UmppWorkbench';
import { resetStores, useSessions, useUi } from '../src/state/stores';
import { resetSessionPool } from '../src/lib/umpp/pool';
import type { EngineAPI, FileOpenResult, FileSaveResult } from '../src/api/types';
import { installDomShims } from './codeeditor.helpers';

// The workbench over a fake host with native file panels (docs/UMPP.md "Open and save"): synthetic text only.

const MAIN = '#include "inc.minc"\nthink main\n';
const INC = 'think from inc\n';
const opened = (path: string, text: string, pool: Record<string, string> = {}): FileOpenResult => ({
  ok: true,
  files: [{ path, name: path.slice(path.lastIndexOf('/') + 1), text, encoding: 'utf-8', size: text.length }],
  left: [],
  folder: path.slice(0, path.lastIndexOf('/')),
  pool,
  poolTruncated: false,
});

function setup(opts: { available?: boolean; saveCode?: 'denied' } = {}) {
  const calls: [string, ...unknown[]][] = [];
  const next: { open: FileOpenResult; saveAs: FileSaveResult; recent: { path: string; name: string }[] } = {
    open: opened('/w/main.mush', MAIN, { 'main.mush': MAIN, 'inc.minc': INC }),
    saveAs: { ok: true, path: '/w/copy.mush', name: 'copy.mush' },
    recent: [{ path: '/w/old.mush', name: 'old.mush' }],
  };
  const engine = {
    umppCapabilities: vi.fn(async () => ({ ok: true, exec: false, reconnect: false, readFile: false, profiles: 'file', character: 'A' })),
    umppProfilesLoad: vi.fn(async () => ({ ok: true, text: '', exists: false })),
    umppProfilesSave: vi.fn(async () => ({ ok: true })),
    umppProfilesAside: vi.fn(async () => ({ ok: true })),
    umppReadFile: vi.fn(async () => ({ ok: true, found: false, text: '' })),
    fileCapabilities: vi.fn(async () => ({ ok: true, available: opts.available !== false })),
    fileOpen: vi.fn(async (_s: string, o?: unknown) => (calls.push(['fileOpen', o]), next.open)),
    fileOpenFolder: vi.fn(async () => ({ ok: true, cancelled: true, folder: '', files: {}, truncated: false, skipped: 0 })),
    fileOpenRecent: vi.fn(async (_s: string, p: string) => (calls.push(['fileOpenRecent', p]), opened(p, 'think recent\n'))),
    fileSave: vi.fn(async (_s: string, spec: unknown) => (calls.push(['fileSave', spec]), opts.saveCode ? { ok: false, code: opts.saveCode, error: 'permission denied', path: '', name: '' } : { ok: true, path: '/w/main.mush', name: 'main.mush' })),
    fileSaveAs: vi.fn(async (_s: string, spec: unknown) => (calls.push(['fileSaveAs', spec]), next.saveAs)),
    fileRecent: vi.fn(async () => ({ ok: true, files: next.recent })),
    fileClearRecent: vi.fn(async () => ({ ok: true })),
  } as unknown as EngineAPI;
  useUi.getState().setEngine(engine);
  useSessions.setState({
    sessions: { w1: { id: 'w1', name: 'W', host: 'h', port: 1, tls: false, state: 'connected', startedAt: 0, firstSeq: 0, lastSeq: 0, unread: 0, attached: 1, remoteEcho: false, via: 'direct', gameType: 'cobramush', gameFamily: 'mush' } },
    order: ['w1'],
    fg: 'w1',
  });
  return { engine, calls, next };
}

const viewOf = (): EditorView => EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)!;
const typeAtEnd = (s: string): void => {
  const v = viewOf();
  act(() => v.dispatch({ changes: { from: v.state.doc.length, insert: s } }));
};
async function openMain(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Open a mushcode file' }));
  await screen.findByText('main.mush');
  await waitFor(() => expect(document.querySelector('.cm-editor')).not.toBeNull());
}

beforeEach(() => {
  installDomShims();
  resetStores();
  resetSessionPool();
});

describe('workbench with native file panels', () => {
  it('shows panel buttons instead of the file inputs', async () => {
    setup();
    render(<UmppWorkbench />);
    expect(await screen.findByRole('button', { name: 'Open a mushcode file' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open a folder' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled(); // nothing open yet
    expect(screen.getByRole('combobox', { name: 'Open recent' })).toBeEnabled();
    expect(document.querySelector('input[type=file][aria-label="Open a mushcode file"]')).toBeNull();
    expect(document.querySelector('input[type=file][aria-label="Open a folder"]')).toBeNull();
  });

  it('opens at the last location (a start key), and the file\'s folder is the include pool', async () => {
    const { calls } = setup();
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await openMain(user);
    expect(calls[0]).toEqual(['fileOpen', { startKey: 'umpp' }]);
    expect(await screen.findByText(/2 file\(s\) from w are the include pool/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('think from inc')).toBeInTheDocument());
    expect(screen.getByText('found')).toBeInTheDocument(); // the include next to the file resolved
  });

  it('marks unsaved changes, saves in place with the button and with Ctrl-S, and clears the mark', async () => {
    const { calls } = setup();
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await openMain(user);
    expect(screen.queryByRole('img', { name: 'unsaved changes' })).toBeNull();
    typeAtEnd('think more\n');
    expect(await screen.findByRole('img', { name: 'unsaved changes' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('img', { name: 'unsaved changes' })).toBeNull());
    expect(calls.find((c) => c[0] === 'fileSave')).toEqual(['fileSave', { path: '/w/main.mush', text: MAIN + 'think more\n', encoding: 'utf-8' }]);
    typeAtEnd('think again\n');
    await screen.findByRole('img', { name: 'unsaved changes' });
    fireEvent.keyDown(document.querySelector('.cm-content')!, { key: 's', ctrlKey: true });
    await waitFor(() => expect(calls.filter((c) => c[0] === 'fileSave')).toHaveLength(2));
    expect((calls.filter((c) => c[0] === 'fileSave')[1][1] as { text: string }).text).toBe(MAIN + 'think more\nthink again\n');
    fireEvent.keyDown(document.querySelector('.cm-content')!, { key: 's', metaKey: true });
    await waitFor(() => expect(calls.filter((c) => c[0] === 'fileSave')).toHaveLength(3)); // Cmd-S too
  });

  it('Save as asks for a place, then Save writes there', async () => {
    const { calls } = setup();
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await openMain(user);
    typeAtEnd('x\n');
    await user.click(screen.getByRole('button', { name: 'Save as' }));
    await screen.findByText('copy.mush');
    expect(calls.find((c) => c[0] === 'fileSaveAs')![1]).toMatchObject({ suggestedName: 'main.mush', text: MAIN + 'x\n', startKey: 'umpp' });
    expect(screen.queryByRole('img', { name: 'unsaved changes' })).toBeNull();
    typeAtEnd('y\n');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c[0] === 'fileSave')).toBe(true));
    expect(calls.find((c) => c[0] === 'fileSave')![1]).toMatchObject({ path: '/w/copy.mush' });
  });

  it('a file the host would not let it write falls back to the Save panel', async () => {
    const { calls } = setup({ saveCode: 'denied' });
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await openMain(user);
    typeAtEnd('x\n');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c[0] === 'fileSaveAs')).toBe(true));
    expect(calls.map((c) => c[0])).toEqual(['fileOpen', 'fileSave', 'fileSaveAs']);
  });

  it('asks before another file replaces unsaved changes: cancel, discard, or save first', async () => {
    const { calls, next } = setup();
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await openMain(user);
    typeAtEnd('edit\n');
    next.open = opened('/w/other.mush', 'think other\n');
    await user.click(screen.getByRole('button', { name: 'Open a mushcode file' }));
    let ask = await screen.findByRole('alertdialog', { name: 'Unsaved changes' });
    expect(calls.filter((c) => c[0] === 'fileOpen')).toHaveLength(1); // nothing opened yet
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByText('main.mush')).toBeInTheDocument();
    // Back is guarded too
    await user.click(screen.getByRole('button', { name: 'Back' }));
    ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(useUi.getState().view).not.toBe('editor');
    // save, then open
    await user.click(screen.getByRole('button', { name: 'Open a mushcode file' }));
    ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Save' }));
    await screen.findByText('other.mush');
    expect(calls.map((c) => c[0])).toEqual(['fileOpen', 'fileSave', 'fileOpen']);
    // discard
    await waitFor(() => expect(document.querySelector('.cm-editor')).not.toBeNull());
    typeAtEnd('more\n');
    next.open = opened('/w/third.mush', 'think third\n');
    await user.click(screen.getByRole('button', { name: 'Open a mushcode file' }));
    ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: "Don't save" }));
    await screen.findByText('third.mush');
    expect(calls.filter((c) => c[0] === 'fileSave')).toHaveLength(1);
  });

  it('no question when nothing changed', async () => {
    const { calls, next } = setup();
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await openMain(user);
    next.open = opened('/w/other.mush', 'think other\n');
    await user.click(screen.getByRole('button', { name: 'Open a mushcode file' }));
    await screen.findByText('other.mush');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls.filter((c) => c[0] === 'fileOpen')).toHaveLength(2);
  });

  it('Open recent reopens a remembered file', async () => {
    const { calls } = setup();
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    const sel = await screen.findByRole('combobox', { name: 'Open recent' });
    await waitFor(() => expect(within(sel).getByRole('option', { name: 'old.mush' })).toBeInTheDocument());
    await user.selectOptions(sel, '/w/old.mush');
    await waitFor(() => expect(document.querySelector('.um-file')?.textContent).toContain('old.mush'));
    expect(calls).toContainEqual(['fileOpenRecent', '/w/old.mush']);
  });

  it('a missing include is chosen through the panel, at the same last location', async () => {
    const { calls, next } = setup();
    next.open = opened('/w/main.mush', MAIN); // no pool: the include is missing
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await openMain(user);
    await screen.findByText('missing');
    next.open = opened('/w/lib/inc.minc', INC);
    await user.click(screen.getByRole('button', { name: 'Choose file... for inc.minc' }));
    await waitFor(() => expect(screen.getByText('found')).toBeInTheDocument());
    expect(calls.filter((c) => c[0] === 'fileOpen').map((c) => c[1])).toEqual([{ startKey: 'umpp' }, { multiple: true, startKey: 'umpp' }]);
  });

  it('a file dropped over unsaved changes asks first', async () => {
    setup();
    const user = userEvent.setup();
    const { container } = render(<UmppWorkbench />);
    await openMain(user);
    typeAtEnd('edit\n');
    const dt = { types: ['Files'], items: [], files: [new File(['think dropped\n'], 'dropped.mush')] };
    fireEvent.drop(container.querySelector('.um-root')!, { dataTransfer: dt });
    await screen.findByRole('alertdialog');
    expect(screen.getByText('main.mush')).toBeInTheDocument();
  });
});

describe('includes that were not loaded', () => {
  it('are named, and one folder pick loads them without replacing the open file', async () => {
    const { engine, next } = setup();
    next.open = opened('/w/main.mush', MAIN, { 'main.mush': MAIN });
    (engine.fileOpenFolder as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true, folder: '/w', files: { 'main.mush': 'think stale\n', 'inc.minc': INC }, truncated: false, skipped: 0 });
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await openMain(user);
    typeAtEnd('edited\n');
    await screen.findByText('1 not loaded.', { exact: false });
    await user.click(screen.getByRole('button', { name: 'Load from their folder...' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Load from their folder...' })).toBeNull());
    expect(viewOf().state.doc.toString()).toBe(MAIN + 'edited\n');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('workbench without native file panels', () => {
  it('keeps the file inputs and shows no Save', async () => {
    setup({ available: false });
    render(<UmppWorkbench />);
    expect(await screen.findByLabelText('Open a mushcode file')).toHaveAttribute('type', 'file');
    expect(screen.getByLabelText('Open a folder')).toHaveAttribute('type', 'file');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Open recent' })).toBeNull();
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText('Open a mushcode file'), new File(['think hi\n'], 'a.mush'));
    await screen.findByText('a.mush');
    expect(screen.queryByRole('img', { name: 'unsaved changes' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back' })); // never a question
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('an engine without the file operations at all behaves the same', async () => {
    setup();
    const e = useUi.getState().engine as unknown as Record<string, unknown>;
    delete e.fileCapabilities;
    render(<UmppWorkbench />);
    expect(await screen.findByLabelText('Open a mushcode file')).toHaveAttribute('type', 'file');
  });
});
