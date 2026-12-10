import { describe, expect, it } from 'vitest';
import { parse } from '../src/lib/umpp/engine';
import { outputText } from '../src/lib/umpp/types';
import { analyzeSymbols, describeDefines, exprNames } from '../src/lib/umpp/symbols';
import type { SymbolInput } from '../src/lib/umpp/symbols';
import type { ParseOptions } from '../src/lib/umpp/types';

const files = (m: Record<string, string>): ParseOptions['readFile'] => (p) => m[p];
const run = (text: string, opts: ParseOptions = {}, input: SymbolInput = {}) => {
  const r = parse(text, { trace: true, file: 'main.umpp', ...opts });
  return { r, rep: analyzeSymbols(r, input) };
};

// an invented placeholder script: ACME_OBJ is replaced by deploy tooling, nothing here defines it
const NPC = Array.from({ length: 6 }, (_, i) => `&CMD_THING_${i} ACME_OBJ=$+thing/${i}:@pemit %#=[u(ACME_OBJ/FN_SHOW,${i})]`).join('\n');

describe('trace', () => {
  it('does not change the output and is off by default', () => {
    const text = '#define X 1\n&A me=X\n';
    expect(outputText(parse(text, { trace: true }).commands)).toBe(outputText(parse(text).commands));
    expect(parse(text).trace).toBeUndefined();
  });
  it('records definitions with their include chain, uses and #undef', () => {
    const { r } = run('#include "inc.h"\n&A me=ONE\n#undef ONE\n&B me=ONE\n', { readFile: files({ 'inc.h': '\n#define ONE 1\n' }) });
    const d = r.trace!.defines.find((e) => e.name === 'ONE')!;
    expect(d).toMatchObject({ file: 'inc.h', line: 2, kind: 'source', value: '1' });
    expect(d.includedFrom).toEqual([{ file: 'main.umpp', line: 1 }]);
    expect(r.trace!.uses.filter((u) => u.name === 'ONE')).toHaveLength(1);
    expect(r.trace!.undefs[0]).toMatchObject({ name: 'ONE', file: 'main.umpp', line: 3 });
    expect(Object.keys(r.trace!.sources).sort()).toEqual(['inc.h', 'main.umpp']);
  });
});

describe('parser overrides', () => {
  it('replaces the body at the #define site, in the source and in an include', () => {
    const rf = files({ 'inc.h': '#define COLOR red\n' });
    const text = '#include "inc.h"\n#define SIZE 3\n&A me=COLOR SIZE\n';
    const base = outputText(parse(text, { file: 'main.umpp', readFile: rf }).commands);
    expect(base).toContain('&A me=red 3');
    const r = parse(text, { file: 'main.umpp', readFile: rf, overrides: { COLOR: 'blue', SIZE: '9' }, trace: true });
    expect(outputText(r.commands)).toContain('&A me=blue 9');
    expect(r.diagnostics).toEqual([]);
    const ev = r.trace!.defines.find((e) => e.name === 'COLOR' && e.kind === 'source')!;
    expect(ev).toMatchObject({ original: 'red', value: 'blue', overridden: true, file: 'inc.h', line: 1 });
  });
  it('defines a name nothing defines, like -D, so #ifdef sees it', () => {
    const r = parse('#ifdef DEBUG\n&A me=on\n#else\n&A me=off\n#endif\n&B ACME_OBJ=x\n', { overrides: { DEBUG: '1', ACME_OBJ: '#12' } });
    expect(outputText(r.commands)).toBe('&A me=on\n&B #12=x\n');
  });
  it('the override wins over a guarded define (as -D does) and over an option', () => {
    const r = parse('#ifndef LIM\n#define LIM 5\n#endif\n&A me=LIM\n', { overrides: { LIM: '7' } });
    expect(outputText(r.commands)).toBe('&A me=7\n');
    const r2 = parse('&A me=LIM\n', { defines: { LIM: '1' }, overrides: { LIM: '2' } });
    expect(outputText(r2.commands)).toBe('&A me=2\n');
  });
  it('keeps the parameters of a function-like macro and replaces only the body', () => {
    const r = parse('#define ADD(a,b) a+b\n&A me=ADD(1,2)\n', { overrides: { ADD: 'a*b' } });
    expect(outputText(r.commands)).toBe('&A me=1*2\n');
  });
  it('an empty value is a value', () => {
    expect(outputText(parse('#define Q x\n&A me=[Q]\n', { overrides: { Q: '' } }).commands)).toBe('&A me=[]\n');
  });
});

describe('defined symbols', () => {
  const inc = { 'inc.h': '#define NPC_HOME #77\n#define TWICE(x) x x\n' };
  it('where, include chain, uses, value', () => {
    const { rep } = run('#include "inc.h"\n&A me=NPC_HOME\n&B me=NPC_HOME\n&C me=TWICE(a)\n', { readFile: files(inc) });
    const h = rep.defined.find((d) => d.name === 'NPC_HOME')!;
    expect(h).toMatchObject({ value: '#77', whereKind: 'source', uses: 2, overridden: false, effective: '#77' });
    expect(h.at).toEqual({ file: 'inc.h', line: 1, includedFrom: [{ file: 'main.umpp', line: 1 }] });
    expect(h.useAt.map((u) => u.line)).toEqual([2, 3]);
    expect(rep.defined.find((d) => d.name === 'TWICE')).toMatchObject({ args: 'x', uses: 1 });
  });
  it('redefinition and #undef', () => {
    const { rep } = run('#define V 1\n&A me=V\n#define V 2\n&B me=V\n#undef V\n&C me=V\n');
    const v = rep.defined.find((d) => d.name === 'V')!;
    expect(v.redefinedAt).toHaveLength(1);
    expect(v.value).toBe('2');
    expect(v.undefAt).toHaveLength(1);
    expect(v.undefinedAtEnd).toBe(true);
    expect(v.uses).toBe(2);
  });
  it('-D options and profile values', () => {
    const { rep } = run('&A me=OPT\n', { defines: { OPT: '5' } }, { optionsFrom: 'profile' });
    expect(rep.defined[0]).toMatchObject({ name: 'OPT', whereKind: 'profile', value: '5', uses: 1 });
  });
  it('an override of a defined name', () => {
    const { rep } = run('#define SIZE 3\n&A me=SIZE\n', { overrides: { SIZE: '9' } }, { values: { SIZE: '9' } });
    expect(rep.defined[0]).toMatchObject({ name: 'SIZE', value: '3', overridden: true, effective: '9', uses: 1 });
    expect(rep.defined[0].at?.line).toBe(1);
    expect(rep.assigned).toEqual([]);
  });
  it('built-ins are not listed', () => {
    expect(run('&A me=__VERSION__\n').rep.defined).toEqual([]);
  });
});

describe('undefined candidates', () => {
  it('an object placeholder used only as an object is a high-confidence candidate with its use count', () => {
    const { rep } = run(NPC);
    const u = rep.undefinedSyms.find((x) => x.name === 'ACME_OBJ')!;
    expect(u.confidence).toBe('high');
    expect(u.uses).toBe(12);
    expect(u.useAt[0]).toMatchObject({ file: 'main.umpp', line: 1 });
    // attribute names are not candidates: they are listed as attributes
    expect(rep.undefinedSyms.map((x) => x.name)).toEqual(['ACME_OBJ']);
    expect(rep.attributes.map((x) => x.name)).toContain('CMD_THING_0');
    expect(rep.attributes.map((x) => x.name)).toContain('FN_SHOW');
  });
  it('detects the other object positions', () => {
    const t = ['@set OBJ_A/FLAG=1', '@trigger OBJ_B/GO', '@fo OBJ_C=say hi', '&X me=[get(OBJ_D/DATA)][xget(OBJ_E,DATA)][name(OBJ_F)]', '@dolist OBJ_G=say ##'].join('\n');
    const names = run(t).rep.undefinedSyms.map((x) => x.name).sort();
    expect(names).toEqual(['OBJ_A', 'OBJ_B', 'OBJ_C', 'OBJ_D', 'OBJ_E', 'OBJ_F']);
  });
  it('is medium when also used elsewhere or once; ranks by confidence then uses', () => {
    const { rep } = run('&A OBJ_ONE=x\n&A OBJ_TWO=x\n&B OBJ_TWO=y\n&C me=OBJ_TWO\n&A OBJ_HI=x\n&B OBJ_HI=x\n');
    expect(rep.undefinedSyms.map((x) => [x.name, x.confidence, x.uses])).toEqual([['OBJ_HI', 'high', 2], ['OBJ_TWO', 'medium', 3], ['OBJ_ONE', 'medium', 1]]);
  });
  it('false positives avoided: me/here, dbrefs, function names, flags, attribute after &', () => {
    const t = ['&DATA_ONE me=1', '@set ME/DATA_ONE=1', '@trigger HERE/GO', '&A #123=[u(#123/FN_ONE)][ADD(1,2)][UPCASE_X(a)]', '@set me=NO_COMMAND', '@set me=WIZARD', '@pemit %#=%q<MY_REG>'].join('\n');
    const rep = run(t).rep;
    expect(rep.undefinedSyms).toEqual([]);
    expect(rep.weak.map((w) => w.name)).not.toContain('NO_COMMAND');
    expect(rep.weak.map((w) => w.name)).not.toContain('MY_REG');
    expect(rep.weak.map((w) => w.name)).not.toContain('UPCASE_X');
  });
  it('a name that is defined is not a candidate; a macro that expanded leaves nothing behind', () => {
    const { rep } = run('#define ACME_OBJ #45\n&A ACME_OBJ=x\n');
    expect(rep.undefinedSyms).toEqual([]);
    expect(rep.defined[0].uses).toBe(1);
  });
  it('conditional flags: names tested by #ifdef/#ifndef/#if defined()/#elif', () => {
    const t = '#ifdef FEAT_A\n&A me=a\n#endif\n#ifndef FEAT_B\n&B me=b\n#endif\n#if defined(FEAT_C) && defined(FEAT_D)\n&C me=c\n#elif defined FEAT_E\n&E me=e\n#endif\n';
    const { rep } = run(t, { defines: { FEAT_D: '1' } });
    const c = rep.undefinedSyms.filter((x) => x.confidence === 'flag').map((x) => x.name).sort();
    expect(c).toEqual(['FEAT_A', 'FEAT_B', 'FEAT_C', 'FEAT_E']);
    expect(rep.flags.find((f) => f.name === 'FEAT_D')!.defined).toBe(true);
    const a = rep.flags.find((f) => f.name === 'FEAT_A')!;
    expect(a.effect).toMatch(/not defined: 0 block\(s\) on, 1 off.*#ifdef blocks are left out/);
    expect(rep.flags.find((f) => f.name === 'FEAT_B')!.effect).toMatch(/1 block\(s\) on/);
  });
  it('names in an #if expression count as flags too', () => {
    const { rep } = run('#if LEVEL > 2\n&A me=x\n#endif\n');
    expect(rep.flags.map((f) => f.name)).toContain('LEVEL');
    expect(exprNames('defined(A) && B >= 2 and $x')).toEqual(['A', 'B']);
  });
  it('a flag given a value is no longer undefined and turns its block on', () => {
    const { r, rep } = run('#ifdef FEAT_A\n&A me=a\n#endif\n', { overrides: { FEAT_A: '1' } }, { values: { FEAT_A: '1' } });
    expect(outputText(r.commands)).toBe('&A me=a\n');
    expect(rep.undefinedSyms).toEqual([]);
    expect(rep.flags[0].defined).toBe(true);
    expect(rep.assigned.map((a) => a.name)).toEqual(['FEAT_A']);
  });
  it('treat as a define / ignore / patterns', () => {
    const t = '&A me=[v(SOME_WORD)]\n&B me=SOME_WORD\n';
    expect(run(t).rep.undefinedSyms).toEqual([]);
    const marked = run(t, {}, { defineNames: ['SOME_WORD'] }).rep;
    expect(marked.undefinedSyms[0]).toMatchObject({ name: 'SOME_WORD', confidence: 'marked', uses: 2 });
    expect(run(t, {}, { defineNames: ['SOME_WORD'], ignoredNames: ['SOME_WORD'] }).rep.undefinedSyms).toEqual([]);
    const ig = run(NPC, {}, { ignoredNames: ['ACME_OBJ'] }).rep;
    expect(ig.undefinedSyms).toEqual([]);
    expect(ig.ignored).toEqual(['ACME_OBJ']);
    // a pattern of the profile: only names ending in _OBJ
    const p = run('&A XYZ_OBJ=1\n&A ABC_ROOM=1\n', {}, { definePatterns: ['_OBJ$'] }).rep;
    expect(p.undefinedSyms.map((x) => x.name)).toEqual(['XYZ_OBJ']);
    // an invalid pattern falls back to the default
    expect(run('&A XYZ_OBJ=1\n', {}, { definePatterns: ['('] }).rep.undefinedSyms).toHaveLength(1);
  });
  it('assigned values: listed with their use count once the name expands', () => {
    const { r, rep } = run(NPC, { overrides: { ACME_OBJ: '#99' } }, { values: { ACME_OBJ: '#99' } });
    expect(rep.undefinedSyms).toEqual([]);
    expect(rep.assigned[0]).toMatchObject({ name: 'ACME_OBJ', value: '#99', uses: 12 });
    expect(r.commands[0].text.startsWith('&CMD_THING_0 #99=')).toBe(true);
  });
  it('a stale value is kept and shown as unused', () => {
    const { rep } = run('&A me=1\n', { overrides: { OLD_ONE: 'x' } }, { values: { OLD_ONE: 'x' } });
    expect(rep.assigned[0]).toMatchObject({ name: 'OLD_ONE', uses: 0 });
  });
  it('locations point into included files', () => {
    const { rep } = run('#include "p.h"\n', { readFile: files({ 'p.h': '\n&A OBJ_X=1\n&B OBJ_X=2\n' }) });
    expect(rep.undefinedSyms[0].useAt.map((u) => [u.file, u.line])).toEqual([['p.h', 2], ['p.h', 3]]);
    expect(rep.undefinedSyms[0].useAt[0].includedFrom).toEqual([{ file: 'main.umpp', line: 1 }]);
  });
  it('describeDefines lists values and warnings', () => {
    const d = describeDefines(run(NPC).rep);
    expect(d.warnings[0]).toMatch(/^ACME_OBJ is not defined \(12 use/);
    const e = describeDefines(run(NPC, { overrides: { ACME_OBJ: '#9' } }, { values: { ACME_OBJ: '#9' } }).rep);
    expect(e.values[0]).toMatch(/^ACME_OBJ = #9/);
    expect(e.warnings).toEqual([]);
  });
});

describe('attribute names are not offered as defines', () => {
  const src = [
    '&CMD_NPC_LIST NPCSYS_OBJ=$+npc/list:@pemit %#=[default(%#/NPC_CONSENT,none)]',
    '&CMD_NPC_STOP NPCSYS_OBJ=$+npc/stop:&NPC_CONSENT %#=none;@set %#/NPC_CONSENT=no_command',
    '@set NPCSYS_OBJ/CREDITS=no_command',
    'think [xget(NPCSYS_OBJ,NPC_RATING)] [hasattr(NPCSYS_OBJ,NPC_MINOR)]',
  ].join('\n');
  it('names that only stand where an attribute goes are listed apart, not as defines', () => {
    const { rep } = run(src);
    const names = [...rep.undefinedSyms, ...rep.weak].map((x) => x.name);
    expect(names).toContain('NPCSYS_OBJ');
    for (const a of ['CMD_NPC_LIST', 'CMD_NPC_STOP', 'NPC_CONSENT', 'CREDITS', 'NPC_RATING', 'NPC_MINOR']) expect(names).not.toContain(a);
    expect(rep.attributes.map((x) => x.name)).toEqual(expect.arrayContaining(['CMD_NPC_LIST', 'NPC_CONSENT', 'NPC_RATING', 'NPC_MINOR']));
  });
  it('a name used both as an object and as an attribute stays a candidate, with the reason', () => {
    const { rep } = run('&X FOO_OBJ=1\n@set FOO_OBJ/FOO_OBJ=1\n@chown FOO_OBJ=me\n&FOO_OBJ me=2');
    const u = rep.undefinedSyms.find((x) => x.name === 'FOO_OBJ');
    expect(u).toBeTruthy();
  });
});

describe('user marker lines are not code', () => {
  const src = '\\COBRALAUNCH_USER: Root\n&A NPCSYS_OBJ=1\n\\COBRALAUNCH_USER: TANPCSystem\n&B NPCSYS_OBJ=2\n\\USERNAME: bob\n\\LOGIN_AS: carol\n';
  it('the account named by a marker line is not read for names (COBRALAUNCH_USER is not a define)', () => {
    const { rep } = run(src);
    const all = [...rep.undefinedSyms, ...rep.weak, ...rep.attributes].map((x) => x.name);
    for (const w of ['COBRALAUNCH_USER', 'USERNAME', 'LOGIN_AS']) expect(all).not.toContain(w);
    expect(all).toContain('NPCSYS_OBJ'); // the code after the markers still counts
  });
  it('a profile with its own marker pattern skips those lines too', () => {
    const { rep } = run('\\ACT_AS: Root\n&A NPCSYS_OBJ=1\n', {}, { markerPattern: String.raw`^\\ACT_AS:[ \t]*(\S+)[ \t]*$` });
    expect([...rep.undefinedSyms, ...rep.weak].map((x) => x.name)).not.toContain('ACT_AS');
  });
});
