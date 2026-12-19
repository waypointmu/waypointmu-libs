import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { parse } from '../src/lib/umpp/engine';
import { outputText, UPLOAD_TRAILER } from '../src/lib/umpp/types';
import type { Diagnostic, ParseOptions } from '../src/lib/umpp/types';

const DIR = 'tests/fixtures/umpp';
const rf = (p: string): string | undefined => {
  try {
    if (statSync(p).isDirectory()) return undefined;
    return readFileSync(p, 'latin1');
  } catch {
    return undefined;
  }
};
interface Case {
  name: string;
  label?: string;
  args: string[];
  opts: ParseOptions;
}
const cases = JSON.parse(readFileSync(`${DIR}/index.json`, 'latin1')) as Case[];

/** umpp.pl's own rendering of a diagnostic on stderr */
const perlLine = (d: Diagnostic): string => `${d.line > 0 && d.file ? `${d.file}:${d.line}` : 'umpp.pl'}: WARNING: ${d.message}`;
const run = (c: Case) => parse(readFileSync(`${DIR}/${c.name}`, 'latin1'), { file: `${DIR}/${c.name}`, readFile: rf, ...c.opts });
const full = (r: ReturnType<typeof parse>): string => outputText(r.commands) + (r.fatal ? '' : `${UPLOAD_TRAILER}\n`);

describe('umpp parser against the committed umpp.pl outputs', () => {
  for (const c of cases) {
    const label = c.label ?? c.name;
    it(`${label}: stdout is byte for byte umpp.pl's`, () => {
      expect(full(run(c))).toBe(readFileSync(`${DIR}/${label}.golden`, 'latin1'));
    });
    it(`${label}: warnings are umpp.pl's warnings`, () => {
      const want = readFileSync(`${DIR}/${label}.stderr`, 'latin1').split('\n').filter(Boolean);
      const got = run(c).diagnostics.filter((d) => d.severity === 'warning').map(perlLine);
      expect(got).toEqual(want);
    });
  }
});

describe('parse result', () => {
  it('maps every command back to its file and line, through includes', () => {
    const r = parse(readFileSync(`${DIR}/include.umpp`, 'latin1'), {
      file: `${DIR}/include.umpp`,
      readFile: rf,
      includePaths: [`${DIR}/inc`],
    });
    const byText = (t: string) => r.commands.find((x) => x.text.includes(t))!;
    expect(byText('think top').origin).toMatchObject({ line: 2, file: `${DIR}/include.umpp`, includedFrom: [] });
    const one = byText('in one:');
    expect(one.origin.file).toBe(`${DIR}/inc/one.inc`);
    expect(one.text).toContain('continued from one');
    // the continuation line belongs to the command it continues
    expect([one.origin.line, one.origin.endLine]).toEqual([1, 3]);
    expect(one.origin.includedFrom).toEqual([{ file: `${DIR}/include.umpp`, line: 3 }]);
    const two = byText('in two');
    expect(two.origin.includedFrom).toEqual([
      { file: `${DIR}/include.umpp`, line: 3 },
      { file: `${DIR}/inc/one.inc`, line: 4 },
    ]);
  });

  it('tags a multi-line command with all of its source lines', () => {
    const r = parse('think one\n  two\n  three\nthink next\n', { file: 'a' });
    expect(r.commands.map((c) => [c.text, c.origin.line, c.origin.endLine])).toEqual([
      ['think onetwothree', 1, 3],
      ['think next', 4, 4],
    ]);
  });

  it('reports the defines at the end and the argument lists', () => {
    const r = parse('#define A(x,y) x+y\n#define B 2\n', { file: 'a' });
    expect(r.defines.B).toBe('2');
    expect(r.defines.A).toBe('x+y');
    expect(r.macroArgs.A).toBe('x,y');
  });

  it('stops at #error like umpp.pl, keeping what came before', () => {
    const r = parse('think a\nthink b\n#error boom\nthink c\n', { file: 'a' });
    expect(r.fatal).toBe(true);
    expect(r.commands.map((c) => c.text)).toEqual(['think a']);
    expect(r.diagnostics.at(-1)).toMatchObject({ severity: 'error', fatal: true, message: 'boom', line: 3 });
  });

  it('does not hang on an unterminated /@@ comment (umpp.pl does)', () => {
    const r = parse('think a\nb /@@ never closed\nc\n', { file: 'a' });
    expect(r.fatal).toBe(true);
    expect(r.diagnostics.at(-1)!.message).toMatch(/unterminated/);
  });

  it('can append the closing command umpp.pl always prints', () => {
    const r = parse('think a\n', { file: 'a', trailer: true });
    expect(r.commands.at(-1)!.text).toBe(UPLOAD_TRAILER);
  });

  it('reads the clock for __DATE__ and friends from options', () => {
    const r = parse('think __DATE__ __ISO_DATE__ __TIME__\n', { file: 'a', now: new Date(2026, 11, 9, 8, 7, 6) });
    expect(r.commands[0].text).toBe('think Dec 09 2026 2026-12-09 08:07:06');
  });
});

// The real umpp.pl, when this machine has it and perl: the owner's own files, byte for byte.
const UMPP = process.env.UMPP_PL ?? `${homedir()}/mush/softcode/code/umpp.pl`;
const CORPUS = process.env.UMPP_CORPUS ?? `${homedir()}/mush/softcode/code`;
const haveReal = existsSync(UMPP) && spawnSync('perl', ['-e', '1'], { encoding: 'latin1' }).status === 0;

describe.skipIf(!haveReal)('umpp parser against the real umpp.pl on the owner files (optional)', () => {
  const files = ['combat.umpp', 'gmcp/gmcp.mush', 'npc/npc.mush', 'space/own.mush', 'space/gmcp-plus-consoles.mush']
    .map((f) => `${CORPUS}/${f}`)
    .filter(existsSync);
  for (const f of files) {
    it(`${f.slice(CORPUS.length + 1)} is identical`, () => {
      const p = spawnSync('perl', [UMPP, f], { encoding: 'latin1' });
      const r = parse(readFileSync(f, 'latin1'), { file: f, readFile: rf });
      expect(full(r)).toBe(p.stdout);
    });
  }
});
