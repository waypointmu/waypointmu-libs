// SPDX-License-Identifier: GPL-3.0-or-later
// The bar above the input line, through cairn's bar wrapper (or wpmu.ui.bar on a host without it). Calls set only when
// the spec changes, clears it, and does nothing on a front end without the bar.
export const unavailable = (e) => /not available/i.test(String((e && e.message) || e || ""));

/** `bar()` returns { set(id, spec), remove(id) } or undefined; `log(level, text)`. Returns { sync(spec, run), clear(), dead() }. */
export function createBar({ bar, id, log = () => {} }) {
  let key = null, gone = false;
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
      guard((b) => b.set(id, { ...spec, items }));
    },
    clear() { if (key === null) return; key = null; guard((b) => b.remove(id)); },
    dead: () => gone,
  };
}
