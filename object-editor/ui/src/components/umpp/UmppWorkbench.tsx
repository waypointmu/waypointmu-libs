import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSessions, useUi } from '../../state/stores';
import { activeEditorSession } from '../../lib/editor/view';
import { parseWithFiles } from '../../lib/umpp/resolve';
import type { Files } from '../../lib/umpp/resolve';
import { markersFor } from '../../lib/umpp/gutter';
import { collectUsers, markerUser } from '../../lib/umpp/markers';
import { dryRun, buildPlan } from '../../lib/umpp/uploader';
import { loadProfiles, saveProfiles, defaultProfiles, redacted, updateProfile } from '../../lib/umpp/profiles';
import type { Profile, ProfilesFile } from '../../lib/umpp/profiles';
import { analyzeSymbols, definesSummaryText } from '../../lib/umpp/symbols';
import type { UseLoc } from '../../lib/umpp/symbols';
import { DefinesPanel } from './DefinesPanel';
import { SourceViewer } from './SourceViewer';
import type { IncludeUse, ParseResult } from '../../lib/umpp/types';
import { profileStore, uploadDeps } from '../../lib/umpp/host';
import type { UmppCapabilities } from '../../api/types';
import { ProfileEditor } from './ProfileEditor';
import { FileBar, UnsavedBar } from './FileBar';
import { useNativeFiles } from './useNativeFiles';
import { UploadDialog } from './UploadDialog';
import { getFormatOptions } from '../../lib/format/prefs';
import { fromDrop, fromInput, isMainCandidate, readPicked, rememberPool, sessionPool } from '../../lib/umpp/pool';
import type { Picked } from '../../lib/umpp/pool';
import '../../styles/umpp.css';

const UmppEditor = lazy(() => import('./UmppEditor'));

type Tab = 'commands' | 'problems' | 'defines' | 'dry';

/** Open a mushcode file, see it highlighted and preprocessed, and upload it. */
export default function UmppWorkbench() {
  const engine = useUi((s) => s.engine);
  const sid = activeEditorSession();
  const session = useSessions((s) => (sid ? s.sessions[sid] : undefined));
  const init = useRef(sessionPool()).current;
  const [name, setName] = useState(init.main);
  const [text, setText] = useState(init.text);
  const [files, setFiles] = useState<Files>(init.files);
  const [mains, setMains] = useState<string[]>([]);
  const [poolNote, setPoolNote] = useState('');
  const [fmtNote, setFmtNote] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [tab, setTab] = useState<Tab>('commands');
  const [profiles, setProfiles] = useState<ProfilesFile>(defaultProfiles());
  const [notes, setNotes] = useState<string[]>([]);
  const [caps, setCaps] = useState<UmppCapabilities | null>(null);
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const profile = profiles.profiles.find((p) => p.id === profiles.activeId) ?? profiles.profiles[0];
  const gen = useRef(0);
  // open and save through the system's file panels, when this client has them (useNativeFiles.ts)
  const nf = useNativeFiles({ engine, sid, name, text, setName, setText, setFiles, setMains, setPoolNote });
  const chooseIncludes = (): void => { if (nf.available) void nf.addIncludes(); else picker.current?.click(); };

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

  // what was opened stays for the session (leaving the workbench and coming back)
  useEffect(() => rememberPool({ files, main: name, text }), [files, name, text]);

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
          overrides: profile.defineValues,
          trace: true,
          strictAdam: profile.strictAdam,
          wordBoundaries: profile.wordBoundaries,
          blankSuppress: profile.blankSuppress,
        },
        files,
        engine && sid && caps?.readFile ? async (p) => { const r = await engine.umppReadFile(sid, nf.abs(p)); return r.ok && r.found ? r.text : undefined; } : undefined,
      ).then((r) => my === gen.current && setResult(r));
    }, 200);
    return () => clearTimeout(t);
  }, [text, name, files, profile, engine, sid, caps, nf.abs]);

  /** Take files from a picker or a drop. `main`: the first is the main file; otherwise they join the include pool. */
  const ingest = useCallback(async (picked: Picked[], kind: 'main' | 'includes' | 'auto') => {
    if (picked.length === 0) return;
    const fromFolder = picked.some((p) => p.path.includes('/'));
    if (kind === 'main') {
      const got = await readPicked(picked.slice(0, 1));
      const [path] = Object.keys(got.files);
      if (path === undefined) return;
      setName(path);
      setText(got.files[path]);
      setMains([]);
      return;
    }
    const got = await readPicked(picked);
    setFiles((x) => ({ ...x, ...got.files }));
    const paths = Object.keys(got.files);
    const bits = [`${paths.length} file(s) read`];
    if (got.skipped.length) bits.push(`${got.skipped.length} left out (${[...new Set(got.skipped.map((x) => x.reason))].join(', ')})`);
    setPoolNote(bits.join(', '));
    if (kind === 'includes' || (kind === 'auto' && !fromFolder && name)) return;
    // a folder (or a first drop): the folder's files are the include pool; the main file is one of them
    const cands = paths.filter(isMainCandidate).sort();
    const choices = cands.length ? cands : paths.sort();
    if (choices.length === 1 || (kind === 'auto' && !fromFolder)) {
      setName(choices[0]);
      setText(got.files[choices[0]]);
      setMains([]);
    } else setMains(choices);
  }, [name]);

  const chooseMain = (path: string): void => {
    if (!path) return;
    setName(path);
    setText(files[path] ?? '');
  };
  const [dragging, setDragging] = useState(false);
  const hasFiles = (e: React.DragEvent): boolean => [...(e.dataTransfer?.types ?? [])].includes('Files');

  const plan = useMemo(() => (result ? buildPlan(result, profile) : null), [result, profile]);
  const markers = useMemo(() => (result ? markersFor(name || 'input', result, { markerPattern: profile.markerPattern }) : []), [result, name, profile.markerPattern]);
  const scriptUsers = useMemo(() => (result ? collectUsers(result.commands, profile.markerPattern, profile.defaultUser) : []), [result, profile.markerPattern, profile.defaultUser]);
  const macros = useMemo(() => (result ? Object.keys(result.defines).filter((m) => !/^__/.test(m)) : []), [result]);
  const problems = result?.diagnostics ?? [];
  const report = useMemo(
    () =>
      result
        ? analyzeSymbols(result, { values: profile.defineValues, ignoredNames: profile.ignoredNames, defineNames: profile.defineNames, definePatterns: profile.definePatterns, optionsFrom: 'profile' })
        : null,
    [result, profile.defineValues, profile.ignoredNames, profile.defineNames, profile.definePatterns],
  );
  const [reveal, setReveal] = useState<{ line: number; name?: string; nonce: number } | null>(null);
  const [viewer, setViewer] = useState<{ file: string; line: number; name?: string } | null>(null);

  /** Change the active profile's define settings; kept with the profile (saved quietly). */
  const editProfile = (change: (p: Profile) => Profile): void => {
    const next = updateProfile(profiles, change(profile));
    setProfiles(next);
    if (engine && sid) void saveProfiles(profileStore(engine, sid), next).catch((e) => useUi.getState().toast('error', e instanceof Error ? e.message : 'Could not save the profiles'));
  };
  const jump = (loc: UseLoc, n: string): void => {
    if (loc.file === (name || 'input')) {
      setViewer(null);
      setReveal({ line: loc.line, name: n, nonce: Date.now() + Math.random() });
    } else setViewer({ file: loc.file, line: loc.line, name: n });
  };
  const without = (list: string[], n: string): string[] => list.filter((x) => x !== n);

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
    <div
      className={`um-root${dragging ? ' um-dragging' : ''}`}
      role="main"
      aria-label="Mushcode upload"
      onKeyDown={(e) => {
        if (nf.available && (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's') {
          e.preventDefault();
          void (e.shiftKey ? nf.saveAs() : nf.save());
        }
      }}
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(false);
        void fromDrop(e.dataTransfer).then((p) => nf.guard(() => void ingest(p, 'auto')));
      }}
    >
      <div className="um-bar">
        <span className="um-file">{name || 'No file open'}{nf.dirty && <span className="um-dirty" role="img" aria-label="unsaved changes"> *</span>}</span>
        {nf.available ? <FileBar nf={nf} name={name} /> : (<>
        <label>
          <span className="ew-sr">Open a mushcode file</span>
          <input aria-label="Open a mushcode file" type="file" onChange={(e) => { void ingest(fromInput(e.target.files), 'main'); e.target.value = ''; }} />
        </label>
        <label>
          Open folder...
          <input
            aria-label="Open a folder"
            type="file"
            multiple
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => { void ingest(fromInput(e.target.files), 'auto'); e.target.value = ''; }}
          />
        </label>
        </>)}
        <label>
          Include files
          <input aria-label="Add include files" type="file" multiple onChange={(e) => { void ingest(fromInput(e.target.files), 'includes'); e.target.value = ''; }} />
        </label>
        {mains.length > 0 && (
          <label>
            Main file
            <select aria-label="Main file" value="" onChange={(e) => chooseMain(e.target.value)}>
              <option value="">Choose the main file...</option>
              {mains.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
        )}
        <input ref={picker} type="file" multiple hidden aria-label="Choose include files" onChange={(e) => { void ingest(fromInput(e.target.files), 'includes'); e.target.value = ''; }} />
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
        <button type="button" onClick={() => nf.guard(() => useUi.getState().setView('editor'))}>Back</button>
      </div>
      <UnsavedBar nf={nf} name={name} />
      {fmtNote && <div className="um-status" role="status">{fmtNote}</div>}
      {poolNote && <div className="um-status" role="status">{poolNote}</div>}
      {notes.length > 0 && <div className="um-status" role="status">{notes.join(' ')}</div>}
      {!name && !text ? (
        <p className="um-drop">Open a .umpp, .mush or .txt file to preview and upload it. Use "Open folder..." to give it the whole folder, so its includes are found, or add them with "Include files". You can also drop files or a folder here.</p>
      ) : (
        <>
        <IncludesStrip includes={result?.includes ?? []} onChoose={chooseIncludes} />
        <div className="um-body">
          <div className="um-left">
            <Suspense fallback={<div className="um-pane" role="status">Loading editor...</div>}>
              <UmppEditor value={text} onChange={setText} formatOptions={getFormatOptions()} onFormatNotice={setFmtNote} highlight={{ macros, strictAdam: profile.strictAdam, markerPattern: profile.markerPattern }} markers={markers} reveal={reveal} />
            </Suspense>
          </div>
          <div className="um-right">
            <div className="um-tabs" role="tablist" aria-label="Result">
              {(['commands', 'problems', 'defines', 'dry'] as Tab[]).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
                  {t === 'commands' ? `Commands${result ? ` (${result.commands.length})` : ''}` : t === 'problems' ? `Problems (${problems.filter((p) => p.severity !== 'info').length})` : t === 'defines' ? `Defines${report && report.undefinedSyms.length ? ` (${report.undefinedSyms.length} undefined)` : ''}` : 'Dry run'}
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
                  {missingInclude(d.message) !== null && (
                    <button type="button" aria-label={`Choose file... for ${missingInclude(d.message)}`} onClick={chooseIncludes}>Choose file...</button>
                  )}
                </div>
              )))}
              {tab === 'defines' && report && (
                <DefinesPanel
                  report={report}
                  onValue={(n, v) => editProfile((p) => ({ ...p, defineValues: { ...p.defineValues, [n]: v } }))}
                  onReset={(n) => editProfile((p) => { const { [n]: _gone, ...rest } = p.defineValues; return { ...p, defineValues: rest }; })}
                  onIgnore={(n) => editProfile((p) => ({ ...p, ignoredNames: p.ignoredNames.includes(n) ? p.ignoredNames : [...p.ignoredNames, n], defineNames: without(p.defineNames, n) }))}
                  onUnignore={(n) => editProfile((p) => ({ ...p, ignoredNames: without(p.ignoredNames, n) }))}
                  onTreatAsDefine={(n) => editProfile((p) => ({ ...p, defineNames: p.defineNames.includes(n) ? p.defineNames : [...p.defineNames, n] }))}
                  onJump={jump}
                />
              )}
              {tab === 'dry' && plan && <pre className="um-pre">{report && definesSummaryText(report) ? `${definesSummaryText(report)}\n\n` : ''}{dryRun(plan, redactedProfile(profile))}</pre>}
            </div>
            {viewer && result?.trace && (
              <SourceViewer file={viewer.file} text={result.trace.sources[viewer.file] ?? files[viewer.file] ?? ''} line={viewer.line} name={viewer.name} onClose={() => setViewer(null)} />
            )}
          </div>
        </div>
        </>
      )}
      <div className="um-status">
        {result ? `${result.commands.length} command(s), ${problems.filter((p) => p.severity === 'warning').length} warning(s)${result.fatal ? ', stopped by an error' : ''}` : ''}
        {!connected && session ? ' - not connected' : ''}
      </div>
      {editing && <ProfileEditor data={profiles} caps={caps} scriptUsers={scriptUsers} onSave={(n) => void saveAll(n)} onClose={() => setEditing(false)} />}
      {uploading && plan && engine && sid && (
        <UploadDialog parsed={result!} symbols={report ?? undefined} scriptUsers={scriptUsers} profile={profile} worldName={session?.name ?? ''} deps={uploadDeps(engine, sid, caps)} onClose={() => setUploading(false)} />
      )}
    </div>
  );
}

/** Nothing a dry run shows can hold a password: it is built from a copy without them. */
function redactedProfile(p: ProfilesFile['profiles'][number]) {
  return redacted({ version: 3, activeId: p.id, profiles: [p] }).profiles[0];
}

const missingInclude = (message: string): string | null => /^Include file "(.*)" not found$/.exec(message)?.[1] ?? null;

/** Each #include of the run with whether a file was found for it. */
function IncludesStrip({ includes, onChoose }: { includes: IncludeUse[]; onChoose(): void }) {
  const seen = new Set<string>();
  const list = includes.filter((i) => (seen.has(i.name) ? false : (seen.add(i.name), true)));
  if (list.length === 0) return null;
  return (
    <div className="um-includes" role="group" aria-label="Includes">
      <b>Includes</b>
      <ul>
        {list.map((i) => (
          <li key={i.name} className={i.resolved ? 'um-inc-found' : 'um-inc-missing'}>
            <code>{i.name}</code>{' '}
            {i.resolved ? <span>found{i.resolved !== i.name ? ` (${i.resolved})` : ''}</span> : i.ambiguous ? <span>ambiguous: {i.ambiguous.join(', ')}</span> : <span>missing</span>}
            {!i.resolved && <button type="button" aria-label={`Choose file... for ${i.name}`} onClick={onChoose}>Choose file...</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
