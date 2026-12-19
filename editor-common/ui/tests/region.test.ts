import { describe, expect, it } from 'vitest';
import { planRegion } from '../src/lib/region';
import type { RegionRules } from '../src/lib/region';

const apply = (doc: string, p: ReturnType<typeof planRegion>): string => (p ? doc.slice(0, p.from) + p.after + doc.slice(p.to) : doc);

describe('planRegion without line rules (every non-blank line is a command line)', () => {
  it('expands the command under the cursor and leaves the rest of the document alone', () => {
    const doc = 'think a\n&A me=if(1,x,y)\nthink b';
    const p = planRegion(doc, 12, 12, 'selection', 'expand')!;
    expect(p.before).toBe('&A me=if(1,x,y)');
    expect(p.commands).toBe(1);
    expect(apply(doc, p).startsWith('think a\n')).toBe(true);
    expect(apply(doc, p).endsWith('\nthink b')).toBe(true);
  });
  it('has no command in a blank part', () => {
    expect(planRegion('\n\n', 0, 0, 'all', 'expand')).toBeNull();
  });
});

describe('planRegion with the source\'s own line rules', () => {
  const rules: RegionRules = {
    classify: (lines) => lines.map((l) => (l.startsWith('#') ? 'skip' : /^\s/.test(l) ? 'cont' : 'head')),
    unsafe: () => null,
  };
  it('touches only the lines the rules call commands', () => {
    const doc = '#include "x"\nthink a\n# note';
    const p = planRegion(doc, 0, 0, 'all', 'expand', { rules })!;
    expect(p.commands).toBe(1);
    expect(apply(doc, p).split('\n')[0]).toBe('#include "x"');
    expect(apply(doc, p).endsWith('# note')).toBe(true);
  });
  it('leaves a command as it is when the rules say it cannot stay valid', () => {
    const doc = '&A me=if(1,x,y)';
    const p = planRegion(doc, 0, 0, 'all', 'expand', { rules: { ...rules, unsafe: () => 'a blank line would end the command' } })!;
    expect(p.after).toBe(doc);
    expect(p.diagnostics[0].message).toMatch(/left as is: a blank line/);
  });
});
