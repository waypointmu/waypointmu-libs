// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { gameKindOf, textFamilyOf } from "../scripts/js/knowledge.js";

// What cairn.session.gameType() gives, from the engine's detection (type, family, name, signal).
const g = (type, family, name, extra = {}) => ({ type, family, name, source: "mssp", ...extra });

test("MU* codebases are the mush family with their own text shape", () => {
  assert.deepEqual(gameKindOf(g("pennmush", "mush", "PennMUSH")), { family: "mush", text: "penn" });
  assert.deepEqual(gameKindOf(g("cobramush", "mush", "CobraMUSH")), { family: "mush", text: "penn" });
  assert.deepEqual(gameKindOf(g("tinymush", "mush", "TinyMUSH")), { family: "mush", text: "mush" });
  assert.deepEqual(gameKindOf(g("tinymux", "mush", "TinyMUX")), { family: "mux", text: "mux" });
  assert.deepEqual(gameKindOf(g("rhostmush", "mush", "RhostMUSH")), { family: "rhost", text: "rhost" });
});

test("a generic MU* is the mush family with no known text shape; detection's signal names the codebase", () => {
  assert.deepEqual(gameKindOf(g("mush", "mush", "Other MU*")), { family: "mush", text: "" });
  assert.deepEqual(gameKindOf(g("mush", "mush", "Other MU*", { signal: "MSSP CODEBASE=PennMUSH 1.8.8p0" })), { family: "mush", text: "penn" });
  assert.deepEqual(gameKindOf(g("mush", "mush", "Other MU*", { signal: "MSSP FAMILY=TinyMUD" })), { family: "mush", text: "" });
});

test("a partial answer (no family) that names a MU* codebase is a MU*, not a plain MUD", () => {
  assert.deepEqual(gameKindOf({ type: "pennmush", name: "PennMUSH" }), { family: "mush", text: "penn" });
  assert.deepEqual(gameKindOf({ id: "PennMUSH", family: "" }), { family: "mush", text: "penn" });
  assert.deepEqual(gameKindOf({ family: "" }), { family: "", text: "" });
  assert.deepEqual(gameKindOf(null), { family: "", text: "" });
});

test("MUDs of other families stay mud; a stated family wins over a signal", () => {
  assert.deepEqual(gameKindOf(g("circlemud", "diku", "CircleMUD / tbaMUD")), { family: "mud", text: "mud" });
  assert.deepEqual(gameKindOf(g("custom", "custom", "Other MUD", { source: "world", signal: "chosen: world", detected: "pennmush" })), { family: "mud", text: "mud" });
  assert.equal(textFamilyOf(g("evennia", "evennia", "Evennia")), "mud");
  assert.equal(textFamilyOf(g("lpmud", "lp", "LPmud", { signal: "banner: Pennsylvania Penn MUD" })), "mud");
});

test("Pennsylvania is not Penn", () => {
  assert.deepEqual(gameKindOf({ family: "", signal: "banner: Welcome to Pennsylvania Tech" }), { family: "", text: "" });
});
