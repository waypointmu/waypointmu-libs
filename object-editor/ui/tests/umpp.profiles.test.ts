import { describe, expect, it } from 'vitest';
import {
  addProfile, defaultProfiles, deleteProfile, duplicateProfile, loadProfiles, newProfile, parseProfiles, redacted,
  saveProfiles, serializeProfiles, updateProfile,
} from '../src/lib/umpp/profiles';
import type { ProfileStore } from '../src/lib/umpp/profiles';

class MemStore implements ProfileStore {
  text: string | undefined;
  aside: string[] = [];
  constructor(t?: string) {
    this.text = t;
  }
  async load() {
    return this.text;
  }
  async save(t: string) {
    this.text = t;
  }
  async keepCorrupt(t: string) {
    this.aside.push(t);
  }
}

describe('profiles', () => {
  it('starts with a default profile when there is no file', () => {
    const r = parseProfiles(undefined);
    expect(r.data.profiles).toHaveLength(1);
    expect(r.data.profiles[0].mode).toBe('none');
    expect(r.corrupt).toBe(false);
  });

  it('round-trips through save and load', async () => {
    const store = new MemStore();
    let f = addProfile(defaultProfiles(), 'CobraMUSH Test');
    f = updateProfile(f, { ...f.profiles[1], mode: 'su', users: [{ name: 'Root', password: 'pw' }], defines: [{ name: 'INSTALL', value: '' }] });
    await saveProfiles(store, f);
    const back = await loadProfiles(store);
    expect(back.data).toEqual(f);
    expect(back.data.profiles[1].id).toBe('cobramush-test');
  });

  it('keeps an unreadable file aside and falls back to the defaults', async () => {
    const store = new MemStore('{ not json');
    const r = await loadProfiles(store);
    expect(r.corrupt).toBe(true);
    expect(r.keptCorrupt).toBe(true);
    expect(store.aside).toEqual(['{ not json']);
    expect(store.text).toBe('{ not json'); // never overwritten by loading
    expect(r.data.profiles).toHaveLength(1);
    expect(parseProfiles('42').corrupt).toBe(true);
  });

  it('repairs a damaged file instead of losing it', () => {
    const r = parseProfiles(
      JSON.stringify({
        version: 1,
        activeId: 'gone',
        profiles: [
          { id: 'a', name: 'A', mode: 'teleport', rateMs: -5, timeoutMs: 'x', users: [{ name: ' Root ', password: 'p' }, { password: 'no name' }, 3], errorPatterns: 'nope', defines: [{ name: 'X', value: 1 }, {}] },
          'junk',
          { id: 'a', name: 'Twin' },
        ],
      }),
    );
    expect(r.data.profiles.map((p) => p.id)).toEqual(['a', 'a-2']);
    expect(r.data.activeId).toBe('a');
    const a = r.data.profiles[0];
    expect(a.mode).toBe('none');
    expect(a.rateMs).toBe(0);
    expect(a.timeoutMs).toBe(10000);
    expect(a.users).toEqual([{ name: 'Root', password: 'p' }]);
    expect(a.defines).toEqual([{ name: 'X', value: '' }]);
    expect(a.errorPatterns.length).toBeGreaterThan(0);
    expect(r.issues.join('\n')).toMatch(/unknown mode/);
  });

  it('migrates version 0 (a bare list) and tells about a newer file', () => {
    const old = parseProfiles(JSON.stringify([{ id: 'x', name: 'X', mode: 'su' }]));
    expect(old.migrated).toBe(true);
    expect(old.data.profiles[0].mode).toBe('su');
    expect(old.data.version).toBe(3);
    const newer = parseProfiles(JSON.stringify({ version: 9, profiles: [{ id: 'y' }] }));
    expect(newer.issues.join()).toMatch(/newer version/);
    expect(newer.data.profiles[0].id).toBe('y');
  });

  it('duplicates, deletes (never the last) and picks a new active one', () => {
    let f = addProfile(defaultProfiles(), 'Two');
    f = duplicateProfile(f, 'two');
    expect(f.profiles.map((p) => p.id)).toEqual(['default', 'two', 'two-copy']);
    expect(f.activeId).toBe('two-copy');
    f = deleteProfile(f, 'two-copy');
    expect(f.activeId).toBe('default');
    f = deleteProfile(deleteProfile(f, 'two'), 'default');
    expect(f.profiles).toHaveLength(1);
  });

  it('a copy does not share its users with the original', () => {
    let f = defaultProfiles();
    f = updateProfile(f, { ...f.profiles[0], users: [{ name: 'A', password: 'x' }] });
    const d = duplicateProfile(f, 'default');
    d.profiles[1].users[0].name = 'changed';
    expect(d.profiles[0].users[0].name).toBe('A');
  });

  it('redacted copies carry no password, and serialising keeps them (they are the file)', () => {
    const f = updateProfile(defaultProfiles(), { ...newProfile('default', 'D'), users: [{ name: 'Root', password: 'secret' }, { name: 'Bob' }] });
    const r = JSON.stringify(redacted(f));
    expect(r).not.toContain('secret');
    expect(r).toContain('********');
    expect(serializeProfiles(f)).toContain('secret');
  });
});

describe('define values (version 3)', () => {
  it('migrates an older file: the new fields get defaults', () => {
    const l = parseProfiles(JSON.stringify({ version: 2, activeId: 'a', profiles: [{ id: 'a', name: 'A', defines: [{ name: 'X', value: '1' }] }] }));
    expect(l.migrated).toBe(true);
    expect(l.data.version).toBe(3);
    const p = l.data.profiles[0];
    expect(p.defineValues).toEqual({});
    expect(p.ignoredNames).toEqual([]);
    expect(p.definePatterns).toEqual(['^[A-Z][A-Z0-9_]{2,}$']);
    expect(p.defines).toEqual([{ name: 'X', value: '1' }]);
  });
  it('validates and round-trips values, names and patterns', () => {
    const raw = { version: 3, activeId: 'a', profiles: [{ id: 'a', defineValues: { GOOD_ONE: '#5\nx', 'bad name': 'z', NUM: 3 }, ignoredNames: ['A_B', 'no way', 'A_B'], defineNames: ['MINE'], definePatterns: ['_OBJ$', '('] }] };
    const l = parseProfiles(JSON.stringify(raw));
    const p = l.data.profiles[0];
    expect(p.defineValues).toEqual({ GOOD_ONE: '#5 x' });
    expect(p.ignoredNames).toEqual(['A_B']);
    expect(p.defineNames).toEqual(['MINE']);
    expect(p.definePatterns).toEqual(['_OBJ$']);
    expect(l.issues.join(' ')).toMatch(/not a macro name/);
    expect(l.issues.join(' ')).toMatch(/not a valid regular expression/);
    expect(parseProfiles(serializeProfiles(l.data)).data.profiles[0]).toEqual(p);
  });
});
