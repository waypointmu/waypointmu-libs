// SPDX-License-Identifier: GPL-3.0-or-later
// Asking the game for information, read-only, when the player allows it. One generic helper: the per-family queries live in
// data/chat-families.json (probes). A probe sends `think WPMUBEGIN:<id>`, the family's command, `think WPMUEND:<id>`, and keeps
// only the lines between the markers (they are kept out of the main text). One in flight, a 3 second timeout after which nothing
// more is held back, a gap between probes and an hourly cap. No host calls.

export const BEGIN = "WPMUBEGIN", END = "WPMUEND", SOFT = "WPMUPROBE";
export const TIMEOUT = 3000, GAP = 5000, PER_HOUR = 20, MAX_LINES = 200;
export const POLICIES = ["ask", "always", "never"];
/**
 * Whether chat asks the game for its channel list by itself on connect, and the consent a world starts with: one entry per
 * game family (penn/cobra/tinymush are "mush" here, as in the data file). "ask" is the present default for all of them;
 * flipping a family to "always" is this one-line change. A policy the player saved for a world always wins.
 */
export const DEFAULT_CONSENT = { penn: "always", mush: "ask", mux: "ask", rhost: "ask" };
export const AUTO_FAMILIES = ["mush", "mux", "rhost"];   // the data file's families that have the channels query (penn and cobra use "mush")
export const KINDS = ["channels", "visible", "aliases", "who", "title", "version"];

const strip = (s) => String(s).replace(/[\r\n]+$/, "").replace(/\s+$/, "");

export function createProbe(policy = "ask") {
  let pol = POLICIES.includes(policy) ? policy : "ask";
  let inflight = null, lastSend = -1e9, sent = [], last = null, seq = 0;
  return {
    policy: () => pol,
    setPolicy(p) { if (POLICIES.includes(p)) pol = p; return pol; },
    busy: () => inflight !== null,
    /** Whether a probe of `kind` may be asked for now: { ok } or { ok: false, reason } ("ask" means the player must be asked first). */
    can(table, family, kind, now) {
      const spec = ((table.families || {})[family] || {}).probes?.[kind];
      if (!spec || (!spec.command && !spec.soft)) return { ok: false, reason: "no such query for this game" };
      if (pol === "never") return { ok: false, reason: "chat is not allowed to ask the game" };
      if (inflight) return { ok: false, reason: "a question is still being answered" };
      sent = sent.filter((t) => now - t < 3600000);
      if (sent.length >= PER_HOUR) return { ok: false, reason: "asked too often this hour" };
      if (now - lastSend < GAP) return { ok: false, reason: "asked a moment ago" };
      return { ok: true, ask: pol === "ask" };
    },
    /** Begins a probe (after `can`, and after the player agreed when it said ask): the three lines to send, in order. */
    start(table, family, kind, now, { command = false } = {}) {
      const spec = ((table.families || {})[family] || {}).probes?.[kind];
      const id = String(++seq);
      lastSend = now; sent.push(now);
      // a softcode expression answers in one line (the preferred way); the plain command, between markers, is the fallback
      if (spec.soft && !command) {
        inflight = { id, kind, at: now, single: true, lines: [], spec };
        return ["think " + SOFT + ":" + id + ":[" + spec.soft.expr + "]"];
      }
      inflight = { id, kind, at: now, begun: false, lines: [], spec };
      return ["think " + BEGIN + ":" + id, spec.command, "think " + END + ":" + id];
    },
    /**
     * A plain line from the game. { gag } says whether to keep it out of the main text; { done } is set with { kind, lines } when
     * the END marker arrived. Lines before BEGIN, and any line once nothing is in flight, are never held back.
     */
    feed(line) {
      if (!inflight) return { gag: false };
      const t = strip(line);
      if (inflight.single) {
        const pre = SOFT + ":" + inflight.id + ":";
        if (!t.startsWith(pre)) return { gag: false };
        const payload = t.slice(pre.length), error = /^#-\d/.test(payload.trim());
        const done = { kind: inflight.kind, lines: [payload], soft: true, error };
        last = { kind: inflight.kind, at: inflight.at, result: error ? "the game refused: " + payload.trim() : "answered" };
        inflight = null;
        return { gag: true, done };
      }
      if (!inflight.begun) {
        if (t === BEGIN + ":" + inflight.id) { inflight.begun = true; return { gag: true }; }
        return { gag: false };
      }
      if (t === END + ":" + inflight.id) {
        const done = { kind: inflight.kind, lines: inflight.lines };
        last = { kind: inflight.kind, at: inflight.at, result: inflight.lines.length + " line(s)" };
        inflight = null;
        return { gag: true, done };
      }
      // only what looks like the answer is held back: a chat line that arrives in between is shown as usual
      const q = inflight.spec.parser;
      const mine = !q || (q.skip || []).some((r) => new RegExp(r).test(t)) || (q.re && new RegExp(q.re).test(t)) || !t.trim();
      if (!mine) return { gag: false };
      if (inflight.lines.length < MAX_LINES) inflight.lines.push(t);
      return { gag: true };
    },
    /** A probe that did not finish in time is given up: everything shows again. True when one was dropped. */
    expire(now) {
      if (inflight && now - inflight.at >= TIMEOUT) { last = { kind: inflight.kind, at: inflight.at, result: "no answer" }; inflight = null; return true; }
      return false;
    },
    note(now = Date.now()) {
      if (!last) return "Nothing asked yet.";
      const s = Math.max(0, Math.round((now - last.at) / 1000));
      return "Last asked: " + last.kind + ", " + (s < 90 ? s + "s" : Math.round(s / 60) + " min") + " ago, " + last.result + ".";
    },
    cancel() { inflight = null; },
  };
}

function rows(parser, lines) {
  const skip = (parser.skip || []).map((s) => new RegExp(s)), re = parser.re ? new RegExp(parser.re) : null;
  const out = [];
  for (const l of lines) {
    if (!l.trim() || skip.some((r) => r.test(l))) continue;
    const m = re && re.exec(l);
    if (m && m.groups) out.push(m.groups);
  }
  return out;
}

/** The answer as data: channels [{name, users?, status?, alias?}], aliases [{alias, channel}], names [string], version {product, version}. */
export function parseProbe(table, family, kind, lines, soft = false) {
  const spec = ((table.families || {})[family] || {}).probes?.[kind];
  if (soft && spec && spec.soft) return parseSoft(spec.soft.shape, lines[0] || "");
  if (!spec || !spec.parser) return null;
  const g = rows(spec.parser, lines);
  if (kind === "channels" || kind === "visible") {
    if (lines.some((l) => /^CHAT: Channel list: /.test(l))) {   // PennMUSH /quiet form: names separated by commas
      return { channels: lines.flatMap((l) => (/^CHAT: Channel list: (.*)$/.exec(l) || [, ""])[1].split(/,\s*/).filter(Boolean)).map((name) => ({ name })) };
    }
    return { channels: g.map((r) => ({ name: String(r.channel).trim(), ...(r.users ? { users: Number(r.users) } : {}), ...(r.status ? { status: r.status.trim() } : {}) })) };
  }
  if (kind === "aliases") return { aliases: g.map((r) => ({ alias: r.alias, channel: String(r.channel).trim() })) };
  if (kind === "who") return { names: [...new Set(g.map((r) => String(r.name).trim()))] };
  if (kind === "version") { const r = lines.map((l) => new RegExp(spec.parser.re).exec(l)).find(Boolean); return { version: r && r.groups ? { product: r.groups.product, version: r.groups.version } : null }; }
  return { rows: g };
}

/** The one-line answer of a softcode probe, split on "|". "#-1 ..." is an error answer; an empty line is an empty list. */
export function parseSoft(shape, payload) {
  const p = String(payload).trim();
  if (/^#-\d/.test(p)) return { error: p };
  const items = p === "" ? [] : p.split("|").map((x) => x.trim()).filter(Boolean);
  const cut = (x, n) => { const out = []; let rest = x; for (let i = 0; i < n; i++) { const k = rest.lastIndexOf(":"); if (k < 0) return null; out.unshift(rest.slice(k + 1)); rest = rest.slice(0, k); } return [rest, ...out]; };
  const bad = (x) => /^#-\d/.test(x);
  if (shape === "channels3") return { channels: items.map((x) => cut(x, 2)).filter((a) => a && !bad(a[1]) && !bad(a[2])).map(([name, status, users]) => ({ name, status, users: Number(users) || 0 })) };
  if (shape === "channels") return { channels: items.filter((n) => !bad(n)).map((name) => ({ name })) };
  if (shape === "aliases") return { aliases: items.map((x) => cut(x, 1)).filter((a) => a && a[1] && !bad(a[1])).map(([channel, alias]) => ({ alias, channel })) };
  if (shape === "names") return { names: [...new Set(items.filter((n) => !bad(n)))] };
  return { items };
}

/** Channels you can see but have not joined: visible minus joined (names compared as the game spells them, case kept). */
export function joinable(visible, joined) {
  const have = new Set(joined.map((c) => c.name));
  return visible.filter((c) => !have.has(c.name));
}

/** The command that joins or leaves a channel, from the family's table: { line } or { needsAlias } for an alias-based game with none yet. */
export function joinLeave(fam, op, channel, alias = "") {
  const tpl = fam && fam[op];
  if (!tpl) return null;
  if (tpl.includes("{alias}") && !alias) return { needsAlias: true };
  return { line: tpl.split("{channel}").join(channel).split("{alias}").join(alias) };
}

/**
 * The consent a world starts with. `textFamily` is the codebase ("penn", "mush", "mux", "rhost"), `saved` what the world stored.
 * A player's choice wins; a stored "ask" without askChosen is just the old default written back, so the family's default applies.
 * { policy, chosen }.
 */
export function startPolicy(textFamily, family, saved) {
  const s = saved && POLICIES.includes(saved.ask) ? saved.ask : "";
  if (s && (s !== "ask" || saved.askChosen === true)) return { policy: s, chosen: true };
  return { policy: DEFAULT_CONSENT[textFamily] || DEFAULT_CONSENT[family] || "ask", chosen: false };
}

/** Whether to ask for the channel list on connect: { run, ask? } or { run: false, reason }. Never in an OOB world, never for a family without the query. */
export function autoChannels(probe, table, family, { oob = false, now = 0 } = {}) {
  if (oob) return { run: false, reason: "the game sends its chat itself" };
  if (!AUTO_FAMILIES.includes(family)) return { run: false, reason: "no channel list query for this game" };
  const c = probe.can(table, family, "channels", now);
  return c.ok ? { run: true, ask: c.ask } : { run: false, reason: c.reason };
}

/** The channel names a parsed channels answer holds (a list, or for TinyMUX the channels it has aliases for), or null when it holds none. */
export function channelNames(res) {
  if (!res || res.error) return null;
  const names = res.channels ? res.channels.map((c) => c.name) : res.aliases ? res.aliases.map((a) => a.channel) : [];
  const out = [...new Set(names.map((n) => String(n).trim()).filter(Boolean))];
  return out.length ? out : null;
}
