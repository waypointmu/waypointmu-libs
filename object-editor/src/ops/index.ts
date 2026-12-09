// SPDX-License-Identifier: GPL-3.0-or-later
// The object editor's operations: the edit* methods of the client's EngineAPI, over quiet reads
// of a MUSH (PennMUSH family softcode). Ported from squatClientDaemon pkg/engine/mushobj*.go and
// squatClient internal/app/{edit,edit2,props}.go. No call rejects: check `ok`.

import { Call, type Deps, type Queues } from './capture.ts';
import { EditError, editCode } from './errors.ts';
import { compressEscapes, expandEscapes } from './escapes.ts';
import type {
  EditAttrFlagResult, EditCatalogResult, EditDetailsResult, EditOps, EditPlace, EditReplyResult, EditResult,
} from './types.ts';
import * as obj from './object.ts';
import { fetchDetails, zeroDetails } from './details.ts';
import { type Catalog, readCatalog } from './catalog.ts';
import * as mut from './mutations.ts';
import * as at from './attrs.ts';
import { nearby, searchRooms } from './search.ts';
import { createUmppOps, type UmppHost, type UmppOps } from './upload.ts';
import { createFileOps, type FileOps } from './files.ts';

export type * from './types.ts';
export type { ExecResult, ExecSpec, UmppCapabilities, UmppHost, UmppOps, UmppResult } from './upload.ts';
export { UMPP_METHODS } from './upload.ts';
export type * from './files.ts';
export { FILE_METHODS } from './files.ts';
export type { CaptureFn, CaptureOptions, Deps, Timers } from './capture.ts';
export { compressEscapes, expandEscapes } from './escapes.ts';

/** One editor call; a details call is up to three captures, so it gets longer. */
const EDIT_TIMEOUT = 12000;
const PROPS_TIMEOUT = 20000;

const failed = (err: unknown): EditResult => ({
  ok: false,
  error: err instanceof Error ? err.message : String(err),
  code: editCode(err),
});
const failed2 = (err: unknown): EditResult =>
  err instanceof EditError && err.kind === 'ambiguous' ? { ...failed(err), code: 'ambiguous' } : failed(err);

const replyOf = (err: unknown): string => (err instanceof EditError ? err.reply : '');

const noPlace = (): EditPlace => ({ dbref: '', name: '', type: '', owner: '' });

export interface Editor {
  ops: EditOps & UmppOps & FileOps;
  /** Drop what is cached for a session (call it when the session reconnects). */
  forget(sessionId: string): void;
}

export function createEditor(deps: Deps, host: UmppHost = {}): Editor {
  const queues: Queues = new Map();
  const catalogs = new Map<string, Catalog>(); // "<kind> <session>"
  const call = (sid: string, budget = PROPS_TIMEOUT) => new Call(deps, queues, sid, budget);
  const edit = (sid: string) => call(sid, EDIT_TIMEOUT);

  const mutation = async (sid: string, f: (c: Call) => Promise<mut.Mutation>): Promise<EditDetailsResult> => {
    let m: mut.Mutation;
    try {
      m = await f(call(sid));
    } catch (err) {
      m = mut.noMutation(err);
    }
    if (m.error === undefined) return { ok: true, reply: m.reply, details: m.details };
    return { ...failed(m.error), reply: m.reply || replyOf(m.error), details: m.details };
  };

  const catalog = async (sid: string, kind: 'flags' | 'powers'): Promise<EditCatalogResult> => {
    try {
      const c = call(sid);
      c.hasSession();
      const key = `${kind} ${sid}`;
      let cat = catalogs.get(key);
      if (!cat) {
        cat = await readCatalog(c, kind, deps.marker || 'think %s');
        catalogs.set(key, cat);
      }
      return { ok: true, known: cat.known, items: cat.items.map((it) => ({ ...it })) };
    } catch (err) {
      return { ...failed(err), known: false, items: [] };
    }
  };

  const replyResult = async (f: () => Promise<void>): Promise<EditReplyResult> => {
    try {
      await f();
      return { ok: true, reply: '' };
    } catch (err) {
      return { ...failed(err), reply: replyOf(err) };
    }
  };

  const ops: EditOps = {
    async editFetchObject(sid, dbref) {
      try {
        return { ok: true, ...(await obj.fetchObject(edit(sid), dbref)) };
      } catch (err) {
        return { ...failed(err), dbref: '', name: '', type: '', owner: '', flags: '', location: '', attrs: [] };
      }
    },
    async editFetchAttr(sid, dbref, attr) {
      try {
        const a = await obj.fetchAttr(edit(sid), dbref, attr);
        return { ok: true, ...a, editable: expandEscapes(a.value) };
      } catch (err) {
        return { ...failed(err), dbref, name: attr, exists: false, value: '', editable: '' };
      }
    },
    async editSaveAttr(sid, dbref, attr, value) {
      try {
        const packed = compressEscapes(value);
        await obj.saveAttr(edit(sid), dbref, attr, packed);
        return { ok: true };
      } catch (err) {
        return failed(err);
      }
    },
    async editResolve(sid, target) {
      try {
        return { ok: true, ...(await obj.resolveObject(edit(sid), target)) };
      } catch (err) {
        return { ...failed2(err), dbref: '', name: '' };
      }
    },
    async editControls(sid, dbref) {
      try {
        return { ok: true, controls: await obj.controls(edit(sid), dbref) };
      } catch (err) {
        return { ...failed2(err), controls: 'unknown' };
      }
    },
    async editAttrInfo(sid, dbref, attr) {
      try {
        return { ok: true, ...(await obj.attrInfo(edit(sid), dbref, attr)) };
      } catch (err) {
        return { ...failed2(err), known: false, flags: '', flagNames: '', owner: '', writable: 'unknown' };
      }
    },
    async editDetails(sid, dbref) {
      try {
        return { ok: true, reply: '', details: await fetchDetails(call(sid), dbref) };
      } catch (err) {
        return { ...failed(err), reply: '', details: zeroDetails(dbref, -1) };
      }
    },
    editListFlags: (sid) => catalog(sid, 'flags'),
    editListPowers: (sid) => catalog(sid, 'powers'),
    editSetFlag: (sid, dbref, flag, on) => mutation(sid, (c) => mut.setFlag(c, dbref, flag, on)),
    editSetPower: (sid, dbref, power, on) => mutation(sid, (c) => mut.setPower(c, dbref, power, on)),
    async editSetAttrFlag(sid, dbref, attr, flag, on): Promise<EditAttrFlagResult> {
      let r: at.AttrFlag;
      try {
        r = await at.setAttrFlag(call(sid), dbref, attr, flag, on);
      } catch (err) {
        return { ...failed(err), reply: replyOf(err), known: false, flags: '', flagNames: '' };
      }
      const out = { reply: r.reply, known: r.detail.known, flags: r.detail.flags, flagNames: r.detail.flagNames };
      if (r.error === undefined) return { ok: true, ...out };
      return { ...failed(r.error), ...out, reply: out.reply || replyOf(r.error) };
    },
    editRename: (sid, dbref, name) => mutation(sid, (c) => mut.rename(c, dbref, name)),
    editChown: (sid, dbref, owner) => mutation(sid, (c) => mut.chown(c, dbref, owner)),
    editSetParent: (sid, dbref, parent) => mutation(sid, (c) => mut.setParent(c, dbref, parent)),
    editSetZone: (sid, dbref, zone) => mutation(sid, (c) => mut.setZone(c, dbref, zone)),
    editSetLock: (sid, dbref, lockType, expr) => mutation(sid, (c) => mut.setLock(c, dbref, lockType, expr)),
    editSetHome: (sid, dbref, room) => mutation(sid, (c) => mut.setHome(c, dbref, room)),
    editSetDestination: (sid, dbref, room) => mutation(sid, (c) => mut.setDestination(c, dbref, room)),
    editMove: (sid, dbref, dest) => mutation(sid, (c) => mut.move(c, dbref, dest)),
    editSetLockFlag: (sid, dbref, lockType, flag, on) =>
      mutation(sid, (c) => mut.setLockFlag(c, dbref, lockType, flag, on)),
    async editTestLock(sid, dbref, lockType, target) {
      try {
        return { ok: true, ...(await at.testLock(call(sid), dbref, lockType, target)) };
      } catch (err) {
        return { ...failed(err), result: 'unknown', raw: '' };
      }
    },
    async editSetAttrLock(sid, dbref, attr, on) {
      try {
        const r = await at.setAttrLock(call(sid), dbref, attr, on);
        if (r.error === undefined) return { ok: true, locked: r.locked, reply: r.reply };
        return { ...failed(r.error), locked: r.locked, reply: r.reply || replyOf(r.error) };
      } catch (err) {
        return { ...failed(err), locked: 'unknown', reply: replyOf(err) };
      }
    },
    async editAttrChown(sid, dbref, attr, player) {
      try {
        const r = await at.attrChown(call(sid), dbref, attr, player);
        if (r.error === undefined) return { ok: true, owner: r.owner, reply: r.reply };
        return { ...failed(r.error), owner: r.owner, reply: r.reply || replyOf(r.error) };
      } catch (err) {
        return { ...failed(err), owner: '', reply: replyOf(err) };
      }
    },
    editRenameAttr: (sid, dbref, from, to) => replyResult(() => at.renameAttr(call(sid), dbref, from, to)),
    editDeleteAttr: (sid, dbref, attr) => replyResult(() => at.deleteAttr(call(sid), dbref, attr)),
    editSetWarnings: (sid, dbref, list) => mutation(sid, (c) => mut.setWarnings(c, dbref, list)),
    async editWCheck(sid, dbref) {
      try {
        return { ok: true, lines: await at.wcheck(call(sid), dbref) };
      } catch (err) {
        return { ...failed(err), lines: [] };
      }
    },
    async editExamine(sid, dbref, mode) {
      try {
        const lines = await at.examine(call(sid), dbref, mode);
        return { ok: true, lines };
      } catch (err) {
        return { ...failed(err), lines: [] };
      }
    },
    async editSearchRooms(sid, query) {
      try {
        return { ok: true, ...(await searchRooms(call(sid), query)) };
      } catch (err) {
        return { ...failed(err), items: [], restricted: false, truncated: false };
      }
    },
    async editNearby(sid, dbref) {
      try {
        return { ok: true, ...(await nearby(call(sid), dbref)) };
      } catch (err) {
        return { ...failed(err), room: noPlace(), desc: '', exits: [], contents: [] };
      }
    },
  };

  const umpp = createUmppOps(deps, queues, host);
  const files = createFileOps(host.dialog);
  return { ops: Object.assign(ops, umpp, files), forget: (sid) => void (catalogs.delete(`flags ${sid}`), catalogs.delete(`powers ${sid}`)) };
}

/** The editor of the realm's own world, over wpmu.session.capture. */
export const editor: Editor = createEditor({
  captureFor: () => {
    const session = (globalThis as any).wpmu?.session;
    return session?.capture ? (cmds, opts) => session.capture(cmds, opts) : null;
  },
});

export const ops: EditOps = editor.ops;
