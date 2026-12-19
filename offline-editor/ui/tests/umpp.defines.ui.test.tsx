import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import UmppWorkbench from '../src/components/umpp/UmppWorkbench';
import { resetStores, useSessions, useUi } from '../../../editor-common/ui/src/state/stores';
import { resetSessionPool } from '../src/lib/umpp/pool';
import type { EngineAPI } from '../src/api/types';

const file = (name: string, text: string): File => new File([text], name, { type: 'text/plain' });
// invented script: ACME_OBJ is a placeholder nothing defines; SIZE is defined in an include
const MAIN =
  '#include "inc.h"\n' +
  [0, 1, 2].map((i) => `&CMD_THING_${i} ACME_OBJ=$+thing/${i}:@pemit %#=[u(ACME_OBJ/FN_SHOW,${i})] SIZE`).join('\n') +
  '\n';
const INC = '\n#define SIZE 3\n';
let saved: string[] = [];

function setup() {
  saved = [];
  const engine = {
    umppCapabilities: vi.fn(async () => ({ ok: true, exec: false, reconnect: false, readFile: false, profiles: 'file', character: 'A' })),
    umppProfilesLoad: vi.fn(async () => ({ ok: true, text: '', exists: false })),
    umppProfilesSave: vi.fn(async (_s: string, text: string) => {
      saved.push(text);
      return { ok: true };
    }),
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

async function open(user: ReturnType<typeof userEvent.setup>, main = MAIN) {
  render(<UmppWorkbench />);
  await user.upload(screen.getByLabelText('Open a mushcode file'), file('main.mush', main));
  await user.upload(screen.getByLabelText('Add include files'), file('inc.h', INC));
  await user.click(await screen.findByRole('tab', { name: /Defines/ }));
}

describe('Defines tab', () => {
  it('lists the undefined placeholder with its use count, in the tab label', async () => {
    const user = userEvent.setup();
    await open(user);
    const sec = await screen.findByLabelText('Not defined');
    expect(await within(sec).findByText('ACME_OBJ')).toBeInTheDocument();
    expect(within(sec).getByText('used 6 times')).toBeInTheDocument();
    expect(within(sec).getByText('likely')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Defines (1 undefined)' })).toBeInTheDocument();
    // attribute names are not offered as defines
    expect(within(sec).queryByText('CMD_THING_0')).toBeNull();
    expect(within(screen.getByText(/Attribute names, not defines/).closest('details')!).getByText('CMD_THING_0')).toBeInTheDocument();
  });

  it('assigns a value: commands change, the tab label clears, the value is saved in the profile', async () => {
    const user = userEvent.setup();
    await open(user);
    const input = await screen.findByLabelText('Value for ACME_OBJ');
    await user.type(input, '#42{Enter}');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Defines' })).toBeInTheDocument());
    const sec = screen.getByLabelText('Not defined');
    expect(await within(sec).findByText('assigned')).toBeInTheDocument();
    expect(await within(sec).findByText('used 6 times')).toBeInTheDocument();
    expect((within(sec).getByLabelText('Value for ACME_OBJ') as HTMLInputElement).value).toBe('#42');
    await user.click(screen.getByRole('tab', { name: /Commands/ }));
    expect(await screen.findByText(/^&CMD_THING_0 #42=/)).toBeInTheDocument();
    expect(JSON.parse(saved[saved.length - 1]).profiles[0].defineValues).toEqual({ ACME_OBJ: '#42' });
    // Remove brings it back as undefined
    await user.click(screen.getByRole('tab', { name: /Defines/ }));
    await user.click(screen.getByRole('button', { name: 'Remove the value of ACME_OBJ' }));
    expect(await screen.findByRole('tab', { name: 'Defines (1 undefined)' })).toBeInTheDocument();
  });

  it('commits on blur too, and an unchanged or blank box commits nothing', async () => {
    const user = userEvent.setup();
    await open(user);
    const input = await screen.findByLabelText('Value for ACME_OBJ');
    await user.click(input);
    await user.tab();
    expect(saved).toEqual([]);
    await user.type(input, '#7');
    await user.tab();
    await waitFor(() => expect(saved.length).toBe(1));
  });

  it('shows where a name is defined (through which include), overrides it, and resets', async () => {
    const user = userEvent.setup();
    await open(user);
    const sec = await screen.findByLabelText('Defined');
    const go = await within(sec).findByRole('button', { name: 'Go to the definition of SIZE at inc.h:2' });
    expect(go).toHaveTextContent('inc.h:2 via main.mush:1');
    expect(within(sec).getByText('used 3 times')).toBeInTheDocument();
    await user.type(within(sec).getByLabelText('Override SIZE'), '9{Enter}');
    expect(await within(sec).findByText('overridden')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Commands/ }));
    expect(await screen.findByText(/\[u\(ACME_OBJ\/FN_SHOW,0\)\] 9$/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Defines/ }));
    await user.click(screen.getByRole('button', { name: 'Reset SIZE' }));
    await waitFor(() => expect(screen.queryByText('overridden')).toBeNull());
    await user.click(screen.getByRole('tab', { name: /Commands/ }));
    expect(await screen.findByText(/\[u\(ACME_OBJ\/FN_SHOW,0\)\] 3$/)).toBeInTheDocument();
    // the override did not touch the source
    expect(JSON.parse(saved[saved.length - 1]).profiles[0].defineValues).toEqual({});
  });

  it('jumps: a definition in an include opens that file as a tab with the line selected, a use moves the editor cursor', async () => {
    const user = userEvent.setup();
    await open(user);
    const sec = await screen.findByLabelText('Defined');
    await user.click(await within(sec).findByRole('button', { name: 'Go to the definition of SIZE at inc.h:2' }));
    const fileTab = await screen.findByRole('tab', { name: 'inc.h' });
    expect(fileTab).toHaveAttribute('aria-selected', 'true');
    const incView = EditorView.findFromDOM(document.querySelector('.cm-content') as HTMLElement)!;
    expect(incView.state.doc.toString()).toContain('#define SIZE 3');
    expect(incView.state.doc.lineAt(incView.state.selection.main.from).number).toBe(2);
    await user.click(screen.getByRole('tab', { name: 'main.mush' }));
    // a use in the open file
    const nd = screen.getByLabelText('Not defined');
    await user.click(within(nd).getByRole('button', { name: /ACME_OBJ: used 6 times/ }));
    await user.click(within(nd).getByRole('button', { name: 'Go to ACME_OBJ at main.mush:3' }));
    const view = EditorView.findFromDOM(document.querySelector('.cm-content') as HTMLElement)!;
    const sel = view.state.selection.main;
    expect(view.state.doc.lineAt(sel.from).number).toBe(3);
    expect(view.state.sliceDoc(sel.from, sel.to)).toBe('ACME_OBJ');
  });

  it('Ignore hides a name and counts nothing; Restore brings it back; the choice is saved', async () => {
    const user = userEvent.setup();
    await open(user);
    await user.click(await screen.findByRole('button', { name: 'Ignore ACME_OBJ' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Defines' })).toBeInTheDocument());
    expect(screen.getByText('Nothing is missing.')).toBeInTheDocument();
    expect(JSON.parse(saved[saved.length - 1]).profiles[0].ignoredNames).toEqual(['ACME_OBJ']);
    await user.click(screen.getByText(/Ignored names \(1\)/));
    await user.click(screen.getByRole('button', { name: 'Stop ignoring ACME_OBJ' }));
    expect(await screen.findByRole('tab', { name: 'Defines (1 undefined)' })).toBeInTheDocument();
  });

  it('Treat as a define lists a capitalised name from the weak list', async () => {
    const user = userEvent.setup();
    await open(user, '&A me=say SOME_WORD\n&B me=say SOME_WORD\n');
    expect(screen.getByRole('tab', { name: 'Defines' })).toBeInTheDocument();
    await user.click(await screen.findByText(/Other names used in capitals/));
    await user.click(screen.getByRole('button', { name: 'Treat SOME_WORD as a define' }));
    expect(await screen.findByRole('tab', { name: 'Defines (1 undefined)' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Not defined')).getByText('marked by you')).toBeInTheDocument();
  });

  it('keeps the values when another file with the same names is opened; filter and only-problems work', async () => {
    const user = userEvent.setup();
    await open(user);
    await user.type(await screen.findByLabelText('Value for ACME_OBJ'), '#42{Enter}');
    await within(screen.getByLabelText('Not defined')).findByText('assigned');
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('other.mush', '&X ACME_OBJ=1\n&Y ACME_OBJ=2\n'));
    await screen.findByText('other.mush');
    const nd = screen.getByLabelText('Not defined');
    await waitFor(() => expect(within(nd).getByText('used 2 times')).toBeInTheDocument());
    expect((within(nd).getByLabelText('Value for ACME_OBJ') as HTMLInputElement).value).toBe('#42');
    await user.type(screen.getByLabelText('Filter names'), 'zzz');
    expect(within(screen.getByLabelText('Not defined')).queryByText('ACME_OBJ')).toBeNull();
    await user.clear(screen.getByLabelText('Filter names'));
    await user.click(screen.getByLabelText('Show only problems'));
    expect(within(screen.getByLabelText('Defined')).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('conditional flags: an undefined flag is listed with what it does; giving it a value turns the block on', async () => {
    const user = userEvent.setup();
    await open(user, '#ifdef FEAT_X\n&A me=on\n#endif\n&B me=1\n');
    const flags = await screen.findByLabelText('Conditional flags');
    expect(within(flags).getByText('FEAT_X')).toBeInTheDocument();
    expect(within(flags).getByText(/not defined: 0 block\(s\) on, 1 off/)).toBeInTheDocument();
    expect(within(screen.getByLabelText('Not defined')).getByText('tested by #ifdef')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Value for FEAT_X'), '1{Enter}');
    await waitFor(() => expect(within(screen.getByLabelText('Conditional flags')).getByText(/1 block\(s\) on/)).toBeInTheDocument());
    await user.click(screen.getByRole('tab', { name: /Commands/ }));
    expect(await screen.findByText('&A me=on')).toBeInTheDocument();
  });

  it('Dry run and the Upload dialog show the effective defines and warn about names still undefined', async () => {
    const user = userEvent.setup();
    await open(user);
    await user.click(screen.getByRole('tab', { name: 'Dry run' }));
    expect(await screen.findByText(/ACME_OBJ is not defined \(6 use/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Defines/ }));
    await user.type(within(screen.getByLabelText('Defined')).getByLabelText('Override SIZE'), '9{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Upload...' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByText(/Warning: ACME_OBJ is not defined/)).toBeInTheDocument();
    expect(within(dlg).getByRole('list', { name: 'Effective defines' })).toHaveTextContent('SIZE = 9');
    // a warning is not a blocker
    expect(within(dlg).getByRole('button', { name: 'Start upload' })).toBeEnabled();
  });
});

describe('files of the script as tabs, and go to definition', () => {
  it('shows the main file and each include as tabs, and edits an included file in place', async () => {
    const user = userEvent.setup();
    await open(user);
    expect(await screen.findByRole('tab', { name: 'main.mush' })).toHaveAttribute('aria-selected', 'true');
    await user.click(await screen.findByRole('tab', { name: 'inc.h' }));
    const view = EditorView.findFromDOM(document.querySelector('.cm-content') as HTMLElement)!;
    expect(view.state.doc.toString()).toBe(INC);
    view.dispatch({ changes: { from: view.state.doc.length, insert: '#define EXTRA 9\n' } });
    await user.click(await screen.findByRole('tab', { name: /Defines/ }));
    expect(await screen.findByText('EXTRA')).toBeInTheDocument();
  });

  it('a missing include is a tab you can fill, and the Defines tab says definitions may be in it', async () => {
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('main.mush', MAIN));
    expect(await screen.findByRole('tab', { name: /inc\.h \(missing\)/ })).toBeInTheDocument();
    await user.click(await screen.findByRole('tab', { name: /Defines/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/inc\.h was not found/);
  });

  it('F12 on a name goes to its #define in the included file', async () => {
    const user = userEvent.setup();
    await open(user);
    await user.click(await screen.findByRole('tab', { name: 'main.mush' }));
    const view = EditorView.findFromDOM(document.querySelector('.cm-content') as HTMLElement)!;
    const at = view.state.doc.toString().indexOf('SIZE');
    view.dispatch({ selection: { anchor: at + 1 } });
    view.contentDOM.focus();
    await user.keyboard('{F12}');
    expect(await screen.findByRole('tab', { name: 'inc.h' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('find in the result pane', () => {
  it('Cmd+F opens a find bar that counts and steps through matches in the pane; Escape closes it', async () => {
    const user = userEvent.setup();
    await open(user);
    await user.click(screen.getByRole('tab', { name: 'Dry run' }));
    await user.keyboard('{Meta>}f{/Meta}');
    const box = await screen.findByLabelText('Find');
    await user.type(box, 'thing');
    const status = await screen.findByText(/1 of \d+/);
    const total = Number(/of (\d+)/.exec(status.textContent ?? '')![1]);
    expect(total).toBeGreaterThan(1);
    await user.keyboard('{Enter}');
    expect(await screen.findByText(`2 of ${total}`)).toBeInTheDocument();
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(await screen.findByText(`1 of ${total}`)).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, 'zzzz-not-there');
    expect(await screen.findByText('no matches')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('Find')).toBeNull();
  });
});

describe('UMPP Help', () => {
  it('a button in the bar opens the help; it explains #define, #include and the user marker; Escape closes it', async () => {
    const user = userEvent.setup();
    await open(user);
    await user.click(screen.getByRole('button', { name: 'UMPP Help' }));
    const help = await screen.findByLabelText('UMPP help');
    expect(within(help).getByRole('heading', { name: '#define: macros' })).toBeInTheDocument();
    expect(within(help).getByRole('heading', { name: '#include: other files' })).toBeInTheDocument();
    expect(within(help).getByText(/COBRALAUNCH_USER: TANPCSystem/)).toBeInTheDocument();
    expect(within(help).getByRole('table')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('UMPP help')).toBeNull();
  });
});

