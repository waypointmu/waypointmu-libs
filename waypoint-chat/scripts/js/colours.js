// SPDX-License-Identifier: GPL-3.0-or-later
// One colour and style parser for chat lines: turns a string as games send it into plain text plus styled runs
// {text, fg, bg, bold, dim, italic, underline, blink, inverse, strike}. Handles ANSI SGR (16 colours, xterm 256, truecolor,
// semicolon and colon forms), HTML, Pueblo and MXP colour markup (decoded, never passed on as markup), and mIRC codes some
// bridges forward. fg and bg are an ANSI/xterm index 0-255 or "#rrggbb": the client maps indices through the theme's
// palette, as for the main text. Pure; no host calls.

export const MAX_TEXT = 8192, MAX_RUNS = 256;
export const MODES = ["keep", "adapt", "mono"];

const NAMED = { black: "#000000", maroon: "#800000", green: "#008000", olive: "#808000", navy: "#000080", purple: "#800080", teal: "#008080",
  silver: "#c0c0c0", gray: "#808080", grey: "#808080", red: "#ff0000", lime: "#00ff00", yellow: "#ffff00", blue: "#0000ff", fuchsia: "#ff00ff",
  magenta: "#ff00ff", aqua: "#00ffff", cyan: "#00ffff", white: "#ffffff", orange: "#ffa500", pink: "#ffc0cb", brown: "#a52a2a", gold: "#ffd700" };
const IRC = ["#ffffff", "#000000", "#00007f", "#009300", "#ff0000", "#7f0000", "#9c009c", "#fc7f00", "#ffff00", "#00fc00", "#009393", "#00ffff", "#0000fc", "#ff00ff", "#7f7f7f", "#d2d2d2"];
const ENT = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " };
const TAGS = new Set(["font", "span", "b", "i", "u", "s", "strike", "strong", "em", "color", "c", "bold", "italic", "underline", "high", "h", "br", "p", "a", "send", "nobr"]);

/** The colour of a CSS-ish word: "#rgb", "#rrggbb", "rgb(r,g,b)" or a name; else undefined. */
export function cssColour(v) {
  const s = String(v || "").trim().toLowerCase();
  let m;
  if ((m = /^#([0-9a-f]{3})$/.exec(s))) return "#" + [...m[1]].map((c) => c + c).join("");
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if ((m = /^rgb\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)$/.exec(s))) return "#" + [m[1], m[2], m[3]].map((n) => Math.min(255, +n).toString(16).padStart(2, "0")).join("");
  return NAMED[s];
}

const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
  if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 && n !== 0x1b ? String.fromCodePoint(n) : ""; }
  return ENT[e.toLowerCase()] ?? all;
});

const blank = () => ({ fg: undefined, bg: undefined, bold: false, dim: false, italic: false, underline: false, blink: false, inverse: false, strike: false });

function sgr(st, params) {
  // colon forms: 38:2::r:g:b, 38:2:r:g:b, 38:5:n become the semicolon list
  const list = [];
  for (const p of params.length ? params : [""]) {
    if (p.includes(":")) { const a = p.split(":"); const head = a.shift(); list.push(head); if (a[0] === "2" && a.length >= 5) a.splice(1, 1); for (const x of a) list.push(x); } else list.push(p);
  }
  const num = list.map((p) => (p === "" ? 0 : Number(p)));
  for (let i = 0; i < num.length; i++) {
    const n = num[i];
    if (!Number.isFinite(n)) continue;
    if (n === 0) Object.assign(st, blank());
    else if (n === 1) st.bold = true;
    else if (n === 2) st.dim = true;
    else if (n === 3) st.italic = true;
    else if (n === 4) st.underline = true;
    else if (n === 5 || n === 6) st.blink = true;
    else if (n === 7) st.inverse = true;
    else if (n === 9) st.strike = true;
    else if (n === 22) { st.bold = false; st.dim = false; }
    else if (n === 23) st.italic = false;
    else if (n === 24) st.underline = false;
    else if (n === 25) st.blink = false;
    else if (n === 27) st.inverse = false;
    else if (n === 29) st.strike = false;
    else if (n >= 30 && n <= 37) st.fg = n - 30;
    else if (n === 39) st.fg = undefined;
    else if (n >= 40 && n <= 47) st.bg = n - 40;
    else if (n === 49) st.bg = undefined;
    else if (n >= 90 && n <= 97) st.fg = n - 90 + 8;
    else if (n >= 100 && n <= 107) st.bg = n - 100 + 8;
    else if (n === 38 || n === 48) {
      const key = n === 38 ? "fg" : "bg";
      if (num[i + 1] === 5 && Number.isFinite(num[i + 2])) { st[key] = Math.max(0, Math.min(255, num[i + 2])); i += 2; }
      else if (num[i + 1] === 2 && num.length >= i + 5 && [2, 3, 4].every((k) => Number.isFinite(num[i + k]))) {
        st[key] = "#" + [2, 3, 4].map((k) => Math.max(0, Math.min(255, num[i + k])).toString(16).padStart(2, "0")).join(""); i += 4;
      } else break;   // truncated: the rest of the sequence is not guessed at
    }
  }
}

function tag(st, stack, raw) {
  const m = /^<\s*(\/?)\s*([a-z][a-z0-9]*)\b([^>]*)>$/i.exec(raw);
  if (!m || !TAGS.has(m[2].toLowerCase())) return false;
  const close = m[1] === "/", name = m[2].toLowerCase(), attrs = m[3];
  const attr = (k) => { const a = new RegExp("\\b" + k + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>\"']+))", "i").exec(attrs); return a ? a[1] ?? a[2] ?? a[3] : undefined; };
  if (close) {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].name === name) { const [top] = stack.splice(i); Object.assign(st, top.saved); break; }
    return true;
  }
  if (name === "br" || name === "p" || name === "nobr" || name === "a" || name === "send") return true;
  const saved = { ...st };
  if (name === "b" || name === "strong" || name === "bold" || name === "high" || name === "h") st.bold = true;
  else if (name === "i" || name === "em" || name === "italic") st.italic = true;
  else if (name === "u" || name === "underline") st.underline = true;
  else if (name === "s" || name === "strike") st.strike = true;
  else {
    // font color=, span style="color:...; background-color:...", MXP <color fore=... back=...> and <c fore=... back=...>
    const style = attr("style") || "";
    const css = (k) => { const q = new RegExp("(?:^|;)\\s*" + k + "\\s*:\\s*([^;]+)", "i").exec(style); return q ? cssColour(q[1]) : undefined; };
    const fg = cssColour(attr("color") || attr("fore") || attr("fg") || "") ?? css("color"), bg = cssColour(attr("back") || attr("bgcolor") || "") ?? css("background(?:-color)?");
    if (fg) st.fg = fg;
    if (bg) st.bg = bg;
    if (/font-weight\s*:\s*(?:bold|[6-9]00)/i.test(style)) st.bold = true;
    if (/font-style\s*:\s*italic/i.test(style)) st.italic = true;
    if (/text-decoration[^;]*underline/i.test(style)) st.underline = true;
  }
  stack.push({ name, saved });
  return true;
}

/**
 * Parses a line. Returns { plain, runs } where runs are { text, fg?, bg?, bold, dim, italic, underline, blink, inverse, strike }
 * with the same style merged into one run. `mode`: "keep"/"adapt" give the game's colours (the client adapts them to the theme),
 * "mono" drops fg and bg. `boldBright` turns bold 0-7 foregrounds into 8-15.
 */
export function parse(input, { mode = "keep", boldBright = false } = {}) {
  let s = String(input ?? "");
  if (s.length > MAX_TEXT) s = s.slice(0, MAX_TEXT);
  const st = blank(), stack = [], runs = [];
  let plain = "", buf = "";
  const flush = () => {
    if (!buf) return;
    const style = { ...st };
    if (boldBright && style.bold && typeof style.fg === "number" && style.fg < 8) style.fg += 8;
    if (mode === "mono") { style.fg = undefined; style.bg = undefined; }
    const last = runs[runs.length - 1];
    const same = last && ["fg", "bg", "bold", "dim", "italic", "underline", "blink", "inverse", "strike"].every((k) => last[k] === style[k]);
    if (same) last.text += buf; else runs.push({ text: buf, ...style });
    plain += buf; buf = "";
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\x1b") {
      const m = /^\x1b\[([0-9;:]*)m/.exec(s.slice(i, i + 80));
      if (m) { flush(); sgr(st, m[1] === "" ? [] : m[1].split(";")); i += m[0].length - 1; continue; }
      const other = /^\x1b(?:\[[0-9;:?<=>]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\-_])/.exec(s.slice(i, i + 200));
      i += other ? other[0].length - 1 : 0;   // any other escape sequence, or a stray ESC, is dropped
      continue;
    }
    if (c === "\x03") {   // mIRC: ^C fg[,bg]; a bare ^C ends colour
      const m = /^\x03(\d{1,2})?(?:,(\d{1,2}))?/.exec(s.slice(i, i + 8));
      flush();
      if (m && m[1] !== undefined) { st.fg = IRC[Number(m[1]) % 16]; if (m[2] !== undefined) st.bg = IRC[Number(m[2]) % 16]; } else { st.fg = undefined; st.bg = undefined; }
      i += (m ? m[0].length : 1) - 1; continue;
    }
    if (c === "\x02") { flush(); st.bold = !st.bold; continue; }
    if (c === "\x1f") { flush(); st.underline = !st.underline; continue; }
    if (c === "\x1d") { flush(); st.italic = !st.italic; continue; }
    if (c === "\x16") { flush(); st.inverse = !st.inverse; continue; }
    if (c === "\x0f") { flush(); Object.assign(st, blank()); continue; }
    if (c === "<") {
      const j = s.indexOf(">", i);
      if (j > i && j - i <= 240 && /^<\s*\/?\s*[a-z]/i.test(s.slice(i, i + 4))) {
        const raw = s.slice(i, j + 1);
        flush();
        if (tag(st, stack, raw)) { i = j; continue; }
      }
    }
    if (c === "&") {
      const m = /^&(?:#x[0-9a-f]+|#\d+|[a-z]+);/i.exec(s.slice(i, i + 12));
      if (m) { const d = decode(m[0]); if (d !== m[0]) { buf += d; i += m[0].length - 1; continue; } }
    }
    if (c < " " && c !== "\t" && c !== "\n" && c !== "\r") continue;   // other control bytes are not text
    buf += c;
  }
  flush();
  if (runs.length > MAX_RUNS) return { plain, runs: [{ text: plain, ...blank() }] };
  return { plain, runs };
}

// --- contrast for the client's own palette mapping --------------------------------------------------------------

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);

/** Contrast ratio of two "#rrggbb" colours (1 to 21). */
export function contrast(a, b) {
  const la = lum(hex(a)), lb = lum(hex(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The foreground moved toward the theme's text colour until it reaches `min` against the panel, keeping its hue as far as it goes. */
export function adapt(fg, panel, text, min = 3) {
  if (contrast(fg, panel) >= min) return fg;
  const a = hex(fg), t = hex(text);
  for (let k = 1; k <= 20; k++) {
    const f = k / 20, c = "#" + a.map((v, i) => Math.round(v + (t[i] - v) * f).toString(16).padStart(2, "0")).join("");
    if (contrast(c, panel) >= min) return c;
  }
  return text;
}

/** The standard RGB of an xterm index (the 16 are the common VGA set; the cube and the greys are fixed). */
export function xtermRgb(n) {
  const base = ["#000000", "#cd0000", "#00cd00", "#cdcd00", "#0000ee", "#cd00cd", "#00cdcd", "#e5e5e5", "#7f7f7f", "#ff0000", "#00ff00", "#ffff00", "#5c5cff", "#ff00ff", "#00ffff", "#ffffff"];
  if (n < 16) return base[n];
  if (n >= 232) { const v = 8 + (n - 232) * 10; return "#" + v.toString(16).padStart(2, "0").repeat(3); }
  const k = n - 16, step = [0, 95, 135, 175, 215, 255];
  return "#" + [Math.floor(k / 36), Math.floor(k / 6) % 6, k % 6].map((i) => step[i].toString(16).padStart(2, "0")).join("");
}

/** Does any run carry colour or style? A plain line keeps no runs at all (its text says it all). */
export const styled = (runs) => runs.some((r) => r.fg !== undefined || r.bg !== undefined || r.bold || r.dim || r.italic || r.underline || r.blink || r.inverse || r.strike);
