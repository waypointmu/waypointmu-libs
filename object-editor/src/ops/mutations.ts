// SPDX-License-Identifier: GPL-3.0-or-later
// mushobj_props_mut.go and the object parts of mushobj_props_attr.go: validate everything, send
// one command, re-read the object and compare with what was asked.

import type { Call } from '../../../editor-common/ops/capture.ts';
import { EditError, fail, isKind } from '../../../editor-common/ops/errors.ts';
import { equalFold, fields, trimSpace } from '../../../editor-common/ops/text.ts';
import type { EditDetails, EditLock } from './types.ts';
import {
  reDbref, validDbref, validateFlagName, validateLockExpr, validateLockType, validateName,
  validateObject, warningListOK,
} from '../../../editor-common/ops/validate.ts';
import { cutAlias, joinReply, refusal } from './reply.ts';
import { fetchDetails, zeroDetails } from './details.ts';
import { resolveObject } from './object.ts';

/** The verified (or unchanged) state, the game's reply and, when refused, why. */
export interface Mutation {
  details: EditDetails;
  reply: string;
  error?: unknown;
}

export const noMutation = (error: unknown, reply = ''): Mutation => ({ details: zeroDetails(), reply, error });

async function apply(c: Call, dbref: string, cmd: string, check: (d: EditDetails) => boolean): Promise<Mutation> {
  const reply = await c.mutate(cmd);
  const text = joinReply(reply);
  let d: EditDetails;
  try {
    d = await fetchDetails(c, dbref);
  } catch (err) {
    if (reply.length > 0 && !isKind(err, 'captureTimeout', 'sessionEnded', 'deadline'))
      return noMutation(refusal(reply), text);
    return noMutation(err, text);
  }
  if (check(d)) return { details: d, reply: text };
  return { details: d, reply: text, error: refusal(reply) };
}

const hasFold = (list: string[], n: string): boolean => list.some((x) => equalFold(x, n));
const hasName = (list: string[], n: string, letters: string): boolean =>
  hasFold(list, n) || (n.length === 1 && letters.includes(n));
const arg = (name: string, on: boolean): string => (on ? name : '!' + name);

export async function setFlag(c: Call, obj: string, flag: string, on: boolean): Promise<Mutation> {
  validDbref(obj);
  validateFlagName(flag);
  return apply(c, obj, `@set ${obj}=${arg(flag, on)}`, (d) => hasName(d.flags, flag, d.flagLetters) === on);
}

export async function setPower(c: Call, obj: string, power: string, on: boolean): Promise<Mutation> {
  validDbref(obj);
  validateFlagName(power);
  return apply(c, obj, `@power ${obj}=${arg(power, on)}`, (d) => hasName(d.powers, power, '') === on);
}

export async function rename(c: Call, obj: string, name: string): Promise<Mutation> {
  validDbref(obj);
  validateName(name);
  return apply(c, obj, `@name ${obj}=${name}`, (d) => cutAlias(d.name) === name || d.name === name);
}

export async function chown(c: Call, obj: string, owner: string): Promise<Mutation> {
  validDbref(obj);
  validateObject(owner);
  // a name: resolve it to a dbref so the result can be verified
  const target = reDbref.test(owner) ? owner : (await resolveObject(c, owner)).dbref;
  return apply(c, obj, `@chown ${obj}=${target}`, (d) => d.owner === target);
}

const isNone = (v: string): boolean => v === '' || equalFold(v, 'none');

export async function setParent(c: Call, obj: string, parent: string): Promise<Mutation> {
  validDbref(obj);
  const none = isNone(parent);
  if (!none) validDbref(parent);
  return apply(c, obj, none ? `@parent ${obj}` : `@parent ${obj}=${parent}`, (d) => d.parent === (none ? '' : parent));
}

export async function setZone(c: Call, obj: string, zone: string): Promise<Mutation> {
  validDbref(obj);
  const none = isNone(zone);
  if (!none) validDbref(zone);
  return apply(c, obj, `@chzone ${obj}=${none ? 'none' : zone}`, (d) => d.zone === (none ? '' : zone));
}

const findLock = (d: EditDetails, type: string): EditLock | undefined =>
  [...d.locks].reverse().find((l) => equalFold(l.type, type));

/**
 * The stored key is compared loosely (spaces and case), games printing keys in their own form;
 * a lock that exists afterwards and did not before, or changed, is accepted.
 */
export async function setLock(c: Call, obj: string, lockType: string, expr: string): Promise<Mutation> {
  validDbref(obj);
  validateLockType(lockType);
  const none = isNone(expr);
  if (!none) validateLockExpr(expr);
  const cmd = none ? `@unlock/${lockType} ${obj}` : `@lock/${lockType} ${obj}=${expr}`;
  let before: EditLock | undefined;
  if (!none) {
    try {
      before = findLock(await fetchDetails(c, obj), lockType);
    } catch (err) {
      if (!(err instanceof EditError)) throw err;
    }
  }
  const norm = (s: string) => fields(s).join('').toLowerCase();
  return apply(c, obj, cmd, (d) => {
    const cur = findLock(d, lockType);
    if (none) return cur === undefined;
    if (!cur) return false;
    return norm(cur.expr) === norm(expr) || before === undefined || cur.expr !== before.expr;
  });
}

export async function setHome(c: Call, obj: string, room: string): Promise<Mutation> {
  validDbref(obj);
  validDbref(room);
  return apply(c, obj, `@link ${obj}=${room}`, (d) => d.home === room);
}

export async function setDestination(c: Call, exit: string, room: string): Promise<Mutation> {
  validDbref(exit);
  validDbref(room);
  return apply(c, exit, `@link ${exit}=${room}`, (d) => d.destination === room);
}

/** For an exit @tel changes the source room, which is what details.location holds. */
export async function move(c: Call, obj: string, dest: string): Promise<Mutation> {
  validDbref(obj);
  validDbref(dest);
  if (obj === dest) throw fail('invalidInput', 'an object cannot be moved into itself');
  return apply(c, obj, `@tel ${obj}=${dest}`, (d) => d.location === dest);
}

export async function setLockFlag(c: Call, obj: string, lockType: string, flag: string, on: boolean): Promise<Mutation> {
  validDbref(obj);
  validateLockType(lockType);
  validateFlagName(flag);
  return apply(c, obj, `@lset ${obj}/${lockType}=${arg(flag, on)}`, (d) => {
    const l = d.locks.find((x) => equalFold(x.type, lockType));
    return l !== undefined && hasFold(l.flags, flag) === on;
  });
}

export async function setWarnings(c: Call, obj: string, list: string): Promise<Mutation> {
  validDbref(obj);
  list = trimSpace(list);
  if (!warningListOK(list)) throw fail('invalidInput', 'warnings');
  const want = fields(list.toLowerCase());
  return apply(c, obj, `@warnings ${obj}=${list}`, (d) => {
    if (d.warnings === '') return true; // the game cannot tell
    const have = fields(d.warnings.toLowerCase());
    return want.every((w) => w === 'none' || w.startsWith('!') || hasFold(have, w));
  });
}
