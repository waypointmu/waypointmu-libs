// What the Offline Code Editor adds to the shared api types (editor-common/ui/src/api/types.ts): the
// upload and the system's file panels, which the extension (src/ops) carries out.
export * from '../../../../editor-common/ui/src/api/types';

// ---- UMPP upload (docs/UMPP.md). Mirrors src/ops/upload.ts; these never reject either: check `ok`.

export interface UmppResult {
  ok: boolean;
  error?: string;
  code?: string;
}
export interface UmppExecSpec {
  path: string;
  args: string[];
  stdin: string;
  cwd: string;
  timeoutMs: number;
}
export interface UmppExecResult extends UmppResult {
  exitCode?: number | null;
  stdout?: string;
  stderr?: string;
  timedOut?: boolean;
}
export interface UmppCapabilities extends UmppResult {
  exec: boolean;
  reconnect: boolean;
  readFile: boolean;
  profiles: 'shared' | 'file' | 'kv' | 'none';
  character: string;
}
export interface UmppApi {
  umppCapabilities(sessionId: string): Promise<UmppCapabilities>;
  umppSend(sessionId: string, text: string, timeoutMs: number): Promise<UmppResult & { lines?: string[] }>;
  umppProfilesLoad(sessionId: string): Promise<UmppResult & { text?: string; exists?: boolean }>;
  umppProfilesSave(sessionId: string, text: string): Promise<UmppResult>;
  umppProfilesAside(sessionId: string, text: string): Promise<UmppResult>;
  umppReadFile(sessionId: string, path: string): Promise<UmppResult & { found?: boolean; text?: string }>;
  umppExec(sessionId: string, spec: UmppExecSpec): Promise<UmppExecResult>;
  umppReconnect(sessionId: string, user: string, password: string, template?: string): Promise<UmppResult>;
}

// ---- Open and save through the system's file panels (docs/UMPP.md "Open and save"). Mirrors
// src/ops/files.ts. A client without panels answers `unsupported`; the page keeps <input type=file>.

export interface FileOpened {
  path: string;
  name: string;
  text: string;
  encoding: string;
  size: number;
}
export interface FileOpenResult extends UmppResult {
  cancelled?: boolean;
  files: FileOpened[];
  left: { name: string; reason: 'too large' | 'binary' }[];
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
export interface FileApi {
  fileCapabilities(sessionId: string): Promise<UmppResult & { available: boolean }>;
  fileOpen(sessionId: string, opts?: { multiple?: boolean; startKey?: string }): Promise<FileOpenResult>;
  fileOpenFolder(sessionId: string, opts?: { startKey?: string; extensions?: string[] }): Promise<FolderOpenResult>;
  fileOpenRecent(sessionId: string, path: string): Promise<FileOpenResult>;
  fileSave(sessionId: string, spec: { path: string; text: string; encoding?: string }): Promise<FileSaveResult>;
  fileSaveAs(sessionId: string, spec: { suggestedName?: string; text: string; encoding?: string; startKey?: string }): Promise<FileSaveResult>;
  fileRecent(sessionId: string): Promise<UmppResult & { files: { path: string; name: string }[] }>;
  fileClearRecent(sessionId: string): Promise<UmppResult>;
}

/** The names of the file operations that go to the extension. */
export const FILE_METHODS = ['fileCapabilities', 'fileOpen', 'fileOpenFolder', 'fileOpenRecent', 'fileSave', 'fileSaveAs', 'fileRecent', 'fileClearRecent'] as const;

/** The names of the UMPP operations that go to the extension. */
export const UMPP_METHODS = [
  'umppCapabilities',
  'umppSend',
  'umppProfilesLoad',
  'umppProfilesSave',
  'umppProfilesAside',
  'umppReadFile',
  'umppExec',
  'umppReconnect',
] as const;

declare module '../../../../editor-common/ui/src/api/types' {
  interface EngineAPI extends UmppApi, Partial<FileApi> {}
}
