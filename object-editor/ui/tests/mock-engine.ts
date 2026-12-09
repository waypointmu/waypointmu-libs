// The editor's part of the client's MockEngine (api/mock.ts), unchanged, over the same fake game:
// two MU* sessions, the operations, and what the tests watch (what was sent, the history).
import { DEFAULT_SETTINGS } from '../src/api/types';
import type { SessionInfo, Settings } from '../src/api/types';
import type {
  EditAttrFlagResult,
  EditAttrInfoResult,
  EditAttrLockResult,
  EditAttrOwnerResult,
  EditAttrResult,
  EditCatalogResult,
  EditControlsResult,
  EditDetailsResult,
  EditExamineResult,
  EditLinesResult,
  EditNearbyResult,
  EditObjectResult,
  EditReplyResult,
  EditResolveResult,
  EditSearchResult,
  EditTestLockResult,
  EditResult,
} from '../src/api/types';
import { GAME_TYPES } from '../src/lib/modules';
import { MockGame } from './mock-game';

export class MockEngine {
  readonly sessions = new Map<string, { info: SessionInfo }>();
  /** what the terminal stand-in sent to the game */
  readonly sent: { session: string; text: string }[] = [];
  /** the command history of each session, as typed in the terminal stand-in */
  readonly typed = new Map<string, string[]>();
  private listeners = new Set<(info: SessionInfo) => void>();
  private counter = 0;
  settings: Settings = { ...DEFAULT_SETTINGS };

  constructor(opts: { scenario?: 'demo' | 'empty' } = {}) {
    if (opts.scenario === 'demo') {
      this.make('w-hogwarts', 'Hogwarts MUSH', 'mush.example.com', 4201, true);
      this.make('w-moon', 'Moon Base Alpha', 'moon.example.org', 6250, false);
    }
  }
  private make(worldId: string, name: string, host: string, port: number, tls: boolean): SessionInfo {
    const id = `s-${(++this.counter).toString(16).padStart(6, '0')}`;
    const info: SessionInfo = {
      id, name, host, port, tls, state: 'connected', startedAt: Date.now(), firstSeq: 0, lastSeq: 0, unread: 0,
      attached: 1, remoteEcho: false, via: 'direct', worldId, gameType: 'pennmush', gameFamily: 'mush',
    };
    this.sessions.set(id, { info });
    return info;
  }
  async connect(target: { worldId: string }): Promise<SessionInfo> {
    return this.make(target.worldId, 'Moon Base Alpha', 'moon.example.org', 6250, false);
  }
  onSession(f: (info: SessionInfo) => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
  async setGameType(id: string, t: string): Promise<void> {
    const sd = this.sessions.get(id);
    if (!sd) throw new Error(`no such session: ${id}`);
    const family = GAME_TYPES.find((g) => g.type === t)?.family;
    sd.info = { ...sd.info, gameType: t, gameFamily: family };
    for (const f of this.listeners) f(sd.info);
  }
  async saveSettings(s: Settings): Promise<void> {
    this.settings = s;
  }
  dispose(): void {
    this.listeners.clear();
  }

  // ---- in-game editor (docs/EDIT.md): a fake game with objects, permissions and failure modes
  /** The fake game behind the Edit* calls: tweak latency, rejections, objects and concurrent changes in tests/demos. */
  readonly game = new MockGame();
  private editGate<T extends EditResult>(sessionId: string, rest: Omit<T, keyof EditResult>): T | null {
    const sd = this.sessions.get(sessionId);
    if (!sd) return { ...rest, ok: false, code: 'no_session', error: 'engine: no such session' } as T;
    if (sd.info.state === 'ended')
      return { ...rest, ok: false, code: 'session_ended', error: 'engine: the session has ended' } as T;
    return null;
  }
  async editFetchObject(sessionId: string, dbref: string): Promise<EditObjectResult> {
    return (
      this.editGate<EditObjectResult>(sessionId, {
        dbref,
        name: '',
        type: '',
        owner: '',
        flags: '',
        location: '',
        attrs: [],
      }) ?? this.game.fetchObject(dbref)
    );
  }
  async editFetchAttr(sessionId: string, dbref: string, attr: string): Promise<EditAttrResult> {
    return (
      this.editGate<EditAttrResult>(sessionId, {
        dbref,
        name: attr,
        exists: false,
        value: '',
        editable: '',
      }) ?? this.game.fetchAttr(dbref, attr)
    );
  }
  async editSaveAttr(sessionId: string, dbref: string, attr: string, value: string): Promise<EditResult> {
    return this.editGate<EditResult>(sessionId, {}) ?? this.game.saveAttr(dbref, attr, value);
  }
  async editResolve(sessionId: string, target: string): Promise<EditResolveResult> {
    return this.editGate<EditResolveResult>(sessionId, { dbref: '', name: '' }) ?? this.game.resolve(target);
  }
  async editControls(sessionId: string, dbref: string): Promise<EditControlsResult> {
    return this.editGate<EditControlsResult>(sessionId, { controls: 'unknown' }) ?? this.game.controls(dbref);
  }
  async editAttrInfo(sessionId: string, dbref: string, attr: string): Promise<EditAttrInfoResult> {
    return (
      this.editGate<EditAttrInfoResult>(sessionId, {
        known: false,
        flags: '',
        flagNames: '',
        owner: '',
        writable: 'unknown',
      }) ?? this.game.attrInfo(dbref, attr)
    );
  }
  // ---- object details (docs/EDIT.md section 11)
  async editDetails(sessionId: string, dbref: string): Promise<EditDetailsResult> {
    return this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.details(dbref);
  }
  async editListFlags(sessionId: string): Promise<EditCatalogResult> {
    return this.editGate<EditCatalogResult>(sessionId, { known: false, items: [] }) ?? this.game.listFlags();
  }
  async editListPowers(sessionId: string): Promise<EditCatalogResult> {
    return this.editGate<EditCatalogResult>(sessionId, { known: false, items: [] }) ?? this.game.listPowers();
  }
  async editSetFlag(sessionId: string, dbref: string, flag: string, on: boolean): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.setFlag(dbref, flag, on)
    );
  }
  async editSetPower(
    sessionId: string,
    dbref: string,
    power: string,
    on: boolean,
  ): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ??
      this.game.setPower(dbref, power, on)
    );
  }
  async editSetAttrFlag(
    sessionId: string,
    dbref: string,
    attr: string,
    flag: string,
    on: boolean,
  ): Promise<EditAttrFlagResult> {
    return (
      this.editGate<EditAttrFlagResult>(sessionId, { reply: '', known: false, flags: '', flagNames: '' }) ??
      this.game.setAttrFlag(dbref, attr, flag, on)
    );
  }
  async editRename(sessionId: string, dbref: string, name: string): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.rename(dbref, name)
    );
  }
  async editChown(sessionId: string, dbref: string, owner: string): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.chown(dbref, owner)
    );
  }
  async editSetParent(sessionId: string, dbref: string, parent: string): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.setParent(dbref, parent)
    );
  }
  async editSetZone(sessionId: string, dbref: string, zone: string): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.setZone(dbref, zone)
    );
  }
  async editSetLock(
    sessionId: string,
    dbref: string,
    lockType: string,
    expr: string,
  ): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ??
      this.game.setLock(dbref, lockType, expr)
    );
  }
  async editSetHome(sessionId: string, dbref: string, room: string): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.setHome(dbref, room)
    );
  }
  async editSetDestination(sessionId: string, dbref: string, room: string): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ??
      this.game.setDestination(dbref, room)
    );
  }
  async editMove(sessionId: string, dbref: string, dest: string): Promise<EditDetailsResult> {
    return this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.move(dbref, dest);
  }
  async editSetLockFlag(
    sessionId: string,
    dbref: string,
    t: string,
    flag: string,
    on: boolean,
  ): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ??
      this.game.setLockFlag(dbref, t, flag, on)
    );
  }
  async editTestLock(
    sessionId: string,
    dbref: string,
    t: string,
    target: string,
  ): Promise<EditTestLockResult> {
    return (
      this.editGate<EditTestLockResult>(sessionId, { result: 'unknown', raw: '' }) ??
      this.game.testLock(dbref, t, target)
    );
  }
  async editSetAttrLock(
    sessionId: string,
    dbref: string,
    attr: string,
    on: boolean,
  ): Promise<EditAttrLockResult> {
    return (
      this.editGate<EditAttrLockResult>(sessionId, { locked: 'unknown', reply: '' }) ??
      this.game.setAttrLock(dbref, attr, on)
    );
  }
  async editAttrChown(
    sessionId: string,
    dbref: string,
    attr: string,
    player: string,
  ): Promise<EditAttrOwnerResult> {
    return (
      this.editGate<EditAttrOwnerResult>(sessionId, { owner: '', reply: '' }) ??
      this.game.attrChown(dbref, attr, player)
    );
  }
  async editRenameAttr(sessionId: string, dbref: string, from: string, to: string): Promise<EditReplyResult> {
    return this.editGate<EditReplyResult>(sessionId, { reply: '' }) ?? this.game.renameAttr(dbref, from, to);
  }
  async editDeleteAttr(sessionId: string, dbref: string, attr: string): Promise<EditReplyResult> {
    return this.editGate<EditReplyResult>(sessionId, { reply: '' }) ?? this.game.deleteAttr(dbref, attr);
  }
  async editSetWarnings(sessionId: string, dbref: string, list: string): Promise<EditDetailsResult> {
    return (
      this.editGate<EditDetailsResult>(sessionId, this.noDetails(dbref)) ?? this.game.setWarnings(dbref, list)
    );
  }
  async editWCheck(sessionId: string, dbref: string): Promise<EditLinesResult> {
    return this.editGate<EditLinesResult>(sessionId, { lines: [] }) ?? this.game.wcheck(dbref);
  }
  async editExamine(sessionId: string, dbref: string, mode: string): Promise<EditExamineResult> {
    return this.editGate<EditExamineResult>(sessionId, { lines: [] }) ?? this.game.examine(dbref, mode);
  }
  async editSearchRooms(sessionId: string, query: string): Promise<EditSearchResult> {
    return (
      this.editGate<EditSearchResult>(sessionId, { items: [], restricted: false, truncated: false }) ??
      this.game.searchRooms(query)
    );
  }
  async editNearby(sessionId: string, dbref: string): Promise<EditNearbyResult> {
    return (
      this.editGate<EditNearbyResult>(sessionId, {
        room: { dbref: '', name: '', type: '', owner: '' },
        desc: '',
        exits: [],
        contents: [],
      }) ?? this.game.nearby(dbref)
    );
  }
  private noDetails(dbref: string): Omit<EditDetailsResult, keyof EditResult> {
    return {
      reply: '',
      details: {
        dbref,
        name: '',
        type: '',
        owner: '',
        parent: '',
        zone: '',
        location: '',
        home: '',
        destination: '',
        pennies: null,
        created: '',
        modified: '',
        flags: [],
        flagLetters: '',
        powers: [],
        locks: [],
        contents: [],
        exits: [],
        attrCount: -1,
        names: {},
        warnings: '',
        parentChain: [],
        extra: {},
      },
    };
  }
}
