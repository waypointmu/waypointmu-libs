import { useMemo, useRef, useState } from 'react';
import { Dialog } from '../../../../../editor-common/ui/src/components/dialogs/Dialog';
import { buildPlan, dryRun, runUpload, summary } from '../../lib/umpp/uploader';
import type { LogEntry, RunControl, UploadDeps, UploadPlan, UploadResult } from '../../lib/umpp/uploader';
import type { Profile } from '../../lib/umpp/profiles';
import type { ParseResult } from '../../lib/umpp/types';
import { UsersTable } from './UsersTable';
import { describeDefines } from '../../lib/umpp/symbols';
import type { SymbolReport } from '../../lib/umpp/symbols';

export interface UploadDialogProps {
  parsed: Pick<ParseResult, 'commands'>;
  profile: Profile;
  /** accounts the open script names */
  scriptUsers?: string[];
  /** the Defines analysis of this run: its effective values and names still undefined are shown */
  symbols?: SymbolReport;
  worldName: string;
  deps: UploadDeps;
  onClose(): void;
}

/** Dry run, password questions, progress and the per-command log of one upload. */
export function UploadDialog({ parsed, profile: saved, scriptUsers = [], symbols, worldName, deps, onClose }: UploadDialogProps) {
  // the table can be changed for this run; the profile on disk is edited in Profiles...
  const [profile, setProfile] = useState<Profile>(saved);
  const [phase, setPhase] = useState<'ready' | 'running' | 'done'>('ready');
  const [showDry, setShowDry] = useState(false);
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const plan: UploadPlan = useMemo(() => buildPlan(parsed, profile, passwords), [parsed, profile, passwords]);
  const [progress, setProgress] = useState({ done: 0, total: plan.total });
  const [result, setResult] = useState<UploadResult | null>(null);
  const control = useRef<RunControl>({ cancelled: false });
  const errors = plan.problems.filter((p) => p.severity === 'error');
  const missing = plan.needPasswords.filter((u) => !passwords[u]);

  const start = async (): Promise<void> => {
    control.current = { cancelled: false };
    setPhase('running');
    setEntries([]);
    const r = await runUpload(plan, deps, {
      profile,
      passwords,
      control: control.current,
      onEntry: (e, done, total) => {
        setEntries((x) => [...x, e]);
        setProgress({ done, total });
      },
    });
    setResult(r);
    setPhase('done');
    // the passwords were for this run only
    setPasswords({});
  };
  const defs = useMemo(() => (symbols ? describeDefines(symbols) : null), [symbols]);
  const hasUsers = profile.mode !== 'none' && (plan.mapping.length > 0 || scriptUsers.length > 0);

  const logText = (): string =>
    entries.map((e) => `${e.status.toUpperCase()}\t${e.user ?? ''}\t${e.text}${e.error ? `\t${e.error}` : ''}`).join('\n');

  return (
    <Dialog
      title={`Upload to ${worldName}`}
      onClose={phase === 'running' ? () => undefined : onClose}
      wide
      footer={
        <>
          {phase === 'running' ? (
            <button type="button" onClick={() => (control.current.cancelled = true)}>Cancel upload</button>
          ) : (
            <>
              <button type="button" onClick={() => setShowDry(!showDry)}>{showDry ? 'Hide dry run' : 'Dry run'}</button>
              {entries.length > 0 && <button type="button" onClick={() => void navigator.clipboard?.writeText(logText())}>Copy log</button>}
              <button type="button" onClick={onClose}>Close</button>
              <button type="button" className="um-primary" disabled={plan.total === 0 || errors.length > 0 || missing.length > 0 || phase === 'done'} onClick={() => void start()}>
                Start upload
              </button>
            </>
          )}
        </>
      }
    >
      <div className="um-form">
        <p>
          {plan.total} command(s) in {plan.chunks.length} part(s), profile <b>{profile.name}</b>, mode <b>{profile.mode}</b>.
          {profile.stopOnError ? ' Stops on the first error.' : ' Continues after errors.'}
        </p>
        {plan.problems.map((p, i) => (
          <p key={i} className={p.severity === 'error' ? 'um-sev-error' : 'um-note'} role={p.severity === 'error' ? 'alert' : undefined}>
            {p.message}{p.origin ? ` (${p.origin.file}:${p.origin.line})` : ''}
          </p>
        ))}
        {defs && (defs.values.length > 0 || defs.warnings.length > 0) && (
          <div aria-label="Defines in this upload">
            {defs.values.length > 0 && (
              <>
                <p className="um-note">Defines given for this upload:</p>
                <ul aria-label="Effective defines">{defs.values.map((v) => <li key={v}><code>{v}</code></li>)}</ul>
              </>
            )}
            {defs.warnings.map((w) => <p key={w} className="um-note" role="status">Warning: {w}. It is uploaded as written.</p>)}
          </div>
        )}
        {profile.mode === 'none' && scriptUsers.length > 0 && <p className="um-note">This mode ignores the user table: everything is uploaded as the logged-in user.</p>}
        {hasUsers && (
          <fieldset>
            <legend>Users for this upload</legend>
            <UsersTable
              profile={profile}
              scriptUsers={scriptUsers}
              onUsers={(users) => setProfile({ ...profile, users })}
              onRunPassword={(g, pw) => setPasswords((x) => ({ ...x, [g]: pw }))}
              runPasswords={passwords}
            />
            <p className="um-note">Changes here and passwords typed here are for this upload only. To keep them, use Profiles.</p>
          </fieldset>
        )}
        {plan.mapping.length > 0 && (
          <ul aria-label="Accounts used">
            {plan.mapping.map((m) => (
              <li key={m.script}>
                {m.script} {'->'} {m.game}
                {profile.mode === 'reconnect' && !m.hasPassword ? <b className="um-sev-error"> (password missing)</b> : null}
              </li>
            ))}
          </ul>
        )}
        {showDry && <pre className="um-pre" aria-label="Dry run">{dryRun(plan, profile)}</pre>}
        {phase !== 'ready' && (
          <>
            <progress className="um-progress" aria-label="Upload progress" max={Math.max(1, progress.total)} value={progress.done} />
            <p role="status">{result ? summary(result) : `${progress.done} of ${progress.total}`}</p>
            <table className="um-log" aria-label="Upload log">
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className={e.status === 'ok' ? 'um-sev-ok' : e.status === 'error' ? 'um-sev-error' : 'um-note'}>{e.status}</td>
                    <td className="um-user">{e.user ?? ''}</td>
                    <td><code>{e.text.length > 120 ? `${e.text.slice(0, 120)}...` : e.text}</code>{e.origin ? <span className="um-note"> {e.origin.file}:{e.origin.line}</span> : null}</td>
                    <td className="um-note">{e.error ?? e.reply[0] ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </Dialog>
  );
}
