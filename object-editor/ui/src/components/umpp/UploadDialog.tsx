import { useRef, useState } from 'react';
import { Dialog } from '../dialogs/Dialog';
import { dryRun, runUpload, summary } from '../../lib/umpp/uploader';
import type { LogEntry, RunControl, UploadDeps, UploadPlan, UploadResult } from '../../lib/umpp/uploader';
import type { Profile } from '../../lib/umpp/profiles';

export interface UploadDialogProps {
  plan: UploadPlan;
  profile: Profile;
  worldName: string;
  deps: UploadDeps;
  onClose(): void;
}

/** Dry run, password questions, progress and the per-command log of one upload. */
export function UploadDialog({ plan, profile, worldName, deps, onClose }: UploadDialogProps) {
  const [phase, setPhase] = useState<'ready' | 'running' | 'done'>('ready');
  const [showDry, setShowDry] = useState(false);
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [entries, setEntries] = useState<LogEntry[]>([]);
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
        {plan.needPasswords.map((u) => (
          <label key={u}>
            Password for {u} (used for this upload only)
            <input type="password" autoComplete="off" value={passwords[u] ?? ''} onChange={(e) => setPasswords({ ...passwords, [u]: e.target.value })} />
          </label>
        ))}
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
