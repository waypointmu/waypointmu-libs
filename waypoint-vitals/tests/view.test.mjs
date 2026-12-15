// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { termRows, bars, barText, cards, ease, experience, header, healthTone, statusLines, target, view } from "../scripts/js/view.js";
import { createModel, reduce } from "../../layout-core/files/lib/layout-core.js";

const feed = (...messages) => messages.reduce((m, [name, data]) => reduce(m, name, data).model, createModel());

test("nothing to show before the game sends anything", () => {
  assert.equal(view(createModel()), null);
  assert.equal(view(feed(["Room.Info", { num: 1, name: "Gate" }])), null);
});
test("bars appear only for what the game sends", () => {
  assert.deepEqual(bars(feed(["Char.Vitals", { hp: 40, maxhp: 50 }]).vitals).map((b) => b.key), ["hp"]);
  assert.deepEqual(bars(feed(["Char.Vitals", { hp: "40", maxhp: "50", mp: "3", maxmp: "9" }]).vitals).map((b) => [b.key, b.value, b.max]), [["hp", 40, 50], ["mp", 3, 9]]);
});
test("health tone follows how full the bar is", () => {
  assert.equal(healthTone(90, 100), "ok");
  assert.equal(healthTone(50, 100), "warn");
  assert.equal(healthTone(20, 100), "alert");
  assert.equal(healthTone(20, null), "ok");
});
test("numbers", () => {
  assert.equal(barText(1480, 2500), "1,480 / 2,500");
  assert.equal(barText(7, null), "7");
});
test("status line", () => {
  const s = statusLines({ name: "Aria", race: "Elf", class: "Ranger", level: 12, position: "standing", extra: { gold: "1204", xp: 45300 } });
  assert.deepEqual(s, { name: "Aria, Elf Ranger", line: "Level 12  ·  45,300 xp  ·  1,204 gold  ·  standing" });
  assert.equal(statusLines({ extra: { tnl: 900, state: "3" } }).line, "900 to level");
});
test("target comes and goes with the enemy", () => {
  assert.deepEqual(target({ enemy: "a rat", enemyPct: 140 }), { name: "a rat", pct: 100 });
  assert.deepEqual(target({ enemy: "a rat", enemyPct: null }), { name: "a rat", pct: null });
  assert.equal(target({ enemy: "", enemyPct: 0 }), null);
});
test("group cards", () => {
  const g = { leader: "aria", members: [{ name: "Aria", hp: 5, maxHp: 10, level: 12, here: true }, { name: "Bram", here: false }] };
  const c = cards(g);
  assert.equal(c[0].detail, "lv 12  ·  leader");
  assert.equal(c[0].bars[0].tone, "warn");
  assert.equal(c[1].detail, "elsewhere");
  assert.deepEqual(c[1].bars, []);
});
test("easing reaches the goal both ways", () => {
  for (const [from, to] of [[500, 110], [110, 500], [3, 0]]) {
    let v = from, n = 0;
    while (v !== to && n < 100) { v = ease(v, to); n++; }
    assert.equal(v, to);
    assert.ok(n < 25);
  }
});
test("header and experience", () => {
  assert.deepEqual(header({ name: "Aria", race: "Elf", class: "Ranger", level: 12, position: "standing", extra: { gold: 1204 } }), { name: "Aria", sub: "Elf Ranger", level: "12", chips: ["1,204 gold", "standing"] });
  assert.equal(header({ extra: {} }), null);
  assert.deepEqual(experience({ extra: { xp: 450, maxxp: 1000 } }), { value: 450, max: 1000, text: "450 / 1,000" });
  assert.deepEqual(experience({ extra: { tnl: 250, perlevel: 1000 } }), { value: 750, max: 1000, text: "250 to level" });
  assert.deepEqual(experience({ extra: { tnl: 900 } }), { value: null, max: null, text: "900 to level" });
  assert.equal(experience({ extra: {} }), null);
});
test("terminal rows: one per thing, no placeholders", () => {
  const rows = termRows(view(feed(["Char.Vitals", { hp: 64, maxhp: 100, mp: 8, maxmp: 100 }], ["Char.Status", { name: "Demo", level: 2, enemy: "a wolf", enemypct: 35 }])));
  assert.deepEqual(rows.map((r) => r.text), ["Demo  LV 2", "HP    64/100", "Mana   8/100", "Fighting: a wolf", "Foe"]);
  assert.equal(rows[1].max, 100);
});
