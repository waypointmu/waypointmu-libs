// node --test tests/*.test.mjs
// A world without OOB chat can still be strict: its own channel list (asked for with consent) is the authority.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createProbe, parseProbe, autoChannels, channelNames, DEFAULT_CONSENT, AUTO_FAMILIES } from "../scripts/js/probe.js";
import { createKnowledge } from "../scripts/js/knowledge.js";
import { createChat } from "../scripts/js/history.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));

test("consent is honoured: never does not probe, ask asks, always runs; not for OOB or other families", () => {
  for (const fam of AUTO_FAMILIES) {
    assert.deepEqual(autoChannels(createProbe("never"), table, fam, { now: 1e9 }).run, false);
    assert.deepEqual(autoChannels(createProbe("ask"), table, fam, { now: 1e9 }), { run: true, ask: true });
    assert.deepEqual(autoChannels(createProbe("always"), table, fam, { now: 1e9 }), { run: true, ask: false });
    assert.equal(autoChannels(createProbe("always"), table, fam, { oob: true, now: 1e9 }).run, false);
  }
  assert.equal(autoChannels(createProbe("always"), table, "mud", { now: 1e9 }).run, false);
  assert.equal(autoChannels(createProbe("always"), table, "", { now: 1e9 }).run, false);
});

test("the default consent per family is one table, and is Ask for every family today", () => {
  assert.deepEqual(DEFAULT_CONSENT, { mush: "ask", mux: "ask", rhost: "ask" });
});

test("rate limit: a probe a moment ago is not repeated", () => {
  const p = createProbe("always"); p.start(table, "mush", "channels", 1000);
  p.cancel();
  assert.equal(autoChannels(p, table, "mush", { now: 2000 }).run, false);
  assert.equal(autoChannels(p, table, "mush", { now: 7000 }).run, true);
});

// PennMUSH/CobraMUSH softcode answer: iter(channels(%#,|),##:[cstatus(##,%#)]:[cusers(##)],|,|)
test("parseProbe fixture: PennMUSH/CobraMUSH softcode answer", () => {
  const res = parseProbe(table, "mush", "channels", ["Public:On:12|Newbie:On:3|Space:Off:1"], true);
  assert.deepEqual(channelNames(res), ["Public", "Newbie", "Space"]);
  assert.deepEqual(parseProbe(table, "mush", "channels", ["#-1 FUNCTION (CHANNELS) NOT FOUND"], true), { error: "#-1 FUNCTION (CHANNELS) NOT FOUND" });
  assert.equal(channelNames({ error: "#-1" }), null);
  assert.equal(channelNames(parseProbe(table, "mush", "channels", [""], true)), null);   // empty answer: not treated as a list
});

test("parseProbe fixture: PennMUSH @channel/list table (the command fallback; the sample layout follows the data file's parser, not a captured game)", () => {
  const lines = ["Name                              Users Msgs Chan Type  Status  Buf",
    "Public                                12   40 [Pl]  [on]   0",
    "Newbie Help                            3    2 [Pl]  [on]   0"];
  assert.deepEqual(channelNames(parseProbe(table, "mush", "channels", lines)), ["Public", "Newbie Help"]);
});

test("parseProbe fixture: TinyMUX comalias answer gives the channels with an alias", () => {
  const res = parseProbe(table, "mux", "channels", ["Public:pub|Guild:g"], true);
  assert.deepEqual(channelNames(res), ["Public", "Guild"]);
});

test("a learned channel list makes text strict: board lines and unknown channels never become chat; known ones and pages still do", () => {
  const k = createKnowledge(table, null), ctx = { family: "penn", known: new Set(["Public", "Newbie"]), strict: true, now: 1 };
  assert.equal(k.classify("<Public> Bob says, \"hi\"", ctx).channel, "Public");
  assert.equal(k.classify("<Guild> Bob says, \"hi\"", ctx), null);          // not in the list: never created from text
  assert.equal(k.classify("General.Announce (#1): 3 unread (1, 2, 3)", ctx), null);
  assert.equal(k.classify("Bob pages: hi", ctx).kind, "page-in");           // a non-OOB world's pages still come from text
  assert.equal(k.classify("<Guild> Bob says, \"hi\"", { ...ctx, strict: false }).channel, "Guild");   // not strict yet: the old guess
});

test("learning the list drops guessed channels, keeps the listed ones, the player's settings and the pages", () => {
  const chat = createChat();
  const t = (c, x) => ({ t: 1, c, f: "", x, s: "t" });
  chat.add(t("Public", "<Public> Bob waves.")); chat.add(t("General.Announce", "General.Announce (#1): 3 unread")); chat.add(t("tell", "Zed pages: hi"));
  chat.add(t("Left", "<Left> x")); chat.setOwn("Mine", "+m"); chat.channel("Mine", "Mine");
  chat.channel("Public", "", "o");
  const gone = chat.purgeText({ confirm: ["Public"], only: true, pages: true });
  assert.deepEqual(gone.sort(), ["General.Announce", "Left"]);
  assert.deepEqual(chat.channels().map((c) => c.name).sort(), ["Mine", "Public", "tell"]);
  assert.equal(chat.all().filter((i) => i.c === "tell").length, 1);
});

test("a later probe replaces the list: a channel left since is dropped even though it was confirmed before", () => {
  const chat = createChat();
  chat.add({ t: 1, c: "A", f: "", x: "a", s: "t" }); chat.add({ t: 1, c: "B", f: "", x: "b", s: "t" });
  chat.purgeText({ confirm: ["A", "B"], only: true, pages: true });
  const gone = chat.purgeText({ confirm: ["A"], only: true, pages: true });
  assert.deepEqual(gone, ["B"]);
});
