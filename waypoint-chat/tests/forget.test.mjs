// node --test tests/*.test.mjs
// Closing a world forgets its chat history; /dc, /restart and a reconnect keep it (the store is the host's kv).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createChat, ALL } from "../scripts/js/history.js";

const msg = (c, x, t = 1) => ({ t, c, f: "SpaceBob", x });

// a world's stored copy, as cairn.store holds it: written by save(), read by restore() at the next start
const open = (store) => { const c = createChat(); c.restore(store.chat, 1e12); return c; };
const write = (store, c) => { store.chat = JSON.parse(JSON.stringify(c.save())); };

test("open, talk, /dc and reconnect: the lines are kept", () => {
  const store = {};
  let c = open(store);
  c.add(msg("Public", "Jello")); c.setOwn("Public", "+pub"); write(store, c);
  c = open(store);                       // a reconnect starts the package again on the same store
  assert.deepEqual(c.all().map((i) => i.x), ["Jello"]);
});

test("open, talk, close, open again: empty", () => {
  const store = {};
  let c = open(store);
  c.add(msg("Public", "Jello")); c.add(msg("tell", "Chili pages: hi")); c.select("Public"); write(store, c);
  c.forget(); delete store.chat;         // what the package does on "forget": memory and store
  assert.equal(c.size(), 0);
  assert.deepEqual(c.channels(), []);
  assert.equal(c.unread("Public"), 0);
  assert.equal(c.selected, ALL);
  c = open(store);                       // the world opened again
  assert.equal(c.size(), 0);
  assert.deepEqual(c.channels(), []);
});

test("forget keeps what the player set, drops what the session said", () => {
  const c = createChat();
  c.add(msg("Public", "x")); c.setOwn("Public", "+pub"); c.toggleMute("Public"); c.setAlias("Public", "+p");
  c.forget();
  assert.equal(c.own("Public"), "+pub");
  assert.equal(c.muted("Public"), true);
  assert.equal(c.alias("Public"), "");
  assert.equal(c.size(), 0);
});

test("lines after a forget are new history and are saved again", () => {
  const store = {};
  const c = open(store);
  c.add(msg("Public", "old")); c.forget(); c.add(msg("Public", "live")); write(store, c);
  assert.deepEqual(open(store).all().map((i) => i.x), ["live"]);
});
