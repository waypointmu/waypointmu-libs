// SPDX-License-Identifier: GPL-3.0-or-later
// Colours and small drawing helpers. Every colour comes from the client theme; where the host publishes
// none, from the client's own CSS variables and the theme roles.

export function palette() {
  let t = null;
  try { t = wpmu.ui._raw.wm.theme.get(); } catch (e) { /* no window manager */ }
  const client = t && t.client;
  if (client) {
    const k = client.colors, a = client.ansi;
    return {
      themed: true, hues: (client.kind === "light" ? [6, 5, 2, 4, 3, 1] : [14, 13, 10, 12, 11, 9]).map((i) => a[i]), bg: k.bg, text: k.text, dim: k.textDim, border: k.border, card: k.panelAlt, track: k.bg,
      shadow: client.kind === "light" ? k.text : k.bg,
      accent: k.accent, accentText: k.accentText, danger: k.danger, warn: k.warn, ok: k.ok,
      // the bright half of the theme's palette reads better on a dark panel
      hp: a[client.kind === "light" ? 1 : 9], mp: a[client.kind === "light" ? 4 : 12], mv: a[client.kind === "light" ? 2 : 10], xp: k.accent,
    };
  }
  const v = (name, role) => `var(--ui-${name}, var(--mw-${role}, var(--mwd-${role})))`;
  return {
    themed: false, hues: [v("accent", "primary"), v("ok", "quaternary"), v("warn", "accent"), v("danger", "alert")], bg: v("panel", "background"), text: v("text", "text"), dim: v("text-dim", "secondary"),
    border: v("border", "border"), card: v("panel-alt", "panel"), track: v("panel-alt", "panel"), shadow: v("border", "border"),
    accent: v("accent", "primary"), accentText: v("accent-text", "background"), danger: v("danger", "alert"),
    warn: v("warn", "accent"), ok: v("ok", "quaternary"),
    hp: v("danger", "alert"), mp: v("accent", "primary"), mv: v("ok", "quaternary"), xp: v("warn", "accent"),
  };
}

/** A colour at `percent` strength over `under` (default: nothing). */
export function mix(color, percent, under = "transparent") {
  return `color-mix(in srgb, ${color} ${percent}%, ${under})`;
}

/** CSS for a node's style prop: the graphical client applies it, other heads pass it by. */
export function css(decl) {
  return { css: decl };
}

/** Two #rrggbb colours blended to #rrggbb (a gauge's fill takes plain colours only). */
export function blend(a, percent, b) {
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return a;
  const at = (s, i) => parseInt(s.slice(i, i + 2), 16);
  return "#" + [1, 3, 5].map((i) => Math.round((at(a, i) * percent + at(b, i) * (100 - percent)) / 100).toString(16).padStart(2, "0")).join("");
}
