import { describe, expect, it } from 'vitest';
import { parse } from '../src/lib/umpp/engine';
import { classifyLines, umppRegionRules } from '../src/lib/umpp/regionRules';
import { planRegion } from '../../../editor-common/ui/src/lib/region';
import type { RegionPlan } from '../../../editor-common/ui/src/lib/region';

const RULES = umppRegionRules({});
import { collapse } from '../../../editor-common/ui/src/lib/format';
import type { FormatOptions } from '../../../editor-common/ui/src/lib/format';
import { genBody, genCmdList, genCommand, rng } from '../../../editor-common/ui/tests/format.helpers';
import type { Rand } from '../../../editor-common/ui/tests/format.helpers';

const apply = (doc: string, p: RegionPlan | null): string => (p ? doc.slice(0, p.from) + p.after + doc.slice(p.to) : doc);
const all = (doc: string, mode: 'expand' | 'compact', o: FormatOptions = {}): string => apply(doc, planRegion(doc, 0, 0, 'all', mode, { rules: RULES, format: o }));
const cmdsOf = (src: string, o: FormatOptions): string[] => parse(src, { file: 'f.mush' }).commands.map((c) => collapse(c.text, o));

const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const int = (r: Rand, a: number, b: number): number => a + Math.floor(r() * (b - a + 1));

/** One synthetic UMPP file: commands (some already indented over several lines), macros, directives, comments, markers. */
function genFile(r: Rand): string {
  const out: string[] = ['#define GREET hello', '#define WRAP(a) strcat(a,x)', '#define BODY foo(1, 2) \\', '   bar(3)'];
  const n = int(r, 4, 14);
  for (let i = 0; i < n; i++) {
    const roll = r();
    if (roll < 0.5) {
      const head = pick(r, ['&attr obj=', '@set me=A:', 'think ', '@pemit %#=']);
      const body = pick(r, [genBody, (x: Rand) => genCmdList(x, 2), (x: Rand) => genCommand(x, 2)])(r);
      const text = head + body.replace(/\n/g, ' ');
      // a third of the commands come already expanded over several lines
      // (only when the planner accepts that command: refused ones stay as written, and are not part of the stability claim)
      const plan = planRegion(text + '\n', 0, 0, 'all', 'expand', { rules: RULES });
      const pre = plan && plan.diagnostics.length === 0 ? plan.after.split('\n') : [text];
      out.push(...(r() < 0.33 ? pre : [text]));
    } else if (roll < 0.58) out.push('think GREET WRAP(abc)');
    else if (roll < 0.64) out.push('# a comment', '@@ another');
    else if (roll < 0.7) out.push('/@@ block', 'think inside @@/');
    else if (roll < 0.76) out.push('');
    else if (roll < 0.82) out.push(`\\COBRALAUNCH_USER: ${pick(r, ['Root', 'Space'])}`);
    else if (roll < 0.88) out.push('#ifdef NOPE', 'think hidden', '#else', 'think shown(1,2)', '#endif');
    else if (roll < 0.92) out.push('#warning keep me');
    else if (roll < 0.96) out.push('#define SHORT(x,y) add(x,y)', 'think SHORT(1, 2)');
    else out.push('#123 is a number line', '-');
  }
  return out.join('\n') + '\n';
}

const OPTION_SETS: FormatOptions[] = [{}, { maxWidth: 30, indent: 4 }, { commaStyle: 'trailing', semicolonStyle: 'leading' }, { normalize: false }, { trivialInline: 0, breakDepth: 2, breakMinWidth: 0, maxInlineArgs: 2 }];

describe('line classification (what umpp.pl treats as a command)', () => {
  const k = (s: string) => classifyLines(s.split('\n'));
  it('never selects directives, comments, markers, blank lines, define bodies or lone dashes', () => {
    const src = ['#define X 1', '#include "a"', '#if 1', '# note', '@@ note', '/@@ a', 'b @@/', '', '\\COBRALAUNCH_USER: Root', '#define Y a \\', '  b \\', '  c', '-', 'think 1', '  more', '#endif'].join('\n');
    expect(k(src)).toEqual(['skip', 'skip', 'skip', 'skip', 'skip', 'skip', 'skip', 'skip', 'skip', 'skip', 'skip', 'skip', 'skip', 'head', 'cont', 'skip']);
  });
  it('#123 at the start is a command line, an indented orphan is not', () => {
    expect(k('#123 x\n  c\n\n  orphan')).toEqual(['head', 'cont', 'skip', 'skip']);
  });
  it('a command with a trailing backslash (and what it joins) is left alone', () => {
    expect(k('think a \\\n  b\nthink c')).toEqual(['skip', 'skip', 'head']);
  });
  it('strict mode: only column 0 starts a comment', () => {
    expect(classifyLines(['think a', '  # x'], { strictAdam: true })).toEqual(['head', 'cont']);
    expect(classifyLines(['think a', '  # x'])).toEqual(['head', 'skip']);
  });
});

describe('planRegion', () => {
  it('extends a selection to whole lines and whole commands', () => {
    const doc = 'think a\n@pemit me=[add(1,2)];think b\n  ,more\nthink c\n';
    const p = planRegion(doc, 12, 14, 'selection', 'compact', { rules: RULES })!;
    expect(p.before).toBe('@pemit me=[add(1,2)];think b\n  ,more');
    expect(p.from).toBe(8);
  });
  it('a selection ending at the start of a line does not take that line', () => {
    const doc = 'think a\nthink b\n';
    const p = planRegion(doc, 0, 8, 'selection', 'compact', { rules: RULES })!;
    expect(p.before).toBe('think a');
  });
  it('no cursor selection: the command under the cursor; none on a comment', () => {
    const doc = '# note\nthink a\n';
    expect(planRegion(doc, 2, 2, 'selection', 'expand', { rules: RULES })).toBeNull();
    expect(planRegion(doc, 10, 10, 'selection', 'expand', { rules: RULES })!.before).toBe('think a');
  });
  it('leaves directives and comments byte for byte', () => {
    const doc = '#define A foo( 1 ,2 )\n# c ( 1 , 2 )\n@@ x ( 1 , 2 )\nthink add( 1 , 2 )\n';
    expect(all(doc, 'compact')).toBe('#define A foo( 1 ,2 )\n# c ( 1 , 2 )\n@@ x ( 1 , 2 )\nthink add(1,2)\n');
  });
  it('does not put a # at the start of a continuation line (umpp.pl would take it for a comment)', () => {
    const doc = '@pemit me=if(%0,#-1,ok)\n';
    const r = planRegion(doc, 0, 0, 'all', 'expand', { rules: RULES, format: { maxWidth: 10, trivialInline: 0, breakDepth: 0, breakMinWidth: 0, commaStyle: 'trailing' } })!;
    for (const l of r.after.split('\n').slice(1)) expect(/^[ \t]*#(?![0-9])/.test(l)).toBe(false);
  });
  it('plain (non-UMPP) text: comments and blank lines are the formatter\'s own business', () => {
    const doc = '@@ x\n\nthink add( 1 )\n';
    expect(apply(doc, planRegion(doc, 0, 0, 'all', 'compact', {}))).toBe('@@ x\n\nthink add(1)\n');
  });
});

describe('generated UMPP files: the menu actions keep the preprocessor output', () => {
  OPTION_SETS.forEach((o, oi) => {
    it(`option set ${oi}: commands, stability, untouched lines`, () => {
      let strict = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const r = rng(seed * 7919 + oi);
        const src = genFile(r);
        const ex = all(src, 'expand', o);
        const co = all(src, 'compact', o);
        const base = cmdsOf(src, o);
        const ctx = `seed ${seed}\n${src}\n--- expanded\n${ex}`;
        expect(cmdsOf(ex, o), ctx).toEqual(base);
        expect(cmdsOf(co, o), `collapsed ${ctx}`).toEqual(base);
        // expand -> collapse -> expand is stable. A command the expansion had to refuse (it would
        // put a # or a blank line inside) stays as written, so only after one more cycle is it a fixed point.
        const refused = (planRegion(src, 0, 0, 'all', 'expand', { rules: RULES, format: o })?.diagnostics.length ?? 0) > 0;
        const rt = all(all(ex, 'compact', o), 'expand', o);
        if (!refused) strict++;
        if (!refused) expect(rt, `round trip ${ctx}`).toBe(ex);
        else {
          expect(cmdsOf(rt, o), `round trip commands ${ctx}`).toEqual(base);
          expect(all(all(rt, 'compact', o), 'expand', o), `fixed point ${ctx}`).toBe(rt);
        }
        expect(all(ex, 'expand', o), `idempotent ${ctx}`).toBe(ex);
        expect(all(co, 'compact', o), `idempotent collapse ${ctx}`).toBe(co);
        // lines that are not commands are untouched and in the same order
        const rest = (s: string): string[] => {
          const ls = s.split('\n');
          const k = classifyLines(ls);
          return ls.filter((_, i) => k[i] === 'skip');
        };
        expect(rest(ex), ctx).toEqual(rest(src));
        // first lines of commands stay at column 0, continuations are indented
        const lk = classifyLines(ex.split('\n'));
        ex.split('\n').forEach((l, i) => {
          if (lk[i] === 'head') expect(/^\S/.test(l)).toBe(true);
          if (lk[i] === 'cont') expect(/^[ \t]/.test(l)).toBe(true);
        });
      }
      expect(strict).toBeGreaterThan(15);
    });
  });
});
