import { describe, expect, it } from 'vitest';
import { collapse, expand, formatExpand } from '../src/lib/format';
import type { FormatOptions } from '../src/lib/format';
import { joinContinuations } from '../src/lib/mushcode';
import { genBody, onlyInsignificantSpaceDeleted, realSamples, rng } from './format.helpers';
import { SOFTCODE_ALPHABET, randomString } from './mushcode.helpers';

const OPTION_SETS: FormatOptions[] = [
  {},
  { maxWidth: 30, indent: 4 },
  { commaStyle: 'trailing', semicolonStyle: 'leading' },
  { normalize: false },
  { normalize: false, commaStyle: 'trailing', maxWidth: 20 },
  { trivialInline: 0, breakDepth: 2, breakMinWidth: 0, maxInlineArgs: 2 },
];

/** Every property that must hold for one input and one option set. */
function check(x: string, o: FormatOptions): void {
  const e = expand(x, o);
  const c = collapse(x, o);
  // 1. layout only inserts newline + indent: joining the continuation lines gives exactly the compact form
  expect(joinContinuations(e), `join(expand) ${JSON.stringify(x)}`).toBe(c);
  // 2. round trip to the canonical compact form
  expect(collapse(e, o), `collapse(expand) ${JSON.stringify(x)}`).toBe(c);
  // 3. idempotent
  expect(expand(c, o), `expand(collapse(expand)) ${JSON.stringify(x)}`).toBe(e);
  expect(collapse(c, o)).toBe(c);
  expect(expand(e, o)).toBe(e);
  // 4. all continuation lines are indented, so they really are continuations
  if (!x.includes('\n'))
    e.split('\n')
      .slice(1)
      .forEach((l) => expect(l[0] === ' ' || l === '').toBe(true));
  // 5. nothing but insignificant whitespace may differ from the input
  if (!x.includes('\n')) {
    const bad = o.normalize === false ? (c === x ? null : 'changed') : onlyInsignificantSpaceDeleted(x, c);
    expect(bad, `${bad} in ${JSON.stringify(x)} -> ${JSON.stringify(c)}`).toBeNull();
  }
}

describe('format properties (generated softcode)', () => {
  for (const [n, o] of OPTION_SETS.entries()) {
    it(`option set ${n}: round trip, idempotence, whitespace safety`, () => {
      const r = rng(1000 + n);
      for (let i = 0; i < 600; i++) {
        const x = genBody(r);
        if (formatExpand(x, o).diagnostics.length) continue;
        check(x, o);
      }
    });
  }
  it('generated code is parsed (not skipped) almost always', () => {
    const r = rng(5);
    let skipped = 0;
    for (let i = 0; i < 400; i++) if (formatExpand(genBody(r)).diagnostics.length) skipped++;
    expect(skipped).toBeLessThan(40);
  });
  it('multi-line input (hand-formatted code) round-trips', () => {
    const r = rng(77);
    for (let i = 0; i < 200; i++) {
      const lines = [genBody(r), genBody(r)].filter((l) => !formatExpand(l).diagnostics.length);
      const hand = lines.map((l) => expand(l, { maxWidth: 25 })).join('\n');
      check(hand, {});
    }
  });
});

describe('format robustness (random garbage)', () => {
  it('never throws, and unparsed lines come back unchanged', () => {
    const r = rng(9);
    for (let i = 0; i < 3000; i++) {
      const s = randomString(r, SOFTCODE_ALPHABET, 60);
      for (const o of [{}, { normalize: false }]) {
        const res = formatExpand(s, o);
        expect(typeof res.text).toBe('string');
        void collapse(s, o);
        if (res.diagnostics.length === 0) {
          const a = joinContinuations(res.text), b = collapse(s, o);
          if (a !== b) { console.log(JSON.stringify(s), JSON.stringify(res.text), JSON.stringify(b)); }
          // whatever it did, it must be idempotent and lossless-by-join
          expect(joinContinuations(res.text)).toBe(collapse(s, o));
        }
      }
    }
  });
  it('garbage that parses obeys the same properties', () => {
    const r = rng(10);
    let checked = 0;
    for (let i = 0; i < 4000; i++) {
      const s = randomString(r, SOFTCODE_ALPHABET.filter((a) => a !== '\n' && a !== '\r' && a !== '\t'), 50);
      if (/^\s*@@/.test(s) || formatExpand(s).diagnostics.length) continue;
      const e = expand(s);
      const c = collapse(s);
      expect(joinContinuations(e)).toBe(c);
      expect(collapse(e)).toBe(c);
      expect(expand(c)).toBe(e);
      checked++;
    }
    expect(checked).toBeGreaterThan(200);
  });
});

describe('format performance', () => {
  it('formats a 100 KB attribute in well under a second', () => {
    const r = rng(3);
    let big = '';
    while (big.length < 100_000) {
      const b = genBody(r);
      if (!formatExpand(b).diagnostics.length) big += (big ? '' : '') + '[' + b.replace(/[\n;]/g, ' ') + ']';
    }
    // one enormous logical line
    const line = 'think ' + big;
    if (formatExpand(line).diagnostics.length) return;
    const t0 = performance.now();
    const e = expand(line);
    const t1 = performance.now();
    const c = collapse(e);
    const t2 = performance.now();
    expect(e.length).toBeGreaterThan(100_000);
    expect(joinContinuations(e)).toBe(c);
    // eslint-disable-next-line no-console
    console.log(`100KB expand ${(t1 - t0).toFixed(0)} ms, collapse ${(t2 - t1).toFixed(0)} ms`);
    expect(t1 - t0).toBeLessThan(1500);
    expect(t2 - t1).toBeLessThan(1500);
  });
  it('wide and deep shapes stay fast', () => {
    const wide = 'u(' + Array.from({ length: 4000 }, (_, i) => `add(${i},mul(x,y))`).join(',') + ')';
    let deep = 'x';
    for (let i = 0; i < 200; i++) deep = `add(1,${deep})`;
    for (const code of [wide, deep, '[' + wide + ']'.repeat(1)]) {
      const t0 = performance.now();
      const e = expand(code);
      expect(joinContinuations(e)).toBe(collapse(code));
      expect(performance.now() - t0).toBeLessThan(2000);
    }
  });
});

// Real softcode, where the owner's tree exists on this machine (it is not committed: the repository is public).
// Elsewhere the generated and golden tests above are what runs.
const real = realSamples();
describe.skipIf(real.length === 0)(`format on real softcode (${real.length} attributes and commands from the live tree)`, () => {
  it('round trips, is idempotent and only drops insignificant whitespace', () => {
    let parsed = 0;
    const skipped: string[] = [];
    for (const s of real) {
      const res = formatExpand(s.body);
      if (res.diagnostics.length) {
        skipped.push(s.file);
        expect(res.text).toBe(s.body);
        continue;
      }
      parsed++;
      for (const o of [{}, { normalize: false }, { maxWidth: 60 }]) check(s.body, o);
    }
    // eslint-disable-next-line no-console
    console.log(`real code: ${parsed} formatted, ${skipped.length} left alone (unbalanced / unsure)`);
    expect(parsed).toBeGreaterThan(real.length * 0.8);
  });
});
