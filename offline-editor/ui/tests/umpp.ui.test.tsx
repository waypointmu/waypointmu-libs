import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UmppWorkbench from '../src/components/umpp/UmppWorkbench';
import { ProfileEditor } from '../src/components/umpp/ProfileEditor';
import { resetStores, useSessions, useUi } from '../../../editor-common/ui/src/state/stores';
import { defaultProfiles, serializeProfiles, parseProfiles, updateProfile } from '../src/lib/umpp/profiles';
import type { ProfilesFile } from '../src/lib/umpp/profiles';
import type { EngineAPI } from '../src/api/types';
import { resetSessionPool } from '../src/lib/umpp/pool';

const SRC = '#define GREET hello\nthink GREET\n#warning check me\n\\COBRALAUNCH_USER: Root\nthink as root\n';

function setup(stored?: ProfilesFile, caps: Record<string, unknown> = {}) {
  const sent: string[] = [];
  let saved = stored ? serializeProfiles(stored) : undefined;
  const engine = {
    umppCapabilities: vi.fn(async () => ({ ok: true, exec: false, reconnect: false, readFile: false, profiles: 'file', character: 'Admin', ...caps })),
    umppProfilesLoad: vi.fn(async () => ({ ok: true, text: saved ?? '', exists: saved !== undefined })),
    umppProfilesSave: vi.fn(async (_s: string, t: string) => ((saved = t), { ok: true })),
    umppProfilesAside: vi.fn(async () => ({ ok: true })),
    umppReadFile: vi.fn(async () => ({ ok: true, found: false, text: '' })),
    umppSend: vi.fn(async (_s: string, t: string) => (sent.push(t), { ok: true, lines: ['Set.'] })),
    umppExec: vi.fn(),
    umppReconnect: vi.fn(),
  } as unknown as EngineAPI;
  useUi.getState().setEngine(engine);
  useSessions.setState({
    sessions: { w1: { id: 'w1', name: 'Test World', host: 'h', port: 1, tls: false, state: 'connected', startedAt: 0, firstSeq: 0, lastSeq: 0, unread: 0, attached: 1, remoteEcho: false, via: 'direct', gameType: 'cobramush', gameFamily: 'mush' } },
    order: ['w1'],
    fg: 'w1',
  });
  return { engine, sent, saved: () => saved };
}
const file = (name: string, text: string) => new File([text], name, { type: 'text/plain' });

beforeEach(() => {
  resetStores();
  resetSessionPool();
});

describe('UMPP workbench', () => {
  it('opens a file, shows its commands with the marker, and its problems', async () => {
    setup();
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('code.umpp', SRC));
    await screen.findByText('code.umpp');
    expect(await screen.findByText('think hello')).toBeInTheDocument();
    expect(screen.getByText('as Root')).toBeInTheDocument();
    expect(await screen.findByText(/3 command/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Problems/ }));
    expect(screen.getByText('warning: check me')).toBeInTheDocument();
    expect(screen.getByText('code.umpp:3')).toBeInTheDocument();
  });

  it('highlights the source and marks the warning line in the gutter', async () => {
    setup();
    const user = userEvent.setup();
    const { container } = render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('code.umpp', SRC));
    await waitFor(() => expect(container.querySelector('.umpp-directive')).not.toBeNull());
    expect(container.querySelector('.umpp-user')?.textContent).toContain('COBRALAUNCH_USER');
    await waitFor(() => expect(container.querySelector('.cm-lint-marker-warning')).not.toBeNull());
  });

  it('uploads through the engine: dry run first, then every command with a log', async () => {
    const { sent } = setup();
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('code.umpp', SRC));
    const open = await screen.findByRole('button', { name: 'Upload...' });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    const dlg = await screen.findByRole('dialog');
    await user.click(within(dlg).getByRole('button', { name: 'Dry run' }));
    expect(within(dlg).getByLabelText('Dry run').textContent).toContain('think hello');
    expect(sent).toEqual([]); // a dry run sends nothing
    await user.click(within(dlg).getByRole('button', { name: 'Start upload' }));
    await waitFor(() => expect(within(dlg).getByRole('status').textContent).toContain('2 sent'));
    expect(sent).toEqual(['think hello', 'think as root']);
    expect(within(dlg).getByLabelText('Upload log')).toBeInTheDocument();
  });

  it('asks for a missing password for this upload only, in a masked box', async () => {
    const p = defaultProfiles();
    const f = updateProfile(p, { ...p.profiles[0], mode: 'reconnect', users: [{ name: 'Root' }] });
    setup(f, { reconnect: true });
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), file('code.umpp', SRC));
    const open = await screen.findByRole('button', { name: 'Upload...' });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    const dlg = await screen.findByRole('dialog');
    const box = within(dlg).getByLabelText('User 1 password');
    expect(box).toHaveAttribute('type', 'password');
    expect(within(dlg).getByRole('button', { name: 'Start upload' })).toBeDisabled();
    await user.type(box, 'secret');
    await user.tab();
    expect(within(dlg).getByRole('button', { name: 'Start upload' })).toBeEnabled();
    await user.click(within(dlg).getByRole('button', { name: 'Dry run' }));
    expect(dlg.textContent).not.toContain('secret');
  });
});

describe('profile editor', () => {
  it('creates a profile with a user whose password is never shown and is saved', async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(<ProfileEditor data={defaultProfiles()} caps={{ exec: false, reconnect: false }} onSave={onSave} onClose={() => undefined} />);
    await user.type(screen.getByLabelText('New profile name'), 'My Game');
    await user.click(screen.getByRole('button', { name: 'New' }));
    await user.click(screen.getByRole('radio', { name: /Log in again/ }));
    expect(screen.getByText(/cannot log in again yet/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    await user.type(screen.getByLabelText('User 1 name'), 'Root');
    const pw = screen.getByLabelText('User 1 password');
    expect(pw).toHaveAttribute('type', 'password');
    await user.type(pw, 'topsecret');
    await user.tab();
    // the stored password is not put back in the box
    expect(screen.getByLabelText('User 1 password')).toHaveValue('');
    expect(screen.getByLabelText('User 1 password')).toHaveAttribute('placeholder', expect.stringContaining('kept'));
    expect(document.body.innerHTML).not.toContain('topsecret');
    await user.click(screen.getByRole('button', { name: 'Save profiles' }));
    const saved = onSave.mock.calls[0][0] as ProfilesFile;
    expect(saved.profiles.map((p) => p.name)).toEqual(['Upload as the logged-in user', 'My Game']);
    expect(saved.profiles[1]).toMatchObject({ mode: 'reconnect', users: [{ name: 'Root', password: 'topsecret' }] });
    expect(parseProfiles(serializeProfiles(saved)).data).toEqual(saved);
  });

  it('duplicates and deletes profiles', async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    render(<ProfileEditor data={defaultProfiles()} caps={null} onSave={onSave} onClose={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(screen.getByRole('button', { name: 'Upload as the logged-in user (copy)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Save profiles' }));
    expect((onSave.mock.calls[0][0] as ProfilesFile).profiles).toHaveLength(1);
  });
});
