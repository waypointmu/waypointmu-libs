// SPDX-License-Identifier: GPL-3.0-or-later
// What the scripts do with their macros ("defines"): which are defined and where, how often each is
// used, which words look like macros nobody defined, and which names conditions test. Pure: it reads
// a ParseResult made with `trace: true`. docs/UMPP.md ("Defines") explains the heuristic.
//
// umpp.pl cannot know which undefined words were meant as macros: it leaves them in the text. So the
// "not defined" list is a guess, made from the commands as they would be uploaded (macros already
// expanded), with a confidence label and a way for the user to correct it.
import { markerUser } from './markers.ts';
import type { ParseResult, Site } from './types.ts';

export interface SymbolPrefs {
  /** names the user does not want to hear about */
  ignoredNames?: string[];
  /** names the user says are macros, whatever they look like */
  defineNames?: string[];
  /** regular expressions a candidate must match; default DEFAULT_DEFINE_PATTERNS */
  definePatterns?: string[];
  /** the profile's user-marker pattern: the lines that name the account the code after them is uploaded as (\COBRALAUNCH_USER: Root) are not code and are not read for names */
  markerPattern?: string;
}

export interface SymbolInput extends SymbolPrefs {
  /** the values given for this run (ParseOptions.overrides): assigned to undefined names, overrides of defined ones */
  values?: Record<string, string>;
  /** what to call a -D option in "where": the profile's list, or an option */
  optionsFrom?: 'profile' | '-D option';
}

/** A candidate must look like this: capitals, digits and underscores, three characters or more. */
export const DEFAULT_DEFINE_PATTERNS = ['^[A-Z][A-Z0-9_]{2,}$'];

export interface UseLoc {
  file: string;
  line: number;
  includedFrom: { file: string; line: number }[];
}

export type WhereKind = 'source' | 'pragma' | '-D option' | 'profile' | 'builtin' | 'value';

export interface DefinedSymbol {
  name: string;
  /** the body as the source (or -D) gives it, before any override */
  value: string;
  /** parameters of a function-like macro */
  args?: string;
  whereKind: WhereKind;
  /** the place of the (last) definition; absent for options and built-ins */
  at?: UseLoc;
  /** later definitions of the same name */
  redefinedAt: UseLoc[];
  /** #undef lines */
  undefAt: UseLoc[];
  /** a #undef removed it for good (the last thing that happened to it) */
  undefinedAtEnd: boolean;
  uses: number;
  useAt: UseLoc[];
  overridden: boolean;
  /** the value this run uses */
  effective: string;
}

export type Confidence = 'flag' | 'high' | 'medium' | 'marked';

/** A name the scripts use that nothing defines. */
export interface UndefinedSymbol {
  name: string;
  confidence: Confidence;
  /** why it is listed, in words */
  reasons: string[];
  uses: number;
  useAt: UseLoc[];
}

/** A name that was given a value and has no #define. */
export interface AssignedSymbol {
  name: string;
  value: string;
  uses: number;
  useAt: UseLoc[];
}

export interface WeakSymbol {
  name: string;
  uses: number;
  useAt: UseLoc[];
}

export interface FlagTest extends UseLoc {
  kind: 'if' | 'ifdef' | 'ifndef' | 'elif';
  arg: string;
  defined: boolean;
  /** the block after this test is part of the upload (undefined: the test was not evaluated) */
  taken?: boolean;
}

export interface FlagSymbol {
  name: string;
  defined: boolean;
  tests: FlagTest[];
  /** what the current state does to the upload */
  effect: string;
}

export interface SymbolReport {
  defined: DefinedSymbol[];
  /** unresolved, not ignored: the ones to define */
  undefinedSyms: UndefinedSymbol[];
  assigned: AssignedSymbol[];
  /** other capitalised names: not offered as undefined defines */
  weak: WeakSymbol[];
  flags: FlagSymbol[];
  ignored: string[];
  /** capitalised names that only ever stand where an attribute name goes (&NAME, obj/NAME, get(obj,NAME)): never offered as defines */
  attributes: { name: string; uses: number }[];
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const isDefineName = (s: string): boolean => IDENT.test(s);

// ---- the heuristic's data

/** Objects that are not placeholders. */
const NOT_OBJECTS = new Set(['ME', 'HERE', 'NEARBY', 'ENACTOR', 'EXECUTOR', 'CASTER', 'LOC', 'OWNER', 'NONE', 'ANY', 'ALL', 'LOCATION', 'HOME', 'CONNECT', 'GUEST']);
/** Words with an underscore that are flags or powers, not macros. */
const KNOWN_WORDS = new Set(['NO_COMMAND', 'NO_LEAVE', 'NO_TEL', 'NO_WARN', 'NO_SPOOF', 'NO_LEAVE', 'LOGIN_ONLY', 'TRACK_MONEY', 'ROYALTY_ONLY']);
/** @commands whose first word is not an object. */
const NOT_OBJECT_COMMANDS = new Set(['dolist', 'switch', 'select', 'if', 'ifelse', 'wait', 'break', 'assert', 'notify', 'drain', 'cron', 'eval', 'halt', 'search', 'stats', 'cemit', 'channel', 'chat', 'mail', 'sitelock', 'log', 'shutdown', 'allhalt']);
const OBJECT_FUNCTIONS = [
  'xget', 'get', 'get_eval', 'u', 'ulocal', 'ulambda', 'ufun', 'lattr', 'lattrp', 'lattrcmds', 'hasattr', 'hasattrp', 'hasattrval', 'hasattrpval', 'nattr', 'nattrp',
  'owner', 'name', 'fullname', 'loc', 'parent', 'lcon', 'lexits', 'lplayers', 'flags', 'hasflag', 'haspower', 'controls', 'udefault', 'default', 'zone', 'home', 'money', 'type',
  'lock', 'elock', 'xattr', 'attrib_set', 'attrib_get', 'wildgrep', 'lsearch', 'children', 'eval', 'visible', 'orflags', 'andflags',
];

const reCap = '[A-Z][A-Z0-9_]*';
const reObjFn = new RegExp(`(?<![A-Za-z0-9_])(?:${OBJECT_FUNCTIONS.join('|')})\\(\\s*(${reCap})(?=\\s*[,/)])`, 'gi');
const reSlash = new RegExp(`(?<![A-Za-z0-9_%<])(${reCap})/(?=[A-Za-z_<*0-9])`, 'g');
const reAmp = new RegExp(`^\\s*&\\S+\\s+(${reCap})\\s*=`);
const reVerb = new RegExp(`^\\s*@([A-Za-z_]+)(?:/[A-Za-z_]+)*\\s+(${reCap})(?=[/=\\s]|$)`);
/** Where an attribute name goes: `&NAME obj=`, `obj/NAME`, and the attribute argument of the attribute functions. */
const reAmpAttr = /^\s*&([A-Za-z_][A-Za-z0-9_.-]*)/;
const reSlashAttr = new RegExp(`(?<=[A-Za-z0-9_%#!@]/)(${reCap})(?![A-Za-z0-9_])`, 'g');
const ATTR_SECOND = ['xget', 'hasattr', 'hasattrp', 'hasattrval', 'hasattrpval', 'nattr', 'nattrp', 'attrib_get', 'attrib_set', 'wildgrep', 'udefault'];
const reAttrArg2 = new RegExp(`(?<![A-Za-z0-9_])(?:${ATTR_SECOND.join('|')})\\([^,()]*,\\s*(${reCap})(?=\\s*[,)])`, 'gi');
const reAttrArg1 = new RegExp(`(?<![A-Za-z0-9_])(?:v|r|setq_attr)\\(\\s*(${reCap})(?=\\s*[,)])`, 'gi');
const reToken = /(?<![A-Za-z0-9_%<#])[A-Z][A-Z0-9_]*(?![A-Za-z0-9_])/g;

const compile = (patterns: string[] | undefined): RegExp[] => {
  const out: RegExp[] = [];
  for (const p of patterns && patterns.length ? patterns : DEFAULT_DEFINE_PATTERNS) {
    try {
      out.push(new RegExp(p));
    } catch {
      /* an invalid pattern is skipped */
    }
  }
  return out.length ? out : DEFAULT_DEFINE_PATTERNS.map((p) => new RegExp(p));
};

const locOf = (s: Site): UseLoc => ({ file: s.file, line: s.line, includedFrom: s.includedFrom });

/** Names from a #if expression that are neither operators nor numbers. */
const EXPR_WORDS = new Set(['defined', 'and', 'or', 'not', 'xor', 'eq', 'ne', 'lt', 'gt', 'le', 'ge', 'cmp', 'x', 'if', 'else', 'unless', 'length', 'abs', 'int', 'hex', 'oct']);
export const exprNames = (arg: string): string[] => {
  const out: string[] = [];
  for (const m of arg.matchAll(/(?<![A-Za-z0-9_$@%])[A-Za-z_][A-Za-z0-9_]*/g)) if (!EXPR_WORDS.has(m[0])) out.push(m[0]);
  return out;
};

export function analyzeSymbols(result: ParseResult, input: SymbolInput = {}): SymbolReport {
  const empty: SymbolReport = { defined: [], undefinedSyms: [], assigned: [], weak: [], flags: [], ignored: [...(input.ignoredNames ?? [])].sort(), attributes: [] };
  const tr = result.trace;
  if (!tr) return empty;
  const values = input.values ?? {};
  const hasValue = (n: string): boolean => Object.prototype.hasOwnProperty.call(values, n);
  const ignored = new Set(input.ignoredNames ?? []);
  const marked = new Set(input.defineNames ?? []);
  const patterns = compile(input.definePatterns);
  const shaped = (n: string): boolean => n.length >= 3 && patterns.some((p) => p.test(n));
  const optionsFrom = input.optionsFrom ?? '-D option';

  const usesOf = new Map<string, UseLoc[]>();
  for (const u of tr.uses) {
    const a = usesOf.get(u.name) ?? [];
    a.push(locOf(u));
    usesOf.set(u.name, a);
  }

  // ---- defined
  const events = new Map<string, typeof tr.defines>();
  for (const e of tr.defines) {
    if (e.kind === 'builtin') continue;
    const a = events.get(e.name) ?? [];
    a.push(e);
    events.set(e.name, a);
  }
  const undefsOf = new Map<string, UseLoc[]>();
  for (const u of tr.undefs) {
    const a = undefsOf.get(u.name) ?? [];
    a.push(locOf(u));
    undefsOf.set(u.name, a);
  }
  const defined: DefinedSymbol[] = [];
  const assigned: AssignedSymbol[] = [];
  const everDefined = new Set<string>();
  for (const [name, evs] of events) {
    everDefined.add(name);
    const real = evs.filter((e) => e.kind !== 'override');
    if (real.length === 0) {
      // only the value given for this run defines it
      const uses = usesOf.get(name) ?? [];
      assigned.push({ name, value: values[name] ?? evs[evs.length - 1].value, uses: uses.length, useAt: uses });
      continue;
    }
    const last = real[real.length - 1];
    const undefs = undefsOf.get(name) ?? [];
    const lastUndef = undefs.length ? tr.undefs.filter((u) => u.name === name).pop()! : undefined;
    // was the #undef after the last definition? (events come in processing order)
    const undefinedAtEnd = !(name in result.defines);
    const uses = usesOf.get(name) ?? [];
    const overridden = hasValue(name);
    const whereKind: WhereKind = last.kind === 'option' ? optionsFrom : last.pragma ? 'pragma' : 'source';
    defined.push({
      name,
      value: last.original ?? last.value,
      ...(last.args !== undefined ? { args: last.args } : {}),
      whereKind,
      ...(last.kind === 'source' ? { at: locOf(last) } : {}),
      redefinedAt: real.slice(0, -1).filter((e) => e.kind === 'source').map(locOf),
      undefAt: undefs,
      undefinedAtEnd: undefinedAtEnd && !!lastUndef,
      uses: uses.length,
      useAt: uses,
      overridden,
      effective: overridden ? values[name] : last.value,
    });
  }
  defined.sort((a, b) => a.name.localeCompare(b.name));
  assigned.sort((a, b) => a.name.localeCompare(b.name));

  // ---- the names conditions test
  const flagMap = new Map<string, FlagTest[]>();
  const addTest = (name: string, t: FlagTest): void => {
    const a = flagMap.get(name) ?? [];
    a.push(t);
    flagMap.set(name, a);
  };
  for (const c of tr.conds) {
    const seen = new Set<string>();
    for (const t of c.tests) {
      seen.add(t.name);
      addTest(t.name, { ...locOf(c), kind: c.kind, arg: c.arg, defined: t.defined, ...(c.taken !== undefined ? { taken: c.taken } : {}) });
    }
    if (c.kind === 'if' || c.kind === 'elif') {
      for (const n of exprNames(c.arg)) {
        if (seen.has(n) || everDefined.has(n)) continue;
        seen.add(n);
        addTest(n, { ...locOf(c), kind: c.kind, arg: c.arg, defined: false, ...(c.taken !== undefined ? { taken: c.taken } : {}) });
      }
    } else if (!c.evaluated) {
      const n = c.arg.split(/\s/)[0];
      if (n && IDENT.test(n) && !seen.has(n)) addTest(n, { ...locOf(c), kind: c.kind, arg: c.arg, defined: everDefined.has(n) });
    }
  }
  const flags: FlagSymbol[] = [];
  for (const [name, tests] of flagMap) {
    if (name.startsWith('__')) continue;
    const isDef = tests.some((t) => t.defined);
    flags.push({ name, defined: isDef, tests, effect: flagEffect(isDef, tests) });
  }
  flags.sort((a, b) => a.name.localeCompare(b.name));

  // ---- used, never defined: from the commands as they would be uploaded
  type Acc = { all: number; obj: number; attr: number; attrOnly: number; at: UseLoc[]; reasons: Set<string> };
  const acc = new Map<string, Acc>();
  const get = (n: string): Acc => {
    let a = acc.get(n);
    if (!a) acc.set(n, (a = { all: 0, obj: 0, attr: 0, attrOnly: 0, at: [], reasons: new Set() }));
    return a;
  };
  const lineOf = (file: string, from: number, to: number, name: string): number => {
    const src = tr.sources[file];
    if (!src) return from;
    const lines = src.split('\n');
    for (let l = from; l <= Math.min(to, lines.length); l++) if (lines[l - 1]?.includes(name)) return l;
    return from;
  };
  const isDefinedNow = (n: string): boolean => everDefined.has(n) || n in result.defines;
  for (const cmd of result.commands) {
    const t = cmd.text;
    if (t.startsWith('@@')) continue;
    // a user marker (\COBRALAUNCH_USER: Root, \USERNAME: x, whatever the profile's pattern says) and any other
    // backslash-and-CAPITALS directive line is the upload's own syntax: its words are not names the scripts use
    if (markerUser(t, input.markerPattern) !== null || /^\\[A-Z][A-Z0-9_]*:/.test(t)) continue;
    const objPos = new Map<string, number>();
    const note = (n: string | undefined, why: string, pos: number | undefined, acc2: Map<string, Set<string>>): void => {
      if (!n || pos === undefined) return;
      objPos.set(`${n}@${pos}`, 1);
      const s = acc2.get(n) ?? new Set();
      s.add(why);
      acc2.set(n, s);
    };
    const whys = new Map<string, Set<string>>();
    let m = reAmp.exec(t);
    if (m) note(m[1], '&ATTR object', m.index + m[0].lastIndexOf(m[1]), whys);
    m = reVerb.exec(t);
    if (m && !NOT_OBJECT_COMMANDS.has(m[1].toLowerCase())) note(m[2], `@${m[1].toLowerCase()} object`, m.index + m[0].lastIndexOf(m[2]), whys);
    for (const x of t.matchAll(reSlash)) note(x[1], 'OBJ/ATTR', x.index, whys);
    for (const x of t.matchAll(reObjFn)) note(x[1], 'function argument', x.index + x[0].lastIndexOf(x[1]), whys);
    // the places in this command where an attribute name stands
    const attrPos = new Set<number>();
    const am = reAmpAttr.exec(t);
    if (am) attrPos.add(am.index + am[0].lastIndexOf(am[1]));
    for (const x of t.matchAll(reSlashAttr)) attrPos.add(x.index);
    for (const re of [reAttrArg2, reAttrArg1]) for (const x of t.matchAll(re)) attrPos.add(x.index + x[0].lastIndexOf(x[1]));
    for (const x of t.matchAll(reToken)) {
      const name = x[0];
      if (t[x.index + name.length] === '(') continue;
      const inObj = objPos.has(`${name}@${x.index}`);
      const a = get(name);
      a.all++;
      if (attrPos.has(x.index) && !inObj) a.attr++;
      if (inObj) {
        a.obj++;
        for (const w of whys.get(name) ?? []) a.reasons.add(w);
      }
      a.at.push({ file: cmd.origin.file, line: lineOf(cmd.origin.file, cmd.origin.line, cmd.origin.endLine, name), includedFrom: cmd.origin.includedFrom });
    }
  }

  const undefinedSyms: UndefinedSymbol[] = [];
  const weak: WeakSymbol[] = [];
  const done = new Set<string>();
  const flagNames = new Set(flags.filter((f) => !f.defined).map((f) => f.name));
  const attributes: { name: string; uses: number }[] = [];
  for (const f of flags) {
    if (f.defined || ignored.has(f.name) || hasValue(f.name)) continue;
    done.add(f.name);
    const a = acc.get(f.name);
    undefinedSyms.push({
      name: f.name,
      confidence: 'flag',
      reasons: [`tested by ${[...new Set(f.tests.map((t) => `#${t.kind}`))].join(', ')} and not defined`, f.effect],
      uses: a?.all ?? 0,
      useAt: a?.at ?? f.tests.map((t) => ({ file: t.file, line: t.line, includedFrom: t.includedFrom })),
    });
  }
  const objects: UndefinedSymbol[] = [];
  for (const [name, a] of acc) {
    if (done.has(name) || ignored.has(name) || isDefinedNow(name) || hasValue(name)) continue;
    if (marked.has(name)) {
      done.add(name);
      objects.push({ name, confidence: 'marked', reasons: ['you marked it as a define'], uses: a.all, useAt: a.at });
      continue;
    }
    if (NOT_OBJECTS.has(name) || KNOWN_WORDS.has(name)) continue;
    // a name that stands where an attribute goes, and never where an object goes, is an attribute
    if (a.attr > 0 && a.obj === 0) {
      attributes.push({ name, uses: a.all });
      continue;
    }
    if (a.obj > 0 && shaped(name)) {
      const only = a.obj === a.all;
      objects.push({
        name,
        confidence: only && a.all >= 2 ? 'high' : 'medium',
        reasons: [
          `used as an object (${[...a.reasons].join(', ')}) ${a.obj} of ${a.all} time(s)`,
          only ? 'only ever in an object position' : a.attr > 0 ? `also used as an attribute name ${a.attr} time(s)` : 'also used in other positions',
        ],
        uses: a.all,
        useAt: a.at,
      });
      done.add(name);
    } else if (name.includes('_') && shaped(name) && !flagNames.has(name)) {
      weak.push({ name, uses: a.all, useAt: a.at });
    }
  }
  // names the user marked that do not occur at all are still listed (so the mark can be undone)
  for (const name of marked) {
    if (done.has(name) || ignored.has(name) || isDefinedNow(name) || hasValue(name)) continue;
    objects.push({ name, confidence: 'marked', reasons: ['you marked it as a define; it does not occur in the commands'], uses: 0, useAt: [] });
  }
  const rank = (c: Confidence): number => (c === 'marked' ? 0 : c === 'high' ? 1 : c === 'medium' ? 2 : 3);
  objects.sort((a, b) => rank(a.confidence) - rank(b.confidence) || b.uses - a.uses || a.name.localeCompare(b.name));
  undefinedSyms.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
  weak.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
  // given names with no #define: also the ones whose value was given but that nothing uses
  for (const n of Object.keys(values)) {
    if (!events.has(n) && !assigned.some((x) => x.name === n)) assigned.push({ name: n, value: values[n], uses: 0, useAt: [] });
  }
  assigned.sort((a, b) => a.name.localeCompare(b.name));
  attributes.sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
  return { defined, undefinedSyms: [...objects, ...undefinedSyms], assigned, weak: weak.slice(0, 300), flags, ignored: [...ignored].sort(), attributes };
}

function flagEffect(defined: boolean, tests: FlagTest[]): string {
  const on = tests.filter((t) => t.taken === true).length;
  const off = tests.filter((t) => t.taken === false).length;
  const bits: string[] = [];
  for (const t of tests) {
    if (t.taken === undefined) continue;
    bits.push(`#${t.kind} at ${t.file}:${t.line} ${t.taken ? 'is on' : 'is off'}`);
  }
  const head = defined ? 'defined' : 'not defined';
  const kinds = new Set(tests.map((t) => t.kind));
  const hint = !defined && kinds.has('ifdef') ? ' (its #ifdef blocks are left out of the upload; the #else part is used)' : !defined && kinds.has('ifndef') ? ' (its #ifndef blocks are part of the upload)' : '';
  return `${head}: ${on} block(s) on, ${off} off${hint}${bits.length && bits.length <= 3 ? `; ${bits.join('; ')}` : ''}`;
}

/** The text of the effective defines for a dry run or an upload: values given for this run and names still undefined. */
export function describeDefines(report: SymbolReport): { values: string[]; warnings: string[] } {
  const values: string[] = [];
  for (const d of report.defined) if (d.overridden) values.push(`${d.name} = ${d.effective}  (overrides the source value: ${d.value})`);
  for (const a of report.assigned) values.push(`${a.name} = ${a.value}  (assigned, used ${a.uses} time(s))`);
  const warnings = report.undefinedSyms.map((u) => `${u.name} is not defined (${u.uses} use(s), ${u.confidence === 'flag' ? 'a condition tests it' : u.confidence === 'marked' ? 'marked by you' : `${u.confidence} confidence`})`);
  return { values, warnings };
}

export const definesSummaryText = (report: SymbolReport): string => {
  const { values, warnings } = describeDefines(report);
  const out: string[] = [];
  if (values.length) out.push('Defines given for this upload:', ...values.map((v) => `  ${v}`));
  if (warnings.length) out.push('Names that look like defines and are not defined (left as they are):', ...warnings.map((w) => `  ${w}`));
  return out.join('\n');
};
