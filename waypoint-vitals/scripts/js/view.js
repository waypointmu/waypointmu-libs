// SPDX-License-Identifier: GPL-3.0-or-later
// What the vitals window shows, worked out from the layout-core model. No host calls: tested with node.

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[,%\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};

export function commas(n) {
  const s = String(Math.round(n));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function pick(keys, ...bags) {
  for (const k of keys) {
    for (const b of bags) {
      const v = b && b[k];
      if (v !== null && v !== undefined && v !== "" && typeof v !== "object") return v;
    }
  }
  return null;
}

/** ok, warn or alert by how full a health bar is. */
export function healthTone(value, max) {
  if (!max || value === null) return "ok";
  const f = value / max;
  return f <= 0.25 ? "alert" : f <= 0.5 ? "warn" : "ok";
}

const BARS = [
  { key: "hp", max: "maxHp", label: "HP", tone: null },
  { key: "mp", max: "maxMp", label: "Mana", tone: "accent" },
  { key: "mv", max: "maxMv", label: "Moves", tone: "dim" },
];

export function bars(v) {
  const out = [];
  if (!v) return out;
  for (const b of BARS) {
    const value = num(v[b.key]);
    if (value === null) continue;
    let max = num(v[b.max]);
    if (max !== null && max <= 0) max = null;
    out.push({ key: b.key, label: b.label, value, max, tone: b.tone || healthTone(value, max) });
  }
  return out;
}

export function barText(value, max) {
  return max === null ? commas(value) : commas(value) + " / " + commas(max);
}

export function statusLines(status, vitals) {
  if (!status) return { name: "", line: "" };
  const x = status.extra || {}, vx = (vitals && vitals.extra) || {};
  const who = [status.race, status.class].filter(Boolean).join(" ");
  const name = [status.name, who].filter(Boolean).join(", ");
  const parts = [];
  if (status.level !== null && status.level !== undefined) parts.push("Level " + status.level);
  const xp = num(pick(["xp", "exp", "experience"], x, vx));
  const tnl = num(pick(["tnl", "nl"], x, vx));
  if (xp !== null) parts.push(commas(xp) + " xp");
  else if (tnl !== null) parts.push(commas(tnl) + " to level");
  const gold = num(pick(["gold", "money", "coins"], x, vx));
  if (gold !== null) parts.push(commas(gold) + " gold");
  const state = status.position || pick(["state", "status"], x);
  if (state && !/^\d+$/.test(String(state))) parts.push(String(state));
  return { name, line: parts.join("  ·  ") };
}

/** The header: who the character is, apart from the numbers. Null when the game names nobody. */
export function header(status, vitals) {
  if (!status) return null;
  const x = status.extra || {}, vx = (vitals && vitals.extra) || {};
  const name = status.name ? String(status.name) : "";
  const sub = [status.race, status.class].filter(Boolean).join(" ");
  const level = status.level !== null && status.level !== undefined ? String(status.level) : "";
  const chips = [];
  const gold = num(pick(["gold", "money", "coins"], x, vx));
  if (gold !== null) chips.push(commas(gold) + " gold");
  const state = status.position || pick(["state", "status"], x);
  if (state && !/^\d+$/.test(String(state))) chips.push(String(state));
  if (!name && !sub && !level && !chips.length) return null;
  return { name, sub, level, chips };
}

/** Experience: a bar when the game says how far the next level is, else what it does say. */
export function experience(status, vitals) {
  if (!status) return null;
  const x = status.extra || {}, vx = (vitals && vitals.extra) || {};
  const xp = num(pick(["xp", "exp", "experience"], x, vx));
  const max = num(pick(["maxxp", "xpmax", "maxexp", "expmax"], x, vx));
  const tnl = num(pick(["tnl", "nl"], x, vx));
  const per = num(pick(["perlevel", "maxtnl", "tnlmax"], x, vx));
  if (xp !== null && max !== null && max > 0) return { value: xp, max, text: commas(xp) + " / " + commas(max) };
  if (tnl !== null && per !== null && per > 0) return { value: Math.max(0, per - tnl), max: per, text: commas(tnl) + " to level" };
  if (xp !== null) return { value: null, max: null, text: commas(xp) + " xp" };
  if (tnl !== null) return { value: null, max: null, text: commas(tnl) + " to level" };
  return null;
}

export function target(status) {
  if (!status || !status.enemy) return null;
  let pct = num(status.enemyPct);
  if (pct !== null) pct = Math.max(0, Math.min(100, pct));
  return { name: String(status.enemy), pct };
}

export function cards(group) {
  if (!group || !Array.isArray(group.members)) return [];
  return group.members.filter((m) => m && m.name).map((m) => {
    const lead = group.leader && String(group.leader).toLowerCase() === String(m.name).toLowerCase();
    const detail = [];
    if (m.level !== null && m.level !== undefined) detail.push("lv " + m.level);
    if (lead) detail.push("leader");
    if (m.here === false) detail.push("elsewhere");
    return { name: String(m.name), detail: detail.join("  ·  "), away: m.here === false, bars: bars(m) };
  });
}

/** Everything the window draws, or null when the game has sent nothing worth a window. */
export function view(model) {
  const b = bars(model.vitals), t = target(model.status), g = cards(model.group);
  const s = statusLines(model.status, model.vitals);
  if (!b.length && !t && !g.length && !s.line) return null;
  return { ...s, who: header(model.status, model.vitals), xp: experience(model.status, model.vitals), bars: b, target: t, group: g };
}

/** One frame of the gauge easing: a third of the way, and the last bit at once. */
export function ease(shown, goal) {
  const d = goal - shown;
  return Math.abs(d) < Math.max(1, Math.abs(goal) * 0.01) ? goal : shown + d * 0.35;
}

/** The numbers that ease on screen: gauge key -> the value the game last sent. */
export function gauges(v) {
  const out = {};
  if (!v) return out;
  for (const b of v.bars) out[b.key] = b.value;
  if (v.xp && v.xp.max !== null) out.xp = v.xp.value;
  if (v.target && v.target.pct !== null) out.target = v.target.pct;
  return out;
}

/**
 * The document the layout's `{@Vitals:...}` bindings read. No looks in it beyond style roles: how a
 * health bar or a member row is drawn is the client's business. `shown` holds the eased values.
 */
export function bindings(v, shown = new Map()) {
  const at = (key, value) => Math.round(shown.has(key) ? shown.get(key) : value);
  const w = (v && v.who) || { name: "", sub: "", level: "", chips: [] };
  const doc = {
    who: { show: !!(v && v.who), initial: w.name.slice(0, 1).toUpperCase(), name: w.name, sub: w.sub,
      chips: w.chips.join(" \u00b7 "), level: w.level ? "LV " + w.level : "" },
    xp: { bar: false, value: 0, max: 0, text: "" },
    target: { show: false, name: "", bar: false, pct: 0 },
    group: { show: false, members: [] },
  };
  for (const b of BARS) doc[b.key] = { show: false, value: 0, max: 0, style: "" };
  if (!v) return doc;
  for (const b of v.bars) {
    doc[b.key] = { show: true, value: at(b.key, b.value), max: b.max || 0,
      style: b.key === "hp" ? (b.tone === "alert" ? "health low" : "health") : "" };
  }
  if (v.xp) {
    if (v.xp.max !== null) doc.xp = { bar: true, value: at("xp", v.xp.value), max: v.xp.max, text: "" };
    else doc.xp.text = v.xp.text;
  }
  if (v.target) doc.target = { show: true, name: v.target.name, bar: v.target.pct !== null, pct: at("target", v.target.pct || 0) };
  doc.group = { show: v.group.length > 0, members: v.group.map((m) => {
    const hp = m.bars.find((b) => b.key === "hp"), mp = m.bars.find((b) => b.key === "mp");
    return { name: m.name, detail: m.detail, away: m.away,
      value: hp ? hp.value : 0, max: hp && hp.max !== null ? hp.max : 0,
      value2: mp ? mp.value : 0, max2: mp && mp.max !== null ? mp.max : 0 };
  }) };
  return doc;
}
