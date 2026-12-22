// SPDX-License-Identifier: GPL-3.0-or-later
// The exits bar above the input line: wpmu.ui.bar.set(id, {title, order, items}). Keeps what is on the bar,
// calls set only when the buttons change, clears it, and does nothing on a front end without the bar.
import { MAX_ITEMS } from "./view.js";

export const BAR_ID = "waypoint-room.exits";

const unavailable = (e) => /not available/i.test(String((e && e.message) || e || ""));

/**
 * `bar()` returns the host's wpmu.ui.bar or undefined; `send(line)` sends a line as typed; `log(level, text)`.
 * Returns { sync(exits, on), clear(), dead() }.
 */
export function createBar({ bar, send, log = () => {} }) {
  let key = null;      // signature of what is on the bar now, null when nothing is
  let gone = false;    // the front end has no bar: never asked again

  function fail(e) {
    if (unavailable(e)) { gone = true; key = null; return; }
    log("warn", "exits bar: " + ((e && e.message) || e));
  }
  function guard(fn) {
    if (gone) return;
    const b = bar();
    if (!b) { gone = true; return; }
    try {
      const r = fn(b);
      if (r && typeof r.then === "function") r.then(undefined, fail);
      else if (typeof r === "string" && unavailable(r)) fail(r);
      else if (r && typeof r === "object" && r.error) fail(r.error);
    } catch (e) { fail(e); }
  }

  function clear() {
    if (key === null) return;
    key = null;
    guard((b) => b.remove(BAR_ID));
  }

  function sync(list, on) {
    if (!on || !list.length) { clear(); return; }
    const items = list.slice(0, MAX_ITEMS).map((x) => {
      const it = { id: x.id, label: x.label, run: () => {
        try { send(x.command); } catch (e) { log("warn", "not sent: " + ((e && e.message) || e)); }
      } };
      if (x.hint) it.hint = x.hint;
      if (x.disabled) it.disabled = true;
      return it;
    });
    const sig = JSON.stringify(list.slice(0, MAX_ITEMS).map((x) => [x.id, x.label, x.command, x.hint, x.disabled]));
    if (sig === key) return;
    key = sig;
    guard((b) => b.set(BAR_ID, { title: "Exits", order: 10, items }));
  }

  return { sync, clear, dead: () => gone };
}
