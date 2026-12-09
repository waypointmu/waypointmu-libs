import { useState } from 'react';
import type { Profile, UserEntry } from '../../lib/umpp/profiles';
import { gameNameFor } from '../../lib/umpp/profiles';

/**
 * A password box that never shows what is stored: type, and it is taken when you leave the box or
 * press Enter. The toggle shows or hides only what is being typed.
 */
export function PasswordField({ label, stored, onCommit }: { label: string; stored: boolean; onCommit(pw: string): void }) {
  const [draft, setDraft] = useState('');
  const [shown, setShown] = useState(false);
  const commit = (): void => {
    if (draft !== '') onCommit(draft);
    setDraft('');
  };
  return (
    <span className="um-pw">
      <input
        aria-label={label}
        type={shown ? 'text' : 'password'}
        autoComplete="off"
        placeholder={stored ? '(kept; type to replace)' : 'asked at upload'}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      <button type="button" aria-label={`${shown ? 'Hide' : 'Show'} what is typed in ${label}`} aria-pressed={shown} onClick={() => setShown(!shown)}>
        {shown ? 'Hide' : 'Show'}
      </button>
    </span>
  );
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export interface UsersTableProps {
  profile: Profile;
  /** the accounts the open script names (marker lines, includes too, and the default user) */
  scriptUsers: string[];
  onUsers(users: UserEntry[]): void;
  /** Passwords typed here are for this run only and not saved (the upload dialog). */
  onRunPassword?(gameName: string, pw: string): void;
  /** game accounts that were given a run-only password */
  runPasswords?: Record<string, string>;
}

/** SCRIPT USERNAME | GAME USERNAME | GAME PASSWORD, one row per account the script names. */
export function UsersTable({ profile, scriptUsers, onUsers, onRunPassword, runPasswords = {} }: UsersTableProps) {
  const users = profile.users;
  const inScript = (n: string): boolean => scriptUsers.some((s) => same(s, n));
  // with no script open every saved row is shown in the table
  const hasScript = scriptUsers.length > 0;
  const rows: { script: string; entry: UserEntry | undefined; index: number }[] = [];
  scriptUsers.forEach((s) => rows.push({ script: s, entry: users.find((u) => same(u.name, s)), index: rows.length }));
  users.forEach((u) => {
    if (u.name === '' || (!hasScript && !inScript(u.name))) rows.push({ script: u.name, entry: u, index: rows.length });
  });
  const others = hasScript ? users.filter((u) => u.name !== '' && !inScript(u.name)) : [];

  const upsert = (script: string, patch: Partial<UserEntry>, oldName = script): void => {
    const i = users.findIndex((u) => same(u.name, oldName) && (oldName !== '' || u === users.find((x) => x.name === '')));
    if (i < 0) onUsers([...users, { name: script, ...patch }]);
    else onUsers(users.map((u, j) => (j === i ? { ...u, name: script, ...patch } : u)));
  };
  const remove = (u: UserEntry): void => onUsers(users.filter((x) => x !== u));
  const gameCell = (r: { script: string; entry: UserEntry | undefined; index: number }): string => (r.entry && r.entry.gameName !== undefined ? r.entry.gameName : r.script);

  return (
    <div className="um-users">
      <table aria-label="Users: script name and game account">
        <thead>
          <tr><th scope="col">Script username</th><th scope="col">Game username</th><th scope="col">Game password</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.index}>
              <td>
                {inScript(r.script) && r.script !== '' ? (
                  <span className="um-user">{r.script}</span>
                ) : (
                  <input aria-label={`User ${r.index + 1} name`} value={r.script} onChange={(e) => upsert(e.target.value, {}, r.script)} />
                )}
              </td>
              <td>
                <input
                  aria-label={`User ${r.index + 1} game name`}
                  value={gameCell(r)}
                  placeholder={r.script}
                  onChange={(e) => upsert(r.script, { gameName: e.target.value === r.script ? undefined : e.target.value })}
                />
              </td>
              <td>
                <PasswordField
                  label={`User ${r.index + 1} password`}
                  stored={!!r.entry?.password || !!runPasswords[gameNameFor(profile, r.script)]}
                  onCommit={(pw) => (onRunPassword ? onRunPassword(gameNameFor(profile, r.script), pw) : upsert(r.script, { password: pw }))}
                />
                {r.entry?.password && !onRunPassword && (
                  <button type="button" onClick={() => upsert(r.script, { password: undefined })}>Forget password</button>
                )}
                {r.entry && !inScript(r.script) && !onRunPassword && (
                  <button type="button" aria-label={`Remove user ${r.index + 1}`} onClick={() => remove(r.entry!)}>Remove</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!onRunPassword && <button type="button" onClick={() => onUsers([...users, { name: '' }])}>Add user</button>}
      {others.length > 0 && !onRunPassword && (
        <details className="um-others">
          <summary>Other saved users ({others.length})</summary>
          {others.map((u) => (
            <div key={u.name} className="um-inline">
              <span>{u.name} {'->'} {u.gameName ?? u.name}</span>
              <button type="button" aria-label={`Delete saved user ${u.name}`} onClick={() => remove(u)}>Delete</button>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
