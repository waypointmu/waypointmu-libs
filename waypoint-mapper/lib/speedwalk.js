// SPDX-License-Identifier: GPL-3.0-or-later
// Typed speedwalks: "3n2e s", "2n (open gate) e", "u3ne". The whole text is parsed before
// anything is sent; a part that cannot be read refuses the lot.

const DIRS = ["ne", "nw", "se", "sw", "n", "e", "s", "w", "u", "d"];

export function parseSpeedwalk(text, max = 1000) {
  const out = [];
  const t = String(text);
  let i = 0;
  while (i < t.length) {
    if (/[\s,;]/.test(t[i])) { i++; continue; }
    const num = /^\d+/.exec(t.slice(i));
    let count = 1;
    if (num) { count = Number(num[0]); i += num[0].length; }
    if (count < 1) return { error: "a count must be 1 or more" };
    let cmd;
    if (t[i] === "(") {
      const end = t.indexOf(")", i);
      if (end < 0) return { error: "a ( has no closing )" };
      cmd = t.slice(i + 1, end).trim();
      if (!cmd) return { error: "empty ( )" };
      i = end + 1;
    } else {
      const rest = t.slice(i).toLowerCase();
      cmd = DIRS.find((d) => rest.startsWith(d));
      if (!cmd) return { error: `"${t.slice(i, i + 8)}" is not a direction` };
      i += cmd.length;
    }
    if (out.length + count > max) return { error: `more than ${max} steps` };
    for (let k = 0; k < count; k++) out.push(cmd);
  }
  return out.length ? { steps: out } : { error: "no steps" };
}
