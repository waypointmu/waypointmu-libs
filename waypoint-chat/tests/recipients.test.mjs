// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { addNames, build, hint, parseTo, prefill, recentRow, suggest } from "../scripts/js/recipients.js";
import { createChat, ALL } from "../scripts/js/history.js";
import { createThreads } from "../scripts/js/threads.js";
import { createKnowledge } from "../scripts/js/knowledge.js";
import { bindings } from "../scripts/js/view.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));

test("typed names are taken as typed: unknown, partial, aliases, doubles, several", () => {
  assert.deepEqual(parseTo("Zork"), ["Zork"]);                       // not in any list: still accepted
  assert.deepEqual(parseTo("Nvei"), ["Nvei"]);                       // a partial name goes as typed: the game resolves it
  assert.deepEqual(parseTo("a b  c"), ["a", "b", "c"]);
  assert.deepEqual(parseTo("Ann Marie, Bob and Cy"), ["Ann Marie", "Bob", "Cy"]);
  assert.deepEqual(parseTo("bob, Bob"), ["bob"]);
  assert.deepEqual(parseTo("   "), []);
  assert.deepEqual(addNames(["Bob"], ["bob", "Zed"]), ["Bob", "Zed"]);
});

test("suggestions are shortcuts: prefix first, then contains, chosen ones left out, capped", () => {
  const src = [["Nveid", "Ann", "Bram"], ["Anna", "Bob", "Nveid", "Joan"]];
  assert.deepEqual(suggest("an", src), ["Ann", "Anna", "Joan"]);
  assert.deepEqual(suggest("an", src, ["ann"]), ["Anna", "Joan"]);
  assert.deepEqual(suggest("", src), []);
  assert.deepEqual(suggest("zz", src), []);
  assert.equal(suggest("a", [["a1", "a2", "a3", "a4", "a5", "a6", "a7"]]).length, 6);
});

test("the sending line follows the family: MUSH page, several at once; MUD tell, one each", () => {
  assert.deepEqual(build("page", ["Bob"], "hi", true), ["page Bob=hi"]);
  assert.deepEqual(build("page", ["a", "b", "c"], "hi", true), ["page a b c=hi"]);
  assert.deepEqual(build("page", ["a", "b"], "hi", false), ["page a=hi", "page b=hi"]);
  assert.deepEqual(build("tell <name>", ["Bob"], "hi", false), ["tell Bob hi"]);
  assert.deepEqual(build("tell <name>", ["a", "b"], "hi", true), ["tell a hi", "tell b hi"]);
  assert.deepEqual(build("page", [], "hi", true), []);
  assert.equal(table.families.mush.multiPage, true);
  assert.equal(table.families.mud.multiPage, false);
  assert.equal(table.families.mush.dmCommand, "page");
  assert.equal(table.families.mud.dmCommand, "tell <name>");
});

test("the placeholder names the person only when exactly one is set", () => {
  assert.equal(hint([], true), "Choose who to page in To: first");
  assert.equal(hint([], false), "Choose who to tell in To: first");
  assert.equal(hint(["Bob"], true), "Page Bob");
  assert.equal(hint(["Bob"], false), "Tell Bob");
  assert.equal(hint(["Bob", "Ann"], true), "Page 2 people");
  const chat = createChat(); chat.setPage(true);
  assert.equal(bindings(chat, "tell", { tabbed: true, recipients: [] }).say.hint, "Choose who to page in To: first");
  assert.equal(bindings(chat, "tell", { tabbed: true, recipients: ["Bob"] }).say.hint, "Page Bob");
  assert.equal(bindings(chat, "tell", { tabbed: true, recipients: ["Bob"] }).to.show, true);
  assert.equal(bindings(chat, "gossip", { tabbed: true }).to.show, false);
});

const pageIn = (t, from) => ({ t, c: "tell", f: from, x: from + " pages: hi", d: "in", n: from });

test("on All pages To is pre-filled with the most recent partner; recent row: favourites first, capped, the rest in More", () => {
  const th = createThreads(), chat = createChat();
  for (let i = 0; i < 8; i++) chat.add(pageIn(i + 1, "P" + i));
  chat.add({ t: 20, c: "tell", f: "", x: "You paged P2 with 'x'", d: "out", n: "P2" });
  const list = th.list(chat.all());
  assert.deepEqual(prefill(list), ["P2"]);                 // the last page sent counts
  assert.deepEqual(prefill([]), []);
  const row = recentRow(list, [list.find((t) => t.title === "P0").key], 5);
  assert.equal(row.shown.length, 5);
  assert.equal(row.shown[0].title, "P0");                  // pinned first
  assert.equal(row.shown[1].title, "P2");                  // then newest
  assert.equal(row.more, 3);                               // narrow: the rest is behind More (N)
  assert.equal(recentRow(list, [], 12).more, 0);
});

test("rejection replies: an unknown name and not-connected are page notes the widget can flag", () => {
  const k = createKnowledge(table);
  const n = k.classify("I don't recognize that name.", { family: "mush", now: 0 });
  assert.equal(n.kind, "page-note");
  assert.equal(k.classify("Bob is not connected.", { family: "mush", now: 0 }).recipient, "Bob");
  assert.equal(k.classify("No one by that name.", { family: "mud", now: 0 }).kind, "page-note");
});

test("a note joins the thread of the people it answers, and a mix of known and unknown names makes one group thread", () => {
  const th = createThreads(), chat = createChat();
  chat.add(pageIn(1, "Bob"));
  const known = th.itemKey(pageIn(1, "Bob"));
  const mixed = { t: 2, c: "tell", f: "", x: "You paged Bob, Zork with 'hi'", d: "out", n: "Bob, Zork" };
  chat.add(mixed);
  assert.notEqual(th.itemKey(mixed), known);
  assert.equal(th.title(th.note(mixed)), "Bob, Zork");
  const note = { t: 3, c: "tell", f: "", x: "I don't recognize that name.", d: "note", n: "Bob, Zork" };
  assert.equal(th.itemKey(note), th.itemKey(mixed));
  assert.ok(prefill(th.list(chat.all()))[0]);
  void ALL;
});
