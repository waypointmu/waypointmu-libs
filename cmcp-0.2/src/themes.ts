// SPDX-License-Identifier: GPL-3.0-or-later

// The CMCP reference themes as window-manager themes (waypointmu ui/wm, "Themes are objects"):
// each extends the built-in LCARS theme (elbows, bands, pill buttons) with the reference theme
// pack's palette (cmcp sdks/go theme/builtin/<name>.json, "pal"), so a ship's suggested theme
// recolours the frame and the widgets the window manager draws. tng is LCARS itself.

type Pal = { p: string; s: string; t: string; q: string; x: string; r: string; k: string; bg: string };

const PALETTES: Record<string, { normal: Pal; red: Pal }> = {
  tng: {
    normal: { p: "#ff9900", s: "#ffcc99", t: "#cc99cc", q: "#9999ff", x: "#ffcc66", r: "#cc6666", k: "#99ccff", bg: "#000000" },
    red: { p: "#ff2a1f", s: "#ff8a7a", t: "#b3202a", q: "#8a1622", x: "#ff5a44", r: "#ff2a1f", k: "#ffb0a0", bg: "#140000" },
  },
  klingon: {
    normal: { p: "#c1121f", s: "#8a8d93", t: "#240709", q: "#3a0a0f", x: "#c9a84c", r: "#e63946", k: "#d4b86a", bg: "#050102" },
    red: { p: "#ff2a2a", s: "#b0b4ba", t: "#4a0a0c", q: "#5a0d10", x: "#ffd24a", r: "#ff5a5a", k: "#ffe08a", bg: "#120204" },
  },
  romulan: {
    normal: { p: "#4fe39a", s: "#9fd9b8", t: "#2f9f78", q: "#1f6a52", x: "#e8a63a", r: "#c47a2c", k: "#7fc7a5", bg: "#020805" },
    red: { p: "#ff7a3a", s: "#ffb48a", t: "#c4542a", q: "#7a2a18", x: "#ffcf5a", r: "#ff5a2a", k: "#ffa070", bg: "#0e0502" },
  },
  ferengi: {
    normal: { p: "#d4a017", s: "#e8c872", t: "#8c5a2b", q: "#7a2236", x: "#f0d98c", r: "#b5651d", k: "#e6b655", bg: "#12060a" },
    red: { p: "#e0561c", s: "#f0a060", t: "#7a2a18", q: "#6a1010", x: "#ffd9a0", r: "#e0561c", k: "#ffb070", bg: "#1a0605" },
  },
};

// The console frame's chrome in cells (left, top, right, bottom): the console column 13 wide, a
// notice row and the title band (4 rows) above, the status strip and its band (2 rows) below, the
// geometry of wpmu's built-in tng console frame.
const INSET = [13, 4, 0, 2];

const YELLOW ={ primary: "#ffcc00", secondary: "#ffee99", tertiary: "#cc9933", quaternary: "#ffdd66", text: "#ffcc00" };

function roles(p: Pal): Record<string, string> {
  return { primary: p.p, secondary: p.s, tertiary: p.t, quaternary: p.q, accent: p.x, alert: p.r, info: p.k, text: p.p, background: p.bg };
}

/** Registers the reference themes in this world's window manager; returns the names it holds. */
export function registerThemes(): string[] {
  const out: string[] = [];
  for (const [name, pal] of Object.entries(PALETTES)) {
    try {
      wpmu.ui._raw.wm.theme.get(name);
      out.push(name); // already there (registered by an earlier start in this world)
      continue;
    } catch {
      // not yet registered
    }
    try {
      const red = roles(pal.red);
      delete (red as Record<string, string>).background;
      wpmu.ui._raw.wm.theme.extend("lcars", name, { name, roles: roles(pal.normal), states: { red, yellow: YELLOW }, inset: INSET });
      out.push(name);
    } catch {
      // no window manager, or no LCARS base in this front end
    }
  }
  return out;
}

/**
 * Shows a theme the game suggests (the ship's, the console's); the player's own choice still wins.
 * Reports whether the theme changed (its state must then be set again).
 */
export function suggestTheme(name: unknown): boolean {
  if (typeof name !== "string" || !(name in PALETTES)) return false;
  try {
    const t = wpmu.ui._raw.wm.theme.get("") as { current?: string };
    if (t.current === name) return false;
    wpmu.ui._raw.wm.theme.set(name);
    return true;
  } catch {
    return false; // no window manager in this front end
  }
}
