// node --test tests/*.test.mjs
// PennMUSH / CobraMUSH channel text, built from the servers' own format strings (the source file:line is named on each).
// Penn src/extchat.c channel_send(): buff = "<Chan> " + [title " "] + name + (say: ` says, "msg"` | pose: " msg" | semipose: "msg") ; emit: "<Chan> msg".
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createKnowledge, isBoardLine } from "../scripts/js/knowledge.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));
const k = () => createKnowledge(table, null);
const KNOWN = new Set(["Public", "Code Help"]);
const cls = (line, known = KNOWN, family = "penn") => k().classify(line, { family, known, now: 1 });

// builders mirroring the C strings
const say = (chan, title, name, msg) => `<${chan}> ${title ? title + " " : ""}${name} says, "${msg}"`;          // extchat.c:3888 T(" %s, \"%s\"") after "<%s> [title ]name"
const pose = (chan, title, name, msg) => `<${chan}> ${title ? title + " " : ""}${name} ${msg}`;                  // extchat.c:3882 CB_POSE: name, ' ', message
const semi = (chan, title, name, msg) => `<${chan}> ${title ? title + " " : ""}${name}${msg}`;                    // extchat.c:3885 CB_SEMIPOSE: no space
const emit = (chan, msg) => `<${chan}> ${msg}`;                                                                  // extchat.c:3871 CB_EMIT
const presence = (chan, name, msg) => `<${chan}> ${name} ${msg}`;                                                // extchat.c:3871-3880 CB_PRESENCE: no title

test("speech, with and without a title", () => {
  let got = cls(say("Public", "", "Bob", "hello there"));
  assert.deepEqual([got.kind, got.channel, got.sender, got.text], ["channel", "Public", "Bob", "hello there"]);
  got = cls(say("Code Help", "Wizard", "Ann Marie", "how?"));
  assert.equal(got.channel, "Code Help"); assert.match(got.sender, /Ann Marie$/); assert.equal(got.text, "how?");
});

test("pose and semipose on a known channel; a pose is a pose", () => {
  const p = cls(pose("Public", "", "Bob", "waves."));
  assert.deepEqual([p.channel, p.sender, p.text, p.form], ["Public", "Bob", "waves.", "pose"]);
  const s = cls(semi("Public", "", "Bob", "'s face falls."));
  assert.equal(s.channel, "Public");   // read as a pose of "Bob's": the semipose cannot be told apart from text alone
  assert.equal(s.text, "face falls.");
});

test("emit (@cemit): a speakerless line cannot be told from a pose by text; with the channel known it is that channel's line", () => {
  const got = cls(emit("Public", "The bell rings."));
  assert.equal(got.channel, "Public"); assert.equal(got.text.endsWith("bell rings."), true);
  // not yet strict (no channel list learned): any <Chan> line is a tentative guess; once the list is learned, an unlisted channel is refused
  assert.equal(k().classify(emit("Nowhere", "The bell rings."), { family: "penn", known: KNOWN, strict: true, now: 1 }), null);
});

test("connect and disconnect lines (bsd.c chat_player_announce) are events on known channels only", () => {
  for (const msg of ["has connected.", "has disconnected."]) {
    const got = cls(presence("Public", "Chili", msg));
    assert.equal(got.kind, "channel"); assert.equal(got.event, msg.replace(/^has |\.$/g, "")); assert.equal(got.sender, "Chili");
    assert.equal(cls(presence("Unknown", "Chili", msg)), null);
  }
});

test("join and leave announcements by others: events on a known channel, never a new channel", () => {
  for (const [msg, ev] of [["has joined this channel.", "joined"], ["has left this channel.", "left"]]) {
    assert.equal(cls(presence("Public", "Bob", msg)).event, ev);
    assert.equal(cls(presence("Brand New", "Bob", msg)), null);
  }
});

test("the player's own join and leave (extchat.c 1364, 1408; CobraMUSH 1485, 1532) and being joined or removed", () => {
  assert.deepEqual([cls("CHAT: You join channel <Public>.", new Set()).kind, cls("CHAT: You join channel <Public>.", new Set()).channel], ["own-join", "Public"]);
  assert.equal(cls("CHAT: You leave channel <Public>.").kind, "own-leave");
  assert.equal(cls("CHAT: Bob joins you to channel <Public>.", new Set()).kind, "own-join");        // 1272
  assert.equal(cls("CHAT: Bob removes you from channel <Public>.").kind, "own-leave");              // 1303
  assert.equal(cls("CHAT: Bob has removed all users from <Public>.").kind, "own-leave");            // 2571
});

test("the player's own confirmations and errors are channel notes", () => {
  const notes = [
    ["CHAT: You are already on channel <Public>.", "Public"], ["CHAT: You are already on channel <Public>", "Public"],   // Penn 1331 / Cobra 1450
    ["CHAT: You are not on channel <Public>.", "Public"], ["You are not on channel <Public>.", "Public"],
    ["You will no longer hear messages on channel <Public>.", "Public"], ["You will now hear messages on channel <Public>.", "Public"],
    ["You will no longer hear connection messages on channel <Public>.", "Public"],
    ["You no longer appear on channel <Public>'s who list.", "Public"], ["You are not permitted to hide on channel <Public>.", "Public"],
    ["Connect messages on channel <Public> will now be combined with others.", "Public"],
    ["Title set for channel <Public>.", "Public"], ["Title cleared for (NoTitles) channel <Public>.", "Public"],
    ["Sorry, you're not allowed to speak on channel <Public>.", "Public"], ["CHAT: You can't do that with channel <Public>.", "Public"],
    ["To channel Public: Bob says, \"hi\"", "Public"], ["Cemit to channel Public: The bell rings.", "Public"],
    ["CHAT: I don't recognize that channel.", undefined], ["CHAT: I don't know which channel you mean.", undefined],
    ["You must be on that channel to speak on it.", undefined], ["You must stop gagging that channel to speak on it.", undefined],
    ["Guests are not allowed to join channels.", undefined], ["Guests may not leave channels.", undefined], ["You are not on any channels.", undefined],
  ];
  for (const [line, channel] of notes) {
    const got = cls(line);
    assert.ok(got, line); assert.equal(got.kind, "chan-note", line); assert.equal(got.channel, channel, line);
  }
});

test("negatives: the board, WHO, channel lists and recall headers are not chat", () => {
  for (const l of ["General.Announce (#1): 3 unread (1, 2, 3)", "Announcements (#1): 21 unread (4, 5)", "-------------- Unread Postings on the Global Bulletin Board ---------------",
    "Player Name          On For Idle  Doing", "Chili                 00:12   0s  ", "Members of channel <Public> are:", "CHAT: Channel list: Public, Newbie",
    "CHAT: Recall from channel <Public>", "CHAT: End recall", "Name                              Users Msgs Chan Type Status Buf",
    "GAME: Chili has connected from 203.0.113.7", 'You say, "hello"']) {
    assert.equal(cls(l, new Set(["Public", "General.Announce", "Announcements"])), null, l);
  }
  assert.equal(isBoardLine("Announcements (#1): 21 unread (4, 5)"), true);
});

test("a tinymush/tinymux/rhost world never reads the penn own-join and note forms", () => {
  for (const f of ["mush", "mux", "rhost"]) assert.equal(cls("CHAT: You join channel <Public>.", KNOWN, f), null, f);
});
