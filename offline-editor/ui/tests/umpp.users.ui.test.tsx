import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UmppWorkbench from '../src/components/umpp/UmppWorkbench';
import { ProfileEditor } from '../src/components/umpp/ProfileEditor';
import { resetStores, useSessions, useUi } from '../../../editor-common/ui/src/state/stores';
import { defaultProfiles, serializeProfiles, updateProfile } from '../src/lib/umpp/profiles';
import type { ProfilesFile } from '../src/lib/umpp/profiles';
import { resetSessionPool } from '../src/lib/umpp/pool';
import type { EngineAPI } from '../src/api/types';

const SRC = '\\COBRALAUNCH_USER: Root\nthink a\n\\COBRALAUNCH_USER: TASpace\nthink b\n';
beforeEach(() => {
  resetStores();
  resetSessionPool();
});

function workbench(f: ProfilesFile) {
  const reconnect = vi.fn(async () => ({ ok: true }));
  const engine = {
    umppCapabilities: vi.fn(async () => ({ ok: true, exec: false, reconnect: true, readFile: false, profiles: 'file', character: 'A' })),
    umppProfilesLoad: vi.fn(async () => ({ ok: true, text: serializeProfiles(f), exists: true })),
    umppProfilesSave: vi.fn(async () => ({ ok: true })),
    umppProfilesAside: vi.fn(async () => ({ ok: true })),
    umppReadFile: vi.fn(async () => ({ ok: true, found: false, text: '' })),
    umppSend: vi.fn(async () => ({ ok: true, lines: ['ok'] })),
    umppReconnect: reconnect,
  } as unknown as EngineAPI;
  useUi.getState().setEngine(engine);
  useSessions.setState({
    sessions: { w1: { id: 'w1', name: 'W', host: 'h', port: 1, tls: false, state: 'connected', startedAt: 0, firstSeq: 0, lastSeq: 0, unread: 0, attached: 1, remoteEcho: false, via: 'direct', gameType: 'cobramush', gameFamily: 'mush' } },
    order: ['w1'],
    fg: 'w1',
  });
}

describe('users table in the profile editor', () => {
  it('lists the script users, maps a game name, keeps the password write-only, and parks unused users', async () => {
    const onSave = vi.fn();
    const p = defaultProfiles();
    const f = updateProfile(p, { ...p.profiles[0], mode: 'reconnect', users: [{ name: 'Old', gameName: 'Old_test', password: 'x1' }] });
    const user = userEvent.setup();
    render(<ProfileEditor data={f} caps={{ exec: false, reconnect: true }} scriptUsers={['Root', 'TASpace']} onSave={onSave} onClose={() => undefined} />);
    const table = screen.getByRole('table', { name: /Users/ });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Script username', 'Game username', 'Game password']);
    expect(within(table).getByText('TASpace')).toBeInTheDocument();
    // the game name defaults to the script name and can be changed
    expect(screen.getByLabelText('User 2 game name')).toHaveValue('TASpace');
    await user.type(screen.getByLabelText('User 2 game name'), '_test');
    const pw = screen.getByLabelText('User 2 password');
    expect(pw).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: /Show what is typed in User 2 password/ }));
    expect(pw).toHaveAttribute('type', 'text');
    await user.type(pw, 'hunter2');
    await user.tab();
    expect(document.body.innerHTML).not.toContain('hunter2'); // never shown again once taken
    // saved users the script no longer names are in a collapsed list, and can be deleted
    const others = screen.getByText(/Other saved users \(1\)/);
    expect(others.closest('details')).not.toHaveAttribute('open');
    await user.click(screen.getByRole('button', { name: 'Delete saved user Old' }));
    expect(screen.queryByText(/Other saved users/)).toBeNull();
    expect(screen.getByText(/plain text in the profiles file/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save profiles' }));
    const saved = (onSave.mock.calls[0][0] as ProfilesFile).profiles[0];
    expect(saved.users).toEqual([{ name: 'TASpace', gameName: 'TASpace_test', password: 'hunter2' }]);
  });

  it('says that mode 4 ignores the table', () => {
    render(<ProfileEditor data={defaultProfiles()} caps={null} scriptUsers={['Root']} onSave={() => undefined} onClose={() => undefined} />);
    expect(screen.getByText(/ignores the table/)).toBeInTheDocument();
  });
});

describe('users in the upload dialog', () => {
  it('shows the mapping, flags a missing password, and starts once it is given', async () => {
    const p = defaultProfiles();
    const f = updateProfile(p, { ...p.profiles[0], mode: 'reconnect', users: [{ name: 'TASpace', gameName: 'TASpace_test' }, { name: 'Root', password: 'rootpw' }] });
    workbench(f);
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), new File([SRC], 'code.umpp'));
    const open = await screen.findByRole('button', { name: 'Upload...' });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    const dlg = await screen.findByRole('dialog');
    const used = within(dlg).getByRole('list', { name: 'Accounts used' });
    expect(within(used).getByText(/TASpace -> TASpace_test/)).toBeInTheDocument();
    expect(within(used).getByText(/password missing/)).toBeInTheDocument();
    expect(within(dlg).getByRole('button', { name: 'Start upload' })).toBeDisabled();
    await user.click(within(dlg).getByRole('button', { name: 'Dry run' }));
    expect(within(dlg).getByLabelText('Dry run').textContent).toContain('TASpace -> TASpace_test');
    await user.type(within(dlg).getByLabelText('User 2 password'), 'spacepw');
    await user.tab();
    expect(within(dlg).getByRole('button', { name: 'Start upload' })).toBeEnabled();
    expect(dlg.textContent).not.toContain('spacepw');
  });

  it('mode 4: the table is not shown and the dialog says it is ignored', async () => {
    const p = defaultProfiles();
    workbench(updateProfile(p, { ...p.profiles[0], mode: 'none', users: [{ name: 'Root', gameName: 'R2' }] }));
    const user = userEvent.setup();
    render(<UmppWorkbench />);
    await user.upload(screen.getByLabelText('Open a mushcode file'), new File([SRC], 'code.umpp'));
    const open = await screen.findByRole('button', { name: 'Upload...' });
    await waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByText(/ignores the user table/)).toBeInTheDocument();
    expect(within(dlg).queryByRole('table')).toBeNull();
  });
});
