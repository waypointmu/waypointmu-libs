// node --test tests/*.test.mjs
// PennMUSH bulletin board (+bbread / +bblist) output is game text, never chat; real PennMUSH channel lines still are.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createKnowledge, isBoardLine } from "../scripts/js/knowledge.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));
const nums = (n) => "(" + Array.from({ length: n }, (_, i) => i + 1).join(", ") + ")";
const BOARD = [
  "Questions about clients (#10): 89 unread " + nums(89),
  "Games and Tourneys (#11): 3 unread (1, 2, 3)",
  "Archived Announcements (#14): 105 unread " + nums(105),
  " Games and Tourneys (#11): 3 unread (1, 2, 3)",
  "Games and Tourneys(#34): 3 unread (1, 2, 3)",
  "Boardname(#34): whatever",
  "Boardname (#34): whatever",
  "\x1b[1mQuestions about clients\x1b[0m (#10): 89 unread (1, 2)",
];

test("bulletin board listings are never channels, in every family and mode", () => {
  for (const mode of ["auto", "standard", "both"]) for (const family of ["penn", "mush", "mux", "rhost", "mud", ""]) {
    const k = createKnowledge(table, { mode });
    for (const l of BOARD) {
      assert.ok(isBoardLine(l), l.slice(0, 50));
      for (const oob of [false, true]) assert.equal(k.classify(l, { family, known: new Set(), oob, now: 0 }), null, family + " " + l.slice(0, 50));
    }
  }
});

test("the mud 'Name (Channel): text' form never takes a dbref as its channel", () => {
  const k = createKnowledge(table, null);
  assert.equal(k.classify("Bob (#10): hello", { family: "mud", now: 0 }), null);
  const g = k.classify("Bob (Gossip): hello", { family: "mud", now: 0 });
  assert.equal(g.kind, "channel"); assert.equal(g.channel, "Gossip");
});

test("real PennMUSH channel lines still are channels", () => {
  const k = createKnowledge(table, null);
  const cases = [
    ['<Public> Bob says, "hi there"', "Public", "Bob"],
    ['<Public> [Wiz] Bob says, "hi"', "Public", "Bob"],
    ["<Public> Bob waves.", "Public", "Bob"],
    ['<Questions about clients> Bob asks, "why?"', "Questions about clients", "Bob"],
  ];
  for (const [l, ch, who] of cases) {
    const g = k.classify(l, { family: "penn", now: 0 });
    assert.equal(g && g.kind, "channel", l); assert.equal(g.channel, ch); assert.equal(g.sender, who);
  }
});
