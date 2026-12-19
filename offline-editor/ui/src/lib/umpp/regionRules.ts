// SPDX-License-Identifier: GPL-3.0-or-later
// The line rules of an UMPP source for the shared Expand / Collapse planner (lib/region): only lines
// umpp.pl treats as MUSH commands are touched: never directives (#include #define #if ...), comments
// (`#`, `@@`, `/@@ ... @@/`), blank lines, #define bodies with backslash continuations, user marker
// lines (\COBRALAUNCH_USER: ...), a lone `-`, or any command that uses a trailing backslash; a
// rewritten command keeps its first line at column 0 and indents its continuation lines, which is how
// umpp.pl joins them; a rewrite that would put a `#` comment, a blank line or a backslash line end
// into the middle of a command is not applied (the command is left as it is).
import type { LineKind, RegionRules } from '../../../../../editor-common/ui/src/lib/region.ts';
import { KEYWORDS, reDirective } from './language.ts';
import { markerUser } from './markers.ts';

export interface UmppRules {
  strictAdam?: boolean;
  markerPattern?: string;
}
/** What each physical line is for umpp.pl: the first line of a command, a continuation of one, or not a command. */
export function classifyLines(lines: string[], rules: UmppRules = {}): LineKind[] {
  const n = lines.length;
  const kind: LineKind[] = new Array(n).fill('skip');
  let inBlock = false;
  let defCont = false;
  let prev = 'skip' as LineKind;
  const hashLead = rules.strictAdam ? '' : '[ \\t]*';
  const reHash = new RegExp(`^${hashLead}#`);
  for (let i = 0; i < n; i++) {
    const line = lines[i].replace(/\r$/, '');
    let k: LineKind = 'skip';
    if (inBlock) {
      if (line.includes('@@/')) inBlock = false;
    } else if (defCont) {
      defCont = line.endsWith('\\');
    } else {
      const m = reDirective.exec(line);
      const kw = m && !(rules.strictAdam && m[1] !== '') ? m[3] : '';
      if (m && KEYWORDS.has(kw) && !(rules.strictAdam && m[2] !== '')) {
        if (kw === 'define' && line.endsWith('\\')) defCont = true;
      } else if (markerUser(line, rules.markerPattern) !== null) {
        /* user marker */
      } else if (reHash.test(line) && !(!rules.strictAdam && /^[ \t]*#[0-9]+/.test(line))) {
        /* # comment */
      } else if (/^@@/.test(line) || line.trim() === '' || line.trim() === '-') {
        /* @@ comment, blank, separator */
      } else if (line.includes('/@@')) {
        const s = line.lastIndexOf('/@@');
        if (line.indexOf('@@/', s) < 0) inBlock = true;
      } else if (/^[ \t]/.test(line)) {
        k = prev === 'head' || prev === 'cont' ? 'cont' : 'skip';
      } else k = 'head';
    }
    kind[i] = k;
    prev = k;
  }
  // a command using a trailing backslash is joined by umpp.pl in ways the formatter does not model: leave it and what it joins
  for (let i = 0; i < n; i++) {
    const at = (x: number): LineKind => kind[x];
    if (at(i) === 'skip' || !lines[i].replace(/\r$/, '').endsWith('\\')) continue;
    let a = i;
    while (a > 0 && at(a) === 'cont') a--;
    let b = i;
    while (b + 1 < n && at(b + 1) === 'cont') b++;
    for (let j = a; j <= b; j++) kind[j] = 'skip';
    for (let j = b + 1; j < n && lines[j - 1].replace(/\r$/, '').endsWith('\\'); j++) kind[j] = 'skip';
  }
  for (let i = 1; i < n; i++) if (kind[i] === 'cont' && kind[i - 1] === 'skip') kind[i] = 'skip';
  return kind;
}

/** Why an expanded/collapsed command could not stay in an UMPP source, or null when it can. */
function unsafeForUmpp(out: string[]): string | null {
  for (let i = 0; i < out.length; i++) {
    const l = out[i];
    if (l.trim() === '') return 'a blank line would end the command';
    if (i > 0 && !/^[ \t]/.test(l)) return 'a continuation line would not be indented';
    if (i > 0 && /^[ \t]*#(?![0-9])/.test(l)) return 'a continuation line would start with # and be read as a comment';
    if (i === 0 && /^[ \t]/.test(l)) return 'the command would not start at column 0';
    if (/\\$/.test(l) || l.includes('/@@')) return 'it would end a line with a backslash or open a comment';
  }
  return null;
}


/** The planner's rules for an UMPP source read with `rules`. */
export const umppRegionRules = (rules: UmppRules = {}): RegionRules => ({
  classify: (lines) => classifyLines(lines, rules),
  unsafe: unsafeForUmpp,
});
