// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL, createChat } from "../scripts/js/history.js";
import { ago, createStrip, DM, pick } from "../scripts/js/strip.js";
import { bindings } from "../scripts/js/view.js";

const NAMES = ["tell", "Admin", "Builders", "Code", "Combat", "Federation-OOC", "KickAss", "Klingon-OOC", "Planes", "Public", "Registration",
  "Romulan-OOC", "Space", "WpmuTest", "Director", "Trade", "Help"];   // 17 channels

const world = () => {
  const chat = createChat(), strip = createStrip();
  for (const n of NAMES) chat.channel(n, n);
  strip.fill(NAMES);
  return { chat, strip };
};

test("many channels: five tabs at most, the direct messages first, the rest behind More", () => {
  const { strip } = world();
  assert.equal(strip.tabs().length + 1, 5);
  assert.equal(strip.tabs()[0], DM);
  assert.equal(strip.more(NAMES).length, NAMES.length - 4);
});

test("activity on a channel behind More takes the least recently used slot, marked new, nothing else moves", () => {
  const { strip } = world();
  const before = strip.tabs();
  strip.choose(before[2], 5000);
  strip.activity(before[1], 4000);
  strip.activity(before[3], 3000);
  assert.equal(strip.activity("Space", 6000, { selected: ALL }), true);
  const after = strip.tabs();
  assert.ok(after.includes("Space") && strip.isFresh("Space"));
  assert.equal(after.length, before.length);
  assert.equal(after[0], DM);
  assert.ok(after.includes(before[2]));
  assert.equal(after.indexOf("Space"), before.findIndex((n) => !after.includes(n)));
  assert.ok(!strip.more(NAMES).includes("Space"));
  strip.choose("Space", 7000);
  assert.equal(strip.isFresh("Space"), false);
});

test("a muted channel is not promoted; the selected channel and favourites are not evicted", () => {
  const { strip } = world();
  assert.equal(strip.activity("Space", 1, { muted: true }), false);
  const sel = strip.tabs()[2];
  for (let i = 0; i < 20; i++) strip.activity(NAMES[5 + (i % 10)], 10 + i, { selected: sel });
  assert.ok(strip.tabs().includes(sel) && strip.tabs().includes(DM));
  strip.toggleFav(sel);
  for (let i = 0; i < 20; i++) strip.activity(NAMES[5 + (i % 10)], 100 + i, { selected: ALL });
  assert.ok(strip.tabs().includes(sel));
});

test("pages are always primary while unread, even when every slot is a favourite", () => {
  const s2 = createStrip({ max: 3 });
  s2.restore({ v: 1, size: 3, favs: ["A", "B"], slots: ["A", "B"] });
  assert.equal(s2.activity("tell", 5, { unreadOf: () => 2 }), true);
  assert.ok(s2.tabs().includes("tell"));
  const s3 = createStrip({ max: 3 });
  s3.restore({ v: 1, size: 3, favs: ["A", "B"], slots: ["A", "B"] });
  assert.equal(s3.activity("Other", 5, { unreadOf: () => 0 }), false);
});

test("the number of tabs is settable and clamped, and trims the strip", () => {
  const { strip } = world();
  assert.equal(strip.setSize(8), true);
  strip.fill(NAMES);
  assert.equal(strip.tabs().length, 7);
  assert.equal(strip.setSize(2), true);
  assert.equal(strip.size, 3);
  assert.equal(strip.tabs().length, 2);
  assert.ok(strip.tabs().includes(DM));
});

test("favourites, size and recents survive save and restore, and a label change", () => {
  const { chat, strip } = world();
  strip.toggleFav("Space"); strip.setSize(6); strip.choose("Space", 9000);
  const again = createStrip();
  again.restore(JSON.parse(JSON.stringify(strip.save())));
  assert.deepEqual(again.favourites(), strip.favourites());
  assert.equal(again.size, 6);
  assert.equal(again.lastUsed("Space"), 9000);
  assert.deepEqual(again.tabs(), strip.tabs());
  chat.setPage(true);
  assert.equal(chat.caption(DM), "Pages");
  assert.ok(again.isFav(DM));
  again.restore({ v: 9 });
  assert.equal(again.size, 6);
  again.restore({ v: 1, size: "x", favs: [1, "B", ALL], slots: null });
  assert.deepEqual(again.favourites(), ["B"]);
});

test("first run with history: the direct messages, then the most active channels", () => {
  const strip = createStrip();
  strip.seed(new Map([["Public", 40], ["tell", 1], ["Code", 3], ["Space", 90], ["Help", 2], ["Trade", 70]]));
  assert.deepEqual(strip.tabs(), ["tell", "Space", "Trade", "Public"]);
});

test("the picker filters by words, lists favourites and unread first, with counts and time", () => {
  const { chat, strip } = world();
  chat.select("Public");
  chat.add({ t: 1000, c: "Space", f: "A", x: "A: hi" });
  chat.add({ t: 2000, c: "Space", f: "A", x: "A: again" });
  strip.toggleFav("Code");
  const all = pick(chat, strip, "", 62000);
  assert.equal(all.length, NAMES.length);
  assert.deepEqual(all.slice(0, 3).map((r) => r.name), ["Space", "tell", "Code"].sort((a, b) => all.findIndex((r) => r.name === a) - all.findIndex((r) => r.name === b)));
  const space = all.find((r) => r.name === "Space");
  assert.equal(space.unread, 2);
  assert.equal(space.ago, "1m");
  assert.deepEqual(pick(chat, strip, "ooc fed", 0).map((r) => r.name), ["Federation-OOC"]);
  assert.deepEqual(pick(chat, strip, "zzz", 0), []);
  assert.equal(ago(0, 5), "");
  assert.equal(ago(1000, 3000), "now");
  assert.equal(ago(1, 3 * 3600 * 1000), "3h");
});

test("bindings: the head, the menu and the picker follow the state", () => {
  const { chat, strip } = world();
  chat.select("Space");
  let b = bindings(chat, "Space", { tabbed: true, strip, menu: true });
  assert.equal(b.head.name, "Space");
  assert.equal(b.menu.open, true);
  assert.equal(b.fav, "Make a favourite");
  assert.equal(b.tabsize, "Tabs shown: 5 (change)");
  assert.equal(b.picker.closed, true);
  b = bindings(chat, ALL, { tabbed: true, strip, menu: true, picker: true });
  assert.equal(b.menu.open, false);
  assert.equal(b.picker.open, true);
  assert.equal(b.picker.closed, false);
  assert.equal(b.head.name, "All channels");
  assert.equal(b.head.show, false);   // All needs no heading
  b = bindings(chat, "Space", { tabbed: false, strip, picker: true });
  assert.equal(b.head.show, false);
  assert.equal(b.picker.open, false);
  assert.match(b.rows[0].text, /^No messages yet/);
});

test("text lines are replaced by the game's own OOB copy, which wins", () => {
  const chat = createChat();
  chat.add({ t: 1, c: "Public", f: "Bob", x: '<Public> Bob says, "hi"', s: "t" });
  assert.equal(chat.upgrade({ t: 2, c: "Public", f: "Bob", x: "hi" }), true);
  assert.equal(chat.size(), 1);
  assert.equal(chat.all()[0].s, undefined);
  assert.equal(chat.all()[0].t, 1);
  assert.equal(chat.upgrade({ t: 3, c: "Public", f: "Bob", x: "hi" }), false);   // an OOB item is never replaced
});

import { readFileSync } from "node:fs";
test("the chat layout and script use only shared style roles", () => {
  const ROLES = new Set(["widget", "card", "section", "identity", "meters", "danger", "title", "dim", "strong", "badge", "avatar", "members", "health", "mana", "moves", "xp", "foe", "percent", "low", "chat", "tabs", "tab", "on", "muted", "actions", "quiet", "say", "messages", "mapper", "tools", "where", "map", "hue0", "hue1", "hue2", "hue3", "hue4", "hue5"]);
  const xml = readFileSync(new URL("../widgets/chat.layout.xml", import.meta.url), "utf8");
  for (const m of xml.matchAll(/\sstyle="([^"]*)"/g)) for (const w of m[1].split(/\s+/)) assert.ok(ROLES.has(w), "unknown style role " + w);
  const main = readFileSync(new URL("../scripts/js/main.js", import.meta.url), "utf8");
  for (const m of main.matchAll(/role: "([^"]*)"/g)) for (const w of m[1].split(/\s+/)) if (w) assert.ok(ROLES.has(w) || /^hue/.test(w), "unknown role " + w);
});

test("the log says the day when it changes", () => {
  const chat = createChat();
  const d1 = new Date(2026, 11, 21, 23, 50).getTime(), d2 = new Date(2026, 11, 22, 0, 10).getTime();
  chat.add({ t: d1, c: "Public", f: "A", x: "A: late" }); chat.add({ t: d1 + 1000, c: "Public", f: "A", x: "A: later" }); chat.add({ t: d2, c: "Public", f: "A", x: "A: new day" });
  const rows = bindings(chat, "Public", { tabbed: true }).rows;
  assert.equal(rows.length, 4);
  assert.match(rows[2].text, /^—— Tue 22 Dec ——$/);
});

test("All view: the badge names the channel, so the raw prefix is left out of the row (the stored line keeps it)", () => {
  const chat = createChat();
  chat.channel("WpmuTest", "WpmuTest"); chat.channel("Director", "Director");
  chat.add({ t: 1, c: "WpmuTest", f: "Bram", x: '<WpmuTest> Bram says, "hi"', s: "t" });
  chat.add({ t: 2, c: "Director", f: "Ann", x: "(Directors) Ann waves." });
  chat.add({ t: 3, c: "Director", f: "", x: "<Other> keep this" });
  const rows = bindings(chat, ALL, { tabbed: true }).rows;
  assert.equal(rows[0].before, ""); assert.equal(rows[0].tag, "WpmuTest"); assert.equal(rows[0].who, "Bram");
  assert.equal(rows[1].before, ""); assert.equal(rows[1].tag, "Director");
  assert.equal(rows[2].text, "<Other> keep this");               // a different name stays
  assert.equal(chat.all()[0].x, '<WpmuTest> Bram says, "hi"');
  const own = bindings(chat, "WpmuTest", { tabbed: true }).rows[0];
  assert.equal(own.before, "");                                      // the channel's own tab knows the channel too: nothing to repeat
});

test("All view: a channel selector for the composer, not a plain hint", () => {
  const chat = createChat();
  chat.channel("Public", "Public");
  const none = bindings(chat, ALL, { tabbed: true });
  assert.equal(none.say.show, false);
  assert.equal(none.say.why, "Pick a channel to talk");
  const b = bindings(chat, ALL, { tabbed: true, sayOn: "Public", sayChoices: 3, sayOpen: true });
  assert.equal(b.say.show, true);
  assert.equal(b.say.hint, "Say on Public");
  assert.equal(b.say.why, "");
  assert.equal(b.sayon.show, true); assert.equal(b.sayon.open, true); assert.equal(b.sayon.text, "Public ▾");
  assert.equal(bindings(chat, "Public", { tabbed: true, sayOn: "Public" }).sayon.show, false);
});

import { sayChoices, sayDefault } from "../scripts/js/strip.js";
test("Say on lists real channels only; the default is the last real one spoken on, else the first real tab", () => {
  const tabs = ["tell", "Public", "Space", "Code"];
  assert.deepEqual(sayChoices(tabs), ["Public", "Space", "Code"]);
  assert.deepEqual(sayChoices([ALL, "tell"]), []);
  assert.equal(sayDefault("", ["tell", "Public", "Space"], tabs), "Public");
  assert.equal(sayDefault("Space", ["tell", "Public", "Space"], tabs), "Space");
  assert.equal(sayDefault("tell", ["tell", "Public"], tabs), "Public");      // paging is not saying
  assert.equal(sayDefault("Gone", ["Public"], tabs), "Public");
  assert.equal(sayDefault("", ["tell"], ["tell"]), "");                       // no real channel yet: keep the hint
});

test("Pages: To appears only on All pages (or in add-people mode); a person's thread is fixed, with a + to start a group", () => {
  const chat = createChat(); chat.setPage(true);
  const to = (o) => bindings(chat, "tell", { tabbed: true, ...o }).to;
  assert.equal(to({ thread: ALL }).show, true);
  assert.equal(to({ thread: ALL }).addbtn, false);
  assert.equal(to({ thread: "bob" }).show, false);
  assert.equal(to({ thread: "bob" }).addbtn, true);
  assert.equal(to({ thread: "bob", addMode: true }).show, true);
  assert.equal(to({ thread: "bob", addMode: true }).addbtn, false);
  assert.equal(bindings(chat, "tell", { tabbed: true, thread: "bob", recipients: ["Bob"] }).say.hint, "Page Bob");
  assert.equal(bindings(chat, "Public", { tabbed: true }).to.show, false);
});
