// node --test tests/*.test.mjs
// The game's own announcements ("GAME: Guest-1 has connected ...", a CobraMUSH connect/shutdown notice) are not channel chat.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createKnowledge, isGameNotice } from "../scripts/js/knowledge.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));
const LINE = "GAME: Guest-1 has connected from 203.0.113.7(203.0.113.7)";

test("isGameNotice: the GAME: prefix, after a timestamp or colour codes", () => {
  assert.equal(isGameNotice(LINE), true);
  assert.equal(isGameNotice("21:23  " + LINE), true);
  assert.equal(isGameNotice("\x1b[1;33m" + LINE + "\x1b[0m"), true);
  assert.equal(isGameNotice("GAME: Shutdown by Wizard"), true);
  assert.equal(isGameNotice("Public: GAME: hi"), false);
  assert.equal(isGameNotice("GAMEPLAY: tips"), false);
  assert.equal(isGameNotice("<Director> Nveid says, \"GAME: on\""), false);
});

test("a GAME: line is never classified as channel chat, whatever channels are known", () => {
  for (const known of [["Director", "Public"], ["Director", "GAME"]]) for (const oob of [false, true]) {
    const k = createKnowledge(table, null);
    assert.equal(k.classify(LINE, { family: "penn", known: new Set(known), oob, now: 1 }), null, known.join() + " oob=" + oob);
  }
});

test("a player's own channel pattern does not turn a GAME: line into chat either, and it is not offered as unsorted", () => {
  const k = createKnowledge(table, { v: 1, mode: "both", mine: [{ id: "m1", kind: "channel", template: "{channel}: {text}" }] });
  assert.equal(k.classify(LINE, { family: "penn", known: new Set(), oob: false, now: 1 }), null);
  assert.deepEqual(k.unsorted(), []);
  assert.equal(k.classify("Public: hello", { family: "penn", known: new Set(), oob: false, now: 2 }).channel, "Public");
});

test("real channel lines still classify", () => {
  const k = createKnowledge(table, null);
  const got = k.classify('<Director> Nveid says, "GAME: is a word"', { family: "penn", known: new Set(["Director"]), now: 1 });
  assert.equal(got.channel, "Director");
});
