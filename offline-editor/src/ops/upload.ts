// SPDX-License-Identifier: GPL-3.0-or-later
// The operations behind the UMPP upload (ui/src/lib/umpp, docs/UMPP.md): send one command and read the
// game's reply, keep the upload profiles, read an included file, and the two host capabilities that
// do not exist in every client yet (running cobralaunch, logging in again). The parsing and the
// order of the upload live in the screen; this is the part that touches the game and the machine.
// No call rejects: check `ok`.

import { Call, CHATTER, isChatter, type Deps, type Queues } from '../../../editor-common/ops/capture.ts';
import { captureError, editCode, EditError } from '../../../editor-common/ops/errors.ts';
import type { EditCode } from '../../../editor-common/ops/core.ts';
import type { FileDialogHost } from './files.ts';

export interface UmppResult {
  ok: boolean;
  error?: string;
  code?: EditCode | 'unsupported' | 'denied';
}
export interface ExecSpec {
  path: string;
  args: string[];
  stdin: string;
  cwd: string;
  timeoutMs: number;
}
export interface ExecResult extends UmppResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}
export interface UmppCapabilities extends UmppResult {
  /** the client can run a program the user allowed (the launcher mode) */
  exec: boolean;
  /** the client can close the session and log in again (the reconnect mode) */
  reconnect: boolean;
  /** an included file can be read from the machine */
  readFile: boolean;
  /** where the profiles are kept: ~/.wpmu/objedit/profiles.json (shared), a private file, the key/value store, or nowhere */
  profiles: 'shared' | 'file' | 'kv' | 'none';
  /** the world's login character, when the client says */
  character: string;
}

/** What the extension has on its machine. Every member is optional: a client without it says so. */
export interface UmppHost {
  character?(sessionId: string): string | undefined;
  profiles?: {
    kind: 'shared' | 'file' | 'kv';
    load(): Promise<string | undefined>;
    save(text: string): Promise<void>;
    aside?(text: string): Promise<void>;
  };
  readFile?(path: string): Promise<string | undefined>;
  exec?(spec: ExecSpec): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean }>;
  reconnect?(sessionId: string, user: string, password: string, template?: string): Promise<void>;
  /** The system's open and save panels (wpmu.dialog), for the workbench's file operations (files.ts). */
  dialog?: FileDialogHost;
}

export interface UmppOps {
  umppCapabilities(sessionId: string): Promise<UmppCapabilities>;
  /** One command, quietly; `lines` are the game's reply. */
  umppSend(sessionId: string, text: string, timeoutMs: number): Promise<UmppResult & { lines: string[] }>;
  umppProfilesLoad(sessionId: string): Promise<UmppResult & { text: string; exists: boolean }>;
  umppProfilesSave(sessionId: string, text: string): Promise<UmppResult>;
  /** keep unusable profile text aside (never overwritten silently) */
  umppProfilesAside(sessionId: string, text: string): Promise<UmppResult>;
  umppReadFile(sessionId: string, path: string): Promise<UmppResult & { found: boolean; text: string }>;
  umppExec(sessionId: string, spec: ExecSpec): Promise<ExecResult>;
  /** template is the login line, {user} and {password} filled in by the client ("" for the usual connect). */
  umppReconnect(sessionId: string, user: string, password: string, template?: string): Promise<UmppResult>;
}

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

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const failed = (e: unknown): UmppResult => ({ ok: false, error: msg(e), code: editCode(e) });
const unsupported = (what: string): UmppResult => ({ ok: false, error: `${what} is not available in this client`, code: 'unsupported' });
/** Never let a password out in an error text. */
const scrub = (s: string, ...secrets: string[]): string => secrets.filter(Boolean).reduce((a, p) => a.split(p).join('********'), s);

/** The longest a single upload command may take (the caller's own timeout, capped). */
const MAX_TIMEOUT = 120_000;

export function createUmppOps(deps: Deps, queues: Queues, host: UmppHost = {}): UmppOps {
  return {
    async umppCapabilities(sid) {
      return {
        ok: true,
        exec: !!host.exec,
        reconnect: !!host.reconnect,
        readFile: !!host.readFile,
        profiles: host.profiles ? host.profiles.kind : 'none',
        character: host.character?.(sid) ?? '',
      };
    },

    async umppSend(sid, text, timeoutMs) {
      try {
        if (typeof text !== 'string' || text === '') throw new EditError('captureInput', 'engine: nothing to send');
        const t = Math.min(MAX_TIMEOUT, Math.max(500, Number(timeoutMs) || 10_000));
        // a budget a little longer than the capture's own timeout, so the capture is what times out
        const call = new Call(deps, queues, sid, t + 5000);
        const lines = await call.capture([text], { accept: '.*', reject: CHATTER, timeout: t });
        const hidden = lines.filter(isChatter);
        if (hidden.length) deps.onChatter?.(sid, hidden);
        return { ok: true, lines: lines.filter((l) => !hidden.includes(l)) };
      } catch (e) {
        const err = captureError(e);
        return { ...failed(err), lines: [] };
      }
    },

    async umppProfilesLoad() {
      if (!host.profiles) return { ...unsupported('storing profiles'), text: '', exists: false };
      try {
        const text = await host.profiles.load();
        return { ok: true, text: text ?? '', exists: text !== undefined };
      } catch (e) {
        return { ...failed(e), text: '', exists: false };
      }
    },
    async umppProfilesSave(_sid, text) {
      if (!host.profiles) return unsupported('storing profiles');
      try {
        await host.profiles.save(String(text));
        return { ok: true };
      } catch (e) {
        return failed(e);
      }
    },
    async umppProfilesAside(_sid, text) {
      if (!host.profiles?.aside) return unsupported('keeping a copy of the profiles');
      try {
        await host.profiles.aside(String(text));
        return { ok: true };
      } catch (e) {
        return failed(e);
      }
    },

    async umppReadFile(_sid, path) {
      if (!host.readFile) return { ...unsupported('reading files'), found: false, text: '' };
      try {
        const text = await host.readFile(String(path));
        return { ok: true, found: text !== undefined, text: text ?? '' };
      } catch (e) {
        return { ...failed(e), found: false, text: '' };
      }
    },

    async umppExec(_sid, spec) {
      const none = { exitCode: null, stdout: '', stderr: '', timedOut: false };
      if (!host.exec) return { ...unsupported('running cobralaunch'), ...none };
      if (!spec || typeof spec.path !== 'string' || !spec.path.startsWith('/') || !Array.isArray(spec.args)) {
        return { ok: false, error: 'the launcher path must be absolute', code: 'denied', ...none };
      }
      try {
        const r = await host.exec({ path: spec.path, args: spec.args.map(String), stdin: String(spec.stdin ?? ''), cwd: String(spec.cwd ?? ''), timeoutMs: Number(spec.timeoutMs) || 40_000 });
        return { ok: true, ...r };
      } catch (e) {
        const text = msg(e);
        return { ok: false, error: text, code: /denied|permission/i.test(text) ? 'denied' : 'error', ...none };
      }
    },

    async umppReconnect(sid, user, password, template) {
      if (!host.reconnect) return unsupported('logging in again');
      try {
        await host.reconnect(sid, String(user), String(password), typeof template === 'string' ? template : '');
        return { ok: true };
      } catch (e) {
        return { ok: false, error: scrub(msg(e), String(password)), code: 'error' };
      }
    },
  };
}
