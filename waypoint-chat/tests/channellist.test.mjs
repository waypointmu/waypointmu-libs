// node --test tests/*.test.mjs
// A world without OOB chat can still be strict: its own channel list (asked for with consent) is the authority.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createProbe, parseProbe, autoChannels, channelNames, startPolicy, DEFAULT_CONSENT, AUTO_FAMILIES } from "../scripts/js/probe.js";
import { createKnowledge, textFamilyOf, isCobra } from "../scripts/js/knowledge.js";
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

test("default consent: PennMUSH/CobraMUSH always (silent), the others ask; a saved choice wins; an old written-back ask does not count as a choice", () => {
  assert.deepEqual(DEFAULT_CONSENT, { penn: "always", mush: "ask", mux: "ask", rhost: "ask" });
  assert.deepEqual(startPolicy("penn", "mush", null), { policy: "always", chosen: false });
  for (const [tf, f] of [["mush", "mush"], ["mux", "mux"], ["rhost", "rhost"]]) assert.equal(startPolicy(tf, f, null).policy, "ask", tf);
  assert.deepEqual(startPolicy("penn", "mush", { ask: "never" }), { policy: "never", chosen: true });
  assert.deepEqual(startPolicy("penn", "mush", { ask: "ask", askChosen: true }), { policy: "ask", chosen: true });
  assert.deepEqual(startPolicy("penn", "mush", { ask: "ask" }), { policy: "always", chosen: false });   // the old default, written back
  assert.equal(autoChannels(createProbe("always"), table, "mush", { now: 1e9 }).ask, false);              // silent: no dialog
});

test("game types: cobramush is an OOB world by type; pennmush is not; text families per codebase", () => {
  const g = (type, name, family = "mush") => ({ type, name, family });
  assert.equal(isCobra(g("cobramush", "CobraMUSH")), true);
  for (const t of [g("pennmush", "PennMUSH"), g("tinymux", "TinyMUX"), g("rhost", "RhostMUSH"), g("evennia", "Evennia", "")]) assert.equal(isCobra(t), false, t.type);
  assert.deepEqual(["cobramush", "pennmush", "tinymush", "tinymux", "rhostmush"].map((t) => textFamilyOf({ family: "mush", type: t, name: t })), ["penn", "penn", "mush", "mux", "rhost"]);
  assert.equal(textFamilyOf({ family: "mush", type: "", name: "" }), "");
  assert.equal(textFamilyOf({ family: "", type: "circlemud" }), "");
});

test("an OOB world (a CobraMUSH type, before any message) takes nothing from text: board lines, <Chan> lines, pages, own patterns", () => {
  const k = createKnowledge(table, { v: 1, mode: "both", mine: [{ id: "m1", kind: "channel", template: "{channel}: {text}" }, { id: "m2", kind: "page-in", template: "{sender} pings: {text}" }] });
  const ctx = { family: "penn", known: new Set(["Public"]), oob: true, now: 1 };
  for (const l of ["General.Announce (#1): 3 unread (1, 2, 3)", '<Public> Bob says, "hi"', "<Guild> Bob waves.", "Bob pages: hi", "Public: mine", "Bob pings: x"]) assert.equal(k.classify(l, ctx), null, l);
  assert.equal(k.wants(true), false);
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
