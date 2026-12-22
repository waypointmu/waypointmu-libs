// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PATTERNS, MAX_PATTERNS, checkPattern, createDedupe, createPages, lastPager, pageLine } from "../scripts/js/pages.js";
import { createChat } from "../scripts/js/history.js";
import { bindings } from "../scripts/js/view.js";

const pg = () => createPages(null);
const m = (line, p = pg()) => p.match(line, 0);

test("incoming pages: CobraMUSH formats and the screenshot line", () => {
  assert.deepEqual(m("Jamie (j) pages: I mean the color gradients."), { dir: "in", from: "Jamie", to: "", text: "I mean the color gradients." });
  assert.deepEqual(m("Bob pages: hi there"), { dir: "in", from: "Bob", to: "", text: "hi there" });
  assert.deepEqual(m("Bob pages Ann, Cy: hello all"), { dir: "in", from: "Bob", to: "Ann, Cy", text: "hello all" });
  assert.deepEqual(m("From afar, Bob waves."), { dir: "in", from: "Bob", to: "", text: "waves." });
  assert.deepEqual(m("From afar (to Ann, Cy), Bob (b) waves."), { dir: "in", from: "Bob", to: "Ann, Cy", text: "waves." });
  assert.equal(m("Bob pages: x").dir, "in");
});
test("outgoing pages", () => {
  assert.deepEqual(m("You paged Jamie with 'yeah I can see everything'"), { dir: "out", from: "", to: "Jamie", text: "yeah I can see everything" });
  assert.deepEqual(m("You paged Jamie with 'ok'."), { dir: "out", from: "", to: "Jamie", text: "ok" });
  assert.equal(m("You paged (blind) Ann, Cy with 'x'").to, "Ann, Cy");
  assert.deepEqual(m("Long distance to Jamie: Me waves."), { dir: "out", from: "", to: "Jamie", text: "Me waves." });
});
test("whispers", () => {
  assert.deepEqual(m("Bob whispers: psst"), { dir: "in", from: "Bob", to: "", text: "psst" });
  assert.deepEqual(m("Bob whispers to Ann and Cy: psst"), { dir: "in", from: "Bob", to: "Ann and Cy", text: "psst" });
  assert.deepEqual(m('Bob whispers, "psst"'), { dir: "in", from: "Bob", to: "", text: "psst" });
  assert.deepEqual(m('You whisper, "psst" to Bob.'), { dir: "out", from: "", to: "Bob", text: "psst" });
  assert.equal(m("Bob whispers to Ann."), null);
});
test("normal speech is not captured", () => {
  for (const l of ['Nveid says, "pages: x"', 'You say, "Bob pages: hi"', 'Nveid says "Bob pages: hi"', "Bob says, \"he whispers: no\"",
    "A page of the book turns.", "Welcome to the game", 'Nveid pages", "x', '[Public] Nveid: Jamie pages: nope']) {
    assert.equal(m(l), null, l);
  }
});
test("cheap prefilter, line length and rate cap", () => {
  const p = pg();
  assert.equal(p.match("nothing here", 0), null);
  assert.equal(p.match("Bob pages: " + "x".repeat(2000), 0), null);
  let hits = 0;
  for (let i = 0; i < 100; i++) if (p.match("Bob pages: hi", 5)) hits++;
  assert.equal(hits, 40);
  assert.ok(p.match("Bob pages: hi", 1100));
});
test("pattern validation and caps", () => {
  assert.equal(checkPattern({ dir: "in", re: "^(?<from>\\w+) says (?<text>.*)$" }), "");
  assert.match(checkPattern({ dir: "up", re: "(?<text>x)" }), /in or out/);
  assert.match(checkPattern({ dir: "in", re: "" }), /empty/);
  assert.match(checkPattern({ dir: "in", re: "(?<text>" + "a".repeat(200) + ")" }), /200/);
  assert.match(checkPattern({ dir: "in", re: "^(?<from>\\w+)$" }), /text/);
  assert.match(checkPattern({ dir: "in", re: "(?<text>[a" }), /valid/);
  assert.match(checkPattern({ dir: "in", re: "^((a+)+)(?<text>b)" }), /costly/);
  assert.match(checkPattern({ dir: "in", re: "(?<text>a)\\1" }), /back/);
  const p = pg();
  assert.equal(p.add("in", "x(") !== "", true);
  while (p.patterns().length < MAX_PATTERNS) assert.equal(p.add("in", "^Z(?<text>.*)$"), "");
  assert.match(p.add("in", "^Y(?<text>.*)$"), /At most/);
  p.reset();
  assert.equal(p.patterns().length, DEFAULT_PATTERNS.length);
  assert.ok(DEFAULT_PATTERNS.every((d) => checkPattern(d) === ""));
});
test("saved patterns round trip; bad saved entries are dropped; custom patterns match", () => {
  const p = pg();
  assert.equal(p.add("in", "^(?<from>\\w+) pings you: (?<text>.*)$"), "");
  p.setOn(false);
  const q = createPages(JSON.parse(JSON.stringify(p.save())));
  assert.equal(q.on(), false);
  assert.equal(q.patterns().length, DEFAULT_PATTERNS.length + 1);
  assert.equal(createPages({ patterns: [{ dir: "in", re: "(" }, { dir: "in", re: "(?<text>x)" }] }).patterns().length, 1);
  p.setOn(null);
  assert.equal(p.enabled(true), true);
  assert.equal(p.enabled(false), false);
  p.setOn(true);
  assert.equal(p.enabled(false), true);
  const hit = createPages({ patterns: [{ dir: "in", re: "^(?<from>\\w+) pages-you: (?<text>.*)$" }] }).match("Zed pages-you: yo", 0);
  assert.equal(hit.from, "Zed");
});
test("a page that also arrives over GMCP is kept once", () => {
  const d = createDedupe();
  assert.equal(d.double("text", "hello  there", 0), false);
  assert.equal(d.double("gmcp", "hello there", 1000), true);
  assert.equal(d.double("gmcp", "hello there", 1100), false);   // nothing left to match
  assert.equal(d.double("text", "later", 0), false);
  assert.equal(d.double("gmcp", "later", 2500), false);          // outside the window
  assert.equal(d.double("text", "same", 5000), false);
  assert.equal(d.double("text", "same", 5100), false);           // the same source twice is two pages
});
test("replies: page <to>=<text>, the last pager, an explicit To:", () => {
  assert.equal(pageLine("page", "Jamie", "hi"), "page Jamie=hi");
  assert.equal(pageLine("page <name>=", "Jamie", "hi"), "page Jamie=hi");
  assert.equal(pageLine("tell <name>", "Jamie", "hi"), "tell Jamie hi");
  const c = createChat();
  c.add({ t: 1, c: "tell", f: "Ann", x: "Ann pages: a", d: "in", n: "Ann" });
  c.add({ t: 2, c: "tell", f: "", x: "You paged Cy with 'b'", d: "out", n: "Cy" });
  assert.equal(lastPager(c.all()), "Ann");
  assert.equal(lastPager([]), "");
});
test("the page channel: label, default command only on a MUSH, history round trip", () => {
  const c = createChat();
  assert.equal(c.command("tell"), "");          // not guessed when the kind is unknown
  c.setPage(true);
  assert.equal(c.command("tell"), "page");
  c.setOwn("tell", "pg");
  assert.equal(c.command("tell"), "pg");
  c.add({ t: 5, c: "tell", f: "Jamie", x: "Jamie (j) pages: hi", d: "in", n: "Jamie", r: [{ text: "Jamie (j) pages: hi", bold: true }] });
  const d = createChat();
  d.restore(JSON.parse(JSON.stringify(c.save())), 0);
  const it = d.items("tell")[0];
  assert.equal(it.d, "in"); assert.equal(it.n, "Jamie"); assert.equal(it.r.length, 1);
  assert.equal(d.caption("tell"), "Tell");
  d.setPage(true);
  assert.equal(d.caption("tell"), "Pages");
});
test("bindings show the page controls only on the page tab", () => {
  const c = createChat(), p = pg();
  c.setPage(true);
  c.add({ t: 1, c: "tell", f: "Ann", x: "Ann pages: a", d: "in", n: "Ann" });
  const b = bindings(c, "tell", { tabbed: true, pages: p });
  assert.equal(b.pages.show, true);
  assert.match(b.pages.tohint, /Ann/);
  assert.match(b.pages.capture, /auto/);
  assert.equal(bindings(c, "gossip", { tabbed: true, pages: p }).pages.show, false);
  assert.equal(bindings(c, "tell", { tabbed: true }).pages.show, false);
});
