// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { aliasLines, commandToTemplate, createTyped, defaultCommand, parseAliasLines, parseListLine, suggestAlias, templateToCommand, typedAlias } from "../scripts/js/talk.js";
import { createChat, speak } from "../scripts/js/history.js";
import { createKnowledge } from "../scripts/js/knowledge.js";
import { bindings } from "../scripts/js/view.js";

const table = JSON.parse(fs.readFileSync(new URL("../data/chat-families.json", import.meta.url), "utf8"));
const fam = (n) => { const f = table.families[n]; return f.inherits ? { ...fam(f.inherits), ...f } : { ...f }; };

test("family defaults: MUSH @chat, Rhost +com with aliases as fallback, TinyMUX aliases only, MUD none", () => {
  assert.equal(defaultCommand(fam("mush")), "@chat <channel>=");
  assert.equal(fam("mush").pose, "@chat {channel}=:{message}");
  assert.equal(defaultCommand(fam("rhost")), "+com <channel>=");
  assert.equal(fam("rhost").pose, "+com {channel}=:{message}");
  assert.equal(fam("rhost").fallbackTalk, "{alias} {message}");
  assert.equal(defaultCommand(fam("mux")), "");
  assert.equal(fam("mux").aliasBased, true);
  assert.equal(fam("mux").pose, "{alias} :{message}");
  assert.equal(fam("mux").addCommand, "addcom {alias}={channel}");
  assert.equal(fam("rhost").addCommand, "addcom {alias}={channel}");     // inherited: the alias fallback
  assert.equal(defaultCommand(fam("mud")), "");
  for (const n of ["mux", "rhost"]) assert.equal(fam(n).verify, undefined);   // taken from the sources
});

test("templates and commands convert both ways", () => {
  assert.equal(templateToCommand("@chat {channel}={message}"), "@chat <channel>=");
  assert.equal(templateToCommand("+com {channel}={message}"), "+com <channel>=");
  assert.equal(templateToCommand("tell {to} {message}"), "tell <name>");
  assert.equal(templateToCommand("page {to}={message}"), "page <name>=");
  assert.equal(templateToCommand(""), "");
  assert.equal(commandToTemplate("@chat <channel>="), "@chat {channel}={message}");
  assert.equal(commandToTemplate("tell <name>"), "tell {to} {message}");
});

test("a message is sent with the default when no alias is set, per family", () => {
  const chat = createChat();
  chat.setPage(true); chat.setChannelDefault(defaultCommand(fam("mush")));
  chat.channel("Public", "Public"); chat.channel("Code Help", "Code Help");
  assert.equal(speak(chat.command("Public"), "hello"), "@chat Public=hello");
  assert.equal(speak(chat.command("Code Help"), "hi"), "@chat Code Help=hi");
  assert.equal(chat.commandSource("Public"), "default");
  chat.setAlias("Public", "+pub");
  assert.equal(chat.command("Public"), "+pub");
  assert.equal(chat.commandSource("Public"), "learned");
  chat.setOwn("Public", "+public");
  assert.equal(speak(chat.command("Public"), "hello"), "+public hello");
  assert.equal(chat.commandSource("Public"), "own");
  const rh = createChat(); rh.setPage(true); rh.setChannelDefault(defaultCommand(fam("rhost"))); rh.channel("Public", "Public");
  assert.equal(speak(rh.command("Public"), "hello"), "+com Public=hello");
  const mux = createChat(); mux.setPage(true); mux.setChannelDefault(defaultCommand(fam("mux"))); mux.channel("Public", "Public");
  assert.equal(mux.command("Public"), "");                              // alias-based: nothing to guess
  mux.setAlias("Public", "pub");
  assert.equal(speak(mux.command("Public"), "hello"), "pub hello");
  const mud = createChat(); mud.setChannelDefault(defaultCommand(fam("mud"))); mud.channel("Gossip", "Gossip");
  assert.equal(mud.commandSource("Gossip"), "");
});

test("suggested aliases for addcom: lower case, short, unique", () => {
  assert.equal(suggestAlias("Public"), "public");
  assert.equal(suggestAlias("Code Help"), "code");
  assert.equal(suggestAlias("Federation-OOC"), "federa");
  assert.equal(suggestAlias("Public", ["public"]), "public2");
  assert.equal(suggestAlias("!!!"), "ch");
});

test("the 'Talk with' line shows for a default or learned command, and not for what the player set or the game said", () => {
  const chat = createChat(); chat.setPage(true); chat.setChannelDefault("@chat <channel>="); chat.channel("Public", "Public");
  const b = bindings(chat, "Public", { tabbed: true });
  assert.deepEqual([b.talk.show, b.talk.text], [true, "Talk with: @chat Public="]);
  assert.equal(b.say.hint, "Say on Public");
  chat.setAlias("Public", "+pub");
  assert.equal(bindings(chat, "Public", { tabbed: true }).talk.text, "Talk with: +pub (learned)");
  chat.setOwn("Public", "+pub");
  assert.equal(bindings(chat, "Public", { tabbed: true }).talk.show, false);
  const g = createChat(); g.setCommand("Gossip", "gossip"); g.channel("Gossip", "Gossip");
  assert.equal(bindings(g, "Gossip", { tabbed: true }).talk.show, false);
});

test("an alias is learned from a typed line followed by a channel line carrying its message", () => {
  assert.deepEqual(typedAlias("+pub hello there"), { alias: "+pub", body: "hello there" });
  assert.equal(typedAlias("say hello there"), null);
  assert.equal(typedAlias("page Bob=hi there"), null);
  assert.equal(typedAlias(":waves hello"), null);
  assert.equal(typedAlias("look"), null);
  const t = createTyped();
  t.typed("+pub how's the idle going?", 1000);
  assert.equal(t.match("<Public> Nveid says, \"how's the idle going?\"", 1500), "+pub");
  assert.equal(t.match("<Public> Nveid says, \"how's the idle going?\"", 1600), "");
  t.typed("+pub another one", 2000);
  assert.equal(t.match("something unrelated", 2100), "");
  assert.equal(t.match("<Public> Bob says, \"another one\"", 9000), "");
});

test("TinyMUX comlist output (from its help) teaches aliases; headers and the end line are skipped", () => {
  const p = fam("mux").listParser;
  const out = ["Alias     Channel            Status   Title", "pub       Public             off      Roleplay Staff", "staff     Staff              on", "---- End of comlist ----"];
  assert.deepEqual(out.map((l) => parseListLine(p, l)).map((r) => r && [r.alias, r.channel, r.status, r.title]),
    [null, ["pub", "Public", "off", "Roleplay Staff"], ["staff", "Staff", "on", ""], null]);
});

test("Rhost comsys output (its softcode comlist) parses too, with GAGGED, LCK and long names", () => {
  const p = fam("rhost").listParser;
  const rows = ["ooc       Out Of Character Chat          on      ", "ct        Council                        GAGGED  Chair", "sec       Secret Room                    LCK     "];
  assert.deepEqual(rows.map((l) => parseListLine(p, l)).map((r) => [r.alias, r.channel, r.status]), [["ooc", "Out Of Character Chat", "on"], ["ct", "Council", "GAGGED"], ["sec", "Secret Room", "LCK"]]);
  assert.equal(parseListLine(p, "Welcome to the game, nothing here"), null);
  assert.equal(parseListLine(null, "pub  Public  on"), null);
});

test("TinyMUX and Rhost channel lines as their sources print them", () => {
  const k = createKnowledge(table);
  for (const family of ["mux", "rhost"]) {
    const at = (l) => k.classify(l, { family, now: 0 });
    const say = at("[Public] Foobar says, “Hello world!”");                      // TinyMUX comsys.cpp: curly quotes
    assert.deepEqual([say.kind, say.channel, say.sender, say.text], ["channel", "Public", "Foobar", "Hello world!"], family);
    assert.equal(at('[Public] Foobar says, "Hello world!"').text, "Hello world!");   // Rhost speech.c
    const titled = at("[Public] [Roleplay Staff] Foobar says, “hi”");
    assert.deepEqual([titled.title, titled.sender], ["Roleplay Staff", "Foobar"]);
    const custom = at("[Public] Foobar yells “HEY”");                              // a saystring replaces "says,"
    assert.deepEqual([custom.sender, custom.verb, custom.text], ["Foobar", "yells", "HEY"]);
    const rv = at('[Public] Foobar mutters, "psst"');                              // Rhost custom say string
    assert.deepEqual([rv.sender, rv.verb, rv.text], ["Foobar", "mutters", "psst"]);
    const colon = at("[Public] Foobar: Hello");                                    // Rhost non-say form
    assert.deepEqual([colon.sender, colon.text], ["Foobar", "Hello"]);
    const join = at("[Public] Jess has joined this channel.");
    assert.deepEqual([join.event, join.sender], ["joined", "Jess"]);
    assert.equal(at("[Public] Jess has left this channel.").event, "left");
    assert.equal(at("Bob pages: hi").kind, "page-in");
  }
});

test("the aliases text for the settings: one row per channel, learned ones marked; edits come back as rows", () => {
  const chat = createChat(); chat.channel("Public", "Public"); chat.channel("Space", "Space"); chat.setAlias("Public", "+pub"); chat.setOwn("Space", "+sp");
  assert.equal(aliasLines(chat), "Public | +pub   (learned: edit or keep)\nSpace | +sp");
  assert.deepEqual(parseAliasLines("Public | +pub   (learned: edit or keep)\nSpace = +sp\n\nnonsense\n"), [["Public", "+pub"], ["Space", "+sp"]]);
});

test("worlds are isolated and what is learned or set survives a save", () => {
  const a = createChat(), b = createChat();
  a.setPage(true); a.setChannelDefault("@chat <channel>="); a.channel("Public", "Public"); a.setOwn("Public", "+pub");
  b.setPage(true); b.setChannelDefault("@chat <channel>="); b.channel("Public", "Public");
  assert.equal(a.command("Public"), "+pub");
  assert.equal(b.command("Public"), "@chat Public=");
  a.setAlias("Space", "+sp");
  const r = createChat(); r.restore(JSON.parse(JSON.stringify(a.save())));
  assert.equal(r.command("Public"), "+pub");
  assert.equal(r.alias("Space"), "+sp");
});
