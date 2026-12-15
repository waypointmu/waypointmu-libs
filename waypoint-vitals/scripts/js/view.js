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
    return { name: String(m.name), detail: detail.join("  ·  "), bars: bars(m) };
  });
}

/** Everything the window draws, or null when the game has sent nothing worth a window. */
export function view(model) {
  const b = bars(model.vitals), t = target(model.status), g = cards(model.group);
  const s = statusLines(model.status, model.vitals);
  if (!b.length && !t && !g.length && !s.line) return null;
  return { ...s, bars: b, target: t, group: g };
}

/** One frame of the gauge easing: a third of the way, and the last bit at once. */
export function ease(shown, goal) {
  const d = goal - shown;
  return Math.abs(d) < Math.max(1, Math.abs(goal) * 0.01) ? goal : shown + d * 0.35;
}
