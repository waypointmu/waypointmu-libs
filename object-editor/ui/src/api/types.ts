// What the Object Editor adds to the shared api types (editor-common/ui/src/api/types.ts): the editor's
// operations and their results (docs/EDIT.md sections 9 to 11).
import type { Span } from '../../../../editor-common/ui/src/api/types';

export * from '../../../../editor-common/ui/src/api/types';

// ---- in-game object/attribute editor (docs/EDIT.md sections 9 and 10)

export type EditCode =
  | 'no_session'
  | 'no_such_object'
  | 'permission'
  | 'invalid'
  | 'timeout'
  | 'session_ended'
  | 'rejected'
  | 'mismatch'
  | 'unsafe_value'
  | 'bad_reply'
  | 'ambiguous'
  | 'error';

export interface EditResult {
  ok: boolean;
  error?: string;
  code?: EditCode;
}

export interface EditObjectResult extends EditResult {
  dbref: string;
  name: string;
  type: string;
  owner: string;
  flags: string;
  /** '' when none */
  location: string;
  attrs: { name: string }[];
}

export interface EditAttrResult extends EditResult {
  dbref: string;
  name: string;
  exists: boolean;
  /** raw stored text, literal %r */
  value: string;
  /** %r shown as newline, %t as tab */
  editable: string;
}

export interface EditResolveResult extends EditResult {
  dbref: string;
  name: string;
}

export type Tri = 'true' | 'false' | 'unknown';

export interface EditControlsResult extends EditResult {
  controls: Tri;
}

export interface EditAttrInfoResult extends EditResult {
  known: boolean;
  flags: string;
  flagNames: string;
  owner: string;
  writable: Tri;
}

// ---- object details of the Object Editor (docs/EDIT.md section 11). Calls never reject: check `ok`.

export interface EditLock {
  type: string;
  expr: string;
  /** lock flags by name: visual, no_inherit, no_clone, wizard, locked */
  flags: string[];
}
export interface EditObjRef {
  dbref: string;
  name: string;
}
export interface EditDetails {
  dbref: string;
  name: string;
  /** lower case: room, thing, player, exit, garbage */
  type: string;
  owner: string;
  /** '' when none */
  parent: string;
  zone: string;
  /** containing room (an exit: its source room) */
  location: string;
  home: string;
  /** exits only */
  destination: string;
  /** null: the game did not say */
  pennies: number | null;
  created: string;
  modified: string;
  flags: string[];
  flagLetters: string;
  powers: string[];
  locks: EditLock[];
  contents: EditObjRef[];
  exits: EditObjRef[];
  /** -1 when unknown */
  attrCount: number;
  /** names of the dbrefs above (owner, parent, zone, location, home, destination), where known */
  names: Record<string, string>;
  /** the warning list as the game reports it ('' = unknown) */
  warnings: string;
  /** parent, grandparent, ... */
  parentChain: EditObjRef[];
  /** player facts the game exposed: alias, channels, quota */
  extra: Record<string, string>;
}
/** Result of editDetails and of every mutation: the verified state and the game's exact reply. */
export interface EditDetailsResult extends EditResult {
  reply: string;
  details: EditDetails;
}
export interface EditCatalogItem {
  name: string;
  letter: string;
  desc: string;
}
export interface EditCatalogResult extends EditResult {
  /** false: the game gave nothing usable (let the user type a name) */
  known: boolean;
  items: EditCatalogItem[];
}
export interface EditAttrFlagResult extends EditResult {
  reply: string;
  known: boolean;
  flags: string;
  flagNames: string;
}
export interface EditPlace {
  dbref: string;
  name: string;
  type: string;
  owner: string;
}
export interface EditSearchResult extends EditResult {
  items: EditPlace[];
  /** the game refused a global room search: only your own rooms and things nearby */
  restricted: boolean;
  truncated: boolean;
}
export interface EditNearbyExit {
  dbref: string;
  name: string;
  destDbref: string;
  destName: string;
}
export interface EditNearbyResult extends EditResult {
  room: EditPlace;
  desc: string;
  exits: EditNearbyExit[];
  contents: EditPlace[];
}

export interface EditTestLockResult extends EditResult {
  result: Tri;
  /** the game's text */
  raw: string;
}
export interface EditAttrLockResult extends EditResult {
  locked: Tri;
  reply: string;
}
export interface EditAttrOwnerResult extends EditResult {
  owner: string;
  reply: string;
}
export interface EditReplyResult extends EditResult {
  reply: string;
}
export interface EditLinesResult extends EditResult {
  lines: string[];
}
/** The game's examine text with colour: one span list per line. */
export interface EditExamineResult extends EditResult {
  lines: Span[][];
}


declare module '../../../../editor-common/ui/src/api/types' {
  interface EngineAPI {

  // ---- in-game object/attribute editor (docs/EDIT.md). These never reject: check `ok`.
  editFetchObject(sessionId: string, dbref: string): Promise<EditObjectResult>;
  editFetchAttr(sessionId: string, dbref: string, attr: string): Promise<EditAttrResult>;
  /** `value` is the editor text (real newlines); the engine stores %r and verifies by reading back. */
  editSaveAttr(sessionId: string, dbref: string, attr: string, value: string): Promise<EditResult>;
  editResolve(sessionId: string, target: string): Promise<EditResolveResult>;
  editControls(sessionId: string, dbref: string): Promise<EditControlsResult>;
  editAttrInfo(sessionId: string, dbref: string, attr: string): Promise<EditAttrInfoResult>;
  // ---- object details (docs/EDIT.md section 11): silent like the calls above; never typed input
  editDetails(sessionId: string, dbref: string): Promise<EditDetailsResult>;
  editListFlags(sessionId: string): Promise<EditCatalogResult>;
  editListPowers(sessionId: string): Promise<EditCatalogResult>;
  editSetFlag(sessionId: string, dbref: string, flag: string, on: boolean): Promise<EditDetailsResult>;
  editSetPower(sessionId: string, dbref: string, power: string, on: boolean): Promise<EditDetailsResult>;
  editSetAttrFlag(
    sessionId: string,
    dbref: string,
    attr: string,
    flag: string,
    on: boolean,
  ): Promise<EditAttrFlagResult>;
  editRename(sessionId: string, dbref: string, name: string): Promise<EditDetailsResult>;
  editChown(sessionId: string, dbref: string, owner: string): Promise<EditDetailsResult>;
  /** parent '' or 'none' clears */
  editSetParent(sessionId: string, dbref: string, parent: string): Promise<EditDetailsResult>;
  editSetZone(sessionId: string, dbref: string, zone: string): Promise<EditDetailsResult>;
  /** expr '' or 'none' removes the lock */
  editSetLock(sessionId: string, dbref: string, lockType: string, expr: string): Promise<EditDetailsResult>;
  editSetHome(sessionId: string, dbref: string, room: string): Promise<EditDetailsResult>;
  editSetDestination(sessionId: string, dbref: string, room: string): Promise<EditDetailsResult>;
  editMove(sessionId: string, dbref: string, dest: string): Promise<EditDetailsResult>;
  editSetLockFlag(
    sessionId: string,
    dbref: string,
    lockType: string,
    flag: string,
    on: boolean,
  ): Promise<EditDetailsResult>;
  /** evaluates the stored lock for a target (dbref or name) with elock() */
  editTestLock(
    sessionId: string,
    dbref: string,
    lockType: string,
    target: string,
  ): Promise<EditTestLockResult>;
  editSetAttrLock(sessionId: string, dbref: string, attr: string, on: boolean): Promise<EditAttrLockResult>;
  editAttrChown(sessionId: string, dbref: string, attr: string, player: string): Promise<EditAttrOwnerResult>;
  editRenameAttr(sessionId: string, dbref: string, from: string, to: string): Promise<EditReplyResult>;
  editDeleteAttr(sessionId: string, dbref: string, attr: string): Promise<EditReplyResult>;
  /** list: space separated warning names, e.g. 'normal' or 'none' */
  editSetWarnings(sessionId: string, dbref: string, list: string): Promise<EditDetailsResult>;
  editWCheck(sessionId: string, dbref: string): Promise<EditLinesResult>;
  /** mode: '' | 'all' | 'brief' */
  editExamine(sessionId: string, dbref: string, mode: string): Promise<EditExamineResult>;
  editSearchRooms(sessionId: string, query: string): Promise<EditSearchResult>;
  editNearby(sessionId: string, dbref: string): Promise<EditNearbyResult>;
}
}

/** The names of the operations above that go to the extension. */
export const EDIT_METHODS = [
  'editFetchObject',
  'editFetchAttr',
  'editSaveAttr',
  'editResolve',
  'editControls',
  'editAttrInfo',
  'editDetails',
  'editListFlags',
  'editListPowers',
  'editSetFlag',
  'editSetPower',
  'editSetAttrFlag',
  'editRename',
  'editChown',
  'editSetParent',
  'editSetZone',
  'editSetLock',
  'editSetHome',
  'editSetDestination',
  'editMove',
  'editSetLockFlag',
  'editTestLock',
  'editSetAttrLock',
  'editAttrChown',
  'editRenameAttr',
  'editDeleteAttr',
  'editSetWarnings',
  'editWCheck',
  'editExamine',
  'editSearchRooms',
  'editNearby',
] as const;
