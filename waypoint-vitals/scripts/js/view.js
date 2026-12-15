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

/**
 * The window in a terminal: one row of cells per entry. A row with `max` is a bar: its text, then the gauge.
 * The terminal's own layout, so it fits a small panel; the graphical client draws the styled one.
 */
export function termRows(v) {
  const rows = [];
  const line = (text, tone) => rows.push(tone ? { text, tone } : { text });
  const bar = (text, value, max, tone) => rows.push({ text, value, max, tone });
  const nums = (b) => (b.max === null ? commas(b.value) : commas(b.value) + "/" + commas(b.max));
  if (v.who) {
    const w = v.who;
    const top = [w.name, w.level ? "LV " + w.level : "", w.sub].filter(Boolean).join("  ");
    if (top) line(top, "accent");
    if (w.chips.length) line(w.chips.join(" · "), "dim");
  }
  const wide = Math.max(0, ...v.bars.map((b) => nums(b).length));
  for (const b of v.bars) {
    const text = b.label.padEnd(5) + " " + nums(b).padStart(wide);
    if (b.max === null) line(text);
    else bar(text, b.value, b.max, b.tone);
  }
  if (v.xp) {
    if (v.xp.max !== null) bar("XP    " + v.xp.text.replace(/ \/ /, "/"), v.xp.value, v.xp.max, "accent");
    else line("XP    " + v.xp.text);
  }
  if (v.target) {
    line("Fighting: " + v.target.name, "alert");
    if (v.target.pct !== null) bar("Foe", v.target.pct, 100, "alert");
  }
  for (const m of v.group) {
    const name = [...m.name].slice(0, 9).join("").padEnd(9);
    const hp = m.bars.find((b) => b.key === "hp");
    if (hp && hp.max !== null) bar(name + " " + nums(hp), hp.value, hp.max, m.away ? "dim" : hp.tone);
    else line([name, hp ? nums(hp) : "", m.detail].filter(Boolean).join(" "), m.away ? "dim" : undefined);
  }
  return rows;
}
