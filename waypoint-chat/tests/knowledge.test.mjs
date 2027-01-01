// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MODES, checkRegex, compileTemplate, createKnowledge, plain } from "../scripts/js/knowledge.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));
const kn = (saved) => createKnowledge(table, saved);
const at = (k, line, ctx = {}) => k.classify(line, { family: "penn", now: 0, ...ctx });

// Real-looking sample lines per family: [line, kind, expected parts]
const MUSH = [
  ['<Public> Bob says, "hi there"', "channel", { channel: "Public", sender: "Bob", text: "hi there" }],
  ['<Public> [Wizard] Bob says, "hi"', "channel", { channel: "Public", sender: "Bob", title: "Wizard", text: "hi" }],
  ['<Code Help> Ann Marie says, "how?"', "channel", { channel: "Code Help", sender: "Ann Marie", text: "how?" }],
  ["<Public> Bob waves.", "channel", { channel: "Public", sender: "Bob", text: "waves.", form: "pose" }],
  ["<Public> Bob has joined this channel.", "channel", { channel: "Public", sender: "Bob", event: "joined" }],
  ["<Public> Bob has left this channel.", "channel", { event: "left" }],
  ['[Space] Ann says, "x"', "channel", { channel: "Space", sender: "Ann", text: "x" }],
  ['[Federation-OOC] [Cdr] Kirk asks, "now?"', "channel", { channel: "Federation-OOC", sender: "Kirk", title: "Cdr", text: "now?" }],
  ["Nveid (Nv) pages: hello", "page-in", { sender: "Nveid", alias: "Nv", text: "hello" }],
  ["Bob pages: hi", "page-in", { sender: "Bob", text: "hi" }],
  ["Jamie (j) pages: test", "page-in", { sender: "Jamie", alias: "j", text: "test" }],
  ["Jamie pages: test", "page-in", { sender: "Jamie", text: "test" }],
  ["Jamie(j) pages: test", "page-in", { sender: "Jamie", alias: "j", text: "test" }],
  ["(To: Ann(a) and Bob) Jamie(j) pages: test", "page-in", { sender: "Jamie", others: "Ann(a) and Bob", text: "test" }],
  ["To (Ann, Bob), Jamie pages: test", "page-in", { sender: "Jamie", others: "Ann, Bob", text: "test" }],
  ["From afar, Jamie(j) waves.", "page-in", { sender: "Jamie", alias: "j", text: "waves.", form: "pose" }],
  ["(To: Ann and Bob) From afar, Jamie(j) waves.", "page-in", { sender: "Jamie", others: "Ann and Bob", text: "waves." }],
  ["From afar, to (Ann, Bob): Jamie waves.", "page-in", { sender: "Jamie", others: "Ann, Bob", text: "waves." }],
  ["You sense that Jamie(j) is looking for you in Lobby", "page-in", { sender: "Jamie", text: "Lobby" }],
  ["You paged Bob with ‘hello’", "page-out", { recipient: "Bob", text: "hello" }],
  ["You paged (Ann, Cy) with ‘x’", "page-out", { recipient: "Ann, Cy", text: "x" }],
  ["Long distance to (Ann, Cy): You wave.", "page-out", { recipient: "Ann, Cy" }],
  ["Bob whispers “psst”", "page-in", { sender: "Bob", form: "whisper", text: "psst" }],
  ["You sense: Bob waves.", "page-in", { sender: "Bob", form: "whisper", text: "waves." }],
  ['You whisper “psst” to Bob.', "page-out", { recipient: "Bob", text: "psst" }],
  ["Reject message from Bob: busy", "page-note", { recipient: "Bob", text: "busy" }],
  ["[Public] Bob has connected.", "channel", { channel: "Public", sender: "Bob", event: "connected" }],
  ["From afar, Bob pages: hi", "page-in", { sender: "Bob", text: "hi" }],
  ["Bob pages you and Ann: hello both", "page-in", { sender: "Bob", others: "you and Ann", text: "hello both" }],
  ["From afar, Bob waves.", "page-in", { sender: "Bob", form: "pose" }],
  ["Long distance, Bob waves at you.", "page-in", { sender: "Bob", form: "pose" }],
  ["You paged Bob with 'hello there'", "page-out", { recipient: "Bob", text: "hello there" }],
  ["You paged Ann, Cy with 'x'.", "page-out", { recipient: "Ann, Cy", text: "x" }],
  ["Long distance to Bob: You wave.", "page-out", { recipient: "Bob", text: "You wave." }],
  ["Bob whispers: psst", "page-in", { sender: "Bob", form: "whisper", text: "psst" }],
  ['You whisper "psst" to Bob', "page-out", { recipient: "Bob", text: "psst" }],
  ['You whisper to Bob, "psst"', "page-out", { recipient: "Bob", text: "psst" }],
  ["Bob is not connected.", "page-note", { recipient: "Bob" }],
  ["Your message has been delivered but Bob is away: back soon", "page-note", { recipient: "Bob", state: "away", text: "back soon" }],
  ["Away message from Bob: at lunch", "page-note", { recipient: "Bob", text: "at lunch" }],
];
const MUD = [
  ["Bob tells you: hello", "page-in", { sender: "Bob", text: "hello" }],
  ["Bob tells you, 'hello'", "page-in", { sender: "Bob", text: "hello" }],
  ["You tell Bob: hi", "page-out", { recipient: "Bob", text: "hi" }],
  ["You told Bob 'hi'", "page-out", { recipient: "Bob", text: "hi" }],
  ["Bob gossips, 'anyone?'", "channel", { channel: "gossips", sender: "Bob", text: "anyone?" }],
  ["You gossip, 'yes'", "channel", { sender: "You", form: "own" }],
  ["Bob tells the group, 'ready'", "channel", { channel: "group", sender: "Bob", text: "ready" }],
  ["[Gossip] Bob: hi", "channel", { channel: "Gossip", sender: "Bob", text: "hi" }],
  ["Bob (Newbie): hi", "channel", { channel: "Newbie", sender: "Bob", text: "hi" }],
];

for (const [name, family, corpus] of [["PennMUSH/CobraMUSH", "penn", MUSH.filter((r) => !r[0].startsWith("["))], ["TinyMUSH", "mush", MUSH.filter((r) => r[0].startsWith("[") || !/^<|Public/.test(r[0]) && !/^<(?:Public|Code)/.test(r[0]))], ["MUD", "mud", MUD]]) {
  test("the " + name + " family classifies its sample lines", () => {
    const k = kn();
    for (const [line, kind, want] of corpus) {
      const got = at(k, line, { family, known: new Set(["Public"]) });   // penn join/leave events are only for a known channel
      assert.ok(got, "no match: " + line);
      assert.equal(got.kind, kind, line);
      for (const [key, v] of Object.entries(want)) assert.equal(got[key], v, line + " -> " + key);
    }
  });
}

test("ANSI colour, %x codes, a timestamp and trailing blanks are looked through", () => {
  const k = kn();
  assert.equal(plain("\x1b[1;36m<Public>\x1b[0m Bob says, \"hi\"  \r\n"), '<Public> Bob says, "hi"');
  assert.equal(at(k, '\x1b[1;36m<Public>\x1b[0m \x1b[33mBob\x1b[0m says, "hi"  ').sender, "Bob");
  assert.equal(at(k, '[12:03] <Public> Bob says, "hi"').channel, "Public");
  assert.equal(at(k, "%xhBob%xn pages: hi").text, "hi");
  assert.equal(at(k, "\x1b[32mYou paged Bob with 'hi'\x1b[0m").kind, "page-out");
});

test("generic forms are tried only for channels that are known", () => {
  const k = kn();
  const a = at(k, "[Trade] The bell rings.", { known: new Set(), family: "mush" });
  assert.notEqual(a && a.form, "emit");
  const b = at(k, "[Trade] The bell rings.", { known: new Set(["trade"]), family: "mush" });
  assert.ok(b && b.channel === "Trade");
  assert.equal(at(k, "<Trade> The bell rings.", { known: new Set(["trade"]) }).channel, "Trade");   // Penn/Cobra: the angle emit
  // "Word: text" is not a channel form on CobraMUSH-family servers (channels are <Chan> or [Chan]);
  // the mud family still has it, and only for known channels
  assert.equal(at(k, "Trade: sold out", { known: new Set(["Trade"]), family: "mush" }), null);
  assert.equal(at(k, "Trade: sold out", { known: new Set(), family: "mud" }), null);
  const c = at(k, "Trade: sold out", { known: new Set(["Trade"]), family: "mud" });
  assert.deepEqual([c.channel, c.text], ["Trade", "sold out"]);
  assert.equal(at(k, "Welcome to the game!"), null);
});

test("an unknown family tries only the MUSH forms; a known one only its own", () => {
  const k = kn();
  assert.equal(at(k, "Bob tells you: hi", { family: "" }), null);
  assert.equal(at(k, "Bob pages: hi", { family: "" }).kind, "page-in");
  assert.equal(at(k, "Bob tells you: hi", { family: "mush" }), null);
  assert.equal(at(k, "Bob pages: hi", { family: "mud" }), null);
});

test("modes: off, standard, standard + mine, only mine, and auto follows OOB", () => {
  const k = kn();
  assert.equal(k.add("channel", '{channel} | {sender} says: {text}'), "");
  const own = "Public | Bob says: hello", std = '<Public> Bob says, "hello"';
  assert.deepEqual(MODES, ["auto", "standard", "both", "mine", "off"]);
  assert.ok(at(k, std)); assert.equal(at(k, own), null);   // auto, no OOB: the standard table only
  k.setMode("off");
  assert.equal(at(k, std), null); assert.equal(at(k, own), null);
  k.setMode("standard");
  assert.ok(at(k, std)); assert.equal(at(k, own), null);
  k.setMode("both");
  assert.ok(at(k, std)); assert.equal(at(k, own).sender, "Bob");
  k.setMode("mine");
  assert.equal(at(k, std), null); assert.equal(at(k, own).by, "m1");
  k.setMode("auto");
  assert.ok(at(k, std, { oob: false }));
  assert.equal(at(k, std, { oob: true }), null);          // the game sends chat itself: standard text matching steps aside
  assert.equal(at(k, own, { oob: true }), null);          // OOB: no text matching decides anything, the player's own patterns included
  assert.equal(at(k, own, { oob: true, known: new Set(["Public"]) }), null);
  assert.equal(k.wants(false), true); k.setMode("off"); assert.equal(k.wants(true), false);
  assert.equal(k.setMode("nonsense"), false);
});

test("a custom template compiles, matches, and is switched off, reordered and removed", () => {
  const c = compileTemplate('<{channel}> {sender} says, "{text}"');
  assert.match(c.re, /^\^<\(\?<channel>/);
  const k = kn();
  k.setMode("mine");
  assert.equal(k.add("channel", '{channel}> {sender} yells "{text}"'), "");
  assert.equal(k.add("page-in", "{sender} sends you a note: {text}"), "");
  assert.equal(at(k, 'Ham> Bob yells "run"').text, "run");
  assert.equal(at(k, "Zed sends you a note: x").kind, "page-in");
  k.toggle(0);
  assert.equal(at(k, 'Ham> Bob yells "run"'), null);
  k.toggle(0);
  assert.equal(k.move(1, -1), true);
  assert.equal(k.mine()[0].kind, "page-in");
  assert.equal(k.remove(0), true);
  assert.equal(k.mine().length, 1);
  assert.match(compileTemplate("{sender} no text").error, /needs \{text\}/);
  assert.match(compileTemplate("{bogus} {text}").error, /Unknown part/);
  assert.match(compileTemplate("{text} {text}").error, /twice/);
});

test("regex safety: length, back references, nested repeats, no text part, bad syntax, slow patterns", () => {
  assert.equal(checkRegex("^(?<text>.*)$"), "");
  assert.match(checkRegex("(?<text>" + "a".repeat(300) + ")"), /At most/);
  assert.match(checkRegex("^(a)\\1(?<text>.*)$"), /back references/);
  assert.match(checkRegex("^(a+)+(?<text>.*)$"), /costly/);
  assert.match(checkRegex("^(?<text>.*"), /valid/);
  assert.match(checkRegex("^a.*$"), /needs a/);
  assert.match(checkRegex(""), /empty/);
  const k = kn();
  assert.match(k.add("channel", "^(x*)*(?<text>.*)$"), /costly/);
  assert.match(k.add("nonsense", "{text}"), /kind is one of/);
  for (let i = 0; i < 24; i++) assert.equal(k.add("channel", "{channel}" + i + " {text}"), "");
  assert.match(k.add("channel", "{channel}x {text}"), /At most 24/);
});

test("the test box says what a line is, which pattern matched and what was tried", () => {
  const k = kn();
  const e = k.explain('<Public> Bob says, "hi"', { family: "penn" });
  assert.equal(e.result.kind, "channel"); assert.equal(e.result.by, "penn-say");
  assert.ok(e.tried.length >= 2 && e.tried.at(-1).hit);
  assert.equal(k.explain("nothing to see", { family: "mush" }).result, null);
  k.add("page-in", "{sender} signals: {text}");
  const m = k.explain("Zed signals: yo", { family: "mush" });
  assert.equal(m.result, null);                          // auto, no OOB: standard only
  k.setMode("both");
  assert.equal(k.explain("Zed signals: yo", { family: "mush" }).result.source, "mine");
});

test("lines that look like chat but match nothing are kept to learn from, and a template is made from a sample", () => {
  const k = kn();
  assert.equal(at(k, "Zork: the lamp is lit"), null);
  assert.equal(at(k, "{{ Ven }} Bob chants, loudly"), null);
  assert.deepEqual(k.unsorted(), ["Zork: the lamp is lit"]);
  const l = k.learn('<Kingdom> Bob roars, "attack"');
  assert.equal(l.kind, "channel");
  assert.equal(l.template, "<{channel}> {sender} {text}");
  assert.equal(k.add(l.kind, l.template), "");
  k.setMode("both");
  assert.equal(at(k, '<Kingdom> Ann roars, "ho"').sender, "Ann");
  assert.equal(k.learn('<Kingdom> Bob says, "x"').template, '<{channel}> {sender} says, "{text}"');
  assert.deepEqual(k.learn("Zork: hi"), { kind: "channel", template: "{channel}: {text}" });
  assert.equal(k.learn("nothing"), null);
});

test("patterns export, import with validation, and survive save and restore", () => {
  const k = kn();
  k.add("channel", "{channel} :: {sender} :: {text}"); k.add("page-out", "You buzz {recipient}: {text}");
  k.setMode("both");
  const out = k.exportJson();
  const j = kn();
  assert.equal(j.importJson(out), "");
  assert.equal(j.mine().length, 2);
  assert.match(j.importJson("not json"), /Not JSON/);
  assert.match(j.importJson('{"mine":[{"kind":"channel","re":"^(a+)+(?<text>.*)$"}]}'), /Pattern 1: .*costly/);
  assert.equal(j.mine().length, 2);                       // a bad import changes nothing
  const r = createKnowledge(table, JSON.parse(JSON.stringify(k.save())));
  assert.equal(r.mode(), "both"); assert.equal(r.mine().length, 2);
  assert.equal(createKnowledge(table, { mode: "weird", mine: [{ kind: "channel", re: "(" }] }).mode(), "auto");
});

test("long lines and floods are not matched", () => {
  const k = kn();
  assert.equal(at(k, "Bob pages: " + "x".repeat(2000)), null);
  let hits = 0;
  for (let i = 0; i < 500; i++) if (k.classify("Bob pages: hi", { family: "mush", now: 5 })) hits++;
  assert.ok(hits <= 300);
  assert.ok(k.classify("Bob pages: hi", { family: "mush", now: 1100 }));
});
