// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL, clock, createChat, createGate, fitRuns, parts, runsFrom, speak } from "../scripts/js/history.js";
import { bindings } from "../scripts/js/view.js";

const m = (c, x, t = 0) => ({ t, c, f: "Bram", x });

test("history is capped", () => {
  const c = createChat(3);
  for (let i = 0; i < 10; i++) c.add(m("gossip", "n" + i));
  assert.equal(c.size(), 3);
  assert.match(c.lines("gossip")[0], /n7$/);
});
test("timestamps and channel names", () => {
  const c = createChat(), t = new Date(2026, 0, 1, 9, 5).getTime();
  c.channel("gossip", "Gossip");
  c.add(m("gossip", "hello", t));
  assert.equal(clock(t), "09:05");
  assert.deepEqual(c.lines(ALL), ["09:05  [Gossip] Bram: hello"]);
  assert.deepEqual(c.lines("gossip"), ["09:05  Bram: hello"]);
});
test("unread counts only what is not being looked at", () => {
  const c = createChat();
  c.add(m("gossip", "seen in All"));
  assert.equal(c.unread("gossip"), 0);
  c.select("newbie");
  c.add(m("gossip", "a")); c.add(m("gossip", "b"));
  c.add(m("gossip", "in its own window"), true);
  assert.equal(c.unread("gossip"), 2);
  c.select("gossip");
  assert.equal(c.unread("gossip"), 0);
});
test("a muted channel leaves All and counts nothing", () => {
  const c = createChat();
  c.select("newbie");
  c.toggleMute("gossip");
  c.add(m("gossip", "a"));
  assert.equal(c.unread("gossip"), 0);
  assert.deepEqual(c.lines(ALL), []);
  assert.equal(c.lines("gossip").length, 1);
  c.toggleMute("gossip");
  assert.equal(c.lines(ALL).length, 1);
});
test("save and restore keep history, mutes and hidden channels", () => {
  const a = createChat();
  a.add(m("gossip", "old"));
  a.toggleMute("market"); a.toggleHidden("newbie");
  const b = createChat();
  b.add(m("gossip", "new"));
  b.restore(JSON.parse(JSON.stringify(a.save())), 5000);
  assert.deepEqual(b.lines("gossip").map((l) => l.slice(7)), ["Bram: old", "Bram: new"]);
  assert.ok(b.muted("market") && b.hidden("newbie"));
});
test("the last saved message repeated after a reload is dropped once", () => {
  const saved = { v: 1, items: [m("gossip", "last")] };
  const early = createChat();
  early.add(m("gossip", "last", 10));
  early.restore(saved, 10);
  assert.equal(early.size(), 1);
  const late = createChat();
  late.restore(saved, 1000);
  assert.equal(late.add(m("gossip", "last", 1200)), false);
  assert.equal(late.add(m("gossip", "last", 1300)), true);
  assert.equal(late.size(), 2);
});
test("damaged saved data is ignored", () => {
  const c = createChat();
  c.restore("nonsense");
  c.restore({ v: 1, items: [null, { x: 4 }] });
  assert.equal(c.size(), 0);
});
test("the gate hides only an exact line, once, for a short time", () => {
  const g = createGate(2000);
  g.expect("Bram gossips: anyone up?", 1000);
  assert.equal(g.take("You see Bram gossips: anyone up?", 1100), false);
  assert.equal(g.take("Bram gossips: anyone", 1100), false);
  assert.equal(g.take("Bram   gossips: anyone up?  ", 1100), true);
  assert.equal(g.take("Bram gossips: anyone up?", 1200), false);
  g.expect("Bram gossips: anyone up?", 2000);
  assert.equal(g.take("Bram gossips: anyone up?", 4100), false);
});
test("the gate never hides very short text", () => {
  const g = createGate();
  g.expect("> ok", 0);
  assert.equal(g.take("> ok", 1), false);
});
test("multi-line messages are matched line by line", () => {
  const g = createGate();
  g.expect("Bram says: first line\nand the second line", 0);
  assert.equal(g.take("and the second line", 1), true);
  assert.equal(g.take("Bram says: first line", 1), true);
});
test("the speaker is picked out of a message", () => {
  assert.deepEqual(parts({ f: "Bram", x: "Bram gossips: hi" }), ["", "Bram", " gossips: hi"]);
  assert.deepEqual(parts({ f: "Bram", x: "hi" }), ["", "Bram: ", "hi"]);
  assert.deepEqual(parts({ f: "", x: "A bell tolls." }), ["", "", "A bell tolls."]);
});

test("where a line can be spoken, and with what", () => {
  const table = [
    // channel, the game's command, the player's, what is typed to speak, the question asked
    ["Public", "+public", "", "+public hi", ""],
    ["Two Words", "@chat Two Words=", "", "@chat Two Words=hi", ""],
    ["Public", "+public", "pub", "pub hi", ""],
    ["Public", "+public", "   ", "+public hi", ""],
    ["Quiet", "", "", null, "How do you talk on Quiet?"],
    ["Quiet", "", "q", "q hi", ""],
    [ALL, "", "", null, "Pick a channel to talk"],
  ];
  for (const [name, game, mine, line, why] of table) {
    let c = createChat();
    if (name !== ALL) { c.channel(name); c.setCommand(name, game); c.setOwn(name, mine); }
    const saved = c.save();
    c = createChat();
    c.restore(saved); // the same before and after a reload
    const b = bindings(c, name, { tabbed: true });
    assert.equal(b.say.why, why, name);
    assert.equal(b.how.show, name !== ALL && line === null, name);
    assert.equal(c.command(name) ? speak(c.command(name), "hi") : null, line, name);
  }
  const c = createChat();
  c.setCommand("Public", "+public");
  assert.equal(bindings(c, "Public", { editing: true }).how.show, true);
  assert.equal(bindings(c, "Public", { problem: "Not sent: offline" }).say.why, "Not sent: offline");
});

// the way main.js turns a raw message into an item: plain text for storing and matching, runs for drawing
import { ansiRuns, stripAnsi } from "../../layout-core/files/lib/layout-core.js";
const intake = (raw, t = 1, c = "Public", f = "") => {
  const x = stripAnsi(raw).replace(/[\r\n]+$/, "");
  const it = { t, c, f, x }, r = fitRuns(ansiRuns(raw), x);
  if (r) it.r = r;
  return it;
};
const join = (r) => r.map((p) => p.text).join("");

test("colour: the text stays plain, the runs add up to it, whatever stands in for ESC", () => {
  for (const e of ["\x1b", "\u241b", "\ufffd", "\ufffc", "\\u001b", "\\e", "^[", "\u009b"]) {
    const raw = e === "\u009b" ? "\u009b1;34m(\u009b36mPublic\u009b34m)\u009b0m Casey has connected.\r\n"
      : `${e}[1;34m(${e}[36mPublic${e}[34m)${e}[0m Casey has connected.\r\n`;
    const it = intake(raw);
    assert.equal(it.x, "(Public) Casey has connected.", JSON.stringify(e));
    assert.equal(join(it.r), it.x);
    assert.equal(it.r[0].fg, 4);
  }
});
test("colour: plain messages store no runs; a gate still matches the plain text", () => {
  assert.equal(intake("hello there").r, undefined);
  const g = createGate(), it = intake("\x1b[31mCasey has connected.\x1b[0m");
  g.expect(it.x, 0);
  assert.equal(g.take("Casey has connected.", 1), true);
});
test("colour: runs are cut to the text, and refused when too many or not matching", () => {
  assert.deepEqual(fitRuns([{ text: "ab\n", fg: 1 }], "ab"), [{ text: "ab", fg: 1 }]);
  assert.equal(fitRuns([{ text: "ab", fg: 1 }], "xy"), undefined);
  assert.equal(fitRuns(Array.from({ length: 40 }, () => ({ text: "a", fg: 1 })), "a".repeat(40)), undefined);
  assert.equal(fitRuns([{ text: "a".repeat(700), fg: 1 }], "a".repeat(700)), undefined);
  assert.equal(fitRuns([], "a"), undefined);
});
test("colour: rows carry runs that add up to the row's text", () => {
  const c = createChat();
  c.channel("Public", "Public");
  let it = intake("\x1b[1;34m(\x1b[36mPublic\x1b[0m) Casey has connected.");
  c.add(it);
  let row = bindings(c, "Public", { tabbed: true }).rows[0];
  assert.equal(row.text, "Casey has connected.");          // the channel's own tab does not repeat the channel
  assert.equal(join(row.runs), row.text);
  it = intake("\x1b[1mBram\x1b[0m says, \x1b[32m\"hi\"\x1b[0m", 2, "Public", "Bram");
  c.add(it);
  row = bindings(c, "Public", { tabbed: true }).rows[1];
  assert.equal(row.who, "Bram");
  assert.equal(join(row.runs), row.text);
  assert.equal(row.text, " says, \"hi\"");
  assert.equal(row.runs[row.runs.length - 1].fg, 2);
  c.add({ t: 3, c: "Public", f: "", x: "plain line here" });
  assert.equal("runs" in bindings(c, "Public").rows[2], false);
  assert.deepEqual(runsFrom([{ text: "ab", fg: 1 }, { text: "cd" }], 3), [{ text: "d" }]);
});
test("colour: runs survive a save and reload, and bad ones are dropped", () => {
  const c = createChat();
  c.add(intake("\x1b[31mred\x1b[0m text"));
  const saved = JSON.parse(JSON.stringify(c.save()));
  saved.items.push({ t: 2, c: "Public", f: "", x: "bad runs", r: [{ text: "other" }] });
  const d = createChat();
  d.restore(saved);
  const [a, b] = d.items(ALL);
  assert.equal(join(a.r), a.x);
  assert.equal(b.r, undefined);
});
test("page: a mush game's tell channel is shown as page, the id stays tell", () => {
  const c = createChat();
  c.channel("tell", "tell"); c.channel("Public", "Public");
  assert.equal(c.caption("tell"), "Tell");
  assert.equal(c.setPage(true), true);
  assert.equal(c.setPage(true), false);
  assert.equal(c.caption("tell"), "Pages");
  assert.equal(c.caption("Public"), "Public");
  c.add({ t: 1, c: "tell", f: "Bram", x: "Bram pages: hi" });
  assert.match(c.lines(ALL)[0], /\[Pages\]/);
  assert.equal(bindings(c, "tell", { tabbed: true }).say.why, "");   // a MUSH pages with "page <name>=<text>" by default
  assert.equal(bindings(c, "tell", { tabbed: true }).say.hint, "Page Bram");
  assert.equal(bindings(c, "tell", { tabbed: true }).rows.length, 1);
  const d = createChat(); d.channel("tell");
  assert.equal(d.command("tell"), "");   // never guessed: it still asks
  c.setPage(false);
  assert.equal(c.caption("tell"), "Tell");
  assert.equal(bindings(c, "tell", { tabbed: true }).say.hint, "Tell Bram");
});
test("pages or tell: the game's type decides, the text only when the type is unknown", () => {
  const mush = createChat(), mud = createChat(), unknown = createChat();
  for (const c of [mush, mud, unknown]) c.channel("tell", "tell");
  mush.setPage(true); mud.setPage(false);
  assert.equal(mush.evidence("Bob tells you: hi"), false);
  assert.equal(mush.caption("tell"), "Pages");
  assert.equal(mud.evidence("Bob pages: hi"), false);
  assert.equal(mud.caption("tell"), "Tell");
  assert.equal(unknown.caption("tell"), "Tell");
  assert.equal(unknown.evidence("Bob pages: hi"), true);
  assert.equal(unknown.caption("tell"), "Pages");
  assert.equal(unknown.evidence("Bob tells you: hi"), true);
  assert.equal(unknown.caption("tell"), "Tell");
  assert.equal(unknown.evidence("A page of the book turns."), false);
  unknown.setPage(true, false);
  unknown.setPage(false);
  assert.equal(unknown.evidence("Bob pages: hi"), false);
  assert.equal(unknown.caption("tell"), "Tell");
});
