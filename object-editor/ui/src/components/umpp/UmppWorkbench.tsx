import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSessions, useUi } from '../../state/stores';
import { activeEditorSession } from '../../lib/editor/view';
import { parseWithFiles } from '../../lib/umpp/resolve';
import type { Files } from '../../lib/umpp/resolve';
import { markersFor } from '../../lib/umpp/gutter';
import { markerUser } from '../../lib/umpp/markers';
import { dryRun, buildPlan } from '../../lib/umpp/uploader';
import { loadProfiles, saveProfiles, defaultProfiles, redacted } from '../../lib/umpp/profiles';
import type { ProfilesFile } from '../../lib/umpp/profiles';
import type { ParseResult } from '../../lib/umpp/types';
import { profileStore, uploadDeps } from '../../lib/umpp/host';
import type { UmppCapabilities } from '../../api/types';
import { ProfileEditor } from './ProfileEditor';
import { UploadDialog } from './UploadDialog';
import '../../styles/umpp.css';

const UmppEditor = lazy(() => import('./UmppEditor'));

/** The text of a picked file (Blob.text where there is one, a FileReader where not). */
const readText = (f: Blob): Promise<string> =>
  typeof f.text === 'function'
    ? f.text()
    : new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsText(f);
      });

type Tab = 'commands' | 'problems' | 'defines' | 'dry';

/** Open a mushcode file, see it highlighted and preprocessed, and upload it. */
export default function UmppWorkbench() {
  const engine = useUi((s) => s.engine);
  const sid = activeEditorSession();
  const session = useSessions((s) => (sid ? s.sessions[sid] : undefined));
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Files>({});
  const [result, setResult] = useState<ParseResult | null>(null);
  const [tab, setTab] = useState<Tab>('commands');
  const [profiles, setProfiles] = useState<ProfilesFile>(defaultProfiles());
  const [notes, setNotes] = useState<string[]>([]);
  const [caps, setCaps] = useState<UmppCapabilities | null>(null);
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const profile = profiles.profiles.find((p) => p.id === profiles.activeId) ?? profiles.profiles[0];
  const gen = useRef(0);

  // profiles and what this client can do
  useEffect(() => {
    if (!engine || !sid) return;
    let live = true;
    void engine.umppCapabilities(sid).then((c) => live && setCaps(c.ok ? c : null));
    void loadProfiles(profileStore(engine, sid)).then((r) => {
      if (!live) return;
      setProfiles(r.data);
      setNotes([...r.issues, ...(r.keptCorrupt ? ['the unreadable profiles file was kept aside'] : [])]);
    });
    return () => {
      live = false;
    };
  }, [engine, sid]);

  // parse as the text, the profile or the files change
  useEffect(() => {
    if (!text && !name) {
      setResult(null);
      return;
    }
    const my = ++gen.current;
    const t = setTimeout(() => {
      void parseWithFiles(
        text,
        {
          file: name || 'input',
          includePaths: profile.includePaths,
          defines: profile.defines.map((d) => [d.name, d.value] as [string, string]),
          strictAdam: profile.strictAdam,
          wordBoundaries: profile.wordBoundaries,
          blankSuppress: profile.blankSuppress,
        },
        files,
        engine && sid && caps?.readFile ? async (p) => { const r = await engine.umppReadFile(sid, p); return r.ok && r.found ? r.text : undefined; } : undefined,
      ).then((r) => my === gen.current && setResult(r));
    }, 200);
    return () => clearTimeout(t);
  }, [text, name, files, profile, engine, sid, caps]);

  const open = useCallback(async (list: FileList | null, asIncludes: boolean) => {
    if (!list || list.length === 0) return;
    const read = async (f: File): Promise<[string, string]> => [(f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, await readText(f)];
    if (asIncludes) {
      const got = await Promise.all([...list].map(read));
      setFiles((x) => ({ ...x, ...Object.fromEntries(got) }));
    } else {
      const [n, t] = await read(list[0]);
      setName(n);
      setText(t);
    }
  }, []);

  const plan = useMemo(() => (result ? buildPlan(result, profile) : null), [result, profile]);
  const markers = useMemo(() => (result ? markersFor(name || 'input', result, { markerPattern: profile.markerPattern }) : []), [result, name, profile.markerPattern]);
  const macros = useMemo(() => (result ? Object.keys(result.defines).filter((m) => !/^__/.test(m)) : []), [result]);
  const problems = result?.diagnostics ?? [];

  const saveAll = async (next: ProfilesFile): Promise<void> => {
    setProfiles(next);
    setEditing(false);
    if (engine && sid) {
      try {
        await saveProfiles(profileStore(engine, sid), next);
        useUi.getState().toast('info', 'Upload profiles saved');
      } catch (e) {
        useUi.getState().toast('error', e instanceof Error ? e.message : 'Could not save the profiles');
      }
    }
  };

  const connected = session?.state === 'connected';
  return (
    <div className="um-root" role="main" aria-label="Mushcode upload">
      <div className="um-bar">
        <span className="um-file">{name || 'No file open'}</span>
        <label>
          <span className="ew-sr">Open a mushcode file</span>
          <input aria-label="Open a mushcode file" type="file" onChange={(e) => void open(e.target.files, false)} />
        </label>
        <label>
          Include files
          <input aria-label="Add include files" type="file" multiple onChange={(e) => void open(e.target.files, true)} />
        </label>
        <span className="um-grow" />
        <label>
          Profile{' '}
          <select aria-label="Profile" value={profile.id} onChange={(e) => setProfiles({ ...profiles, activeId: e.target.value })}>
            {profiles.profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setEditing(true)}>Profiles...</button>
        <button type="button" className="um-primary" disabled={!plan || plan.total === 0 || !connected || !engine} onClick={() => setUploading(true)}>
          Upload...
        </button>
        <button type="button" onClick={() => useUi.getState().setView('editor')}>Back</button>
      </div>
      {notes.length > 0 && <div className="um-status" role="status">{notes.join(' ')}</div>}
      {!name && !text ? (
        <p className="um-drop">Open a .umpp, .mush or .txt file to preview and upload it. Includes next to it can be added with "Include files".</p>
      ) : (
        <div className="um-body">
          <div className="um-left">
            <Suspense fallback={<div className="um-pane" role="status">Loading editor...</div>}>
              <UmppEditor value={text} onChange={setText} highlight={{ macros, strictAdam: profile.strictAdam, markerPattern: profile.markerPattern }} markers={markers} />
            </Suspense>
          </div>
          <div className="um-right">
            <div className="um-tabs" role="tablist" aria-label="Result">
              {(['commands', 'problems', 'defines', 'dry'] as Tab[]).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
                  {t === 'commands' ? `Commands${result ? ` (${result.commands.length})` : ''}` : t === 'problems' ? `Problems (${problems.filter((p) => p.severity !== 'info').length})` : t === 'defines' ? 'Defines' : 'Dry run'}
                </button>
              ))}
            </div>
            <div className="um-pane" role="tabpanel">
              {tab === 'commands' && result?.commands.map((c, i) => {
                const u = markerUser(c.text, profile.markerPattern);
                return (
                  <div key={i} className="um-cmd">
                    <span className="um-loc">{c.origin.file === (name || 'input') ? '' : `${c.origin.file}:`}{c.origin.line}{c.origin.endLine > c.origin.line ? `-${c.origin.endLine}` : ''}</span>
                    <span className={u ? 'um-user' : undefined}>{u ? `as ${u}` : c.text}</span>
                  </div>
                );
              })}
              {tab === 'problems' && (problems.length === 0 ? <p className="um-note">No problems.</p> : problems.map((d, i) => (
                <div key={i} className={`um-cmd um-sev-${d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : ''}`}>
                  <span className="um-loc">{d.file}:{d.line}</span><span>{d.severity}: {d.message}</span>
                </div>
              )))}
              {tab === 'defines' && result && Object.entries(result.defines).filter(([k]) => !/^__/.test(k)).map(([k, v]) => (
                <div key={k} className="um-cmd"><span className="um-loc">{k}{k in result.macroArgs ? `(${result.macroArgs[k]})` : ''}</span><span>{v}</span></div>
              ))}
              {tab === 'dry' && plan && <pre className="um-pre">{dryRun(plan, redactedProfile(profile))}</pre>}
            </div>
          </div>
        </div>
      )}
      <div className="um-status">
        {result ? `${result.commands.length} command(s), ${problems.filter((p) => p.severity === 'warning').length} warning(s)${result.fatal ? ', stopped by an error' : ''}` : ''}
        {!connected && session ? ' - not connected' : ''}
      </div>
      {editing && <ProfileEditor data={profiles} caps={caps} onSave={(n) => void saveAll(n)} onClose={() => setEditing(false)} />}
      {uploading && plan && engine && sid && (
        <UploadDialog plan={plan} profile={profile} worldName={session?.name ?? ''} deps={uploadDeps(engine, sid, caps)} onClose={() => setUploading(false)} />
      )}
    </div>
  );
}

/** Nothing a dry run shows can hold a password: it is built from a copy without them. */
function redactedProfile(p: ProfilesFile['profiles'][number]) {
  return redacted({ version: 1, activeId: p.id, profiles: [p] }).profiles[0];
}
