// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL, createChat } from "../scripts/js/history.js";
import { createStrip } from "../scripts/js/strip.js";
import { createThreads } from "../scripts/js/threads.js";
import { bindings } from "../scripts/js/view.js";

const pageIn = (t, from, text, extra = {}) => ({ t, c: "tell", f: from, x: from + " pages: " + text, d: "in", n: from, ...extra });
const pageOut = (t, to, text) => ({ t, c: "tell", f: "", x: "You paged " + to + " with '" + text + "'", d: "out", n: to });

test("one thread per person, newest first, with counts", () => {
  const th = createThreads(), chat = createChat();
  [pageIn(1, "Bob", "a"), pageIn(2, "Ann", "b"), pageOut(3, "Bob", "c"), pageIn(4, "Bob", "d")].forEach((it) => chat.add(it));
  const list = th.list(chat.all());
  assert.deepEqual(list.map((t) => [t.title, t.count]), [["Bob", 3], ["Ann", 1]]);
  assert.equal(th.itemKey(pageIn(9, "bob", "x")), th.itemKey(pageIn(9, "Bob", "x")));   // case does not split a person
});

test("aliases resolve: Nveid (Nv) and Nv are one person", () => {
  const th = createThreads();
  assert.equal(th.person("Nveid (Nv)"), "Nveid");
  assert.equal(th.person("Nv"), "Nveid");
  assert.equal(th.itemKey(pageIn(1, "Nv", "x")), th.itemKey(pageIn(1, "Nveid", "x")));
  th.learnAlias("Jamie", "j");
  assert.equal(th.person("J"), "Jamie");
  const again = createThreads();
  again.restore(JSON.parse(JSON.stringify(th.save())));
  assert.equal(again.person("Nv"), "Nveid");
});

test("group conversations are keyed by who is in them, whatever the order", () => {
  const th = createThreads();
  const a = pageIn(1, "Bob", "hi", { g: "you and Ann" }), b = pageOut(2, "Ann, Bob", "hello"), c = pageIn(3, "Ann", "yo", { g: "Bob, you" });
  assert.equal(th.itemKey(a), th.itemKey(b));
  assert.equal(th.itemKey(a), th.itemKey(c));
  assert.notEqual(th.itemKey(a), th.itemKey(pageIn(4, "Bob", "just me")));
  assert.equal(th.note(a) && th.title(th.itemKey(a)), "Bob, Ann");
  assert.equal(th.to(th.itemKey(b)), "Bob, Ann");
});

test("unread counts per person, cleared when the thread is shown; a stranger makes a new thread", () => {
  const th = createThreads(), chat = createChat();
  const first = pageIn(1, "Bob", "a"); chat.add(first);
  const k = th.note(first);
  th.arrived(k, true); th.arrived(k, true);
  assert.equal(th.unread(k), 2);
  th.select(k);
  assert.equal(th.unread(k), 0);
  th.arrived(k, true);                    // showing: not unread
  assert.equal(th.unread(k), 0);
  const stranger = pageIn(5, "Zed", "hello"); chat.add(stranger);
  th.arrived(th.note(stranger), true);
  assert.equal(th.unread(th.itemKey(stranger)), 1);
  assert.equal(th.totalUnread(), 1);
  th.select(ALL);
  assert.equal(th.totalUnread(), 0);
});

test("a new person comes forward under the tab like a channel does, and the strip is limited", () => {
  const th = createThreads(), chat = createChat(), ts = createStrip({ favs: [], keep: null });
  const names = ["A", "B", "C", "D", "E", "F"];
  names.forEach((n, i) => chat.add(pageIn(i + 1, n, "hi")));
  ts.fill(th.list(chat.all()).map((t) => t.key));
  assert.equal(ts.tabs().length, 4);
  const z = pageIn(50, "Zed", "hello"); chat.add(z);
  assert.equal(ts.activity(th.note(z), 50, { selected: ALL }), true);
  assert.ok(ts.tabs().includes(th.itemKey(z)) && ts.isFresh(th.itemKey(z)));
  assert.equal(ts.tabs().length, 4);
});

test("the Pages tab shows only the selected person's messages and addresses the reply to them", () => {
  const th = createThreads(), chat = createChat();
  chat.setPage(true);
  [pageIn(1, "Bob", "a"), pageIn(2, "Ann", "b"), pageOut(3, "Bob", "c")].forEach((it) => { chat.add(it); th.note(it); });
  const key = th.itemKey(pageIn(0, "Bob", ""));
  const only = (it) => it.c !== "tell" || th.itemKey(it) === key;
  const b = bindings(chat, "tell", { tabbed: true, thread: key, threadTo: th.to(key), only });
  assert.equal(b.rows.length, 2);
  assert.equal(b.say.hint, "Page Bob");
  assert.equal(b.head.name, "Pages · Bob");
  assert.equal(b.threads.show, false);                 // shown when the script asks (it has the people)
  assert.equal(bindings(chat, "tell", { tabbed: true, threadsShow: true }).threads.show, true);
  assert.equal(bindings(chat, "tell", { tabbed: true }).rows.length, 3);
});

test("both families label and address the direct-message tab by their own words", () => {
  const mush = createChat(), mud = createChat();
  mush.setPage(true); mush.setDm("page");
  mud.setPage(false); mud.setDm("tell <name>");
  assert.equal(mush.caption("tell"), "Pages"); assert.equal(mush.command("tell"), "page");
  assert.equal(mud.caption("tell"), "Tell"); assert.equal(mud.command("tell"), "tell <name>");
  assert.equal(bindings(mud, "tell", { tabbed: true, threadTo: "Bob" }).say.hint, "Tell Bob");
  assert.equal(bindings(mush, "tell", { tabbed: true, threadTo: "Bob" }).say.hint, "Page Bob");
});
