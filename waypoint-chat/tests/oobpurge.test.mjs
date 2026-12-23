// node --test tests/*.test.mjs
// Text guessing is only a first guess: once a world is known to send OOB chat, what it made is thrown away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createChat, ALL } from "../scripts/js/history.js";
import { createDecor } from "../scripts/js/decor.js";
import { createStrip } from "../scripts/js/strip.js";

const text = (c, x, t = 1) => ({ t, c, f: "", x, s: "t" });
const oob = (c, x, t = 2) => ({ t, c, f: "Bob", x });

test("guess first, then OOB arrives: guessed channels and lines are gone, OOB ones stay", () => {
  const chat = createChat();
  chat.add(text("General.Announce", "General.Announce (#1): 3 unread (1, 2, 3)"));
  chat.add(text("Space.Announce", "Space.Announce (#8): 1 unread (1)"));
  chat.add(text("Public", "<Public> Bob waves."));   // guessed, and OOB will declare it
  chat.add(text("tell", "Zed pages: psst"));
  chat.channel("Public", "Public", "o");             // Comm.Channel.List
  chat.add(oob("Gossip", "Bob: hi"));
  const gone = chat.purgeText({ all: true, confirm: ["Public", "Gossip"] });
  assert.deepEqual(gone.sort(), ["General.Announce", "Space.Announce"]);
  assert.deepEqual(chat.channels().map((c) => c.name).sort(), ["Gossip", "Public", "tell"]);
  assert.deepEqual(chat.all().map((i) => i.x), ["Bob: hi"]);   // every guessed line is gone, the OOB line stays
});

test("the player's own settings survive for channels that stay, and a channel they set is not dropped", () => {
  const chat = createChat();
  chat.add(text("Odd", "x")); chat.setOwn("Odd", "+odd"); chat.add(text("Muted", "y")); chat.toggleMute("Muted");
  chat.add(oob("Public", "z")); chat.setAlias("Public", "+pub"); chat.setOwn("Public", "+p");
  chat.purgeText({ all: true });
  assert.equal(chat.own("Public"), "+p"); assert.equal(chat.alias("Public"), "+pub");
  assert.equal(chat.own("Odd"), "+odd"); assert.equal(chat.muted("Muted"), true);
});

test("a selected channel that is purged falls back to All; decor and tabs forget it", () => {
  const chat = createChat(), decor = createDecor(null), strip = createStrip();
  chat.add(text("General.Announce", "General.Announce (#1): 3 unread (1)")); chat.select("General.Announce");
  strip.choose("General.Announce", 1, {});
  const gone = chat.purgeText({ all: true }); decor.forget(gone); strip.forget(gone);
  assert.equal(chat.selected, ALL); assert.deepEqual(strip.tabs(), []);
});

test("reload with a polluted saved state (older version, no origins) in an OOB world: board channels cleaned, OOB kept", () => {
  const old = createChat();
  old.add(text("General.Announce", "General.Announce (#1): 3 unread (1, 2, 3)"));
  old.add(text("Space.Bugs", "Space.Bugs (#9): 2 unread (1, 2)"));
  old.add(oob("Public", "Bob: hello")); old.setOwn("Public", "+pub");
  old.add(text("Public", "<Public> Bob waves.", 3));
  const saved = JSON.parse(JSON.stringify(old.save())); delete saved.origins;   // what an earlier version stored
  const chat = createChat(); chat.restore(saved, 0);
  assert.equal(chat.origin("General.Announce"), "t"); assert.equal(chat.origin("Public"), "o");
  chat.purgeText({});   // the load migration
  assert.deepEqual(chat.channels().map((c) => c.name), ["Public"]);
  assert.equal(chat.own("Public"), "+pub");
  assert.equal(chat.all().length, 2);   // a text line on a channel OOB confirmed stays in the migration
});

test("origins are saved and restored", () => {
  const a = createChat(); a.add(text("Guess", "g")); a.add(oob("Real", "r"));
  const b = createChat(); b.restore(JSON.parse(JSON.stringify(a.save())), 0);
  assert.equal(b.origin("Guess"), "t"); assert.equal(b.origin("Real"), "o");
});

test("a world that is not OOB keeps its text-derived channels (nothing purges them)", () => {
  const chat = createChat();
  chat.add(text("Public", "<Public> Bob waves.")); chat.add(text("Gossip", "Bob (Gossip): hi"));
  assert.deepEqual(chat.channels().map((c) => c.name).sort(), ["Gossip", "Public"]);
  assert.equal(chat.all().length, 2);
});
