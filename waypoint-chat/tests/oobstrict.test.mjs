// node --test tests/*.test.mjs
// Plain game output (the CobraMUSH CNET bulletin board) is never chat, and an OOB world never gets channels from text.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createKnowledge, isBoardLine } from "../scripts/js/knowledge.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));
const BOARD = ["General.Announce (#1): 3 unread (1, 2, 3)", "Space.Announce (#8): 1 unread (1)", "Unread Postings on the Global Bulletin Board",
  "\x1b[1mGeneral.Announce (#1): 3 unread (1, 2, 3)\x1b[0m", "21:05 Space.Announce (#8): 1 unread (1)"];
const FAMILIES = ["", "penn", "mush", "mux", "rhost", "mud"];
const MODES = ["auto", "standard", "both", "mine", "off"];

test("isBoardLine: the board shape and heading, not real chat", () => {
  for (const l of BOARD) assert.equal(isBoardLine(l), true, l);
  for (const l of ['<Public> Bob says, "hi"', "Bob (Gossip): hello", "[Public] Bob: hi", "Unread mail: 3"]) assert.equal(isBoardLine(l), false, l);
});

test("board lines are never chat: any family, any mode, OOB known or not, with a catch-all pattern of the player's own", () => {
  for (const family of FAMILIES) for (const mode of MODES) for (const oob of [false, true]) {
    const k = createKnowledge(table, { v: 1, mode, mine: [{ id: "m1", kind: "channel", template: "{channel}: {text}" }, { id: "m2", kind: "channel", re: "^(?<channel>.+?) \\(#\\d+\\): (?<text>.*)$" }] });
    for (const l of BOARD) assert.equal(k.classify(l, { family, known: new Set(["General.Announce", "Space.Announce", "Public"]), oob, now: 1 }), null, [family, mode, oob, l].join("|"));
  }
});

test("the mud-paren rule runs only for a positive mud family", () => {
  const line = "Bob (Gossip): hello there";
  const k = () => createKnowledge(table, null);
  assert.equal(k().classify(line, { family: "mud", now: 1 }).channel, "Gossip");
  for (const family of ["", "penn", "mush", "mux", "rhost"]) assert.equal(k().classify(line, { family, now: 1 }), null, family);
});

test("unknown family still reads the common MUSH channel forms", () => {
  const k = createKnowledge(table, null);
  assert.equal(k.classify('<Public> Bob says, "hi"', { family: "", now: 1 }).channel, "Public");
  assert.equal(k.classify('[Space] Ann says, "x"', { family: "", now: 1 }).channel, "Space");
});

test("OOB world: text never creates a channel, speaker or page", () => {
  const k = createKnowledge(table, null);
  const ctx = { family: "", known: new Set(["Public"]), oob: true, now: 1 };
  k.add("channel", "{channel}: {text}"); k.add("page-in", "{sender} pings: {text}");
  assert.equal(k.classify("Gossip: unknown channel", ctx), null);       // unknown channel: refused
  assert.equal(k.classify("Bob pings: hello", ctx), null);               // a page: refused
  assert.equal(k.classify("Bob pages: hello", ctx), null);               // standard rules step aside
  assert.equal(k.classify("Public: attaches", ctx), null);               // not even the player's own pattern, on a channel OOB knows
});

test("a family-less, OOB-unknown-yet state does not turn board lines into chat even with channels known", () => {
  const k = createKnowledge(table, null);
  assert.equal(k.classify("General.Announce (#1): 3 unread (1, 2, 3)", { family: "", known: new Set(), oob: false, now: 1 }), null);
});

// real lines from a PennMUSH-family, non-OOB world (M*U*S*H) with its own bulletin board
const MUSH_BOARD = ["-------------- Unread Postings on the Global Bulletin Board ---------------",
  "Announcements (#1): 21 unread (4, 5, 6, 7)", "M*U*S*H Showcase (#4): 42 unread (1, 2, 3)", "Non-M*U*S*H Ads/Recruiting (#7): 2 unread (3, 4)",
  "Questions about clients (#10): 89 unread (1, 2, 3, 4, 5)"];

test("M*U*S*H board lines and the dashed heading are board lines; real channel lines are not", () => {
  for (const l of MUSH_BOARD) assert.equal(isBoardLine(l), true, l);
  for (const l of ["<Public> Chili has connected.", '<Public> Bob says, "hello (#1): not a board"', "[Public] Bob: see (#1): 3 unread"]) assert.equal(isBoardLine(l), false, l);
});

test("M*U*S*H fixture: family unknown and mush never yield channels or pages from the board; real lines still classify", () => {
  for (const family of ["", "penn", "mush"]) for (const mode of MODES) {
    const k = createKnowledge(table, { v: 1, mode, mine: [{ id: "m1", kind: "channel", template: "{channel}: {text}" }] });
    for (const l of MUSH_BOARD) assert.equal(k.classify(l, { family, now: 1 }), null, family + "|" + mode + "|" + l);
  }
  const k = createKnowledge(table, null);
  assert.equal(k.classify("<Public> Chili has connected.", { family: "penn", known: new Set(["Public"]), now: 1 }).event, "connected");
  assert.equal(k.classify("<Public> Chili has connected.", { family: "penn", now: 1 }), null);   // an event never makes a channel
  assert.equal(k.classify('<Public> Bob says, "hello (#1): not a board"', { family: "", now: 1 }).text, "hello (#1): not a board");
});

test("channel text styles are per codebase: Penn/Cobra angle only, Tiny/Mux/Rhost bracket, unknown angle + full-says brackets", () => {
  const ang = '<Public> Bob says, "hi"', brk = '[Public] Bob says, "hi"', k = () => createKnowledge(table, null);
  for (const f of ["penn"]) { assert.equal(k().classify(ang, { family: f, now: 1 }).channel, "Public"); assert.equal(k().classify(brk, { family: f, now: 1 }), null); }
  for (const f of ["mush", "mux", "rhost"]) { assert.equal(k().classify(brk, { family: f, now: 1 }).channel, "Public"); assert.equal(k().classify(ang, { family: f, now: 1 }), null); }
  assert.equal(k().classify(ang, { family: "", now: 1 }).channel, "Public");
  assert.equal(k().classify(brk, { family: "", now: 1 }).channel, "Public");
  // unknown: no bare bracket emits or poses
  assert.equal(k().classify("[Public] Bob waves.", { family: "", known: new Set(["Public"]), now: 1 }), null);
  assert.equal(k().classify("[Public] Bob waves.", { family: "mush", known: new Set(["Public"]), now: 1 }).form, "pose");
  // pages work in every MUSH family
  for (const f of ["", "penn", "mush", "mux", "rhost"]) assert.equal(k().classify("Bob pages: hi", { family: f, now: 1 }).kind, "page-in", f);
});
