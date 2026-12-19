// SPDX-License-Identifier: GPL-3.0-or-later
// The Offline Code Editor's operations: the upload (send a command and read the reply, the upload
// profiles, an included file, running a launcher, logging in again) and the system's file panels.
// No call rejects: check `ok`.

import type { Deps, Queues } from '../../../editor-common/ops/capture.ts';
import { createUmppOps, type UmppHost, type UmppOps } from './upload.ts';
import { createFileOps, type FileOps } from './files.ts';

export type { ExecResult, ExecSpec, UmppCapabilities, UmppHost, UmppOps, UmppResult } from './upload.ts';
export { UMPP_METHODS } from './upload.ts';
export type * from './files.ts';
export { FILE_METHODS } from './files.ts';
export type { CaptureFn, CaptureOptions, Deps, Timers } from '../../../editor-common/ops/capture.ts';

export interface OfflineEditor {
  ops: UmppOps & FileOps;
}

export function createOfflineEditor(deps: Deps, host: UmppHost = {}): OfflineEditor {
  const queues: Queues = new Map();
  const umpp = createUmppOps(deps, queues, host);
  const files = createFileOps(host.dialog);
  return { ops: Object.assign({}, umpp, files) };
}
