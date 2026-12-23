// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BEGIN, END, GAP, PER_HOUR, TIMEOUT, createProbe, joinLeave, joinable, parseProbe, parseSoft } from "../scripts/js/probe.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));
const fam = (n) => { const f = table.families[n]; return f.inherits ? { ...fam(f.inherits), ...f } : { ...f }; };

const PENN = ["Name                           Users      Msgs Chan Type        Status    Buf",
  "Public                             5     1234 [-P----- jsmvh*] [On  -H-]   4",
  "Code Help                          2       88 [-P----- ------] [Off ---]   0",
  "Sample                             1        0 [DPOWQHo jsmvh*] [On  QH]   4"];

// a scripted game: the softcode answer is a single line carrying the token
function soft(p, family, kind, now, payload) {
  const lines = p.start(table, family, kind, now);
  const id = /WPMUPROBE:(\d+):/.exec(lines[0])[1];
  const shown = [];
  const r1 = p.feed("<Public> Bob says, \"unrelated\"");
  if (!r1.gag) shown.push("chat");
  const r = p.feed("WPMUPROBE:" + id + ":" + payload);
  return { lines, shown, done: r.done, gag: r.gag };
}

test("CobraMUSH and PennMUSH ask with functions in one line: channels(%#,|) joined, channels(|) visible", () => {
  const p = createProbe("always");
  assert.equal(p.start(table, "mush", "channels", 0)[0], "think WPMUPROBE:1:[iter(channels(%#,|),##:[cstatus(##,%#)]:[cusers(##)],|,|)]");
  p.cancel();
  assert.equal(p.start(table, "mush", "visible", 10000)[0], "think WPMUPROBE:2:[channels(|)]");
  p.cancel();
  assert.equal(p.start(table, "mush", "who", 20000)[0], "think WPMUPROBE:3:[iter(lwho(),name(##),%b,|)]");
  assert.deepEqual(createProbe("always").start(table, "mush", "channels", 0, { command: true }), ["think WPMUBEGIN:1", "@channel/list", "think WPMUEND:1"]);   // the plain command is the fallback
});

test("the soft answers: joined channels with status and users, visible ones, names", () => {
  assert.deepEqual(parseSoft("channels3", "Public:On:5|Code Help:Off:2|Space:Gag:11").channels, [
    { name: "Public", status: "On", users: 5 }, { name: "Code Help", status: "Off", users: 2 }, { name: "Space", status: "Gag", users: 11 }]);
  assert.deepEqual(parseSoft("channels3", "Odd:Name:On:3").channels, [{ name: "Odd:Name", status: "On", users: 3 }]);   // a colon in a name
  assert.deepEqual(parseSoft("channels", "Public|Code Help|Staff|Space").channels.map((c) => c.name), ["Public", "Code Help", "Staff", "Space"]);
  assert.deepEqual(parseSoft("names", "Nveid|Ann Marie|Nveid").names, ["Nveid", "Ann Marie"]);
  assert.deepEqual(parseSoft("aliases", "Public:pub|Staff:|Code:#-1 NO PERMISSION").aliases, [{ channel: "Public", alias: "pub" }]);
});

test("errors and empty answers are handled: #-1 is an error answer, an empty line an empty list", () => {
  assert.deepEqual(parseSoft("channels3", "#-1 FUNCTION (CHANNELS) NOT FOUND"), { error: "#-1 FUNCTION (CHANNELS) NOT FOUND" });
  assert.deepEqual(parseSoft("channels", ""), { channels: [] });
  assert.deepEqual(parseSoft("names", "  "), { names: [] });
  assert.deepEqual(parseSoft("channels3", "Public:#-1 NO PERMISSION:#-1 NO PERMISSION|Staff:On:3").channels, [{ name: "Staff", status: "On", users: 3 }]);
  const p = createProbe("always");
  const r = soft(p, "mush", "channels", 0, "#-1 PERMISSION DENIED");
  assert.equal(r.done.error, true);
  assert.match(p.note(1000), /the game refused: #-1 PERMISSION DENIED/);
});

test("the answer line is held back, an interleaved chat line is not, and nothing else is swallowed", () => {
  const p = createProbe("always");
  const r = soft(p, "mush", "channels", 0, "Public:On:5");
  assert.deepEqual(r.shown, ["chat"]);
  assert.equal(r.gag, true);
  assert.equal(r.done.lines[0], "Public:On:5");
  assert.equal(p.busy(), false);
  assert.equal(p.feed("WPMUPROBE:1:Public:On:5").gag, false);                      // nothing in flight: a stray line shows
  const q = createProbe("always"); q.start(table, "mush", "channels", 0);
  assert.equal(q.feed("WPMUPROBE:99:other").gag, false);                           // another id is not ours
});

test("visible minus joined: the channels you can join", () => {
  const visible = parseSoft("channels", "Public|Code Help|Staff|Space").channels;
  const joined = parseSoft("channels3", "Public:On:5|Space:Off:1").channels;
  assert.deepEqual(joinable(visible, joined).map((c) => c.name), ["Code Help", "Staff"]);
  assert.deepEqual(joinable(visible, visible), []);
  assert.deepEqual(joinable([], joined), []);
});

test("join and leave commands per family", () => {
  assert.deepEqual(joinLeave(fam("mush"), "join", "Code Help"), { line: "@channel/on Code Help" });
  assert.deepEqual(joinLeave(fam("mush"), "leave", "Code Help"), { line: "@channel/off Code Help" });
  assert.deepEqual(joinLeave(fam("rhost"), "join", "Public"), { line: "+channel +Public" });
  assert.deepEqual(joinLeave(fam("rhost"), "leave", "Public"), { line: "+channel -Public" });
  assert.deepEqual(joinLeave(fam("mux"), "join", "Public"), { needsAlias: true });
  assert.deepEqual(joinLeave(fam("mux"), "join", "Public", "pub"), { line: "addcom pub=Public" });
  assert.deepEqual(joinLeave(fam("mux"), "leave", "Public", "pub"), { line: "delcom pub" });
  assert.equal(joinLeave(fam("mud"), "join", "Public"), null);
});

test("TinyMUX asks with comalias per channel and channels(,|) for what is visible", () => {
  const p = createProbe("always");
  assert.equal(p.start(table, "mux", "aliases", 0)[0], "think WPMUPROBE:1:[iter(channels(,|),##:[comalias(me,##)],|,|)]");
  p.cancel();
  assert.equal(p.start(table, "mux", "visible", GAP)[0], "think WPMUPROBE:2:[channels(,|)]");
});

test("the plain commands, when used as the fallback, are captured between markers and parsed (sources' formats)", () => {
  const got = parseProbe(table, "mush", "channels", PENN);
  assert.deepEqual(got.channels.map((c) => [c.name, c.users]), [["Public", 5], ["Code Help", 2], ["Sample", 1]]);
  assert.deepEqual(parseProbe(table, "mush", "channels", ["CHAT: Channel list: Public, Code Help, Space"]).channels.map((c) => c.name), ["Public", "Code Help", "Space"]);
  const clist = parseProbe(table, "mux", "channels", ["*** Channel Owner Description", "--- Public God No description.", "--- Staff God No description."]);
  assert.deepEqual(clist.channels.map((c) => c.name), ["Public", "Staff"]);
  const al = parseProbe(table, "mux", "aliases", ["Alias     Channel            Status   Title", "pub       Public             off      Roleplay Staff", "staff     Staff              on"]);
  assert.deepEqual(al.aliases, [{ alias: "pub", channel: "Public" }, { alias: "staff", channel: "Staff" }]);
  assert.deepEqual(parseProbe(table, "mux", "who", ["Player Name             On For Idle ", "Wizard                  00:05   0s  ", "Foobar                  1d 02:10  12m", "2 Players logged in."]).names, ["Wizard", "Foobar"]);
  assert.deepEqual(parseProbe(table, "mush", "version", ["You are connected to PennMUSH version 1.8.8 patchlevel 4 [2024]"]).version, { product: "PennMUSH", version: "1.8.8" });
  assert.equal(parseProbe(table, "mud", "channels", []), null);
});

test("fallback capture: markers hold the answer, chat in between and lines without markers are not swallowed, timeout releases", () => {
  const p = createProbe("always");
  const lines = p.start(table, "mux", "aliases", 0, { command: true });
  const id = lines[0].split(":")[1];
  const shown = [];
  const feed = (l) => { const r = p.feed(l); if (!r.gag) shown.push(l); return r; };
  feed("[Public] Foobar says, “hi”");
  feed(BEGIN + ":" + id);
  feed("Alias     Channel            Status   Title");
  feed("[Public] Ann says, “in between”");
  feed("pub       Public             off      Roleplay Staff");
  assert.equal(p.busy(), true);
  const end = feed(END + ":" + id);
  assert.deepEqual(shown, ["[Public] Foobar says, “hi”", "[Public] Ann says, “in between”"]);
  assert.equal(end.done.lines.length, 2);
  const q = createProbe("always");
  const l2 = q.start(table, "mush", "who", 0, { command: true });
  assert.equal(q.feed("Wizard  00:05  0s").gag, false);                            // BEGIN never came
  assert.equal(q.feed(BEGIN + ":" + l2[0].split(":")[1]).gag, true);
  assert.equal(q.expire(TIMEOUT), true);
  assert.equal(q.feed("Wizard  00:05  0s").gag, false);
  assert.match(q.note(TIMEOUT), /no answer/);
});

test("opt-in policy, one in flight, a gap and an hourly cap", () => {
  const ask = createProbe();
  assert.equal(ask.policy(), "ask");
  assert.deepEqual(ask.can(table, "mux", "aliases", 0), { ok: true, ask: true });
  ask.setPolicy("always");
  assert.deepEqual(ask.can(table, "mux", "aliases", 0), { ok: true, ask: false });
  ask.setPolicy("never");
  assert.equal(ask.can(table, "mux", "aliases", 0).ok, false);
  assert.equal(ask.setPolicy("bogus"), "never");
  const p = createProbe("always");
  assert.equal(p.can(table, "mud", "channels", 0).ok, false);
  p.start(table, "mux", "aliases", 0);
  assert.match(p.can(table, "mux", "who", 100).reason, /still being answered/);
  p.cancel();
  assert.match(p.can(table, "mux", "who", GAP - 1).reason, /moment ago/);
  let t = 0;
  for (let i = 0; i < PER_HOUR - 1; i++) { t += GAP; assert.equal(p.can(table, "mux", "who", t).ok, true); p.start(table, "mux", "who", t); p.cancel(); }
  assert.match(p.can(table, "mux", "who", t + GAP).reason, /too often/);
  assert.equal(p.can(table, "mux", "who", t + 3600001).ok, true);
});

test("the table says what is verified from the sources and what is an assumption", () => {
  assert.deepEqual(table.families.mush.probes.verified, ["channels", "who"]);
  assert.deepEqual(table.families.mux.probes.verified, ["channels", "aliases", "who"]);
  assert.ok(table.families.rhost.probes.verify.includes("channels"));
  assert.ok(table.families.mud.probes.verify.includes("who"));
  for (const f of ["mush", "mux", "rhost"]) assert.ok(table.families[f].probes.source.length > 20);
});
