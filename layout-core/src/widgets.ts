// SPDX-License-Identifier: GPL-3.0-or-later
// The widget templates behind cairn.widget (cairn-js and cairn-lua): the layout XML of the log, text, bars, list and
// buttons widgets, written from the same parts the packages use (style roles, bindings, accessible labels) and the
// data document each one binds to. Pure functions: no host, no window. A caller never writes this XML by hand.
//
// The cairn libraries carry a transcription of these functions (cairn is below layout-core in the dependency order and
// cannot import it); `tests/golden/widget-templates.json` is the shared golden file both transcriptions are tested
// against, and `tests/widgets.test.ts` here checks that the file is what these functions write.
// Theme tokens only: a colour is the name of a style role ("mana", "danger"), never a literal.

export type WidgetKind = "log" | "text" | "bars" | "list" | "buttons";
export const WIDGET_KINDS: readonly WidgetKind[] = ["log", "text", "bars", "list", "buttons"];

export interface BarSpec { id: string; label?: string; colour?: string; max?: number }
export interface ColumnSpec { key: string; title?: string }
export interface ItemSpec { label: string; send?: string; tip?: string }
export interface WidgetSpec {
  id: string;
  title?: string;
  role?: string;
  dock?: string;
  text?: string;
  bars?: BarSpec[];
  columns?: ColumnSpec[];
  items?: ItemSpec[];
}

export class WidgetSpecError extends Error {
  code = "BAD_OPTION";
}

const SAFE = /^[A-Za-z0-9_-]+$/;

/** The id with everything but letters, digits, `_` and `-` replaced by `_`. */
export function safeId(id: string): string {
  return String(id).replace(/[^A-Za-z0-9_-]/g, "_");
}
/** The layout id of a widget. */
export const layoutId = (id: string): string => "cw-" + safeId(id);
/** The name of the local data package a widget's bindings read (`cairn.layout.publish(name, doc)`). */
export const dataName = (id: string): string => "CW_" + safeId(id);
/** The id of the window a widget opens. */
export const windowId = (id: string): string => "widget." + safeId(id);

/** Escapes text for an XML attribute value. */
export function esc(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function role(kind: WidgetKind, s: WidgetSpec): string {
  const r = s.role === undefined || s.role === "" ? kind : String(s.role);
  if (!/^[a-z][a-z0-9-]*$/.test(r)) throw new WidgetSpecError(`role "${r}" is not a style role name (lower-case letters, digits, -)`);
  return r;
}

function checkColour(c: string | undefined): void {
  if (c !== undefined && c !== "" && !/^[a-z][a-z0-9 -]*$/.test(c)) {
    throw new WidgetSpecError(`colour "${c}" must be the name of a style role such as "mana" or "danger", not a colour value`);
  }
}

/** The layout XML of a widget of this kind. @throws WidgetSpecError for a bad id, role, colour, bar or column. */
export function widgetXml(kind: WidgetKind, s: WidgetSpec): string {
  if (!WIDGET_KINDS.includes(kind)) throw new WidgetSpecError(`unknown widget kind ${kind}`);
  const lid = layoutId(s.id);
  const dn = dataName(s.id);
  const title = s.title === undefined || s.title === "" ? s.id : s.title;
  const r = role(kind, s);
  const lines: string[] = [];
  const open = (extra: string) => `    <vbox id="body" weight="1" gap="6px" style="widget ${r}${extra}" label="${esc(title)}">`;
  switch (kind) {
    case "log":
      lines.push(open(""), `      <log id="lines" weight="1" style="messages" label="${esc(title)}" rows="{@${dn}:rows}"/>`, "    </vbox>");
      break;
    case "text":
      lines.push(open(""), `      <label id="text" weight="1" label="${esc(title)}" text="{@${dn}:text}"/>`, "    </vbox>");
      break;
    case "bars": {
      lines.push(open(""), '      <vbox id="bars" gap="4px" style="meters">');
      const seen = new Set<string>();
      for (const b of s.bars ?? []) {
        if (typeof b.id !== "string" || !SAFE.test(b.id)) throw new WidgetSpecError(`bar id "${b.id}" must be letters, digits, _ or -`);
        if (seen.has(b.id)) throw new WidgetSpecError(`bar id "${b.id}" is used twice`);
        seen.add(b.id);
        checkColour(b.colour);
        const style = b.colour ? ` style="${esc(b.colour)}"` : "";
        lines.push(`        <gauge id="bar-${b.id}" text="${esc(b.label ?? b.id)}"${style} value="{@${dn}:bars.${b.id}.value}" max="{@${dn}:bars.${b.id}.max}"/>`);
      }
      lines.push("      </vbox>", "    </vbox>");
      break;
    }
    case "list": {
      lines.push(open(""));
      const cols = s.columns ?? [];
      if (cols.length === 0) {
        lines.push(`      <list id="rows" weight="1" style="members" label="${esc(title)}" rows="{@${dn}:rows}"/>`);
      } else {
        lines.push(`      <table id="rows" weight="1" style="members" label="${esc(title)}" rows="{@${dn}:rows}" selectable="true">`);
        for (const c of cols) {
          if (typeof c.key !== "string" || !SAFE.test(c.key)) throw new WidgetSpecError(`column key "${c.key}" must be letters, digits, _ or -`);
          lines.push(`        <column key="${c.key}" title="${esc(c.title ?? c.key)}"/>`);
        }
        lines.push("      </table>");
      }
      lines.push("    </vbox>");
      break;
    }
    case "buttons": {
      lines.push(open(""));
      const box = s.dock === "top" || s.dock === "bottom" || s.dock === "float" || s.dock === undefined || s.dock === "" ? "hbox" : "vbox";
      lines.push(`      <${box} id="items" gap="4px" style="actions">`);
      (s.items ?? []).forEach((it, i) => {
        if (typeof it.label !== "string" || it.label === "") throw new WidgetSpecError(`button ${i + 1} needs a label`);
        const tip = it.tip ? ` tip="${esc(it.tip)}"` : "";
        lines.push(`        <button id="item-${i + 1}" text="${esc(it.label)}"${tip}/>`);
      });
      lines.push(`      </${box}>`, "    </vbox>");
      break;
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<layout xmlns="http://waypointmu.net/gmcp-plus/1" format="1" id="${lid}" version="1.0.0">\n  <screen id="${lid}" title="${esc(title)}">\n${lines.join("\n")}\n  </screen>\n</layout>\n`;
}

/** The data document a widget starts with, the one its bindings read. */
export function widgetDoc(kind: WidgetKind, s: WidgetSpec): Record<string, unknown> {
  switch (kind) {
    case "log": case "list": return { rows: [] };
    case "text": return { text: s.text ?? "" };
    case "bars": {
      const bars: Record<string, { value: number; max: number }> = {};
      for (const b of s.bars ?? []) bars[b.id] = { value: 0, max: typeof b.max === "number" ? b.max : 100 };
      return { bars };
    }
    default: return {};
  }
}
