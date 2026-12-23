// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { commonPrefix, createDecor, groups, rawUpTo } from "../scripts/js/decor.js";
import { plain } from "../scripts/js/knowledge.js";
import { createChat, createGate, ALL } from "../scripts/js/history.js";
import { createDedupe } from "../scripts/js/pages.js";
import { bindings } from "../scripts/js/view.js";

// the real CobraMUSH sample: the channel is "Director", the decoration "(Directors)", the speaker "Nveid"
const SAMPLE = "\u001b[1m\u001b[38;5;9m(\u001b[0m\u001b[38;5;3mDirectors\u001b[1m\u001b[38;5;9m)\u001b[0m Nveid says, \"test\"";
const read = (d, channel, talker, raw, now = 0) => { const x = plain(raw); const r = d.read(channel, talker, x, raw, now); return { ...r, x, deco: x.slice(0, r.dp).trim(), title: r.ti, rest: x.slice(r.dp + r.tl) }; };

test("the exact sample: anchored on the talker, whatever the decoration is, its colours kept", () => {
  const d = createDecor();
  const r = read(d, "Director", "Nveid", SAMPLE);
  assert.deepEqual([r.deco, r.title, r.rest], ["(Directors)", "", 'Nveid says, "test"']);
  assert.equal(d.ansi("Director"), "\u001b[1m\u001b[38;5;9m(\u001b[0m\u001b[38;5;3mDirectors\u001b[1m\u001b[38;5;9m)\u001b[0m");
  assert.equal(d.learned("Director").text, "(Directors)");
});

test("fancy decorations unrelated to the channel name: ANSI art, unicode, emoji, a banner", () => {
  const d = createDecor();
  for (const [c, deco, talker, line] of [
    ["Director", "«~Director~»", "Nveid", "«~Director~» Nveid says, \"x\""],
    ["Staff", "=== BOARD ===", "Ann", "=== BOARD === Ann says, \"x\""],
    ["Chat", "🛰️ [Net]", "Bob", "🛰️ [Net] Bob waves."],
    ["Trade", "【交易】", "Zed", "【交易】 Zed says, \"x\""],
  ]) {
    const r = read(d, c, talker, line);
    assert.equal(r.deco, deco, c);
    assert.equal(r.rest.startsWith(talker), true, c);
  }
});

test("a chantitle sits between the decoration and the speaker: kept, per speaker, and not baked into the decoration", () => {
  const d = createDecor();
  const a = read(d, "Director", "Nveid", '(Directors) [Cmdr] Nveid says, "test"');
  assert.deepEqual([a.deco, a.title, a.rest], ["(Directors)", "Cmdr", 'Nveid says, "test"']);
  const b = read(d, "Director", "Bob", '(Directors) [Ens. Jr] Bob says, "hi"');   // another speaker, another title with a space and a dot
  assert.deepEqual([b.deco, b.title], ["(Directors)", "Ens. Jr"]);
  const c = read(d, "Director", "Ann", '(Directors) Ann says, "no title"');
  assert.deepEqual([c.deco, c.title], ["(Directors)", ""]);
  assert.equal(d.learned("Director").text, "(Directors)");          // titles did not change the decoration
  assert.equal(d.title("Director", "Nveid"), "Cmdr");
  assert.equal(d.title("Director", "Bob"), "Ens. Jr");
  assert.equal(d.title("Director", "Ann"), "");
  // the title changes over time
  assert.equal(read(d, "Director", "Nveid", '(Directors) [Fleet Admiral] Nveid says, "again"').title, "Fleet Admiral");
  assert.equal(d.title("Director", "Nveid"), "Fleet Admiral");
  // and is taken off
  assert.equal(read(d, "Director", "Nveid", '(Directors) Nveid says, "plain"').title, "");
  assert.equal(d.title("Director", "Nveid"), "");
});

test("a title with brackets or colours, and an angle decoration", () => {
  const d = createDecor();
  read(d, "Public", "Bob", "<Public> Bob says, \"first\"");
  const r = read(d, "Public", "Bob", "<Public> \u001b[33m[Sir Bob, KBE]\u001b[0m Bob says, \"x\"");
  assert.equal(r.deco, "<Public>");
  assert.equal(r.title, "Sir Bob, KBE");
  assert.equal(r.rest.startsWith("Bob says"), true);
});

test("a name with an alias or spaces", () => {
  const d = createDecor();
  const r = read(d, "Public", "Nveid (Nv)", '<Public> Nveid (Nv) says, "x"');
  assert.equal(r.deco, "<Public>");
  assert.equal(r.rest.startsWith("Nveid (Nv) says"), true);
  assert.equal(read(d, "Public", "Ann Marie", '<Public> Ann Marie says, "x"').deco, "<Public>");
});

test("emits and joins with no speaker: the learned decoration, else the common prefix of recent lines", () => {
  const d = createDecor();
  read(d, "Director", "Nveid", '(Directors) Nveid says, "x"');
  const e = read(d, "Director", "", "(Directors) The bell rings.");
  assert.deepEqual([e.deco, e.rest], ["(Directors)", "The bell rings."]);
  // a channel never heard from a speaker: two emits teach the prefix
  const f = createDecor();
  assert.equal(read(f, "Board", "", "<<Board>> first notice").un, true);        // one line is not enough: shown whole
  const g = read(f, "Board", "", "<<Board>> second notice");
  assert.equal(g.un, false);
  assert.equal(g.deco, "<<Board>>");
  assert.equal(commonPrefix(["[A] [B] one", "[A] [B] two"]), "[A] [B]");
  assert.equal(commonPrefix(["one"]), "");
});

test("a counter or clock inside the decoration is masked, a changed format is relearned", () => {
  const d = createDecor();
  read(d, "Log", "Bob", "<Log> (41) Bob says, \"a\"");
  read(d, "Log", "Ann", "<Log> (42) Ann says, \"b\"");
  const r = read(d, "Log", "Zed", "<Log> (43) Zed says, \"c\"");
  assert.equal(r.deco, "<Log> (43)");                  // the same group for three speakers is decoration, not a title
  for (const [n, w] of [[44, "Bob"], [45, "Ann"], [46, "Zed"], [47, "Bob"]]) read(d, "Log", w, "<Log> (" + n + ") " + w + " says, \"x\"");
  assert.equal(d.learned("Log").text, "<Log> (#)");
  // the channel is reformatted mid-session: the new form takes over once it is the more frequent
  for (let i = 0; i < 6; i++) read(d, "Log", "Bob", '{Log} Bob says, "n"');
  assert.equal(d.learned("Log").text, "{Log}");
  assert.equal(read(d, "Log", "Bob", '{Log} Bob says, "n"').deco, "{Log}");
});

test("overrides: show everything, a custom prefix", () => {
  const d = createDecor();
  assert.equal(d.setOverride("Public", "all"), true);
  assert.deepEqual(read(d, "Public", "Bob", '<Public> Bob says, "x"').dp, 0);
  assert.equal(d.setOverride("Public", "custom", "<Public>"), true);
  const r = read(d, "Public", "Bob", '<Public> Bob says, "x"');
  assert.equal(r.deco, "<Public>");
  assert.equal(d.setOverride("Public", "nonsense"), false);
  const again = createDecor(JSON.parse(JSON.stringify(d.save())));
  assert.deepEqual(again.override("Public"), { mode: "custom", prefix: "<Public>" });
});

test("learned data persists, is bounded, ignores junk and matches text lines later", () => {
  const d = createDecor(); read(d, "Director", "Nveid", SAMPLE, 9); read(d, "Director", "Nveid", '(Directors) [Cmdr] Nveid says, "t"');
  const again = createDecor(JSON.parse(JSON.stringify(d.save())));
  assert.equal(again.learned("Director").text, "(Directors)");
  assert.equal(again.title("Director", "Nveid"), "Cmdr");
  assert.equal(again.ansi("Director").includes("\u001b[38;5;3m"), true);
  assert.deepEqual(again.match("\u001b[1m(Directors)\u001b[0m Ann waves."), { channel: "Director", rest: "Ann waves." });
  assert.equal(again.match("(Other) x"), null);
  assert.equal(createDecor({ v: 2, channels: [[7, {}], ["x", { win: "no" }]], titles: [[1, 2]], override: [["x", { mode: "bad" }]] }).size(), 0);
  const big = createDecor();
  for (let i = 0; i < 120; i++) read(big, "C" + i, "Bob", "<C" + i + "> Bob says, \"y\"");
  assert.ok(big.size() <= 80);
  assert.ok(new RegExp(d.pattern("Director")).test("(Directors) Nveid"));
});

test("groups and rawUpTo", () => {
  assert.deepEqual(groups("(A) [B] x").map((g) => g.text), ["(A)", "[B]"]);
  assert.deepEqual(groups("=== X ==="), []);
  assert.equal(rawUpTo("\u001b[1mab\u001b[0mcd", 2), "\u001b[1mab\u001b[0m");
});

test("the same message as OOB and as a text line is kept once (OOB wins), and the main-text line is gated", () => {
  const dd = createDedupe(), chat = createChat();
  const p = "(Directors) Nveid says, \"test\"";
  assert.equal(dd.double("text", p, 1000), false);
  chat.add({ t: 1000, c: "Director", f: "Nveid", x: p, s: "t" });
  assert.equal(dd.double("gmcp", p, 1100), true);
  assert.equal(chat.upgrade({ t: 1100, c: "Director", f: "Nveid", x: p }), true);
  assert.equal(chat.size(), 1);
  const dd2 = createDedupe();
  assert.equal(dd2.double("gmcp", p, 2000), false);
  assert.equal(dd2.double("text", p, 2100), true);
  const g = createGate(); g.expect(p, 3000);
  assert.equal(g.take(p, 3100), true);
  assert.equal(g.take(p, 3200), false);
});

test("rows: the All view hides the decoration (the badge says the channel), shows the title as its own part, keeps colours; unparsed lines show whole", () => {
  const chat = createChat();
  chat.channel("Director", "Director");
  const x = '(Directors) [Cmdr] Nveid says, "test"';
  chat.add({ t: 1, c: "Director", f: "Nveid", x, dp: 12, tl: 7, ti: "Cmdr" });
  let r = bindings(chat, ALL, { tabbed: true }).rows[0];
  assert.deepEqual([r.tag, r.before, r.title, r.who, r.text], ["Director", "", "Cmdr", "Nveid", ' says, "test"']);
  chat.add({ t: 2, c: "Director", f: "", x: "=== weird === unparsed line", un: true });
  r = bindings(chat, ALL, { tabbed: true }).rows[1];
  assert.equal(r.text, "=== weird === unparsed line");
  assert.equal(r.unparsed, true);
  const own = bindings(chat, "Director", { tabbed: true }).rows[0];
  assert.deepEqual([own.tag, own.before, own.title, own.who, own.text], [undefined, "", "Cmdr", "Nveid", ' says, "test"']);   // in its own tab: no badge, no decoration, the title kept
  const all = bindings(chat, "Director", { tabbed: true, display: "all" }).rows[0];
  assert.equal(all.before, "(Directors) [Cmdr] ");                  // Prefix: show everything shows the line as sent
});

test("the owner's row: '(Directors) test Nveid says, \"test\"' where test is the title, in the Director tab and in All", () => {
  const d = createDecor(), chat = createChat();
  chat.channel("Director", "Director");
  const x = '(Directors) test Nveid says, "test"';
  const r = d.read("Director", "Nveid", x, x, 1);            // nothing learned yet, and still the title is told from the decoration
  assert.deepEqual([x.slice(0, r.dp).trim(), r.ti], ["(Directors)", "test"]);
  const r2 = d.read("Director", "Nveid", x, x, 2);
  assert.equal(d.learned("Director").text, "(Directors)");   // the title is not baked into the decoration
  chat.add({ t: 1, c: "Director", f: "Nveid", x, dp: r2.dp, tl: r2.tl, ti: r2.ti });
  chat.add({ t: 2, c: "Director", f: "Jamie", x: '(Directors) Jamie looks, "hm"', dp: 12, tl: 0 });
  const own = bindings(chat, "Director", { tabbed: true }).rows;
  assert.deepEqual([own[0].tag, own[0].before, own[0].title, own[0].who, own[0].text], [undefined, "", "test", "Nveid", ' says, "test"']);
  assert.deepEqual([own[1].before, own[1].who, own[1].text], ["", "Jamie", ' looks, "hm"']);
  const all = bindings(chat, ALL, { tabbed: true }).rows;
  assert.deepEqual([all[0].tag, all[0].title, all[0].who], ["Director", "test", "Nveid"]);
  // an unparsed or unlearned line is still shown as sent
  chat.add({ t: 3, c: "Director", f: "", x: "== raw ==", un: true });
  assert.equal(bindings(chat, "Director", { tabbed: true }).rows[2].text, "== raw ==");
});
