// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { widgetXml, widgetDoc, dataName, layoutId, windowId, WidgetSpecError, type WidgetKind, type WidgetSpec } from "../src/widgets.ts";

// The golden cases both cairn libraries are tested against (cairn-js tests/vectors/widget/templates.json, the same file
// in cairn-lua). UPDATE=1 rewrites tests/golden/widget-templates.json from the functions; review the diff when it changes.
const CASES: { name: string; kind: WidgetKind; spec: WidgetSpec }[] = [
  { name: "log-ship-alerts", kind: "log", spec: { id: "ship-alerts", title: "Ship Alerts", dock: "right" } },
  { name: "log-escapes", kind: "log", spec: { id: "my log!", title: "A & B <\"c\">", role: "ooc" } },
  { name: "text", kind: "text", spec: { id: "motd", title: "Message", text: "hello" } },
  { name: "bars-vitals", kind: "bars", spec: { id: "my-vitals", title: "Vitals", dock: "left", bars: [{ id: "hp", label: "HP" }, { id: "mana", label: "Mana", colour: "mana", max: 50 }] } },
  { name: "list-plain", kind: "list", spec: { id: "targets", title: "Targets" } },
  { name: "list-columns", kind: "list", spec: { id: "who", title: "Who", columns: [{ key: "name", title: "Name" }, { key: "idle" }] } },
  { name: "buttons-row", kind: "buttons", spec: { id: "quick", title: "Quick", dock: "bottom", items: [{ label: "Look", send: "look", tip: "Look around" }, { label: "Score", send: "score" }] } },
  { name: "buttons-column", kind: "buttons", spec: { id: "quick-side", title: "Quick", dock: "right", items: [{ label: "North", send: "n" }] } },
];

const file = new URL("./golden/widget-templates.json", import.meta.url);
const built = CASES.map((c) => ({ name: c.name, kind: c.kind, spec: c.spec, layoutId: layoutId(c.spec.id), dataName: dataName(c.spec.id), windowId: windowId(c.spec.id), xml: widgetXml(c.kind, c.spec), doc: widgetDoc(c.kind, c.spec) }));

test("the golden file is what the templates write", () => {
  if (process.env.UPDATE === "1") writeFileSync(file, JSON.stringify(built, null, 1) + "\n");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), JSON.parse(JSON.stringify(built)));
});

test("no colour literal and no hand-written style in any template", () => {
  for (const b of built) assert.doesNotMatch(b.xml, /#[0-9a-fA-F]{3,8}|rgb\(|color=|fill=/, b.name);
});

test("every widget is labelled for assistive tools", () => {
  for (const b of built) assert.match(b.xml, /label="/, b.name);
});

test("bad specs are refused", () => {
  assert.throws(() => widgetXml("bars", { id: "x", bars: [{ id: "a b" }] }), WidgetSpecError);
  assert.throws(() => widgetXml("bars", { id: "x", bars: [{ id: "a", colour: "#ff0000" }] }), WidgetSpecError);
  assert.throws(() => widgetXml("bars", { id: "x", bars: [{ id: "a" }, { id: "a" }] }), WidgetSpecError);
  assert.throws(() => widgetXml("log", { id: "x", role: "Bad Role" }), WidgetSpecError);
  assert.throws(() => widgetXml("buttons", { id: "x", items: [{ label: "" }] }), WidgetSpecError);
});
