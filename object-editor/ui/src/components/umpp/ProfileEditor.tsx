import { useState } from 'react';
import { Dialog } from '../dialogs/Dialog';
import {
  addProfile, deleteProfile, duplicateProfile, SWITCH_MODES, updateProfile,
} from '../../lib/umpp/profiles';
import type { Profile, ProfilesFile, SwitchMode } from '../../lib/umpp/profiles';

const MODE_TEXT: Record<SwitchMode, string> = {
  none: '4. Ignore user markers (upload as the logged-in user)',
  su: '2. @su as an authorised user',
  reconnect: '3. Log in again as each user',
  launcher: '1. cobralaunch (an external launcher)',
};
/** A password box that never shows what is stored: type, and it is taken when you leave the box or press Enter. */
function PasswordField({ label, stored, onCommit }: { label: string; stored: boolean; onCommit(pw: string): void }) {
  const [draft, setDraft] = useState('');
  const commit = (): void => {
    if (draft !== '') onCommit(draft);
    setDraft('');
  };
  return (
    <input
      aria-label={label}
      type="password"
      autoComplete="off"
      placeholder={stored ? '(kept; type to replace)' : 'no password'}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}
const lines = (s: string): string[] => s.split('\n').map((x) => x.trim()).filter(Boolean);

export interface ProfileEditorProps {
  data: ProfilesFile;
  onSave(next: ProfilesFile): void;
  onClose(): void;
  /** what this client can do, so the modes that need more can say so */
  caps: { exec: boolean; reconnect: boolean } | null;
}

/** Create, duplicate, delete and edit upload profiles. Passwords are never shown: they are typed in, and replaced, never read back. */
export function ProfileEditor({ data, onSave, onClose, caps }: ProfileEditorProps) {
  const [f, setF] = useState<ProfilesFile>(data);
  const [newName, setNewName] = useState('');
  const p = f.profiles.find((x) => x.id === f.activeId) ?? f.profiles[0];
  const set = (patch: Partial<Profile>): void => setF(updateProfile(f, { ...p, ...patch }));
  const num = (v: string, d: number): number => (Number.isFinite(Number(v)) && v !== '' ? Number(v) : d);

  return (
    <Dialog
      title="Upload profiles"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="um-primary" onClick={() => onSave(f)}>Save profiles</button>
        </>
      }
    >
      <div className="um-profiles um-form">
        <div className="um-plist" role="group" aria-label="Profiles">
          {f.profiles.map((x) => (
            <button key={x.id} type="button" aria-current={x.id === p.id} onClick={() => setF({ ...f, activeId: x.id })}>{x.name}</button>
          ))}
          <input aria-label="New profile name" placeholder="New profile name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button type="button" onClick={() => { setF(addProfile(f, newName || 'New profile')); setNewName(''); }}>New</button>
          <button type="button" onClick={() => setF(duplicateProfile(f, p.id))}>Duplicate</button>
          <button type="button" onClick={() => setF(deleteProfile(f, p.id))}>Delete</button>
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label>Name<input value={p.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <fieldset>
            <legend>How to act as another user</legend>
            {SWITCH_MODES.map((m) => (
              <label key={m} className="um-inline">
                <input type="radio" name="um-mode" checked={p.mode === m} onChange={() => set({ mode: m })} />
                {MODE_TEXT[m]}
              </label>
            ))}
            {p.mode === 'launcher' && caps && !caps.exec && <p className="um-note">This client cannot run programs yet; the profile is kept for when it can (docs/host-exec.md).</p>}
            {p.mode === 'reconnect' && caps && !caps.reconnect && <p className="um-note">This client cannot log in again yet; the profile is kept for when it can.</p>}
          </fieldset>
          {p.mode === 'su' && (
            <fieldset>
              <legend>@su</legend>
              <label>Switch command ({'{user}'} is the account)<input value={p.su.command} onChange={(e) => set({ su: { ...p.su, command: e.target.value } })} /></label>
              <label>Back to the previous account<input value={p.su.logout} onChange={(e) => set({ su: { ...p.su, logout: e.target.value } })} /></label>
              <label className="um-inline"><input type="checkbox" checked={p.su.verify} onChange={(e) => set({ su: { ...p.su, verify: e.target.checked } })} />Ask the game who we are after each switch</label>
              <label>Who-am-I command<input value={p.su.whoami} onChange={(e) => set({ su: { ...p.su, whoami: e.target.value } })} /></label>
            </fieldset>
          )}
          {p.mode === 'reconnect' && (
            <fieldset>
              <legend>Login</legend>
              <label>Login line ({'{user}'}, {'{password}'})<input value={p.reconnect.login} onChange={(e) => set({ reconnect: { ...p.reconnect, login: e.target.value } })} /></label>
              <label>Log in as this account at the end<input value={p.reconnect.restoreUser} onChange={(e) => set({ reconnect: { ...p.reconnect, restoreUser: e.target.value } })} /></label>
            </fieldset>
          )}
          {p.mode === 'launcher' && (
            <fieldset>
              <legend>cobralaunch</legend>
              <label>Path of this game's cobralaunch (absolute)<input value={p.launcher.path} onChange={(e) => set({ launcher: { ...p.launcher, path: e.target.value } })} /></label>
              <label>Game directory (holds cobraipc.sock)<input value={p.launcher.gameDir} onChange={(e) => set({ launcher: { ...p.launcher, gameDir: e.target.value } })} /></label>
              <label>Timeout per part (seconds)<input inputMode="numeric" value={p.launcher.timeoutS} onChange={(e) => set({ launcher: { ...p.launcher, timeoutS: num(e.target.value, 30) } })} /></label>
            </fieldset>
          )}
          <fieldset>
            <legend>Users</legend>
            {p.users.map((u, i) => (
              <div key={i} className="um-inline" style={{ display: 'flex', gap: 6 }}>
                <input aria-label={`User ${i + 1} name`} value={u.name} onChange={(e) => set({ users: p.users.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                <PasswordField label={`User ${i + 1} password`} stored={!!u.password} onCommit={(pw) => set({ users: p.users.map((x, j) => (j === i ? { ...x, password: pw } : x)) })} />
                {u.password && <button type="button" onClick={() => set({ users: p.users.map((x, j) => (j === i ? { name: x.name } : x)) })}>Forget password</button>}
                <button type="button" aria-label={`Remove user ${i + 1}`} onClick={() => set({ users: p.users.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
            <button type="button" onClick={() => set({ users: [...p.users, { name: '' }] })}>Add user</button>
            <p className="um-note">Only the log-in-again mode uses passwords. They are kept in plain text in the profiles file, so leave them out and give them when an upload starts if that file is shared (docs/UMPP.md, security note).</p>
          </fieldset>
          <label>User for code before the first marker (blank: the logged-in user)<input value={p.defaultUser} onChange={(e) => set({ defaultUser: e.target.value })} /></label>
          <label>Marker line pattern (regular expression, the account is group 1)<input value={p.markerPattern} onChange={(e) => set({ markerPattern: e.target.value })} /></label>
          <div className="um-inline" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label>Delay between commands (ms)<input inputMode="numeric" value={p.rateMs} onChange={(e) => set({ rateMs: num(e.target.value, 150) })} /></label>
            <label>Wait for a reply (ms)<input inputMode="numeric" value={p.timeoutMs} onChange={(e) => set({ timeoutMs: num(e.target.value, 10000) })} /></label>
            <label className="um-inline"><input type="checkbox" checked={p.stopOnError} onChange={(e) => set({ stopOnError: e.target.checked })} />Stop on the first error</label>
          </div>
          <label>Reply lines that mean an error (one regular expression per line)<textarea value={p.errorPatterns.join('\n')} onChange={(e) => set({ errorPatterns: lines(e.target.value) })} /></label>
          <label>Defines, like -D (NAME=value, one per line)
            <textarea
              value={p.defines.map((d) => `${d.name}=${d.value}`).join('\n')}
              onChange={(e) => set({ defines: lines(e.target.value).map((l) => { const i = l.indexOf('='); return i < 0 ? { name: l, value: '' } : { name: l.slice(0, i), value: l.slice(i + 1) }; }) })}
            />
          </label>
          <label>Include paths, like -I (one per line)<textarea value={p.includePaths.join('\n')} onChange={(e) => set({ includePaths: lines(e.target.value) })} /></label>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <label className="um-inline"><input type="checkbox" checked={p.strictAdam} onChange={(e) => set({ strictAdam: e.target.checked })} />Adam Dray unformat (-uf)</label>
            <label className="um-inline"><input type="checkbox" checked={p.wordBoundaries} onChange={(e) => set({ wordBoundaries: e.target.checked })} />Macros are whole words (-w)</label>
            <label className="um-inline"><input type="checkbox" checked={p.blankSuppress} onChange={(e) => set({ blankSuppress: e.target.checked })} />Suppress blank lines in includes (-b)</label>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
