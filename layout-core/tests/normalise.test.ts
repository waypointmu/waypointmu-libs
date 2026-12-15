// SPDX-License-Identifier: GPL-3.0-or-later
// Table-driven: every case in fixtures/<dialect>/*.json is fed to the normaliser and compared with
// its expected model roles. Run: node --test 'tests/*.test.ts'
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createModel } from "../src/model.ts";
import { reduce, reduceMsdp, resetSession } from "../src/normalise.ts";

const root = join(import.meta.dirname, "..", "fixtures");
for (const dialect of readdirSync(root).sort()) {
  for (const file of readdirSync(join(root, dialect)).sort()) {
    for (const c of JSON.parse(readFileSync(join(root, dialect, file), "utf8"))) {
      test(`${dialect}/${file}: ${c.title}`, () => {
        assert.ok(c.source, "every case says where its shape comes from");
        let m = createModel();
        const changed = new Set<string>();
        for (const [name, data] of c.gmcp ?? []) { const r = reduce(m, name, data); m = r.model; r.changed.forEach((x) => changed.add(x)); }
        for (const vars of c.msdp ?? []) { const r = reduceMsdp(m, vars); m = r.model; r.changed.forEach((x) => changed.add(x)); }
        if (c.changed) assert.deepEqual([...changed], c.changed);
        for (const [k, want] of Object.entries(c.expect)) assert.deepEqual((m as any)[k], want, k);
      });
    }
  }
}

test("reduce does not mutate its input", () => {
  const a = createModel();
  const snap = JSON.stringify(a);
  reduce(a, "Char.Vitals", { hp: 1 });
  reduce(a, "Char.Items.Add", { location: "inv", item: { id: "1", name: "x" } });
  reduce(a, "Comm.Channel.Text", { channel: "c", text: "t" });
  reduceMsdp(a, { HEALTH: "3" });
  assert.equal(JSON.stringify(a), snap);
});

test("chat keeps the newest chatLimit messages", () => {
  let m = createModel();
  for (let i = 1; i <= 7; i++) m = reduce(m, "Comm.Channel.Text", { channel: "c", text: String(i) }, { chatLimit: 3 }).model;
  assert.deepEqual(m.chat.messages.map((x) => x.text), ["5", "6", "7"]);
  assert.equal(m.chat.seq, 7);
});

test("resetSession keeps chat and drops the rest", () => {
  let m = reduce(createModel(), "Char.Vitals", { hp: "1", ep: "2" }).model;
  m = reduce(m, "Comm.Channel.Text", { channel: "c", text: "t" }).model;
  const r = resetSession(m);
  assert.equal(r.vitals.hp, null);
  assert.equal(r.dialect, "generic");
  assert.equal(r.chat, m.chat);
});
