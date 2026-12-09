// SPDX-License-Identifier: GPL-3.0-or-later
// Upload profiles: how to preprocess a file and how to get it into one game. A profile is plain
// data (JSON); this module validates, migrates and serialises it. Where it is kept is a ProfileStore.
import { DEFAULT_MARKER_PATTERN } from './markers.ts';
import { DEFAULT_DEFINE_PATTERNS, isDefineName } from './symbols.ts';

/** 1: users without a game name; 2: the user table; 3: values for defines, ignored names, define patterns. */
export const PROFILES_VERSION = 3;

export type SwitchMode = 'none' | 'su' | 'reconnect' | 'launcher';
export const SWITCH_MODES: SwitchMode[] = ['none', 'su', 'reconnect', 'launcher'];

export interface UserEntry {
  /** the name the script uses (what the marker line says) */
  name: string;
  /** the account in this game; absent: the same as `name`. Version 1 files have none. */
  gameName?: string;
  /** Only the reconnect mode uses it (it belongs to the game account). Never logged, never in a dry run, masked in the UI. */
  password?: string;
}

export interface Profile {
  id: string;
  name: string;
  mode: SwitchMode;
  /** least time between two commands sent to the game */
  rateMs: number;
  /** how long to wait for the game to answer one command */
  timeoutMs: number;
  stopOnError: boolean;
  /** regular expressions (case-insensitive) a reply line must not match */
  errorPatterns: string[];
  /** -Dmacro=defn */
  defines: { name: string; value: string }[];
  /**
   * Values for names, kept with the profile: for a name nothing defines the value it gets (like -D);
   * for a defined one a value that replaces its #define in every upload ("overridden").
   */
  defineValues: Record<string, string>;
  /** names the Defines tab does not warn about */
  ignoredNames: string[];
  /** names the user says are defines, whatever they look like */
  defineNames: string[];
  /** regular expressions a word must match to be offered as an undefined define */
  definePatterns: string[];
  /** -Idir */
  includePaths: string[];
  /** -uf / -w / -b */
  strictAdam: boolean;
  wordBoundaries: boolean;
  blankSuppress: boolean;
  /** which lines name the account to upload as */
  markerPattern: string;
  /** who owns code before the first marker (empty: whoever is logged in; the launcher mode refuses) */
  defaultUser: string;
  users: UserEntry[];
  su: {
    /** {user} stands for the account */
    command: string;
    /** back to the previous account (CobraMUSH: LOGOUT leaves an @su session) */
    logout: string;
    /** after switching, ask the game who we are and stop when it is not the account */
    verify: boolean;
    whoami: string;
  };
  reconnect: {
    /** {user} and {password}; sent at the login screen */
    login: string;
    /** go back to this account at the end ('' = stay as the last one) */
    restoreUser: string;
  };
  launcher: {
    /** absolute path of this game's cobralaunch; the host allows exactly this path */
    path: string;
    /** the game directory (cobraipc.sock lives in it) */
    gameDir: string;
    /** cobralaunch console --timeout */
    timeoutS: number;
  };
}

export interface ProfilesFile {
  version: number;
  activeId: string;
  profiles: Profile[];
}

export const DEFAULT_ERROR_PATTERNS = [
  'Permission denied',
  "I can't see that here",
  "I don't see that here",
  'No such object',
  'cannot be changed by you',
  '^Huh\\?',
];

export function newProfile(id: string, name: string, over: Partial<Profile> = {}): Profile {
  return {
    id,
    name,
    mode: 'none',
    rateMs: 150,
    timeoutMs: 10000,
    stopOnError: true,
    errorPatterns: [...DEFAULT_ERROR_PATTERNS],
    defines: [],
    defineValues: {},
    ignoredNames: [],
    defineNames: [],
    definePatterns: [...DEFAULT_DEFINE_PATTERNS],
    includePaths: [],
    strictAdam: false,
    wordBoundaries: false,
    blankSuppress: false,
    markerPattern: DEFAULT_MARKER_PATTERN,
    defaultUser: '',
    users: [],
    su: { command: '@su {user}', logout: 'LOGOUT', verify: true, whoami: 'think [name(%#)]' },
    reconnect: { login: 'connect {user} {password}', restoreUser: '' },
    launcher: { path: '', gameDir: '', timeoutS: 30 },
    ...over,
  };
}

export const defaultProfiles = (): ProfilesFile => ({
  version: PROFILES_VERSION,
  activeId: 'default',
  profiles: [newProfile('default', 'Upload as the logged-in user')],
});

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, d: string): string => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const strs = (v: unknown, d: string[]): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : d);

/** One profile from untrusted JSON: every field validated, unknown ones dropped, missing ones defaulted. */
export function sanitizeProfile(raw: unknown, fallbackId: string, issues: string[]): Profile | null {
  if (!isObj(raw)) {
    issues.push('a profile that is not an object was dropped');
    return null;
  }
  const id = str(raw.id, '') || fallbackId;
  const d = newProfile(id, str(raw.name, '') || id);
  const mode = SWITCH_MODES.includes(raw.mode as SwitchMode) ? (raw.mode as SwitchMode) : d.mode;
  if (raw.mode !== undefined && mode !== raw.mode) issues.push(`profile ${id}: unknown mode ${JSON.stringify(raw.mode)}, using none`);
  const su = isObj(raw.su) ? raw.su : {};
  const rc = isObj(raw.reconnect) ? raw.reconnect : {};
  const la = isObj(raw.launcher) ? raw.launcher : {};
  const users: UserEntry[] = [];
  if (Array.isArray(raw.users)) {
    for (const u of raw.users) {
      if (!isObj(u) || typeof u.name !== 'string' || u.name.trim() === '') continue;
      const e: UserEntry = { name: u.name.trim() };
      if (typeof u.gameName === 'string') e.gameName = u.gameName.trim();
      if (typeof u.password === 'string' && u.password !== '') e.password = u.password;
      users.push(e);
    }
  }
  const defines = Array.isArray(raw.defines)
    ? raw.defines
        .filter((x): x is Record<string, unknown> => isObj(x) && typeof x.name === 'string' && x.name.trim() !== '')
        .map((x) => ({ name: (x.name as string).trim(), value: str(x.value, '') }))
    : [];
  const defineValues: Record<string, string> = {};
  if (isObj(raw.defineValues)) {
    for (const [k, v] of Object.entries(raw.defineValues)) {
      if (typeof v !== 'string') continue;
      if (!isDefineName(k)) issues.push(`profile ${id}: ${JSON.stringify(k)} is not a macro name; its value was dropped`);
      else defineValues[k] = v.replace(/[\r\n]+/g, ' ');
    }
  }
  const names = (v: unknown): string[] => [...new Set(strs(v, []).filter(isDefineName))];
  const patterns = strs(raw.definePatterns, d.definePatterns).filter((x) => {
    try {
      new RegExp(x);
      return x !== '';
    } catch {
      issues.push(`profile ${id}: the pattern ${JSON.stringify(x)} is not a valid regular expression and was dropped`);
      return false;
    }
  });
  return {
    id,
    name: str(raw.name, '') || id,
    mode,
    rateMs: num(raw.rateMs, d.rateMs, 0, 60000),
    timeoutMs: num(raw.timeoutMs, d.timeoutMs, 500, 300000),
    stopOnError: bool(raw.stopOnError, d.stopOnError),
    errorPatterns: strs(raw.errorPatterns, d.errorPatterns),
    defines,
    defineValues,
    ignoredNames: names(raw.ignoredNames),
    defineNames: names(raw.defineNames),
    definePatterns: patterns.length ? patterns : d.definePatterns,
    includePaths: strs(raw.includePaths, d.includePaths),
    strictAdam: bool(raw.strictAdam, false),
    wordBoundaries: bool(raw.wordBoundaries, false),
    blankSuppress: bool(raw.blankSuppress, false),
    markerPattern: str(raw.markerPattern, d.markerPattern) || d.markerPattern,
    defaultUser: str(raw.defaultUser, ''),
    users,
    su: {
      command: str(su.command, d.su.command) || d.su.command,
      logout: str(su.logout, d.su.logout),
      verify: bool(su.verify, d.su.verify),
      whoami: str(su.whoami, d.su.whoami) || d.su.whoami,
    },
    reconnect: { login: str(rc.login, d.reconnect.login) || d.reconnect.login, restoreUser: str(rc.restoreUser, '') },
    launcher: {
      path: str(la.path, ''),
      gameDir: str(la.gameDir, ''),
      timeoutS: num(la.timeoutS, d.launcher.timeoutS, 1, 3600),
    },
  };
}

export interface LoadedProfiles {
  data: ProfilesFile;
  /** what was repaired or dropped, for the screen to say */
  issues: string[];
  /** the text was not usable at all: the defaults are in use and the old text should be kept aside */
  corrupt: boolean;
  /** the text came from an older version of the format */
  migrated: boolean;
}

/** Parse the text of a profiles file. Never throws. */
export function parseProfiles(text: string | undefined | null): LoadedProfiles {
  const issues: string[] = [];
  if (text === undefined || text === null || text.trim() === '') return { data: defaultProfiles(), issues, corrupt: false, migrated: false };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { data: defaultProfiles(), issues: ['the profiles file is not valid JSON; the defaults are in use'], corrupt: true, migrated: false };
  }
  let list: unknown;
  let activeId = '';
  let migrated = false;
  if (Array.isArray(raw)) {
    // version 0: a bare list of profiles
    list = raw;
    migrated = true;
  } else if (isObj(raw)) {
    const v = typeof raw.version === 'number' ? raw.version : 0;
    if (v > PROFILES_VERSION) issues.push(`the profiles file is from a newer version (${v}); unknown settings are dropped on the next save`);
    if (v < PROFILES_VERSION) migrated = true;
    list = raw.profiles;
    activeId = str(raw.activeId, '');
  } else {
    return { data: defaultProfiles(), issues: ['the profiles file has an unexpected shape; the defaults are in use'], corrupt: true, migrated: false };
  }
  const profiles: Profile[] = [];
  const seen = new Set<string>();
  (Array.isArray(list) ? list : []).forEach((r, i) => {
    const p = sanitizeProfile(r, `profile-${i + 1}`, issues);
    if (!p) return;
    let id = p.id;
    for (let n = 2; seen.has(id); n++) id = `${p.id}-${n}`;
    if (id !== p.id) issues.push(`two profiles had the id ${p.id}; one was renamed ${id}`);
    seen.add(id);
    profiles.push({ ...p, id });
  });
  if (profiles.length === 0) {
    const d = defaultProfiles();
    return { data: d, issues: [...issues, 'no usable profile; a default one was added'], corrupt: false, migrated };
  }
  if (!profiles.some((p) => p.id === activeId)) activeId = profiles[0].id;
  return { data: { version: PROFILES_VERSION, activeId, profiles }, issues, corrupt: false, migrated };
}

export const serializeProfiles = (f: ProfilesFile): string => `${JSON.stringify({ ...f, version: PROFILES_VERSION }, null, 2)}\n`;

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The saved row for a name the script uses. */
export const userEntry = (p: Profile, scriptName: string): UserEntry | undefined => p.users.find((u) => sameName(u.name, scriptName));

/** The game account for a name the script uses: the mapped name, else the same name. '' when the row was blanked. */
export const gameNameFor = (p: Profile, scriptName: string): string => {
  const e = userEntry(p, scriptName);
  return e && e.gameName !== undefined ? e.gameName : scriptName;
};

/** The saved row whose game account is this name (a mapped account or an unmapped one). */
export const entryForGame = (p: Profile, gameName: string): UserEntry | undefined =>
  p.users.find((u) => sameName(u.gameName !== undefined ? u.gameName : u.name, gameName));

/** A copy that is safe to show, log or export: passwords replaced. */
export function redacted(f: ProfilesFile): ProfilesFile {
  return {
    ...f,
    profiles: f.profiles.map((p) => ({ ...p, users: p.users.map((u) => ({ ...u, ...(u.password ? { password: '********' } : {}) })) })),
  };
}

export function duplicateProfile(f: ProfilesFile, id: string): ProfilesFile {
  const src = f.profiles.find((p) => p.id === id);
  if (!src) return f;
  let n = 2;
  while (f.profiles.some((p) => p.id === `${src.id}-copy${n === 2 ? '' : n}`)) n++;
  const nid = `${src.id}-copy${n === 2 ? '' : n}`;
  const copy: Profile = JSON.parse(JSON.stringify(src));
  copy.id = nid;
  copy.name = `${src.name} (copy)`;
  return { ...f, activeId: nid, profiles: [...f.profiles, copy] };
}

export function deleteProfile(f: ProfilesFile, id: string): ProfilesFile {
  const profiles = f.profiles.filter((p) => p.id !== id);
  if (profiles.length === 0) return defaultProfiles();
  return { ...f, profiles, activeId: f.activeId === id ? profiles[0].id : f.activeId };
}

export function addProfile(f: ProfilesFile, name: string): ProfilesFile {
  const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile';
  let id = base;
  for (let n = 2; f.profiles.some((p) => p.id === id); n++) id = `${base}-${n}`;
  return { ...f, activeId: id, profiles: [...f.profiles, newProfile(id, name.trim() || id)] };
}

export function updateProfile(f: ProfilesFile, p: Profile): ProfilesFile {
  return { ...f, profiles: f.profiles.map((x) => (x.id === p.id ? p : x)) };
}

/** Where the text lives (the extension's private file, a test's memory ...). */
export interface ProfileStore {
  load(): Promise<string | undefined>;
  save(text: string): Promise<void>;
  /** keep unusable text aside instead of overwriting it */
  keepCorrupt?(text: string): Promise<void>;
}

export interface LoadResult extends LoadedProfiles {
  /** the unusable text that was kept aside, if any */
  keptCorrupt: boolean;
}

export async function loadProfiles(store: ProfileStore): Promise<LoadResult> {
  let text: string | undefined;
  try {
    text = await store.load();
  } catch (e) {
    return { data: defaultProfiles(), issues: [`could not read the profiles: ${e instanceof Error ? e.message : String(e)}`], corrupt: false, migrated: false, keptCorrupt: false };
  }
  const r = parseProfiles(text);
  let kept = false;
  if (r.corrupt && text !== undefined && store.keepCorrupt) {
    try {
      await store.keepCorrupt(text);
      kept = true;
    } catch {
      /* the issue below says what happened */
    }
  }
  return { ...r, keptCorrupt: kept };
}

export const saveProfiles = (store: ProfileStore, f: ProfilesFile): Promise<void> => store.save(serializeProfiles(f));
