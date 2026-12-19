// SPDX-License-Identifier: GPL-3.0-or-later
// Open and save through the system's file panels (docs/UMPP.md, "Open and save"): the workbench's file
// state beside the text. The page never touches the disk; each call goes to the extension, which uses
// the client's wpmu.dialog. When the client has no panels `available` is false and the workbench keeps
// its <input type=file> exactly as before.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EngineAPI, FileOpenResult } from '../../api/types';
import type { Files } from '../../lib/umpp/resolve';
import { isMainCandidate, rememberPool, sessionPool } from '../../lib/umpp/pool';
import type { NativeFile } from '../../lib/umpp/pool';
import { useUi } from '../../../../../editor-common/ui/src/state/stores';

/** What the workbench lends: its text and the setters of the state the files fill. */
export interface WorkbenchState {
  engine: EngineAPI | null | undefined;
  sid: string | null | undefined;
  name: string;
  text: string;
  setName(n: string): void;
  setText(t: string): void;
  setFiles(f: Files | ((x: Files) => Files)): void;
  setMains(m: string[]): void;
  setPoolNote(n: string): void;
}

export interface Recent {
  path: string;
  name: string;
}

const baseOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

export function useNativeFiles(w: WorkbenchState) {
  const { engine } = w;
  // no world is a valid answer: the Offline Code Editor works without one (the file panels need none)
  const sid = w.sid ?? '';
  const [available, setAvailable] = useState(false);
  const [native, setNativeState] = useState<NativeFile | null>(() => sessionPool().native ?? null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  const toast = (level: 'info' | 'error', text: string): void => useUi.getState().toast(level, text);
  const setNative = useCallback((n: NativeFile | null) => {
    setNativeState(n);
    rememberPool({ native: n });
  }, []);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const refreshRecent = useCallback(async () => {
    if (!engine?.fileRecent) return;
    const r = await engine.fileRecent(sid);
    if (live.current && r.ok) setRecent(r.files);
  }, [engine, sid]);

  useEffect(() => {
    if (!engine?.fileCapabilities) return;
    void engine.fileCapabilities(sid).then((c) => {
      if (!live.current) return;
      setAvailable(!!(c.ok && c.available));
      if (c.ok && c.available) void refreshRecent();
    });
  }, [engine, sid, refreshRecent]);

  // the native file is this one only while the workbench shows it under that name
  const attached = native && w.name === native.name ? native : null;
  const dirty = available && !!attached && w.text !== attached.saved;
  // a file that came some other way (a drop, an <input>, a name chosen from a folder) has no path yet:
  // what it was when it appeared is what "unsaved" is measured from, and Save asks where
  const textRef = useRef(w.text);
  textRef.current = w.text;
  useEffect(() => {
    if (available && w.name && attached?.name !== w.name) setNative({ path: '', name: w.name, encoding: 'utf-8', saved: textRef.current });
  }, [available, w.name, attached?.name, setNative]);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  /** Run `go` now, or after the player says what to do with the unsaved changes. */
  const guard = useCallback((go: () => void) => {
    if (dirtyRef.current) setPending(() => go);
    else go();
  }, []);

  const took = (r: FileOpenResult, what: string): boolean => {
    if (r.cancelled) return false;
    if (!r.ok) {
      toast('error', r.error ?? `Could not ${what}`);
      return false;
    }
    for (const l of r.left) toast('error', `${l.name} was left out: ${l.reason}`);
    return r.files.length > 0;
  };

  /** One file read by a panel becomes the workbench's main file, its folder the include pool. */
  const adopt = useCallback((r: FileOpenResult) => {
    const f = r.files[0];
    w.setName(f.name);
    w.setText(f.text);
    w.setMains([]);
    const pool = Object.keys(r.pool).length > 0 ? r.pool : { [f.name]: f.text };
    w.setFiles(pool);
    const n = Object.keys(pool).length;
    w.setPoolNote(n > 1 ? `${n} file(s) from ${baseOf(r.folder) || r.folder} are the include pool${r.poolTruncated ? ' (more than the limit: some left out)' : ''}` : '');
    setNative({ path: f.path, name: f.name, encoding: f.encoding, saved: f.text });
  }, [w, setNative]);

  const open = useCallback(() => guard(() => {
    if (!engine?.fileOpen) return;
    setBusy(true);
    void engine.fileOpen(sid, { startKey: 'umpp' }).then((r) => {
      if (took(r, 'open the file')) adopt(r);
      void refreshRecent();
    }).finally(() => live.current && setBusy(false));
  }), [engine, sid, guard, adopt, refreshRecent]); // eslint-disable-line react-hooks/exhaustive-deps

  const openRecent = useCallback((path: string) => guard(() => {
    if (!engine?.fileOpenRecent || !path) return;
    setBusy(true);
    void engine.fileOpenRecent(sid, path).then((r) => {
      if (took(r, 'open the file')) adopt(r);
      void refreshRecent();
    }).finally(() => live.current && setBusy(false));
  }), [engine, sid, guard, adopt, refreshRecent]); // eslint-disable-line react-hooks/exhaustive-deps

  const openFolder = useCallback(() => guard(() => {
    if (!engine?.fileOpenFolder) return;
    setBusy(true);
    void engine.fileOpenFolder(sid, { startKey: 'umpp' }).then((r) => {
      if (r.cancelled) return;
      if (!r.ok) return toast('error', r.error ?? 'Could not open the folder');
      const paths = Object.keys(r.files);
      w.setFiles(r.files);
      const bits = [`${paths.length} file(s) read`];
      if (r.truncated) bits.push('more than the limit: some left out');
      if (r.skipped) bits.push(`${r.skipped} left out (links, unreadable or binary)`);
      w.setPoolNote(bits.join(', '));
      // the folder's files are the pool; the main file is one of them (the file is saved with Save as: a folder is read, not written)
      const cands = paths.filter(isMainCandidate).sort();
      const choices = cands.length ? cands : paths.sort();
      setNative(null);
      if (choices.length === 1) {
        w.setName(choices[0]);
        w.setText(r.files[choices[0]]);
        w.setMains([]);
      } else {
        w.setMains(choices);
      }
    }).finally(() => live.current && setBusy(false));
  }), [engine, sid, guard, w, setNative]);

  /** Add include files (or the one a problem names) through the panel, at the last location. */
  const addIncludes = useCallback(async () => {
    if (!engine?.fileOpen) return;
    const r = await engine.fileOpen(sid, { multiple: true, startKey: 'umpp' });
    if (!took(r, 'add the files')) return;
    w.setFiles((x) => ({ ...x, ...Object.fromEntries(r.files.map((f) => [f.name, f.text])) }));
    w.setPoolNote(`${r.files.length} file(s) read`);
    void refreshRecent();
  }, [engine, sid, w, refreshRecent]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Read a folder into the include pool only: the open file, and any include already edited, stay as they are. */
  const addFolder = useCallback(async () => {
    if (!engine?.fileOpenFolder) return;
    setBusy(true);
    try {
      const r = await engine.fileOpenFolder(sid, { startKey: 'umpp' });
      if (r.cancelled) return;
      if (!r.ok) return toast('error', r.error ?? 'Could not open the folder');
      w.setFiles((x) => ({ ...r.files, ...x }));
      w.setPoolNote(`${Object.keys(r.files).length} file(s) read for includes${r.truncated ? ' (more than the limit: some left out)' : ''}`);
    } finally {
      if (live.current) setBusy(false);
    }
  }, [engine, sid, w]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Save as: the panel; the file saved there is the one Save then writes. Resolves true when saved. */
  const saveAs = useCallback(async (): Promise<boolean> => {
    if (!engine?.fileSaveAs) return false;
    const enc = attached?.encoding ?? 'utf-8';
    const r = await engine.fileSaveAs(sid, { suggestedName: attached?.name ?? (w.name ? baseOf(w.name) : 'upload.mush'), text: w.text, encoding: enc, startKey: 'umpp' });
    if (r.cancelled) return false;
    if (!r.ok) {
      toast('error', r.error ?? 'Could not save the file');
      return false;
    }
    w.setName(r.name);
    setNative({ path: r.path, name: r.name, encoding: enc, saved: w.text });
    toast('info', `Saved ${r.name}`);
    void refreshRecent();
    return true;
  }, [engine, sid, attached, w, setNative, refreshRecent]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Save in place; with no file path yet, or one this run was never allowed to write, it is Save as. */
  const save = useCallback(async (): Promise<boolean> => {
    if (!engine?.fileSave || !available) return false;
    if (!attached?.path) return saveAs();
    const r = await engine.fileSave(sid, { path: attached.path, text: w.text, encoding: attached.encoding });
    if (r.ok) {
      setNative({ ...attached, saved: w.text });
      toast('info', `Saved ${attached.name}`);
      return true;
    }
    if (r.code === 'denied') return saveAs(); // e.g. a file reopened from the recent list: a Save panel confirms the file
    toast('error', r.error ?? 'Could not save the file');
    return false;
  }, [engine, sid, available, attached, w.text, saveAs, setNative]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A path the preprocessor asks the machine for: relative to the opened file's folder when it was opened by a panel. */
  const folderRef = useRef('');
  folderRef.current = attached?.path ? attached.path.slice(0, attached.path.lastIndexOf('/')) : '';
  const abs = useCallback((p: string): string => (p.startsWith('/') || !folderRef.current ? p : `${folderRef.current}/${p}`), []);

  /** The answer to the unsaved-changes bar. */
  const resolve = useCallback(async (how: 'save' | 'discard' | 'cancel') => {
    const go = pending;
    setPending(null);
    if (!go || how === 'cancel') return;
    if (how === 'save' && !(await save())) return;
    dirtyRef.current = false;
    go();
  }, [pending, save]);

  return { available, dirty, attached, recent, busy, pending: !!pending, open, openRecent, openFolder, addIncludes, addFolder, save, saveAs, guard, resolve, abs };
}

export type NativeFiles = ReturnType<typeof useNativeFiles>;
