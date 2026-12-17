// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL, clock, createChat, createGate, parts, speak } from "../scripts/js/history.js";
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
