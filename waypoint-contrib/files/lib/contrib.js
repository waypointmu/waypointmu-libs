// SPDX-License-Identifier: GPL-3.0-or-later
// waypoint-contrib: a package contributes a SECTION (a few items with ids, an order, a title, a hot state) to a POINT
// that another package owns (the Quick Actions Bar owns "c/waypointmu/waypoint-quickbar/section"). It rides on the
// world's event bus (wpmu.events.raise / on, which every package realm of a world shares), so it needs no permission
// of its own and no engine hook, and works in the same way for any package that owns a surface.
//
//   provider:  const h = provide(POINT, "exits", { title: "Exits", order: 10, items: [{ id, label, command | run, ... }] });
//              h.update(section); h.remove();
//   consumer:  const w = watch(POINT, (sections) => draw(sections)); w.list(); w.stop();
//
// Messages (event names "contrib:<point>:<kind>", one JSON-able argument each):
//   set    provider -> consumers  { provider, id, section }   the whole section, sent on every change and on hello
//   remove provider -> consumers  { provider, id }
//   hello  consumer -> providers  {}                          "send me everything you have" (a consumer that starts late)
//   here   consumer -> providers  {}                          "a consumer of this point exists" (also the answer to probe)
//   probe  provider -> consumers  {}                          "is there a consumer?" (a provider that has a fallback of its own asks)
//   gone   consumer -> providers  {}                          a consumer that stops cleanly says so (a disabled package cannot)
//   act    consumer -> providers  { provider, id, item }      an item without `command` was clicked: its `run` runs here
// A function (`run`) never leaves its package: only the item id travels, and the click comes back as `act`.
// Isolation: every callback is called inside try/catch; a provider that throws loses nothing but its own section, a
// consumer callback that throws is skipped for that message. A section that is malformed is refused and logged.
// Trust: the provider name in a message is the package that says so; the engine does not yet check it (see README,
// "What is enforced"). The consumer therefore only draws what passes `validSection` and never runs provider code.

const POINT_RE = /^(?:dev|mu|srv|c)\/[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._-]*$/;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ITEM_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const MAX_ITEMS = 24;
const MAX_SECTIONS = 16;
const ROLES = new Set(["primary", "secondary", "ghost", "danger"]);
const DIRS = new Set(["n", "ne", "e", "se", "s", "sw", "w", "nw", "u", "d", "in", "out"]);
const HUES = new Set(["accent", "tertiary", "quaternary", "ok", "warn", "danger"]);

const ev = (point, kind) => "contrib:" + point + ":" + kind;
const text = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, "").trim().slice(0, max) : "");

export function validPoint(point) { return typeof point === "string" && POINT_RE.test(point); }

/**
 * Cleans one item of a section, or null when it is not one. Kept: id, label (1-24), icon (<=32), hint (<=120), group,
 * role, hue, active, disabled, dir (a standard direction n ne e se s sw w nw u d in out: the bar draws it as a compass
 * arrow), command (<=200: what is sent to the game), kind divider.
 */
export function cleanItem(it) {
  if (!it || typeof it !== "object" || !ITEM_ID_RE.test(String(it.id || ""))) return null;
  if (it.kind === "divider") return { id: it.id, kind: "divider" };
  const label = text(it.label, 24);
  if (!label) return null;
  const out = { id: it.id, label };
  const icon = text(it.icon, 32), hint = text(it.hint, 120), command = text(it.command, 200);
  if (icon) out.icon = icon;
  if (hint) out.hint = hint;
  if (command) out.command = command;
  if (typeof it.group === "string" && ITEM_ID_RE.test(it.group)) out.group = it.group;
  if (ROLES.has(it.role)) out.role = it.role;
  if (HUES.has(it.hue)) out.hue = it.hue;
  if (typeof it.dir === "string" && DIRS.has(it.dir)) out.dir = it.dir;
  if (it.active) out.active = true;
  if (it.disabled) out.disabled = true;
  return out;
}

/** The checked form of a section ({title, order, caption?, items}) or null. Functions are removed (they never travel). */
export function validSection(s) {
  if (!s || typeof s !== "object" || !Array.isArray(s.items)) return null;
  const items = [], seen = new Set();
  for (const raw of s.items.slice(0, MAX_ITEMS)) {
    const it = cleanItem(raw);
    if (!it || seen.has(it.id)) continue;
    seen.add(it.id);
    items.push(it);
  }
  const order = Number.isFinite(s.order) ? Math.max(-1e6, Math.min(1e6, s.order)) : 0;
  const out = { title: text(s.title, 40), order, items };
  const caption = text(s.caption, 120);
  if (caption) out.caption = caption;
  return out;
}

/** The api of a host: wpmu.events, wpmu.log. Replaceable for tests. */
function host(h) { return h || (typeof wpmu !== "undefined" ? wpmu : null); }

function safe(h, what, fn, arg) {
  try { fn(arg); } catch (e) {
    try { h.log && h.log.warn && h.log.warn("waypoint-contrib: " + what + ": " + ((e && e.message) || e)); } catch (_) { /* nothing */ }
  }
}

/**
 * Provides a section to `point`. `section.items[].run` (function) or `.command` (string) say what a click does.
 * Returns { update(section), remove(), id }. It answers every `hello` by sending the section again.
 */
export function provide(point, id, section, opts = {}) {
  const h = host(opts.host);
  if (!validPoint(point)) throw new Error("waypoint-contrib: point " + JSON.stringify(point) + " is <kind>/<owner>/<package>/<name>");
  if (!ID_RE.test(String(id))) throw new Error("waypoint-contrib: section id: letters, digits . _ -, up to 64");
  const provider = String(opts.provider || (h && h.pkg && h.pkg.id) || "unknown");
  let runs = new Map();
  let current = null;
  let gone = false;

  const send = () => {
    if (gone || !current) return;
    safe(h, "set", () => h.events.raise(ev(point, "set"), { provider, id, section: current }));
  };
  const take = (s) => {
    const clean = validSection(s);
    if (!clean) throw new Error("waypoint-contrib: a section is {title, order?, items: [{id, label, command | run}]}");
    const r = new Map();
    for (const raw of s.items) if (raw && typeof raw.run === "function" && clean.items.some((i) => i.id === raw.id)) r.set(raw.id, raw.run);
    runs = r;
    current = clean;
  };
  take(section);

  let consumer = false;
  // onConsumer runs after provide() has returned: a consumer that answers the probe does so while provide() is still running, and a
  // callback that reaches the handle (const h = provide(...)) would otherwise meet it before it exists
  const tell = (there) => { if (typeof opts.onConsumer === "function") Promise.resolve().then(() => safe(h, "onConsumer", opts.onConsumer, there)); };
  const subHere = h.events.on(ev(point, "here"), () => {
    if (gone) return;
    const first = !consumer;
    consumer = true;
    send();
    if (first) tell(true);
  });
  const subGone = h.events.on(ev(point, "gone"), () => {
    if (gone || !consumer) return;
    consumer = false;
    tell(false);
  });
  const subHello = h.events.on(ev(point, "hello"), () => send());
  const subAct = h.events.on(ev(point, "act"), (m) => {
    if (gone || !m || m.provider !== provider || m.id !== id) return;
    const fn = runs.get(m.item);
    if (fn) safe(h, "run " + m.item, fn);
  });
  send();
  safe(h, "probe", () => h.events.raise(ev(point, "probe"), {}));

  return {
    id,
    /** Is a package watching this point (it answered probe or said here)? A provider with a fallback of its own checks. */
    consumer: () => consumer,
    update(s) { take(s); send(); },
    remove() {
      if (gone) return;
      gone = true;
      try { h.events.off(subHello); h.events.off(subAct); h.events.off(subHere); h.events.off(subGone); } catch (_) { /* nothing */ }
      safe(h, "remove", () => h.events.raise(ev(point, "remove"), { provider, id }));
    },
  };
}

/**
 * Watches `point`. cb(sections) gets the sorted list ({provider, id, title, order, items, caption?}) on every change.
 * `send(command)` is how an item with a `command` is run: the consumer's own send. Returns { list(), stop(), click(section, itemId, send) }.
 */
export function watch(point, cb, opts = {}) {
  const h = host(opts.host);
  if (!validPoint(point)) throw new Error("waypoint-contrib: point " + JSON.stringify(point) + " is <kind>/<owner>/<package>/<name>");
  const accept = typeof opts.accept === "function" ? opts.accept : () => true;
  const by = new Map();
  const list = () => [...by.values()].sort((a, b) => a.order - b.order || (a.provider + "/" + a.id < b.provider + "/" + b.id ? -1 : 1));
  const changed = () => safe(h, "watch callback", cb, list());

  const subSet = h.events.on(ev(point, "set"), (m) => {
    if (!m || typeof m.provider !== "string" || !ID_RE.test(String(m.id)) || !accept(m.provider, m.id)) return;
    const s = validSection(m.section);
    if (!s) { safe(h, "refused a section of " + m.provider, () => { throw new Error("malformed section " + m.id); }); return; }
    const key = m.provider + "\u0000" + m.id;
    if (!by.has(key) && by.size >= MAX_SECTIONS) return;
    by.set(key, { provider: m.provider, id: m.id, ...s });
    changed();
  });
  const subRemove = h.events.on(ev(point, "remove"), (m) => {
    if (m && by.delete(m.provider + "\u0000" + m.id)) changed();
  });
  const subProbe = h.events.on(ev(point, "probe"), () => safe(h, "here", () => h.events.raise(ev(point, "here"), {})));
  safe(h, "here", () => h.events.raise(ev(point, "here"), {}));
  safe(h, "hello", () => h.events.raise(ev(point, "hello"), {}));

  return {
    list,
    stop() { try { h.events.off(subSet); h.events.off(subRemove); h.events.off(subProbe); h.events.raise(ev(point, "gone"), {}); } catch (_) { /* nothing */ } by.clear(); },
    /** Runs an item of a listed section: its command goes through `send`, otherwise the provider is asked to run it. */
    click(section, itemId, send) {
      const it = section.items.find((i) => i.id === itemId);
      if (!it || it.disabled) return;
      if (it.command && typeof send === "function") safe(h, "send", send, it.command);
      else if (!it.command) safe(h, "act", () => h.events.raise(ev(point, "act"), { provider: section.provider, id: section.id, item: itemId }));
    },
  };
}
