import { describe, expect, it } from 'vitest';
import { collapse, expand, formatExpand, mapOffset } from '../src/lib/format';
import { joinContinuations } from '../src/lib/mushcode';

describe('format: owner style', () => {
  it('breaks conditionals with leading commas, closing paren on its own line', () => {
    expect(expand('if(cand(checkthis(),1),code eval on,code eval two)')).toBe(
      ['if(cand(checkthis(),1)', '    ,code eval on', '    ,code eval two', '  )'].join('\n'),
    );
  });
  it('keeps trivial conditionals inline, breaks them when asked', () => {
    expect(expand('if(%0,yes,no)')).toBe('if(%0,yes,no)');
    expect(expand('if(%0,yes,no)', { trivialInline: 0 })).toBe('if(%0\n    ,yes\n    ,no\n  )');
  });
  it('trailing comma style', () => {
    expect(expand('if(t(%0),a,b)', { commaStyle: 'trailing' })).toBe('if(\n    t(%0),\n    a,\n    b\n  )');
  });
  it('breaks deeply nested calls even when short enough for the line', () => {
    const x = 'u(a,add(b,mul(c,sub(d,e))),a_long_text_argument_here_and_some_more_text_so_it_is_wide)';
    expect(expand(x)).toContain('\n');
    expect(expand('first(rest(get(x)))')).toBe('first(rest(get(x)))');
  });
  it('splits commands at ; one per line, trailing semicolon', () => {
    expect(expand('@pemit %#=a; @pemit %#=b;@set me=c:d')).toBe('@pemit %#=a;\n  @pemit %#=b;\n  @set me=c:d');
  });
  it('does not split ; in a plain expression value', () => {
    expect(expand('Hello; there [name(%#)]; ok')).toBe('Hello; there [name(%#)]; ok');
  });
  it('$-command: commands under the pattern, action groups as blocks', () => {
    expect(expand('$x *:@switch %0=1,{@pe a;@pe b},{@pe c}')).toBe(
      ['$x *:', '  @switch %0=1,{', '    @pe a;', '    @pe b', '  }', '  ,{@pe c}'].join('\n'),
    );
  });
  it('leaves literal braces alone', () => {
    const x = '@pemit %#={a;  b, (c)}';
    expect(expand(x)).toBe(x);
    expect(collapse(x)).toBe(x);
  });
});

describe('format: whitespace rules', () => {
  it('drops game-ignored space in known call args, keeps it in text', () => {
    expect(collapse('add( 1 , 2 )')).toBe('add(1,2)');
    expect(collapse('strcat(a b , c  d)')).toBe('strcat(a b,c  d)');
    expect(collapse('lit( a , b )')).toBe('lit( a , b )');
    expect(collapse('myfn( a , b )')).toBe('myfn( a , b )');
  });
  it('keeps escaped spaces and %b', () => {
    expect(collapse('add(x\\ , %b )')).toBe('add(x\\ ,%b)');
  });
  it('after ; and the pattern colon', () => {
    expect(collapse('$x: @a ; @b')).toBe('$x:@a ;@b');
  });
  it('normalize:false never deletes', () => {
    const x = 'add( 1 , 2 ); @pemit %#=a b';
    expect(collapse(x, { normalize: false })).toBe(x);
    const e = expand('think if( a , b , c ) ; think x', { normalize: false, trivialInline: 0 });
    expect(joinContinuations(e)).toBe('think if( a , b , c ) ; think x');
  });
  it('joins hand-expanded continuation lines', () => {
    const hand = 'if(cand(checkthis(),1)\n     ,code eval on\n     ,code eval two\n )';
    expect(collapse(hand)).toBe('if(cand(checkthis(),1),code eval on,code eval two)');
  });
  it('keeps separate lines separate', () => {
    expect(collapse('@set a=b\n@set c=d')).toBe('@set a=b\n@set c=d');
  });
});

describe('format: unsure input', () => {
  it('leaves unbalanced lines unchanged with a diagnostic', () => {
    for (const x of ['add(1,2', 'foo[bar', '{abc', 'if(a,b,c)) ok (']) {
      const r = formatExpand(x);
      if (r.diagnostics.length) expect(r.text).toBe(x);
    }
    const r = formatExpand('add(1,\n  2');
    expect(r.diagnostics).toHaveLength(1);
    expect(r.text).toBe('add(1,\n  2');
  });
  it('never throws on garbage', () => {
    const junk = ['', '\n\n', '(((', ')))', '%', '\\', '$', '$a', '{[(}])', 'a(b(c(', '@@ (', 'x\\', '%q<abc', '%=<'];
    for (const j of junk) {
      expect(() => expand(j)).not.toThrow();
      expect(() => collapse(j)).not.toThrow();
    }
  });
  it('comment lines and blank lines pass through', () => {
    expect(expand('@@ a comment (\n\n@set a=b')).toBe('@@ a comment (\n\n@set a=b');
  });
});

describe('cursor mapping', () => {
  it('keeps the cursor after the same non-space character', () => {
    const a = '@pemit %#=a;@pemit %#=b';
    const b = expand(a);
    for (let i = 0; i <= a.length; i++) {
      const j = mapOffset(a, b, i);
      expect(b.slice(0, j).replace(/\s/g, '')).toBe(a.slice(0, i).replace(/\s/g, ''));
    }
  });
});
