// SPDX-License-Identifier: GPL-3.0-or-later
// Colour codes in game text: removal (stripAnsi) and styled pieces (ansiRuns). Both read the same
// sequences, so the pieces always add up to the stripped text.
//
// A real ESC is not always what arrives: a GMCP body that went through a charset or a JSON hop can
// carry U+FFFD, U+FFFC, U+241B (the escape symbol), the 8-bit CSI U+009B, or literal text such as
// \u001b, \x1b, \033, \e or ^[ . Those stand-ins count as an introducer, but only in front of a
// colour-like sequence ("[1;34m"), so ordinary text is not eaten. A bare "[1;34m" with no introducer
// before it is plain text and is left alone.

export interface Run {
  text: string;
  fg?: number | string;
  bg?: number | string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  inverse?: boolean;
}

// groups: 1 params of a real CSI, 2 params of a stand-in CSI, 3 final of a stand-in CSI
const TOKEN = new RegExp(
  "(?:\\x1b\\[|\\u009b)([0-9;:?<=>]*)[ -\\/]*[@-~]" +                       // CSI after a real ESC or C1
  "|(?:\\x1b\\]|\\u009d)[^\\x07\\x1b\\u009c]*(?:\\x07|\\x1b\\\\|\\u009c)" +  // OSC, ended by BEL or ST
  "|(?:[\\u241b\\ufffd\\ufffc]|\\\\[uU]001[bB]|\\\\[xX]1[bB]|\\\\033|\\\\e|\\^\\[)\\[([0-9;:]*)([A-Za-z])" + // stand-ins
  "|\\x1b[ -\\/]*[0-~]",                                                      // ESC and one more character
  "g",
);

/** Walks s: plain stretches go to onText; an SGR sequence's params go to onSgr; others are dropped. */
function walk(s: string, onText: (t: string) => void, onSgr: (params: string) => void): void {
  let at = 0;
  TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(s)) !== null) {
    const seq = m[0];
    // a stand-in is believed only before SGR ("m") or some digits: "�[x" is text
    if (m[3] !== undefined && m[2] === "" && m[3] !== "m") { TOKEN.lastIndex = m.index + 1; continue; }
    if (m.index > at) onText(s.slice(at, m.index));
    at = m.index + seq.length;
    if (m[3] !== undefined) { if (m[3] === "m") onSgr(m[2]); }
    else if (m[1] !== undefined && seq.endsWith("m") && !/[?<=>]/.test(m[1])) onSgr(m[1]);
  }
  if (at < s.length) onText(s.slice(at));
}

/** Removes colour codes and other terminal sequences from a string. */
export function stripAnsi(s: string): string {
  if (s === "") return s;
  let out = "";
  walk(s, (t) => { out += t; }, () => {});
  return out;
}

const hex = (n: number) => (n < 16 ? "0" : "") + n.toString(16);
const byte = (v: number | undefined) => (v === undefined || !(v >= 0) ? -1 : v > 255 ? -1 : v);

type Style = { fg?: number | string; bg?: number | string; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; inverse?: boolean };

function applySgr(st: Style, raw: string): void {
  const p = raw === "" ? [0] : raw.split(/[;:]/).map((x) => (x === "" ? 0 : Number(x)));
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (!Number.isFinite(c)) continue;
    if (c === 0) { for (const k of Object.keys(st)) delete (st as Record<string, unknown>)[k]; }
    else if (c === 1) st.bold = true;
    else if (c === 2) st.dim = true;
    else if (c === 3) st.italic = true;
    else if (c === 4) st.underline = true;
    else if (c === 7) st.inverse = true;
    else if (c === 22) { delete st.bold; delete st.dim; }
    else if (c === 23) delete st.italic;
    else if (c === 24) delete st.underline;
    else if (c === 27) delete st.inverse;
    else if (c >= 30 && c <= 37) st.fg = c - 30;
    else if (c >= 90 && c <= 97) st.fg = c - 90 + 8;
    else if (c >= 40 && c <= 47) st.bg = c - 40;
    else if (c >= 100 && c <= 107) st.bg = c - 100 + 8;
    else if (c === 39) delete st.fg;
    else if (c === 49) delete st.bg;
    else if (c === 38 || c === 48) {
      const key = c === 38 ? "fg" : "bg";
      if (p[i + 1] === 5) {
        const n = byte(p[i + 2]);
        if (n >= 0) st[key] = n;
        i += 2;
      } else if (p[i + 1] === 2) {
        const [r, g, b] = [byte(p[i + 2]), byte(p[i + 3]), byte(p[i + 4])];
        if (r >= 0 && g >= 0 && b >= 0) st[key] = "#" + hex(r) + hex(g) + hex(b);
        i += 4;
      } else i += 1;
    }
  }
}

/**
 * The text as styled pieces, from its SGR colour codes. Every other sequence is dropped, and the
 * pieces' text joined is exactly stripAnsi(text). Returns [] when nothing in the text is styled.
 */
export function ansiRuns(text: string): Run[] {
  if (typeof text !== "string" || text === "") return [];
  const runs: Run[] = [];
  let st: Style = {}, styled = false, lastKey = "";
  walk(text, (t) => {
    const key = JSON.stringify(st), last = runs[runs.length - 1];
    if (last && key === lastKey) { last.text += t; return; }
    runs.push({ text: t, ...st });
    lastKey = key;
    if (key !== "{}") styled = true;
  }, (params) => applySgr(st, params));
  return styled ? runs : [];
}
