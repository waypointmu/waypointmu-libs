// SPDX-License-Identifier: GPL-3.0-or-later
// The file operations of the UMPP workbench (docs/UMPP.md, "Open and save"): open a file, a folder or a
// recent file through the system's own panels, save in place, save as. The page has no file system; it
// asks, the extension asks the client's wpmu.dialog (an official client-level extension only, see
// waypointmu docs/design/28 "File panels") and the text comes back as a result. No call rejects:
// check `ok`. A client without panels (the terminal) answers `unsupported` and the page keeps its
// <input type=file>.

import { editCode } from '../../../editor-common/ops/errors.ts';
import type { UmppResult } from './upload.ts';

export interface DialogFilter {
  name: string;
  extensions: string[];
}
export interface DialogFile {
  path: string;
  name: string;
  size: number;
  text?: string;
  encoding?: string;
  tooLarge?: boolean;
  binary?: boolean;
}
/** The client's wpmu.dialog, as the extension hands it over (entry.ts adds the permission step). */
export interface FileDialogHost {
  available(): Promise<boolean>;
  openFile(o: { title?: string; filters?: DialogFilter[]; multiple?: boolean; startKey?: string; encoding?: string }): Promise<{ files: DialogFile[] } | null>;
  openFolder(o: { title?: string; startKey?: string; maxFiles?: number; extensions?: string[] }): Promise<{ folder: string; files: { path: string; relPath: string; text: string }[]; truncated: boolean; skipped?: number } | null>;
  saveFile(o: { title?: string; suggestedName?: string; text: string; startKey?: string; filters?: DialogFilter[]; encoding?: string }): Promise<{ path: string; name: string; size: number } | null>;
  readFile(path: string, o?: { encoding?: string }): Promise<DialogFile>;
  readFolder(path: string, o?: { maxFiles?: number; extensions?: string[] }): Promise<{ folder: string; files: { path: string; relPath: string; text: string }[]; truncated: boolean }>;
  writeFile(path: string, text: string, o?: { encoding?: string }): Promise<{ path: string; name: string; size: number }>;
  recent(): Promise<{ path: string; name: string }[]> | { path: string; name: string }[];
  clearRecent(): Promise<void> | void;
}

export interface OpenedFile {
  path: string;
  name: string;
  text: string;
  encoding: string;
  size: number;
}
export interface FileOpenResult extends UmppResult {
  cancelled?: boolean;
  /** the files that were read (one, unless `multiple`) */
  files: OpenedFile[];
  /** files the panel returned that carry no text, with why */
  left: { name: string; reason: 'too large' | 'binary' }[];
  /** the opened file's folder, and its files by name: the include pool (empty when the folder cannot be read) */
  folder: string;
  pool: Record<string, string>;
  poolTruncated: boolean;
}
export interface FolderOpenResult extends UmppResult {
  cancelled?: boolean;
  folder: string;
  files: Record<string, string>;
  truncated: boolean;
  skipped: number;
}
export interface FileSaveResult extends UmppResult {
  cancelled?: boolean;
  path: string;
  name: string;
}
export interface FileRecentResult extends UmppResult {
  files: { path: string; name: string }[];
}
export interface FileCapabilities extends UmppResult {
  /** open and save panels exist in this client and this extension may use them */
  available: boolean;
}

export interface FileOps {
  fileCapabilities(sessionId: string): Promise<FileCapabilities>;
  fileOpen(sessionId: string, opts?: { multiple?: boolean; startKey?: string }): Promise<FileOpenResult>;
  fileOpenFolder(sessionId: string, opts?: { startKey?: string; extensions?: string[] }): Promise<FolderOpenResult>;
  fileOpenRecent(sessionId: string, path: string): Promise<FileOpenResult>;
  /** Save in place: only a file this extension opened or saved through a panel in this run; else `denied`. */
  fileSave(sessionId: string, spec: { path: string; text: string; encoding?: string }): Promise<FileSaveResult>;
  fileSaveAs(sessionId: string, spec: { suggestedName?: string; text: string; encoding?: string; startKey?: string }): Promise<FileSaveResult>;
  fileRecent(sessionId: string): Promise<FileRecentResult>;
  fileClearRecent(sessionId: string): Promise<UmppResult>;
}

export const FILE_METHODS = [
  'fileCapabilities',
  'fileOpen',
  'fileOpenFolder',
  'fileOpenRecent',
  'fileSave',
  'fileSaveAs',
  'fileRecent',
  'fileClearRecent',
] as const;

const SOURCE_FILTERS: DialogFilter[] = [{ name: 'Mushcode', extensions: ['umpp', 'mush', 'txt', 'minc', 'inc'] }];
const MAX_POOL = 2000;

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const failed = (e: unknown): UmppResult => {
  const error = msg(e);
  return { ok: false, error, code: /permission|not picked|not chosen/i.test(error) ? 'denied' : editCode(e) };
};
const unsupported = (): UmppResult => ({ ok: false, error: 'file panels are not available in this client', code: 'unsupported' });
const baseOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
const dirOf = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const empty = (): Omit<FileOpenResult, 'ok'> => ({ files: [], left: [], folder: '', pool: {}, poolTruncated: false });

export function createFileOps(dialog?: FileDialogHost): FileOps {
  const usable = async (): Promise<FileDialogHost | undefined> => {
    try {
      return dialog && (await dialog.available()) ? dialog : undefined;
    } catch {
      return undefined;
    }
  };

  /** The opened files as the page wants them, and (one file) the files next to it as the include pool. */
  const opened = async (d: FileDialogHost, got: DialogFile[], pool: boolean): Promise<FileOpenResult> => {
    const r: FileOpenResult = { ok: true, ...empty() };
    for (const f of got) {
      if (typeof f.text === 'string') r.files.push({ path: f.path, name: f.name, text: f.text, encoding: f.encoding ?? 'utf-8', size: f.size });
      else r.left.push({ name: f.name, reason: f.binary ? 'binary' : 'too large' });
    }
    if (pool && r.files.length === 1) {
      r.folder = dirOf(r.files[0].path);
      try {
        // the folder next to the file: the engine grants it with the pick, for #include
        const dir = await d.readFolder(r.folder, { maxFiles: MAX_POOL });
        for (const f of dir.files) r.pool[f.relPath] = f.text;
        r.poolTruncated = !!dir.truncated;
      } catch {
        // the file still opens; its includes can be added by hand
      }
    }
    return r;
  };

  return {
    async fileCapabilities() {
      return { ok: true, available: !!(await usable()) };
    },

    async fileOpen(_sid, opts = {}) {
      const d = await usable();
      if (!d) return { ...unsupported(), ...empty() };
      try {
        const multiple = !!opts.multiple;
        const got = await d.openFile({ title: multiple ? 'Add include files' : 'Open a mushcode file', filters: SOURCE_FILTERS, multiple, startKey: opts.startKey ?? 'umpp' });
        if (!got) return { ok: true, cancelled: true, ...empty() };
        return await opened(d, got.files, !multiple);
      } catch (e) {
        return { ...failed(e), ...empty() };
      }
    },

    async fileOpenFolder(_sid, opts = {}) {
      const none = { folder: '', files: {}, truncated: false, skipped: 0 };
      const d = await usable();
      if (!d) return { ...unsupported(), ...none };
      try {
        const got = await d.openFolder({ title: 'Open a folder of mushcode', startKey: opts.startKey ?? 'umpp', maxFiles: MAX_POOL, ...(opts.extensions ? { extensions: opts.extensions } : {}) });
        if (!got) return { ok: true, cancelled: true, ...none };
        const files: Record<string, string> = {};
        for (const f of got.files) files[f.relPath] = f.text;
        return { ok: true, folder: got.folder, files, truncated: !!got.truncated, skipped: got.skipped ?? 0 };
      } catch (e) {
        return { ...failed(e), ...none };
      }
    },

    async fileOpenRecent(_sid, path) {
      const d = await usable();
      if (!d) return { ...unsupported(), ...empty() };
      try {
        if (typeof path !== 'string' || !path.startsWith('/')) return { ok: false, error: 'a recent file is named by its absolute path', code: 'denied', ...empty() };
        return await opened(d, [await d.readFile(path)], true);
      } catch (e) {
        return { ...failed(e), ...empty() };
      }
    },

    async fileSave(_sid, spec) {
      const none = { path: '', name: '' };
      const d = await usable();
      if (!d) return { ...unsupported(), ...none };
      if (!spec || typeof spec.path !== 'string' || !spec.path.startsWith('/') || typeof spec.text !== 'string') return { ok: false, error: 'save needs an absolute path and the text', code: 'denied', ...none };
      try {
        const r = await d.writeFile(spec.path, spec.text, { encoding: spec.encoding });
        return { ok: true, path: r.path, name: r.name };
      } catch (e) {
        return { ...failed(e), ...none };
      }
    },

    async fileSaveAs(_sid, spec) {
      const none = { path: '', name: '' };
      const d = await usable();
      if (!d) return { ...unsupported(), ...none };
      if (!spec || typeof spec.text !== 'string') return { ok: false, error: 'save as needs the text', code: 'denied', ...none };
      try {
        const r = await d.saveFile({
          title: 'Save the mushcode file',
          suggestedName: spec.suggestedName ? baseOf(String(spec.suggestedName)) : 'upload.mush',
          text: spec.text,
          filters: SOURCE_FILTERS,
          startKey: spec.startKey ?? 'umpp',
          encoding: spec.encoding,
        });
        return r ? { ok: true, path: r.path, name: r.name } : { ok: true, cancelled: true, ...none };
      } catch (e) {
        return { ...failed(e), ...none };
      }
    },

    async fileRecent() {
      const d = await usable();
      if (!d) return { ...unsupported(), files: [] };
      try {
        return { ok: true, files: [...(await d.recent())].map((f) => ({ path: String(f.path), name: String(f.name) })) };
      } catch (e) {
        return { ...failed(e), files: [] };
      }
    },

    async fileClearRecent() {
      const d = await usable();
      if (!d) return unsupported();
      try {
        await d.clearRecent();
        return { ok: true };
      } catch (e) {
        return failed(e);
      }
    },
  };
}
