import { test } from "node:test";
import assert from "node:assert/strict";
import { createBar, simplify } from "../scripts/js/bar.js";

const spec = { title: "Quick actions", items: [
  { id: "commands.look", label: "Look", icon: "L", group: "commands", hint: "look" },
  { id: "d", kind: "divider" },
  { id: "exits.Admin-s-Nexus", label: "Admin's Nexus", group: "exits", disabled: true, hint: "locked" },
  { id: "gap", kind: "spacer" } ], variant: "pills", fill: true };

test("simplify: buttons only, labels clipped, ids valid, nothing else", () => {
  const s = simplify({ items: [...spec.items, { id: "x y", label: "z".repeat(40) }] });
  assert.deepEqual(s.items.map((i) => i.id), ["commands.look", "exits.Admin-s-Nexus", "x-y"]);
  assert.equal([...s.items[2].label].length, 24);
  assert.equal(s.items[0].icon, undefined);
  assert.equal(s.variant, undefined);
});

test("a refused spec is never left blank: the plain bar is set, one warning, clicks still work", () => {
  const sets = [], logs = [], ran = [];
  const b = { set(id, sp) { sets.push(sp); if (sp.variant) throw new Error("slot.set: button label: 1 to 24 characters"); }, remove() {} };
  const bar = createBar({ bar: () => b, id: "quickbar", log: (l, t) => logs.push([l, t]) });
  bar.sync(spec, (id) => ran.push(id));
  assert.equal(sets.length, 2);
  assert.equal(sets[1].items.length, 2);
  assert.equal(logs.length, 1);
  sets[1].items[1].run();
  assert.deepEqual(ran, ["exits.Admin-s-Nexus"]);
  bar.sync({ ...spec, title: "Quick actions!" }, () => {});
  assert.equal(logs.length, 1); // said once
  assert.equal(bar.dead(), false);
});

test("a rejected promise and an error result take the same way; 'not available' stops asking", () => {
  const sets = [];
  const rej = { set(id, sp) { sets.push(sp); return sp.variant ? Promise.reject(new Error("bad")) : undefined; }, remove() {} };
  createBar({ bar: () => rej, id: "q" }).sync(spec, () => {});
  return Promise.resolve().then(() => Promise.resolve()).then(() => {
    assert.equal(sets.length, 2);
    const gone = { set() { throw new Error("not available on this front end"); }, remove() {} };
    const bar = createBar({ bar: () => gone, id: "q" });
    bar.sync(spec, () => {});
    assert.equal(bar.dead(), true);
  });
});
