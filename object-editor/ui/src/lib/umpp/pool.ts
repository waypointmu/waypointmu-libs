// SPDX-License-Identifier: GPL-3.0-or-later
// The files the user handed to the workbench: picked with <input type=file> (single files, several
// files, or a whole folder with webkitdirectory) or dropped. The page has no file system access, so
// this pool is all the preprocessor can see. Paths are relative to the opened folder
// (File.webkitRelativePath) or just the file name.
import type { Files } from './resolve.ts';

export interface Picked {
  path: string;
  file: File;
}

export const MAX_FILE_BYTES = 1_000_000;
export const MAX_FILES = 2000;
const SOURCE_EXT = /\.(mush|umpp|txt)$/i;
export const isMainCandidate = (path: string): boolean => SOURCE_EXT.test(path);

/** The text of a picked file (Blob.text where there is one, a FileReader where not). */
export const readText = (f: Blob): Promise<string> =>
  typeof f.text === 'function'
    ? f.text()
    : new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsText(f);
      });

/** Files from an <input>: the relative path when the browser gave one (a folder), else the name. */
export const fromInput = (list: FileList | File[] | null): Picked[] =>
  [...(list ?? [])].map((file) => ({ path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name, file }));

/** Hidden folders (.git), node_modules and anything big are not read. */
const skipReason = (p: Picked): string | undefined => {
  if (p.path.split('/').some((s) => s.startsWith('.') || s === 'node_modules')) return 'hidden or tool folder';
  if (p.file.size > MAX_FILE_BYTES) return 'larger than 1 MB';
  return undefined;
};

export interface ReadResult {
  files: Files;
  /** paths that were left out, with the reason */
  skipped: { path: string; reason: string }[];
}

export async function readPicked(list: Picked[]): Promise<ReadResult> {
  const files: Files = {};
  const skipped: ReadResult['skipped'] = [];
  for (const p of list) {
    const why = skipReason(p) ?? (Object.keys(files).length >= MAX_FILES ? `more than ${MAX_FILES} files` : undefined);
    if (why) {
      skipped.push({ path: p.path, reason: why });
      continue;
    }
    try {
      files[p.path] = await readText(p.file);
    } catch {
      skipped.push({ path: p.path, reason: 'could not be read' });
    }
  }
  return { files, skipped };
}

// ---- drag and drop

interface Entry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?(ok: (f: File) => void, err: (e: unknown) => void): void;
  createReader?(): { readEntries(ok: (e: Entry[]) => void, err: (e: unknown) => void): void };
}

const walk = async (entry: Entry, prefix: string, out: Picked[]): Promise<void> => {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((ok, err) => entry.file!(ok, err));
    out.push({ path: prefix + entry.name, file });
  } else if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise<Entry[]>((ok, err) => reader.readEntries(ok, err));
      if (batch.length === 0) break;
      for (const e of batch) await walk(e, `${prefix}${entry.name}/`, out);
    }
  }
};

/**
 * What a drop holds: folders are walked through webkitGetAsEntry when the browser has it; otherwise
 * only the plain files in dataTransfer.files. Whether a sandboxed iframe in the real client receives
 * drops from Finder at all is not something this code can know (docs/UMPP.md, "Drag and drop").
 */
export async function fromDrop(dt: DataTransfer): Promise<Picked[]> {
  const out: Picked[] = [];
  const items = [...(dt.items ?? [])];
  const entries = items.map((i) => (typeof i.webkitGetAsEntry === 'function' ? (i.webkitGetAsEntry() as Entry | null) : null));
  if (entries.length > 0 && entries.every((e) => e !== null)) {
    for (const e of entries) await walk(e as Entry, '', out);
    return out;
  }
  return fromInput(dt.files ? [...dt.files] : []);
}

// ---- the session's pool: kept while the page lives, so leaving and coming back keeps the files

/** The file as the system's panels know it: where to save it in place (components/umpp/useNativeFiles.ts). */
export interface NativeFile {
  path: string;
  /** the name the file has in the workbench (`main`) while it is this one */
  name: string;
  encoding: string;
  /** the text as last read or saved: the text differing from it is the unsaved change */
  saved: string;
}
interface SessionPool {
  files: Files;
  main: string;
  text: string;
  native?: NativeFile | null;
}
let session: SessionPool = { files: {}, main: '', text: '' };
export const sessionPool = (): SessionPool => session;
export const rememberPool = (v: Partial<typeof session>): void => {
  session = { ...session, ...v };
};
export const resetSessionPool = (): void => {
  session = { files: {}, main: '', text: '' };
};
