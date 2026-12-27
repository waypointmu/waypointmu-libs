// SPDX-License-Identifier: GPL-3.0-or-later
// The bar's own settings dialog (wpmu.dialog.form through cairn.dialog.form): the same standard package settings the
// Package Manager's page edits, laid out in sections with one slider for the row height and a live preview of the bar.
// Pure functions: main.js opens the dialog and writes the values.
import { settingsFromFlat, sectionsOf, buildBar, COMMAND_SLOTS } from "./model.js";

/** The named heights: a mark on the slider, and the manifest's rowHeight choice. */
export const HEIGHT_MARKS = [
  { value: 26, label: "Compact", mode: "compact" },
  { value: 30, label: "Normal", mode: "normal" },
  { value: 38, label: "Comfortable", mode: "comfortable" },
  { value: 44, label: "Touch", mode: "touch" },
];
export const MIN_HEIGHT = 22, MAX_HEIGHT = 60;

/** The row height in px of the flat settings: the named height's, else the custom one. */
export function heightOf(flat) {
  const f = flat || {};
  const m = HEIGHT_MARKS.find((x) => x.mode === f.rowHeight);
  if (m) return m.value;
  const px = typeof f.customHeight === "number" ? Math.round(f.customHeight) : 30;
  return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, px));
}

/** The settings to write for a height in px: a named height when it is one, else custom with the number. */
export function heightSettings(px) {
  const v = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(Number(px) || 30)));
  const m = HEIGHT_MARKS.find((x) => x.value === v);
  return m ? { rowHeight: m.mode, customHeight: v } : { rowHeight: "custom", customHeight: v };
}

/** A sample of the bar for the preview: Look, Inventory, Who and one exit, at the settings' height and look. */
export function previewOf(flat, family = "mud") {
  const settings = settingsFromFlat(flat);
  const sample = [{ id: "north", label: "North", command: "north", dir: "north" }, { id: "door", label: "Door", command: "open door" }];
  const sections = sectionsOf({ settings, family, fallbackExits: sample });
  const { spec } = buildBar({ sections, settings });
  const items = spec.items.filter((i) => !i.menu && i.kind !== "spacer").slice(0, 8)
    .map((i) => ({ ...i, hint: undefined }));
  return { items, ...(spec.variant ? { variant: spec.variant } : {}), ...(spec.height ? { height: spec.height } : { density: spec.density }), fill: false };
}

const text = (id, label, flat, extra = {}) => ({ id, kind: "text", label, value: String(flat[id] == null ? "" : flat[id]), ...extra });

/** The dialog's spec for the player's flat settings ({key: value}). */
export function settingsFormSpec(flat, family = "mud") {
  const f = flat || {};
  const commands = Array.from({ length: COMMAND_SLOTS }, (_, i) => text("command" + (i + 1), "Command " + (i + 1), f, i === 0 ? { hint: "Label | command | icon, one per line; all empty: the game's standard ones" } : {}));
  return {
    id: "quickbar-settings", package: "c/waypointmu/waypoint-quickbar", title: "c/waypointmu/waypoint-quickbar settings",
    description: "Changes apply as you make them.", live: true,
    fields: [
      { kind: "section", label: "Look" },
      { id: "style", kind: "choice", label: "Look of the bar", value: f.style || "theme", options: [{ value: "theme", label: "Theme" }, { value: "blocks", label: "Blocks" }, { value: "pills", label: "Pills" }] },
      { id: "height", kind: "range", label: "Row height", min: MIN_HEIGHT, max: MAX_HEIGHT, step: 1, unit: "px", value: heightOf(f), marks: HEIGHT_MARKS.map(({ value, label }) => ({ value, label })) },
      { id: "preview", kind: "preview", label: "Preview", ...previewOf(f, family) },
      { kind: "section", label: "Show" },
      { id: "showCommands", kind: "check", label: "Commands", value: f.showCommands !== false },
      { id: "showCompass", kind: "check", label: "Compass", value: f.showCompass !== false },
      { id: "showExits", kind: "check", label: "Named exits", value: f.showExits !== false },
      { id: "exitsLayout", kind: "choice", label: "Many exits", value: f.exitsLayout || "scroll", options: [{ value: "scroll", label: "Scroll" }, { value: "wrap", label: "Wrap to a second line" }] },
      { kind: "section", label: "Commands" },
      text("hiddenCommands", "Moved to the ... menu", f, { hint: "Names, separated by commas" }),
      text("exitPrefix", "Exit prefix", f, { hint: "Typed before a named exit, such as \"go \"" }),
      ...commands,
    ],
    buttons: [{ id: "done", label: "Done", default: true, cancel: true }],
  };
}

/**
 * What a change in the dialog writes: a list of [key, value] for the package settings. The slider writes the named height or
 * the custom one; every other field is its own setting.
 */
export function writesFor(field, value) {
  if (field === "height") return Object.entries(heightSettings(value));
  return [[field, value]];
}
