import { describe, expect, it } from 'vitest';
import { evalPerlExpr } from '../src/lib/umpp/expr';
import { parse } from '../src/lib/umpp/engine';
import { umppRanges } from '../src/lib/umpp/language';
import { markersFor } from '../src/lib/umpp/gutter';
import { lookup, parseWithFiles } from '../src/lib/umpp/resolve';

const v = (s: string) => evalPerlExpr(s).value;

describe('#if expressions (Perl eval subset)', () => {
  it('numbers, comparison, logic', () => {
    expect(v('1')).toBe(1);
    expect(v('1.4 < 1.39')).toBe('');
    expect(v('2*3 == 6')).toBe(1);
    expect(v('!(0) || 1')).toBe(1);
    expect(v('0 || "x"')).toBe('x');
    expect(v('"a" eq "a" && 5')).toBe(5);
    expect(v('7 % 3')).toBe(1);
    expect(v('-7 % 3')).toBe(2);
    expect(v('2 ** 3 ** 2')).toBe(512);
    expect(v('1 ? 2 : 3')).toBe(2);
    expect(v('0x10 + 1')).toBe(17);
  });
  it('errors give no value, like an eval that failed', () => {
    expect(evalPerlExpr('FOO == 1').error).toMatch(/Bareword "FOO"/);
    expect(evalPerlExpr('1 +').value).toBeUndefined();
    expect(evalPerlExpr('$x').value).toBeUndefined();
    expect(evalPerlExpr('').error).toBe('');
    expect(evalPerlExpr('1/0').error).toMatch(/division by zero/);
  });
  it('a failing #if warns and is false', () => {
    const r = parse('#if FOO == 1\nthink yes\n#else\nthink no\n#endif\n', { file: 'a' });
    expect(r.commands.map((c) => c.text)).toEqual(['think no']);
    expect(r.diagnostics.some((d) => d.severity === 'warning' && /Bareword/.test(d.message))).toBe(true);
  });
});

describe('syntax highlighting ranges', () => {
  const classes = (text: string, o = {}) => umppRanges(text, o).map((r) => [text.slice(r.from, r.to), r.className]);
  it('marks directives, defined macro names, includes, markers and comments', () => {
    const t = '#define GREET hello\n#include "a.inc"\n\\COBRALAUNCH_USER: Root\n@@ note\n# hash\n#12 dbref\nthink GREET [add(1,2)] %0';
    const c = classes(t, { macros: ['GREET'] });
    expect(c).toContainEqual(['#define', 'umpp-directive']);
    expect(c).toContainEqual(['GREET', 'umpp-macro-def']);
    expect(c).toContainEqual(['"a.inc"', 'umpp-include']);
    expect(c).toContainEqual(['\\COBRALAUNCH_USER: Root', 'umpp-user']);
    expect(c).toContainEqual(['@@ note', 'mc-comment']);
    expect(c).toContainEqual(['# hash', 'mc-comment']);
    expect(c.find(([s]) => s === '#12 dbref')).toBeUndefined(); // #12 is text, not a comment
    expect(c).toContainEqual(['GREET', 'umpp-macro']);
    // the mushcode in the line gets the editor's own tokens
    expect(c).toContainEqual(['add', 'mc-function']);
    expect(c).toContainEqual(['%0', 'mc-substitution']);
  });
  it('knows block comments across lines and brackets nesting classes', () => {
    const t = 'a /@@ one\ntwo @@/ b [x(y)]';
    const c = classes(t);
    expect(c).toContainEqual(['/@@ one', 'mc-comment']);
    expect(c).toContainEqual(['two @@/', 'mc-comment']);
    expect(c.some(([s, k]) => s === '[' && k === 'mc-bracket')).toBe(true);
  });
  it('strict mode: only column 0 is a directive', () => {
    expect(classes(' #define X 1', { strictAdam: true }).some(([, k]) => k === 'umpp-directive')).toBe(false);
    expect(classes('#define X 1', { strictAdam: true }).some(([, k]) => k === 'umpp-directive')).toBe(true);
  });
});

describe('gutter markers', () => {
  it('maps warnings and bracket errors back to the file lines, through includes', () => {
    const files = { 'inc.inc': 'think a\nthink [bad(\n' };
    const r = parse('think ok\n#warning heads up\n#include "inc.inc"\nthink (unbalanced\n', { file: 'base', readFile: (p) => files[p as 'inc.inc'] });
    const m = markersFor('base', r);
    expect(m.find((x) => x.message === 'heads up')).toMatchObject({ line: 2, severity: 'warning' });
    const inInclude = m.find((x) => x.where === 'inc.inc:2');
    expect(inInclude).toMatchObject({ line: 3 });
    expect(m.some((x) => x.line === 4 && !x.where)).toBe(true);
  });
});

describe('include resolution', () => {
  it('finds a file by path, else by its only name', () => {
    expect(lookup({ 'inc/one.inc': 'x' }, './inc/one.inc')).toBe('x');
    expect(lookup({ 'one.inc': 'x' }, 'dir/inc/one.inc')).toBe('x');
    expect(lookup({ 'a/one.inc': 'x', 'b/one.inc': 'y' }, 'one.inc')).toBeUndefined();
  });
  it('fetches what the parser could not read, in rounds', async () => {
    const host: Record<string, string> = { 'd/a.inc': '#include "b.inc"\nthink a', 'd/b.inc': 'think b' };
    const asked: string[] = [];
    const r = await parseWithFiles('#include "a.inc"\nthink top\n', { file: 'd/top.umpp' }, {}, async (p) => (asked.push(p), host[p]));
    expect(r.commands.map((c) => c.text)).toEqual(['think b', 'think a', 'think top']);
    expect(asked).toEqual(['d/a.inc', 'd/b.inc']);
  });
});
