// SPDX-License-Identifier: GPL-3.0-or-later
// A port of umpp.pl 1.4 beta (Ultimate MUSH Pre-Processor, ~/mush/softcode/code/umpp.pl): the same
// processor chain, the same globals, the same order of side effects, so that its output is the same
// byte for byte. The names follow the Perl subs. Where the Perl does something odd the port keeps it
// and says so in a "quirk" comment (docs/UMPP.md lists them).
import { chomp, chop, cleanStart, NWS, perlNum, quoteMeta, reAllWs, reHasNonWs, reStartWs, splitCaptured, splitComma, truthy, WS } from './perl.ts';
import { evalPerlExpr, perlTruth } from './expr.ts';
import { UPLOAD_TRAILER } from './types.ts';
import type { Command, CondEvent, DefineEvent, Diagnostic, IncludeUse, Origin, ParseOptions, ParseResult, ParseTrace, Site } from './types.ts';

class Exit extends Error {}

type Proc = (s: string) => string;
type Keyword = (arg: string) => unknown;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WORD = '[A-Za-z0-9_]';
const reSep = new RegExp(`([ \\t\\n\\r\\f\\v,!()]|&&|\\|\\|)`);

/** Perl array element access with negative subscripts (umpp.pl lets #endif push iflevel below 0). */
const at = <T>(a: T[], i: number): T | undefined => (i < 0 ? a[a.length + i] : a[i]);
const put = <T>(a: T[], i: number, v: T): void => {
  if (i < 0) {
    if (a.length + i < 0) throw new Exit('Modification of non-creatable array value attempted');
    a[a.length + i] = v;
  } else a[i] = v;
};

export function parse(text: string, opts: ParseOptions = {}): ParseResult {
  const baseName = opts.file ?? 'input';
  const readFile = (p: string): string | undefined => (p === baseName ? text : opts.readFile?.(p));
  const commands: Command[] = [];
  const diagnostics: Diagnostic[] = [];
  const includeUses: IncludeUse[] = [];

  // ---- the trace (only with opts.trace; it never changes what is output)
  const trace: ParseTrace | null = opts.trace ? { defines: [], undefs: [], conds: [], uses: [], sources: {} } : null;
  let defineKind: DefineEvent['kind'] = 'source';
  let inPragma = false;
  let curCond: CondEvent | null = null;
  const overrides = opts.overrides ?? {};
  const hasOverride = (n: string): boolean => Object.prototype.hasOwnProperty.call(overrides, n);

  // ---- umpp.pl's globals
  let curLine = '';
  let curOrigin: Origin | null = null;
  let saveLine = '';
  let saveOrigin: Origin | null = null;
  let advance = false;
  let strictAdam = !!opts.strictAdam;
  let output = false; // the Perl `$output` flag ("0" by default)
  let lastOrigin: Origin | null = null; // origin of what ParseMushify last returned

  let keywordchar = quoteMeta('#');
  let macroprefix = '[\\[,_ (=\\t]'; // "[\[\,\_ \(\=\t]"
  let bound = opts.wordBoundaries ? '\\b' : '';
  let line = 0;
  let lineStart = 0;
  let file = '';
  let includeLevel = -1;
  let recurseLevel = -1;
  const includeSites: { file: string; line: number }[] = [];
  const blanksupp: boolean[] = [];
  const blanksuppopt = !!opts.blankSuppress;
  const running: Record<number, boolean> = {};
  const currentproc: Record<number, number> = {};
  const includePaths = [...(opts.includePaths ?? [])];

  let defines = new Map<string, string>();
  const defArgs = new Map<string, string>();
  let lookup = new Set<string>();
  let defmin = 0;
  let defmax = 0;

  let iflevel = 0;
  const writing: number[] = [1];
  const ifdone: number[] = [0];

  let input: { lines: string[]; pos: number } = { lines: [], pos: 0 };

  const origin = (): Origin => ({ file, line: lineStart, endLine: line, includedFrom: includeSites.map((s) => ({ ...s })) });
  const site = (): Site => ({ file, line: lineStart || line, includedFrom: includeSites.map((s) => ({ ...s })) });
  const diag = (severity: Diagnostic['severity'], message: string, fatal = false): void => {
    diagnostics.push({ severity, message, file, line, includedFrom: includeSites.map((s) => ({ ...s })), ...(fatal ? { fatal } : {}) });
  };

  // ---- defines table (GenerateDefinesKeys, SetDefine ...)
  const generateDefinesKeys = (): void => {
    const keys = [...defines.keys()];
    defmin = defmax = keys.length ? keys[0].length : 0;
    lookup = new Set();
    for (const k of keys) {
      if (k.length > defmax) defmax = k.length;
      if (k.length < defmin) defmin = k.length;
    }
    for (const k of keys) lookup.add(k.slice(0, defmin));
  };
  const setDefine = (macro: string, value: string): void => {
    if (macro === 'USE_ADAMS_UNFORMAT') {
      if (value === '') strictAdam = true;
      else strictAdam = perlNum(value) !== 0; // quirk: a non-numeric value counts as 0
    }
    defines.set(macro, value);
    if (macro.length < defmin || defmin === 0) generateDefinesKeys();
    else {
      if (macro.length > defmax) defmax = macro.length;
      lookup.add(macro.slice(0, defmin));
    }
  };
  const redefine = (macro: string, value: string): void => {
    if (defines.has(macro)) setDefine(macro, value);
  };

  defines = new Map([
    ['__BASE_FILE__', ''],
    ['__DATE__', ''],
    ['__INPUT__', 'Generated automatically from __BASE_FILE__ by UMPP'],
    ['__FILE__', file],
    ['__INCLUDE_LEVEL__', String(includeLevel)],
    ['__ISO_DATE__', ''],
    ['__LINE__', String(line)],
    ['__NEWLINE__', '%r'],
    ['__NULL__', ''],
    ['__TAB__', '%t'],
    ['__TIME__', ''],
    ['__VERSION__', '1.4'],
  ]);
  generateDefinesKeys();
  if (trace) {
    for (const [name, value] of defines) trace.defines.push({ name, value, kind: 'builtin', file: '', line: 0, includedFrom: [] });
  }
  {
    const now = opts.now ?? new Date();
    const p2 = (n: number): string => String(n).padStart(2, '0');
    redefine('__TIME__', `${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())}`);
    redefine('__DATE__', `${MONTHS[now.getMonth()]} ${p2(now.getDate())} ${now.getFullYear()}`);
    redefine('__ISO_DATE__', `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`);
  }

  // ---- output
  const write = (s: string, o: Origin | null): void => {
    commands.push({ text: s, origin: o ?? origin() });
  };
  const outputFn = (s: string, o: Origin | null): void => {
    if (output && truthy(s)) write(s, o);
    output = false;
  };
  const flushOutput = (): void => {
    if (truthy(curLine) && !curLine.startsWith('@@')) {
      output = true;
      outputFn(curLine, curOrigin);
    }
    curLine = '';
    curOrigin = null;
  };
  const outputSave = (): void => {
    saveLine = curLine;
    saveOrigin = curOrigin;
    curLine = '';
    curOrigin = null;
  };
  const outputRestore = (): void => {
    curLine = saveLine;
    curOrigin = saveOrigin;
  };

  // ---- Error / Warning
  const error = (msg: string): never => {
    diag('error', msg, true);
    throw new Exit(msg);
  };
  const warning = (msg0: string): void => {
    const msg = flushRunProcessors(msg0);
    diag('warning', msg);
  };
  const echo = (msg0: string): void => {
    outputSave();
    const msg = flushRunProcessors(msg0);
    outputRestore();
    diag('info', msg);
  };

  // ---- ParseArgs / macro arguments
  const parseArgs = (string0: string): string[] => {
    const string = cleanStart(string0);
    const chars = string.split('');
    const args: string[] = [];
    let arg = '';
    const endchar: string[] = [];
    const special: Record<string, string> = { '(': ')', '"': '"', "'": "'" };
    let s = -1;
    let backslash = false;
    let pairs = 1;
    if (chars.length > 0 && chars[0] === '(') {
      endchar.push(')');
      chars[0] = '';
      s++;
      pairs++;
    }
    for (let idx = 0; idx < chars.length; idx++) {
      const ch = chars[idx];
      if (endchar.length > 0 && ch === endchar[endchar.length - 1]) {
        if (backslash) arg = chop(arg)[0];
        else if (endchar.pop() === ')') pairs--;
      } else if (Object.prototype.hasOwnProperty.call(special, ch)) {
        if (backslash) arg = chop(arg)[0];
        else if (endchar.length - 1 < pairs - 1) {
          endchar.push(special[ch]);
          if (ch === '(') pairs++;
        }
      } else if (endchar.length - 1 === s && ch === ',') {
        if (backslash) arg = chop(arg)[0];
        else {
          args.push(cleanStart(arg));
          chars[idx] = '';
          arg = '';
          continue;
        }
      }
      if (ch === '\\') {
        if (backslash) {
          backslash = false;
          arg = chop(arg)[0];
        } else backslash = true;
      } else if (backslash) backslash = false;
      if (endchar.length - 1 < s) {
        args.push(cleanStart(arg));
        chars[idx] = '';
        arg = chars.join('');
        break;
      }
      arg += ch;
      chars[idx] = '';
    }
    args.push(arg);
    return args;
  };

  const findDefineArgs = (substring: string, macro: string): string[] => {
    const argnames = splitComma(defArgs.get(macro) ?? '');
    const anyargs = argnames.length > 0 && /\.\.\.$/.test(argnames[argnames.length - 1]);
    const argvals = parseArgs(substring);
    const tail = argvals.pop() as string;
    if (!anyargs && argvals.length - 1 !== argnames.length - 1) {
      if (!(argnames.length === 0 && argvals.length === 1 && reAllWs.test(argvals[0]))) {
        // quirk: umpp.pl reports `$#Argvals` (the count minus one) as the number of arguments
        warning(`Macro '${macro}' used with ${argvals.length - 1} args, expected ${argnames.length}`);
      }
      while (argvals.length > argnames.length) argvals.pop();
    }
    while (argvals.length < argnames.length) argvals.push('');
    return [...argvals, tail];
  };

  const argRegex = (name: string, flags = ''): RegExp => {
    try {
      return new RegExp(bound + name + bound, flags);
    } catch {
      return new RegExp(bound + quoteMeta(name) + bound, flags);
    }
  };

  const replaceDefineArgs = (macro: string, tail0: string, used: Map<string, string>): [string, string] => {
    let tail = tail0;
    let string = macro;
    if (new RegExp(`^${WS}*\\(`).test(tail)) {
      const argvals = findDefineArgs(tail, macro);
      tail = argvals.pop() as string;
      const argnames = splitComma(defArgs.get(macro) ?? '');
      string = defines.get(macro) as string;
      if (argnames.length > 0 && /\.\.\.$/.test(argnames[argnames.length - 1])) {
        argnames[argnames.length - 1] = argnames[argnames.length - 1].replace(/\.\.\.$/, '');
        const last = argnames[argnames.length - 1];
        while (argvals.length - 1 > argnames.length - 1) {
          const arg1 = argvals.pop() as string;
          const arg2 = argvals.pop() as string;
          argvals.push(`${arg2}, ${arg1}`);
        }
        const hh = new RegExp(`\\#\\#${last}`);
        if (hh.test(string)) {
          if (argvals.length - 1 === argnames.length - 1 && argvals[argnames.length - 1] === '') {
            string = string.replace(new RegExp(`,${WS}*\\#\\#${last}`, 'g'), '');
          } else {
            string = string.replace(new RegExp(`\\#\\#${last}`, 'g'), last);
          }
        }
      }
      // the arguments are expanded with only the macros already in use (a nasty hack in the Perl too)
      {
        const realDefines = defines;
        const realMin = defmin;
        const realMax = defmax;
        const realLookup = lookup;
        defines = new Map(used);
        generateDefinesKeys();
        for (let i = 0; i < argvals.length; i++) argvals[i] = replaceDefines(argvals[i], undefined, new Map())[0];
        defines = realDefines;
        defmin = realMin;
        defmax = realMax;
        lookup = realLookup;
      }
      let inString: string[] = [string];
      let inDone: number[] = [0];
      for (let i = 0; i < argnames.length; i++) {
        const outString: string[] = [];
        const outDone: number[] = [];
        for (let j = 0; j < inString.length; j++) {
          if (inDone[j] === 0) {
            const re = argRegex(argnames[i]);
            let guard = 0;
            for (let m = re.exec(inString[j]); m; m = re.exec(inString[j])) {
              if (m[0] === '' || ++guard > 100000) {
                if (m[0] === '') error(`Macro '${macro}' has an argument name that matches the empty string`);
                break;
              }
              outString.push(inString[j].slice(0, m.index));
              outDone.push(0);
              outString.push(argvals[i]);
              outDone.push(1);
              inString[j] = inString[j].slice(m.index + m[0].length);
            }
          }
          outString.push(inString[j]);
          outDone.push(inDone[j]);
        }
        inString = outString;
        inDone = outDone;
      }
      string = inString.join('');
    }
    return [string, tail];
  };

  const reclaimTail = (inp: string, tail: string): [string, string] => {
    let n = 0;
    while (n < inp.length && n < tail.length && inp[inp.length - 1 - n] === tail[tail.length - 1 - n]) n++;
    return [inp.slice(0, inp.length - n), tail.slice(tail.length - n)];
  };

  let steps = 0;
  const prefixRe = (): RegExp => new RegExp(`${macroprefix}${NWS}`);

  // ReplaceDefines: returns the Perl list (out.input) or (out.input, tail) when a tail is given
  const replaceDefines = (input0: string, tail0: string | undefined, usedIn: Map<string, string>): string[] => {
    let inp = input0;
    let tail = tail0;
    const used = new Map(usedIn);
    if (++recurseLevel > 97) {
      recurseLevel--;
      warning(`Recursive macro detected in "${inp}"`);
      return truthy(tail) ? [inp, tail as string] : [inp];
    }
    let out = '';
    OUTER: while (reHasNonWs.test(inp)) {
      if (++steps > 5_000_000) error('umpp.pl would run for a very long time here (macro loop)');
      let macro = '';
      if (macroprefix !== '') {
        let found = false;
        if (lookup.has(inp.substr(0, defmin))) found = true;
        while (!found) {
          const m = prefixRe().exec(inp);
          if (!m) break;
          out += inp.slice(0, m.index);
          const prefixPart = m[0].slice(0, -1);
          inp = m[0].slice(-1) + inp.slice(m.index + m[0].length);
          if (lookup.has(inp.substr(0, defmin))) {
            found = true;
            out += m[0].slice(0, 1);
          } else out += prefixPart;
        }
        if (!found) {
          out += inp;
          inp = '';
          break OUTER;
        }
      }
      if (bound === '\\b') {
        const m = new RegExp(`(${WORD}+)`).exec(inp);
        if (m) {
          out += inp.slice(0, m.index);
          macro = m[1];
          inp = inp.slice(m.index + m[0].length);
        } else {
          out += inp;
          inp = '';
          break OUTER;
        }
      } else {
        while (!lookup.has(inp.substr(0, defmin))) {
          if (reStartWs.test(inp)) {
            const ws = reStartWs.exec(inp)![0];
            out += ws;
            inp = inp.slice(ws.length);
          } else {
            out += inp.slice(0, 1);
            inp = inp.slice(1);
          }
          if (inp === '') break OUTER;
        }
        // the longest run without whitespace that could start a macro
        const m = new RegExp(`(${WS}+)`).exec(inp);
        if (m) {
          macro = inp.slice(0, m.index);
          inp = inp.slice(m.index);
        } else {
          macro = inp;
          inp = '';
        }
        if (macro.length > defmax) {
          inp = macro.slice(defmax) + inp;
          macro = macro.slice(0, defmax);
        }
        while (macro.length > defmin && !(defines.has(macro) && !used.has(macro))) {
          const [rest, c] = chop(macro);
          macro = rest;
          inp = c + inp;
        }
      }
      if (defines.has(macro) && !used.has(macro)) {
        if (trace && !macro.startsWith('__')) trace.uses.push({ name: macro, ...site() });
        used.set(macro, defines.get(macro) as string);
        if (truthy(tail)) inp += tail;
        let string: string;
        if (defArgs.has(macro)) [string, inp] = replaceDefineArgs(macro, inp, used);
        else string = defines.get(macro) as string;
        const words = replaceDefines(string, inp, used);
        out += words[0];
        if (words.length === 1) inp = '';
        else inp = words[1];
        used.delete(macro);
        if (truthy(tail) && tail !== '') [inp, tail] = reclaimTail(inp, tail as string);
      } else if (bound === '\\b') out += macro;
      else {
        out += macro.slice(0, 1);
        inp = macro.slice(1) + inp;
      }
    }
    recurseLevel--;
    if (truthy(tail)) return [out + inp, tail as string];
    return [out + inp];
  };
  const replaceDefinesScalar = (s: string): string => replaceDefines(s, undefined, new Map())[0];

  // ---- the processors
  const handleAtComments: Proc = (thisline0) => {
    let thisline = thisline0;
    let workline = '';
    if (!thisline.includes('\\/@@') && thisline.includes('/@@')) {
      workline += thisline.slice(0, thisline.indexOf('/@@'));
    } else return thisline;
    for (;;) {
      const e = thisline.indexOf('@@/');
      if (e >= 0) {
        workline += thisline.slice(e + 3);
        break;
      }
      const next = getNextLine();
      // umpp.pl loops forever here at the end of the file
      if (next === undefined) return error('unterminated /@@ ... @@/ comment (umpp.pl would loop forever)');
      thisline = next;
    }
    return workline;
  };

  const kwRe = (): RegExp => new RegExp(`^${keywordchar}`);

  const isKeyword = (name: string): boolean => Object.prototype.hasOwnProperty.call(keywords, name);

  const parseKeywords: Proc = (inline) => {
    let outline = '';
    let thisline = cleanStart(inline);
    let found = false;
    if (truthy(thisline) && kwRe().test(thisline)) {
      if (strictAdam) thisline = thisline.replace(kwRe(), '');
      else thisline = thisline.replace(new RegExp(`^${keywordchar}${WS}*`), '');
      const m = truthy(thisline) && /^[A-Za-z0-9_]+\b/.exec(thisline);
      if (m && isKeyword(m[0])) {
        const keyword = m[0];
        found = true;
        thisline = chomp(thisline);
        const arg = cleanStart(thisline.slice(keyword.length));
        if (ifwords.has(keyword)) {
          iflevel++;
          put(ifdone, iflevel, 0);
          put(writing, iflevel, (at(writing, iflevel - 1) ?? 0) as number); // quirk: undef when out of range
          if (!at(writing, iflevel)) put(ifdone, iflevel, 1);
        } else if (iflevel <= 0 && (elsewords.has(keyword) || endifwords.has(keyword))) {
          // quirk: $keywordchar is "\#" (quotemeta'd), so the message shows a backslash
          warning(`${keywordchar}${keyword} found without preceding ${keywordchar}[else]ifword`);
        }
        if (ifwords.has(keyword) || elsewords.has(keyword)) {
          const rec: CondEvent | null =
            trace && keyword !== 'else' ? { kind: keyword as CondEvent['kind'], arg, evaluated: false, tests: [], ...site() } : null;
          if (rec) trace!.conds.push(rec);
          if (!at(ifdone, iflevel)) {
            curCond = rec;
            if (rec) rec.evaluated = true;
            const taken = keywords[keyword](arg);
            curCond = null;
            if (rec) rec.taken = !!taken;
            if (taken) {
              put(ifdone, iflevel, 1);
              put(writing, iflevel, 1);
            } else put(writing, iflevel, 0);
          } else put(writing, iflevel, 0);
        } else if (endifwords.has(keyword)) {
          if (keywords[keyword](arg)) iflevel--;
        } else if (at(writing, iflevel)) keywords[keyword](arg);
      }
    }
    if (!found && at(writing, iflevel)) outline += inline;
    return outline;
  };

  const handleHashComments: Proc = (inline) => {
    let thisline = inline;
    if (!strictAdam) thisline = thisline.replace(/^[ \t]*/, '');
    if (thisline.startsWith('#') && (strictAdam || !/^#[0-9]+/.test(thisline))) return '';
    return inline.replace(/\\#/, '#');
  };

  const parseMushify: Proc = (line0) => {
    let s = line0;
    if (s === '' || s === '\n') return '';
    if (s === '-' || s === '-\n') {
      advance = true;
      return '';
    }
    s = chomp(s.replace(/\t/g, ' '));
    if (reStartWs.test(s) || (strictAdam && !advance)) {
      s = s.replace(reStartWs, '');
      if (curLine.lastIndexOf('\n') + 1 === curLine.length && s === '\n') return '';
      curLine += s;
      if (curOrigin) curOrigin.endLine = line;
      return '';
    }
    let thisline = curLine;
    const prevOrigin = curOrigin;
    curLine = s;
    curOrigin = origin();
    if (/^@@/.test(thisline)) thisline = '';
    advance = false;
    output = true;
    lastOrigin = prevOrigin;
    return thisline;
  };

  // [name, fn, type]: 0 everywhere, 1 full lines only
  const processors: [Proc, number][] = [
    [handleAtComments, 1],
    [parseKeywords, 1],
    [(s) => replaceDefinesScalar(s), 0],
    [handleHashComments, 1],
    [parseMushify, 0],
  ];

  const runProcessors = (string0: string, calledfrom = 0): string => {
    let string = string0;
    let recursing = false;
    let first = 0;
    let last = processors.length - 1;
    if (running[includeLevel]) {
      if (calledfrom === 0) first = currentproc[includeLevel] + 1;
      else last = currentproc[includeLevel] - 1;
      recursing = true;
    } else running[includeLevel] = true;
    for (let i = first; i <= last; i++) {
      if (!recursing) currentproc[includeLevel] = i;
      const t = processors[i][1];
      if (t === 0 || ((calledfrom === 0 || calledfrom === 2) && t === 2) || (calledfrom === 1 && t === 1)) {
        string = processors[i][0](string);
      }
    }
    if (!recursing) running[includeLevel] = false;
    return string;
  };

  function flushRunProcessors(string0: string, calledfrom = 0): string {
    flushOutput();
    let string = runProcessors(string0, calledfrom);
    if (!truthy(string)) string = curLine;
    curLine = '';
    curOrigin = null;
    return string;
  }

  // ---- keyword functions
  const wordEnd = (s: string): number => {
    const m = new RegExp(WS).exec(s);
    return m ? m.index : s.length;
  };

  const define = (macrodefn: string): void => {
    if (!reHasNonWs.test(macrodefn)) error('define keyword used without arguments');
    const i = wordEnd(macrodefn);
    let macro = macrodefn.slice(0, i);
    let defn = macrodefn.slice(i);
    if (truthy(defn)) defn = defn.replace(/^[ \t]*/, '');
    else defn = '';
    if (/\(/.test(macro)) {
      const arglist = splitCaptured(new RegExp(`([ \\t\\n\\r\\f\\v,()])`), `${macro} ${defn}`);
      let macroargs = '';
      macro = arglist[0];
      arglist[0] = '';
      for (let k = 0; k < arglist.length; k++) {
        const arg = arglist[k];
        if (truthy(arg)) {
          if (arg === ')') {
            arglist[k] = '';
            break;
          } else if (new RegExp(`${WS}|,|\\(`).test(arg)) arglist[k] = '';
          else {
            macroargs = `${macroargs},${arg}`;
            arglist[k] = '';
          }
        }
      }
      macroargs = macroargs.replace(/^,?/, '').replace(/,?$/, '');
      defArgs.set(macro, macroargs);
      defn = cleanStart(arglist.join(''));
    } else {
      defArgs.delete(macro);
    }
    let original: string | undefined;
    if (hasOverride(macro) && defineKind !== 'override') {
      original = defn;
      defn = overrides[macro];
    }
    if (trace) {
      const ev: DefineEvent = { name: macro, value: defn, kind: defineKind, ...site() };
      if (original !== undefined) {
        ev.original = original;
        ev.overridden = true;
      }
      if (defArgs.has(macro)) ev.args = defArgs.get(macro);
      if (inPragma) ev.pragma = true;
      trace.defines.push(ev);
    }
    setDefine(macro, defn);
  };

  const undef = (arg: string): void => {
    const macro = arg.slice(0, wordEnd(arg));
    if (macro === 'USE_ADAMS_UNFORMAT') strictAdam = false;
    if (trace) trace.undefs.push({ name: macro, ...site() });
    defines.delete(macro);
    defArgs.delete(macro);
    generateDefinesKeys();
  };

  const checkDefine = (m: string): boolean => {
    const d = defines.has(m);
    if (curCond) curCond.tests.push({ name: m, defined: d });
    return d;
  };

  const ifFn = (expr0: string): number => {
    let expr = expr0;
    if (/defined/.test(expr)) {
      let indefined = false;
      const exprs = reSplitExpr(expr);
      for (let k = 0; k < exprs.length; k++) {
        const e = exprs[k];
        if (indefined) {
          if (truthy(e) && !reSep.test(e)) {
            exprs[k] = checkDefine(e) ? '1' : '0';
            indefined = false;
          }
        } else if (e === 'defined') {
          exprs[k] = '';
          indefined = true;
        }
      }
      expr = exprs.join('');
    }
    outputSave();
    expr = flushRunProcessors(expr);
    outputRestore();
    const r = evalPerlExpr(expr);
    if (r.value === undefined) {
      warning(r.error);
      return 0;
    }
    return perlTruth(r.value) ? 1 : 0;
  };
  const reSplitExpr = (expr: string): string[] => splitCaptured(new RegExp(`([ \\t\\n\\r\\f\\v,!()]|&&|\\|\\|)`), expr);

  const ifdef = (arg: string): number => (checkDefine(arg.slice(0, wordEnd(arg))) ? 1 : 0);
  const ifndef = (arg: string): number => (checkDefine(arg.slice(0, wordEnd(arg))) ? 0 : 1);

  const fileExists = (p: string): boolean => readFile(p) !== undefined;

  const include = (arg: string): void => {
    let filename = arg;
    let sysinclude = false;
    let found = false;
    let fullname = '';
    if (includeLevel >= 98) {
      warning(`Include recursion too deep - skipping "${filename}"`);
      return;
    }
    outputSave();
    filename = flushRunProcessors(filename);
    outputRestore();
    if (filename.startsWith('<')) {
      sysinclude = true;
      filename = filename.slice(1);
      const e = filename.indexOf('>');
      if (e >= 0) filename = filename.slice(0, e);
    } else if (filename.startsWith('"')) {
      filename = filename.slice(1);
      const e = filename.indexOf('"');
      if (e >= 0) filename = filename.slice(0, e);
    }
    if (!sysinclude) {
      let dir = '';
      if (file.includes('/')) dir = file.slice(0, file.lastIndexOf('/') + 1);
      if (fileExists(dir + filename)) {
        fullname = dir + filename;
        found = true;
      }
    }
    for (let i = 0; !found && i < includePaths.length; i++) {
      fullname = `${includePaths[i]}/${filename}`;
      if (fileExists(fullname)) found = true;
    }
    let ambiguous: string[] | undefined;
    if (!found && opts.includeFallback) {
      const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
      const fb = opts.includeFallback(filename, dir);
      if (fb?.path !== undefined) {
        fullname = fb.path;
        found = true;
      } else if (fb?.ambiguous) ambiguous = fb.ambiguous;
    }
    includeUses.push({ name: filename, from: { file, line }, ...(found ? { resolved: fullname } : {}), ...(ambiguous ? { ambiguous } : {}) });
    if (found) {
      includeSites.push({ file, line });
      try {
        parseFile(fullname);
      } finally {
        includeSites.pop();
      }
    } else if (ambiguous) warning(`Include file "${filename}" is ambiguous: ${ambiguous.join(', ')}; not included`);
    else warning(`Include file "${filename}" not found`);
  };

  const pragma = (arg: string): void => {
    if (!/^filepp\b/.test(arg)) return;
    // ($input, $function, $args) = split(/\s/, $input, 3)
    const f: string[] = [];
    let rest: string | undefined = arg;
    while (f.length < 2 && rest !== undefined) {
      const m = new RegExp(WS).exec(rest);
      if (!m) {
        f.push(rest);
        rest = undefined;
      } else {
        f.push(rest.slice(0, m.index));
        rest = rest.slice(m.index + 1);
      }
    }
    const fn = f[1];
    // quirk: the function is called only when it has arguments
    if (truthy(fn) && truthy(rest)) callPragma(fn, parseArgs(rest as string));
  };

  const callPragma = (fn: string, args: string[]): void => {
    const a0 = args[0] ?? '';
    switch (fn) {
      case 'Define': inPragma = true; try { define(a0); } finally { inPragma = false; } break;
      case 'Undef': undef(a0); break;
      case 'Warning': warning(a0); break;
      case 'Error': error(a0); break;
      case 'Echo': echo(a0); break;
      case 'Comment': break;
      case 'SetDebug': case 'Debug': break;
      case 'AddIncludePath': includePaths.push(a0); break;
      case 'SetWordBoundaries': bound = truthy(a0) ? '\\b' : ''; break;
      case 'SetMacroPrefix': macroprefix = quoteMeta(a0); break;
      case 'SetKeywordchar': keywordchar = quoteMeta(a0); break;
      case 'SetEnvchar': break;
      case 'RemoveKeyword': delete keywords[a0]; break;
      case 'RemoveAllKeywords': for (const k of Object.keys(keywords)) delete keywords[k]; break;
      case 'FlushOutput': flushOutput(); break;
      case 'OutputSave': outputSave(); break;
      case 'OutputRestore': outputRestore(); break;
      case 'Include': include(a0); break;
      default:
        // Perl: dies with "Undefined subroutine &main::NAME called"
        error(`Undefined subroutine &main::${fn} called (#pragma filepp)`);
    }
  };

  const ifwords = new Set(['if', 'ifdef', 'ifndef']);
  const elsewords = new Set(['else', 'elif']);
  const endifwords = new Set(['endif']);
  const keywords: Record<string, Keyword> = {
    comment: () => undefined,
    define,
    echo,
    elif: ifFn,
    else: () => 1,
    endif: () => 1,
    error: (m: string) => error(m),
    if: ifFn,
    ifdef,
    ifndef,
    include,
    pragma,
    undef,
    warning: (m: string) => warning(m),
  };
  // Perl's hash 'error' calls Error(); `#error` ends the run

  // ---- reading lines
  const getNextLine = (): string | undefined => {
    let thisline = nextRaw();
    if (truthy(thisline)) {
      redefine('__LINE__', String(++line));
      let more: boolean;
      [more, thisline] = parseLineEnd(thisline as string);
      while (more) {
        const nextline = nextRaw();
        if (!truthy(nextline)) return thisline;
        const nl = (nextline as string).replace(reStartWs, '');
        redefine('__LINE__', String(++line));
        [more, thisline] = parseLineEnd(thisline + nl);
      }
    }
    return thisline;
  };
  const nextRaw = (): string | undefined => (input.pos < input.lines.length ? input.lines[input.pos++] : undefined);
  const parseLineEnd = (l: string): [boolean, string] => {
    let more = false;
    let t = l;
    if (/\\\n?$/.test(t)) {
      more = true;
      t = t.replace(/\\\n$/, '');
    }
    return [more, t];
  };

  // ---- Parse
  const parseFile = (name: string): void => {
    const lastparse = file;
    file = name;
    redefine('__FILE__', file);
    const lastcount = line;
    const lastStart = lineStart;
    line = 0;
    redefine('__LINE__', '0');
    redefine('__INCLUDE_LEVEL__', String(++includeLevel));
    if (includeLevel === 0) blanksupp[includeLevel] = false;
    else if (includeLevel === 1) blanksupp[includeLevel] = blanksupp[0] ? true : blanksuppopt;
    else blanksupp[includeLevel] = blanksupp[includeLevel - 1];
    running[includeLevel] = false;
    currentproc[includeLevel] = 0;
    const src = readFile(name);
    if (src === undefined) error(`Could not open file ${name}`);
    if (trace) trace.sources[name] = src as string;
    const savedInput = input;
    input = { lines: (src as string).match(/[^\n]*\n|[^\n]+$/g) ?? [], pos: 0 };
    lineStart = line + 1;
    let cur = getNextLine();
    while (truthy(cur)) {
      if (!(blanksupp[includeLevel] && reAllWs.test(cur as string))) {
        cur = runProcessors(cur as string, 1);
        if (output) outputFn(cur, lastOrigin);
      }
      lineStart = line + 1;
      cur = getNextLine();
    }
    if (!/^@@/.test(curLine)) {
      output = true;
      outputFn(curLine, curOrigin);
      curLine = '';
      curOrigin = null;
    }
    if (lastparse === '' && iflevel > 0) warning('Unterminated if block');
    input = savedInput;
    line = lastcount;
    lineStart = lastStart;
    redefine('__LINE__', String(line));
    file = lastparse;
    redefine('__FILE__', file);
    redefine('__INCLUDE_LEVEL__', String(--includeLevel));
  };

  // ---- main
  let fatal = false;
  try {
    const defs = opts.defines ? (Array.isArray(opts.defines) ? opts.defines : Object.entries(opts.defines)) : [];
    defineKind = 'option';
    for (const [m, d] of defs) define(`${m} ${d}`);
    defineKind = 'override';
    for (const m of Object.keys(overrides)) define(`${m} ${overrides[m]}`);
    defineKind = 'source';
    for (const f of opts.imacros ?? []) parseFile(f);
    redefine('__BASE_FILE__', baseName);
    parseFile(baseName);
    if (opts.trailer) write(UPLOAD_TRAILER, origin());
  } catch (e) {
    if (e instanceof Exit) fatal = true;
    else throw e;
  }
  const defOut: Record<string, string> = {};
  for (const [k, v] of defines) defOut[k] = v;
  const argOut: Record<string, string> = {};
  for (const [k, v] of defArgs) argOut[k] = v;
  return { includes: includeUses, commands, diagnostics, defines: defOut, macroArgs: argOut, fatal, ...(trace ? { trace } : {}) };
}
