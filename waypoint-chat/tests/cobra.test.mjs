// node --test tests/*.test.mjs
// What chat says to a CobraMUSH world over GMCP, and the list reply it reads (shape from CobraMUSH src/oob_cmd.c oob_channels_send).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseChannelList, cobraMessages, LIST, REDIRECT } from "../scripts/js/cobra.js";

// {"name":"Public","caption":"Public","command":"+public"} ; a name with a space talks with "@chat Name=" (channel_command)
const REPLY = '[{"name":"Public","caption":"Public","command":"+public"},{"name":"Code Help","caption":"Code Help","command":"@chat Code Help="}]';

test("the channel list reply: name, caption and command, as a string or already parsed", () => {
  const want = [{ name: "Public", caption: "Public", command: "+public" }, { name: "Code Help", caption: "Code Help", command: "@chat Code Help=" }];
  assert.deepEqual(parseChannelList(REPLY), want);
  assert.deepEqual(parseChannelList(JSON.parse(REPLY)), want);
});

test("an empty or malformed list reply gives no channels, and bad rows are skipped", () => {
  for (const v of ["[]", "", "not json", null, undefined, {}, 5]) assert.deepEqual(parseChannelList(v), [], String(v));
  assert.deepEqual(parseChannelList([{ name: "A" }, { name: "" }, null, { caption: "x" }, { name: "B", command: 7 }]), [{ name: "A", caption: "A", command: "" }, { name: "B", caption: "B", command: "" }]);
});

test("a CobraMUSH world is asked for its channel list; other worlds are asked nothing", () => {
  assert.deepEqual(cobraMessages({ cobra: true }), [{ name: LIST }]);
  assert.deepEqual(cobraMessages({ cobra: false, redirect: true }), []);
});

test("channel lines only in Chat is off by default and sends Redirect true only when on; turning it off sends false", () => {
  assert.equal(cobraMessages({ cobra: true, redirect: false }).some((m) => m.name === REDIRECT), false);
  assert.deepEqual(cobraMessages({ cobra: true, redirect: true }), [{ name: LIST }, { name: REDIRECT, data: true }]);
  assert.deepEqual(cobraMessages({ cobra: true, redirect: false, change: true }), [{ name: REDIRECT, data: false }]);
  assert.deepEqual(cobraMessages({ cobra: true, redirect: true, change: true }), [{ name: REDIRECT, data: true }]);
});

test("Comm.Channel.Format is never sent (the widget reads Text as lines)", () => {
  for (const o of [{ cobra: true }, { cobra: true, redirect: true }, { cobra: true, change: true }]) assert.equal(cobraMessages(o).some((m) => /Format/.test(m.name)), false);
});

test("every GMCP message chat can send is declared in the manifest (the engine refuses an undeclared send)", async () => {
  const { readFileSync } = await import("node:fs");
  const m = JSON.parse(readFileSync(new URL("../mudpackage.json", import.meta.url), "utf8"));
  const names = m.permissions.map((p) => p.name);
  for (const n of [LIST, REDIRECT]) assert.ok(names.includes("waypointmu-engine/gmcp:" + n), n + " is not declared");
});
