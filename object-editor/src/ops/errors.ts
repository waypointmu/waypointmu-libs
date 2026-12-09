// SPDX-License-Identifier: GPL-3.0-or-later
// The reference's typed errors with their exact texts (the screen shows them), and the
// machine-readable codes of squatClient's internal/app/edit.go.

import type { EditCode } from './types.ts';

const TEXT = {
  noSuchObject: 'engine: no such object',
  permission: 'engine: permission denied',
  badReply: 'engine: unexpected reply from the game',
  invalidInput: 'engine: invalid object or attribute',
  newline: 'engine: value contains a raw newline (use CompressEscapes)',
  unsafeValue: 'engine: value cannot be sent safely as one line',
  saveRejected: 'engine: the game rejected the attribute',
  saveMismatch: 'engine: the game stored a different value',
  rejected: 'engine: the game rejected the change',
  mismatch: 'engine: the game did not apply the change',
  ambiguous: 'engine: more than one object matches',
  ambiguousEscape: "engine: a lone '%' before a newline cannot be encoded; write %% or remove it",
  noSession: 'engine: no such session',
  captureTimeout: 'engine: capture timed out waiting for the game',
  sessionEnded: 'engine: session ended during capture',
  captureInput: 'engine: invalid capture input',
  deadline: 'context deadline exceeded',
  other: '',
} as const;

export type Kind = keyof typeof TEXT;

export class EditError extends Error {
  readonly kind: Kind;
  /** The game's reply, for a refused change (the reference's MutationError.Reply). */
  readonly reply: string;
  constructor(kind: Kind, message: string, reply = '') {
    super(message);
    this.name = 'EditError';
    this.kind = kind;
    this.reply = reply;
  }
}

/** fmt.Errorf("%w: detail") */
export const fail = (kind: Kind, detail?: string): EditError =>
  new EditError(kind, detail === undefined ? TEXT[kind] : `${TEXT[kind]}: ${detail}`);

/** &MutationError{Kind, Reply} */
export const mutationError = (kind: Kind, reply: string): EditError =>
  new EditError(kind, reply === '' ? TEXT[kind] : `${TEXT[kind]}: ${reply}`, reply);

export const isKind = (err: unknown, ...kinds: Kind[]): boolean =>
  err instanceof EditError && kinds.includes(err.kind);

/** A rejection of wpmu.session.capture (waypointmu session/capture.go texts) as a typed error. */
export function captureError(err: unknown): EditError {
  if (err instanceof EditError) return err;
  const m = err instanceof Error ? err.message : String(err);
  if (/timed out/i.test(m)) return fail('captureTimeout');
  if (/session ended/i.test(m)) return fail('sessionEnded');
  if (/invalid capture input/i.test(m)) return new EditError('captureInput', m);
  if (/no session|no such session/i.test(m)) return fail('noSession');
  return new EditError('other', m);
}

const CODES: Record<Kind, EditCode> = {
  noSession: 'no_session',
  noSuchObject: 'no_such_object',
  permission: 'permission',
  invalidInput: 'invalid',
  captureInput: 'invalid',
  captureTimeout: 'timeout',
  deadline: 'timeout',
  sessionEnded: 'session_ended',
  saveRejected: 'rejected',
  rejected: 'rejected',
  saveMismatch: 'mismatch',
  mismatch: 'mismatch',
  newline: 'unsafe_value',
  unsafeValue: 'unsafe_value',
  ambiguousEscape: 'unsafe_value',
  badReply: 'bad_reply',
  // editCode has no case for it; only resolve/controls/attrInfo say 'ambiguous' (editCode2).
  ambiguous: 'error',
  other: 'error',
};

/** editCode */
export const editCode = (err: unknown): EditCode => (err instanceof EditError ? CODES[err.kind] : 'error');
