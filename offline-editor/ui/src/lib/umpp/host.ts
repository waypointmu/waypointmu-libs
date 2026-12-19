// SPDX-License-Identifier: GPL-3.0-or-later
// The screen's ends of the upload: the engine's umpp* calls as the uploader's transport and as the
// profiles' store. The engine (the extension) is where anything privileged happens.
import type { UmppApi, UmppCapabilities } from '../../api/types';
import type { SessionsState } from '../../../../../editor-common/ui/src/state/stores';
import type { ProfileStore } from './profiles';
import type { UploadDeps } from './uploader';

export function profileStore(api: UmppApi, sid: string): ProfileStore {
  return {
    async load() {
      const r = await api.umppProfilesLoad(sid);
      if (!r.ok) throw new Error(r.error ?? 'could not read the profiles');
      return r.exists ? (r.text ?? '') : undefined;
    },
    async save(text) {
      const r = await api.umppProfilesSave(sid, text);
      if (!r.ok) throw new Error(r.error ?? 'could not save the profiles');
    },
    async keepCorrupt(text) {
      const r = await api.umppProfilesAside(sid, text);
      if (!r.ok) throw new Error(r.error ?? 'could not keep a copy');
    },
  };
}

export function uploadDeps(api: UmppApi, sid: string, caps: UmppCapabilities | null): UploadDeps {
  const deps: UploadDeps = {
    async send(text, o) {
      const r = await api.umppSend(sid, text, o.timeoutMs);
      return { ok: r.ok, lines: r.lines ?? [], ...(r.ok ? {} : { error: r.error ?? 'no answer' }) };
    },
  };
  if (caps?.exec) {
    deps.exec = async (spec) => {
      const r = await api.umppExec(sid, spec);
      return { ok: r.ok, code: r.exitCode ?? null, stdout: r.stdout ?? '', stderr: r.stderr ?? '', timedOut: !!r.timedOut, ...(r.ok ? {} : { error: r.error ?? 'failed' }) };
    };
  }
  if (caps?.reconnect) {
    deps.reconnect = async (user, password, template) => {
      const r = await api.umppReconnect(sid, user, password, template);
      return { ok: r.ok, ...(r.ok ? {} : { error: r.error ?? 'failed' }) };
    };
  }
  return deps;
}

/**
 * The world the Offline Code Editor uploads to by default: the foreground one when it is live, else the first live one.
 * Any game and any kind of connection (a relayed one too): this is not the Object Editor and needs no MU* type.
 */
export function pickCodeSession(s: Pick<SessionsState, 'fg' | 'order' | 'sessions'>): string | null {
  const live = (id: string | null): boolean => !!id && !!s.sessions[id] && s.sessions[id].state !== 'ended';
  if (live(s.fg)) return s.fg;
  return s.order.find((id) => live(id)) ?? null;
}
