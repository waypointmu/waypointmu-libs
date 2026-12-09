/**
 * Lossless, syntax-aware parse of ONE logical softcode line (continuation lines already joined).
 * Never throws: unsure input yields `{ ok: false, message, index }` and the caller leaves the text alone.
 *
 * Structure follows CobraMUSH parse.c (process_expression):
 *  - `name(` starts a function call only when the name is the first thing of an expression (start of
 *    an argument / `[` / command argument); elsewhere `(` is a plain parenthesised group;
 *  - `[...]` evaluates; `{...}` protects; `\x` and `%x` are single atoms (so `\,` `%,` `%(` are text);
 *  - `,` separates arguments only directly inside a call; `;` `=` `,` are structural only at the
 *    command level (top of the line and inside `{}`); parens, brackets and braces all protect `;`.
 */
export type Node =
  | { k: 'ws'; s: string } // a run of literal spaces (the only whitespace the game compresses)
  | { k: 'tab'; s: string } // a run of tabs: never touched, but the transport treats them like spaces
  | { k: 'w'; s: string } // opaque text, escapes and substitutions included
  | { k: 'eq' }
  | { k: 'comma' }
  | { k: 'semi' }
  | { k: 'pat'; s: string } // `$pattern:` / `^pattern:` at the very start
  | { k: 'call'; name: string; args: Node[][] }
  | { k: 'brk'; body: Node[] }
  | { k: 'par'; body: Node[] }
  | { k: 'grp'; body: Node[]; raw: string };

export type ParseResult = { ok: true; nodes: Node[] } | { ok: false; message: string; index: number };

class ParseFail extends Error {
  constructor(
    message: string,
    public index: number,
  ) {
    super(message);
  }
}

type Level = 'top' | 'grp' | 'call' | 'brk' | 'par';
const MAX_DEPTH = 300;
const IDENT = /^[A-Za-z0-9_]+$/;
const isIdent = (c: string): boolean =>
  (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_';
const HEAD = /^(?:[@&][A-Za-z@]|think$|th$)/i;
const onlyWs = (a: Node[]): boolean => a.length === 0 || a.every((x) => x.k === 'ws');
const ESC_AFTER_PERCENT = '()[]{},;';

export function parseLine(src: string): ParseResult {
  const n = src.length;
  let i = 0;
  let depth = 0;

  /** `%` substitution / escape atom starting at i (src[i] === '%'): returns its end. */
  const subEnd = (p: number): number => {
    if (p + 1 >= n) return p + 1;
    const c = src[p + 1];
    if (ESC_AFTER_PERCENT.includes(c)) return p + 2;
    if (/[A-Za-z=]/.test(c) && src[p + 2] === '<') {
      let d = 0;
      for (let j = p + 2; j < n; j++) {
        if (src[j] === '<') d++;
        else if (src[j] === '>' && --d === 0) return j + 1;
      }
    }
    return p + 2;
  };

  const seq = (level: Level): Node[] => {
    if (++depth > MAX_DEPTH) throw new ParseFail('nesting too deep', i);
    const out: Node[] = [];
    const cmdLevel = level === 'top' || level === 'grp';
    let buf = '';
    let exprStart = level !== 'par';
    let cmdStart = cmdLevel; // nothing but spaces since the command began
    let identAtStart = false; // buf is an identifier that began an expression
    let wordIsFirst = false;
    let afterHead = false;
    const flush = (): void => {
      if (buf) out.push({ k: 'w', s: buf });
      buf = '';
    };
    const nonws = (): void => {
      if (buf === '') {
        identAtStart = exprStart;
        wordIsFirst = cmdStart;
      }
      exprStart = false;
      cmdStart = false;
    };
    const sepReset = (): void => {
      exprStart = true;
      cmdStart = cmdLevel;
      identAtStart = false;
      afterHead = false;
    };

    for (;;) {
      if (i >= n) break;
      const c = src[i];
      if (
        (level === 'call' && (c === ',' || c === ')')) ||
        (level === 'brk' && c === ']') ||
        (level === 'grp' && c === '}') ||
        (level === 'par' && c === ')')
      )
        break;

      if (c === ' ') {
        let j = i;
        while (j < n && src[j] === ' ') j++;
        if (buf !== '' && wordIsFirst && cmdLevel && HEAD.test(buf)) afterHead = true;
        flush();
        out.push({ k: 'ws', s: src.slice(i, j) });
        i = j;
        if (afterHead) {
          exprStart = true;
          afterHead = false;
        }
        identAtStart = false;
        continue;
      }
      if (c === '\t') {
        let j = i;
        while (j < n && src[j] === '\t') j++;
        flush();
        out.push({ k: 'tab', s: src.slice(i, j) });
        i = j;
        identAtStart = false;
        exprStart = false;
        cmdStart = false;
        continue;
      }
      if (c === '\\') {
        nonws();
        buf += src.slice(i, i + 2);
        identAtStart = false;
        i += 2;
        continue;
      }
      if (c === '%') {
        nonws();
        const e = subEnd(i);
        buf += src.slice(i, e);
        identAtStart = false;
        i = e;
        continue;
      }
      if ((c === '$' || c === '^') && level === 'top' && onlyWs(out) && buf === '') {
        let j = i + 1;
        while (j < n && src[j] !== ':') j += src[j] === '\\' ? 2 : 1;
        if (j < n) {
          out.push({ k: 'pat', s: src.slice(i, j + 1) });
          i = j + 1;
          sepReset();
          continue;
        }
      }
      if (c === ',' && (level === 'top' || level === 'grp')) {
        flush();
        out.push({ k: 'comma' });
        i++;
        sepReset();
        continue;
      }
      if (c === ';' && cmdLevel) {
        flush();
        out.push({ k: 'semi' });
        i++;
        sepReset();
        continue;
      }
      if (c === '=' && cmdLevel) {
        flush();
        out.push({ k: 'eq' });
        i++;
        sepReset();
        continue;
      }
      if (c === '[') {
        flush();
        i++;
        const body = seq('brk');
        if (src[i] !== ']') throw new ParseFail('unclosed [', i);
        i++;
        out.push({ k: 'brk', body });
        nonws();
        identAtStart = false;
        continue;
      }
      if (c === '{') {
        flush();
        const start = i;
        i++;
        const body = seq('grp');
        if (src[i] !== '}') throw new ParseFail('unclosed {', start);
        i++;
        out.push({ k: 'grp', body, raw: src.slice(start, i) });
        exprStart = false;
        cmdStart = false;
        identAtStart = false;
        continue;
      }
      if (c === '(') {
        const start = i;
        if (identAtStart && buf !== '' && IDENT.test(buf)) {
          const name = buf;
          buf = '';
          i++;
          const args: Node[][] = [];
          for (;;) {
            args.push(seq('call'));
            if (src[i] === ',') {
              i++;
              continue;
            }
            if (src[i] === ')') {
              i++;
              break;
            }
            throw new ParseFail('unclosed (', start);
          }
          out.push({ k: 'call', name, args });
        } else {
          flush();
          i++;
          const body = seq('par');
          if (src[i] !== ')') throw new ParseFail('unclosed (', start);
          i++;
          out.push({ k: 'par', body });
        }
        exprStart = false;
        cmdStart = false;
        identAtStart = false;
        continue;
      }
      // ordinary character (stray closers and level-inert separators included)
      nonws();
      buf += c;
      if (!isIdent(c)) identAtStart = false;
      i++;
    }
    flush();
    depth--;
    return out;
  };

  try {
    const nodes = seq('top');
    return { ok: true, nodes };
  } catch (e) {
    if (e instanceof ParseFail) return { ok: false, message: e.message, index: e.index };
    return { ok: false, message: 'could not parse', index: 0 };
  }
}
