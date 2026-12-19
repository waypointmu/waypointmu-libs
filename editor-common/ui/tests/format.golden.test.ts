import { describe, expect, it } from 'vitest';
import { collapse, expand } from '../src/lib/format';

/** Synthetic attributes in the style of real softcode (nesting, leading commas, command lists) and what the default options make of them. */
const CASES: { name: string; src: string; out: string }[] = [
  {
    name: "synthetic: yield command",
    src: "$yield: think setq(1, default(%#/duel-yield-to, #-1)); @remit %L = switch(isdbref(%q1), 1, ansi(hy, DUEL: %n stops yielding to [name(%q1)].)); @pemit %# = switch(isdbref(%q1), 0, You weren't yielding to anyone.); &duel-yield-to %#;",
    out: "$yield:\n  think setq(1,default(%#/duel-yield-to,#-1));\n  @remit %L = switch(isdbref(%q1)\n    ,1\n    ,ansi(hy,DUEL: %n stops yielding to [name(%q1)].)\n  );\n  @pemit %# = switch(isdbref(%q1)\n    ,0\n    ,You weren't yielding to anyone.\n  );\n  &duel-yield-to %#;",
  },
  {
    name: "synthetic: nested switch",
    src: "$slot load *:think [switch(v(ITEM),,switch([setq(0,locate(%#,%0))]%q0,#-1 NO MATCH,pemit(%#,%zrError: %zcYou don't have that.),#-1 AMBIGUOUS MATCH,pemit(%#,%zrError: %zcWhich one do you mean?),switch(ulocal(v(TOKEN_SYSTEM)/IS_TOKEN,%q0),0,pemit(%#,%zrError: %zcNot a valid token.),[pemit(%#,You load [ansi(h,name(%q0))] into the slot.)][emit(%n loads a token into the slot.)][tel(%q0,me)][set(me,ITEM:%q0)])),pemit(%#,%zrError: %zcThere is a token in the slot.))]",
    out: "$slot load *:\n  think [switch(v(ITEM)\n    ,\n    ,switch([setq(0,locate(%#,%0))]%q0\n      ,#-1 NO MATCH\n      ,pemit(%#,%zrError: %zcYou don't have that.)\n      ,#-1 AMBIGUOUS MATCH\n      ,pemit(%#,%zrError: %zcWhich one do you mean?)\n      ,switch(ulocal(v(TOKEN_SYSTEM)/IS_TOKEN,%q0)\n        ,0\n        ,pemit(%#,%zrError: %zcNot a valid token.)\n        ,[pemit(%#,You load [ansi(h,name(%q0))] into the slot.)]\n        [emit(%n loads a token into the slot.)]\n        [tel(%q0,me)]\n        [set(me,ITEM:%q0)]\n      )\n    )\n    ,pemit(%#,%zrError: %zcThere is a token in the slot.)\n  )]",
  },
  {
    name: "synthetic: hand expanded, leading-comma style",
    src: "$+guild/pick *:\n  @swi pmatch(%0)=#-1,{@pe %#=No such character.}\n    ,{@assert [match(get(%va/Open_List),#$)]=@pe %#=[name(#$)] is not on the open list.; @pe %#=[if(hasflag(#$,APPLICANT),u(fn.appreq,%#,#$),u(fn.nonapplicant,%#,#$))]}",
    out: "$+guild/pick *:\n  @swi pmatch(%0)=#-1,{@pe %#=No such character.}\n  ,{\n    @assert [match(get(%va/Open_List),#$)]=@pe %#=[name(#$)] is not on the open list.;\n    @pe %#=[if(hasflag(#$,APPLICANT)\n      ,u(fn.appreq,%#,#$)\n      ,u(fn.nonapplicant,%#,#$)\n    )]\n  }",
  },
];

describe('golden expansions of synthetic softcode', () => {
  for (const c of CASES) {
    it(c.name, () => {
      expect(expand(c.src)).toBe(c.out);
      expect(collapse(c.out)).toBe(collapse(c.src));
      expect(expand(collapse(c.out))).toBe(c.out);
    });
  }
});
