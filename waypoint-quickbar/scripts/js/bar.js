// SPDX-License-Identifier: GPL-3.0-or-later
// The bar above the input line, through cairn's bar wrapper (or wpmu.ui.bar on a host without it). Calls set only when
// the spec changes, clears it, and does nothing on a front end without the bar.
const clip = (s, n) => { const t = String(s == null ? "" : s).trim(); return t.length <= n ? t : t.slice(0, n - 1) + "\u2026"; };

/** The plainest spec that still gives the player the bar: buttons with a clipped label, an id, a hint and disabled, nothing else. */
export function simplify(spec) {
  const items = [];
  for (const i of spec.items) {
    if (i.kind === "divider" || i.kind === "spacer") continue;
    items.push({ id: String(i.id).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 64) || "x", label: clip(i.label || "?", 24) || "?", ...(i.hint ? { hint: clip(i.hint, 120) } : {}), ...(i.disabled ? { disabled: true } : {}) });
  }
  const seen = new Set();
  return { title: "Quick actions", order: 0, items: items.filter((i) => !seen.has(i.id) && seen.add(i.id)).slice(0, 32) };
}

export const unavailable = (e) => /not available/i.test(String((e && e.message) || e || ""));
// a refusal of who may draw, not of what is drawn: the plain spec would be refused as well
const denied = (e) => /permission denied/i.test(String((e && e.message) || e || ""));

/** `bar()` returns { set(id, spec), remove(id) } or undefined; `log(level, text)`. Returns { sync(spec, run), clear(), dead() }. */
export function createBar({ bar, id, log = () => {} }) {
  let key = null, gone = false, warned = false;
  const fail = (e) => {
    if (unavailable(e)) { gone = true; key = null; return; }
    log("warn", "quick bar: " + ((e && e.message) || e));
  };
  const guard = (fn) => {
    if (gone) return;
    const b = bar();
    if (!b) { gone = true; return; }
    try {
      const r = fn(b);
      if (r && typeof r.then === "function") r.then(undefined, fail);
      else if (r && typeof r === "object" && r.error) fail(r.error);
    } catch (e) { fail(e); }
  };
  return {
    /** `run(itemId)` is called for a click on a button of the spec. */
    sync(spec, run) {
      const sig = JSON.stringify(spec);
      if (sig === key) return;
      key = sig;
      const items = spec.items.map((i) => (i.kind === "divider" || i.kind === "spacer" ? i : { ...i, run: () => run(i.id) }));
      const retry = (b, e) => {
        // the shell refused the spec: never leave the row blank. Say so once and draw the plain version.
        if (!warned) { warned = true; log("warn", "quick bar: the shell refused the bar (" + ((e && e.message) || e) + "); drawing the plain one"); }
        const plain = simplify(spec);
        const by = new Map(items.map((i) => [String(i.id).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 64), i]));
        try { return b.set(id, { ...plain, items: plain.items.map((i) => ({ ...i, run: () => run((by.get(i.id) || i).id) })) }); } catch (e2) { fail(e2); }
      };
      guard((b) => {
        try {
          const r = b.set(id, { ...spec, items });
          if (r && typeof r.then === "function") return r.then(undefined, (e) => (unavailable(e) || denied(e) ? fail(e) : retry(b, e)));
          if (r && typeof r === "object" && r.error && !unavailable(r.error) && !denied(r.error)) return retry(b, r.error);
          return r;
        } catch (e) {
          if (unavailable(e) || denied(e)) throw e;
          return retry(b, e);
        }
      });
    },
    clear() { if (key === null) return; key = null; guard((b) => b.remove(id)); },
    dead: () => gone,
  };
}
