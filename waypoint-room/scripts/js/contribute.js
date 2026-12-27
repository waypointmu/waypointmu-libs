// SPDX-License-Identifier: GPL-3.0-or-later
// The room's exits as a section for the Quick Actions Bar (or any package that watches the point): data only. The bar owns the
// look: a standard direction (`dir`) it draws as a compass arrow, a named exit as a button.
export const POINT = "c/waypointmu/waypoint-quickbar/section";
export const PROVIDER = "c/waypointmu/waypoint-room";

/** `list` is view.js's exits(): { id, label, command, hint, disabled, dir }. */
export function exitSection(list) {
  return {
    title: "Exits",
    order: 20,
    items: (list || []).slice(0, 24).map((x) => ({
      id: x.id, label: x.label, command: x.command,
      ...(x.hint ? { hint: x.hint } : {}), ...(x.disabled ? { disabled: true } : {}), ...(x.dir ? { dir: x.id } : {}),
    })),
  };
}
