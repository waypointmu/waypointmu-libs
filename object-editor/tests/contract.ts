// SPDX-License-Identifier: GPL-3.0-or-later
// Compile-time only: `ops` is assignable to the edit* part of the client's EngineAPI, and the
// client's results to ours, so neither has a field the other lacks a type for.

import type { EngineAPI } from '../../../waypointmu-client/frontend/src/api/types';
import { ops } from '../src/ops/index.ts';
import type { EditOps } from '../src/ops/types.ts';

type Client = Pick<EngineAPI, Extract<keyof EngineAPI, `edit${string}`>>;

export const forth: Client = ops;
export const back: EditOps = null as unknown as Client;
// the same set of method names both ways
export const names: Record<keyof Client, true> = null as unknown as Record<keyof EditOps, true>;
export const names2: Record<keyof EditOps, true> = null as unknown as Record<keyof Client, true>;
