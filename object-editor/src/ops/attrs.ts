// SPDX-License-Identifier: GPL-3.0-or-later
// mushobj_props_attr.go and SetAttrFlag: operations on one attribute, lock tests, @wcheck and
// the raw examine text.

import type { Call } from '../../../editor-common/ops/capture.ts';
import type { Span } from './types.ts';
import { fail, mutationError } from '../../../editor-common/ops/errors.ts';
import { equalFold, fields, replaceAll, trimSpace } from '../../../editor-common/ops/text.ts';
import type { Tri } from './types.ts';
import { reDbref, validAttr, validDbref, validateAttrName, validateFlagName, validateLockType, validateObject } from '../../../editor-common/ops/validate.ts';
import { joinReply, parseTri, refusal } from './reply.ts';
import { type AttrDetail, attrInfo, fetchAttr, resolveObject, saveAttr } from './object.ts';

export interface AttrFlag {
  detail: AttrDetail;
  reply: string;
  error?: unknown;
}

const noDetail = (): AttrDetail => ({ known: false, flags: '', flagNames: '', owner: '', writable: 'unknown' });

export async function setAttrFlag(c: Call, obj: string, attr: string, flag: string, on: boolean): Promise<AttrFlag> {
  validDbref(obj);
  validateAttrName(attr);
  validateFlagName(flag);
  const reply = await c.mutate(`@set ${obj}/${attr}=${on ? flag : '!' + flag}`);
  let ai: AttrDetail;
  try {
    ai = await attrInfo(c, obj, attr);
  } catch (error) {
    return { detail: noDetail(), reply: joinReply(reply), error };
  }
  const plain = (s: string) => replaceAll(s, '_', '');
  const has =
    fields(ai.flagNames).some((n) => equalFold(n, flag) || equalFold(plain(n), plain(flag))) ||
    (flag.length === 1 && ai.flags.includes(flag));
  const res: AttrFlag = { detail: ai, reply: joinReply(reply) };
  if (!ai.known || has !== on) res.error = refusal(reply);
  return res;
}

export async function testLock(c: Call, obj: string, lockType: string, target: string): Promise<{ result: Tri; raw: string }> {
  validDbref(obj);
  validateLockType(lockType);
  validateObject(target);
  const { got, other } = await c.probe([['L', `[elock(${obj}/${lockType},${target})]`]]);
  const v = got.get('L');
  if (v === undefined) {
    if (other.length > 0) return { result: 'unknown', raw: other[0] };
    throw fail('badReply', 'no answer to think');
  }
  return { result: parseTri(v), raw: trimSpace(v) };
}

async function attrLocked(c: Call, obj: string, attr: string): Promise<Tri> {
  try {
    const { got } = await c.probe([['A', `[atrlock(${obj}/${attr})]`]]);
    const t = parseTri(got.get('A') ?? '');
    if (t !== 'unknown') return t;
  } catch {
    // fall through to the flags
  }
  try {
    const ai = await attrInfo(c, obj, attr);
    if (ai.known) return fields(ai.flagNames.toLowerCase()).includes('locked') ? 'true' : 'false';
  } catch {
    // unknown
  }
  return 'unknown';
}

export async function setAttrLock(c: Call, obj: string, attr: string, on: boolean): Promise<{ locked: Tri; reply: string; error?: unknown }> {
  validAttr(obj, attr);
  const reply = await c.mutate(`@atrlock ${obj}/${attr}=${on ? 'on' : 'off'}`);
  const locked = await attrLocked(c, obj, attr);
  const res = { locked, reply: joinReply(reply) };
  return locked === (on ? 'true' : 'false') ? res : { ...res, error: refusal(reply) };
}

export async function attrChown(c: Call, obj: string, attr: string, player: string): Promise<{ owner: string; reply: string; error?: unknown }> {
  validAttr(obj, attr);
  validateObject(player);
  const target = reDbref.test(player) ? player : (await resolveObject(c, player)).dbref;
  const reply = await c.mutate(`@atrchown ${obj}/${attr}=${target}`);
  let ai: AttrDetail;
  try {
    ai = await attrInfo(c, obj, attr);
  } catch (error) {
    return { owner: '', reply: joinReply(reply), error };
  }
  const res = { owner: ai.owner, reply: joinReply(reply) };
  return ai.owner === target ? res : { ...res, error: refusal(reply) };
}

/** Copy, verify, clear the old one. A failure after the copy leaves both: nothing is lost. */
export async function renameAttr(c: Call, obj: string, from: string, to: string): Promise<void> {
  validAttr(obj, from);
  validateAttrName(to);
  if (equalFold(from, to)) throw fail('invalidInput', 'the new name is the same');
  const old = await fetchAttr(c, obj, from);
  if (!old.exists) throw mutationError('noSuchObject', 'no attribute ' + from);
  if ((await fetchAttr(c, obj, to)).exists) throw mutationError('rejected', to + ' already exists');
  await saveAttr(c, obj, to, replaceAll(old.value, '\n', '%r'));
  await deleteAttr(c, obj, from);
}

const successReply = (lines: string[]): boolean =>
  lines.every((l) => /^(set|cleared|wiped|removed)/.test(trimSpace(l).toLowerCase()));

/**
 * `&ATTR obj` (no '=') clears on CobraMUSH and PennMUSH; `@wipe obj/ATTR` is the fallback. The
 * attribute is re-read after each, and a refusal stops at once.
 */
export async function deleteAttr(c: Call, obj: string, attr: string): Promise<void> {
  validAttr(obj, attr);
  let last: string[] = [];
  for (const cmd of [`&${attr} ${obj}`, `@wipe ${obj}/${attr}`]) {
    const reply = await c.mutate(cmd);
    if (!(await fetchAttr(c, obj, attr)).exists) return;
    if (reply.length > 0 && !successReply(reply)) throw refusal(reply);
    last = reply;
  }
  if (last.length === 0) throw mutationError('mismatch', 'the attribute still exists');
  throw mutationError('mismatch', 'the attribute still exists: ' + joinReply(last));
}

export async function wcheck(c: Call, obj: string): Promise<string[]> {
  validDbref(obj);
  return c.mutate(`@wcheck ${obj}`, 40);
}

/** The game's own lines, with its colours: a viewing aid, not data. */
export async function examine(c: Call, obj: string, mode: string): Promise<Span[][]> {
  validDbref(obj);
  if (mode !== '' && mode !== 'all' && mode !== 'brief') throw fail('invalidInput', 'examine mode');
  const cmd = mode === '' ? 'examine' : `examine/${mode}`;
  return (await c.replySpans(`${cmd} ${obj}`, 8000)).slice(0, 500);
}
