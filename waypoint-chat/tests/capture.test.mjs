// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { TIMEOUT, createCapture, parseReply, probeLine } from "../scripts/js/capture.js";

test("the probe line carries a token and the channel, escaped for softcode", () => {
  assert.equal(probeLine(0, "Public"), "think WPMUCA:0:[comalias(me,Public)]");
  assert.equal(probeLine(3, "Code Help"), "think WPMUCA:3:[comalias(me,Code Help)]");
  assert.equal(probeLine(1, "A,B[x]"), "think WPMUCA:1:[comalias(me,A\\,B\\[x\\])]");
});

test("replies: the alias, none, junk and unrelated lines", () => {
  assert.deepEqual(parseReply("WPMUCA:0:pub"), { n: 0, alias: "pub" });
  assert.deepEqual(parseReply("WPMUCA:12:staff  "), { n: 12, alias: "staff" });
  assert.deepEqual(parseReply("WPMUCA:2:"), { n: 2, alias: "" });                  // no alias on that channel
  assert.deepEqual(parseReply("WPMUCA:2:#-1 CHANNEL NOT FOUND"), { n: 2, alias: "" });
  assert.deepEqual(parseReply("WPMUCA:2:two words"), { n: 2, alias: "" });
  assert.equal(parseReply("pub says hello"), null);
  assert.equal(parseReply("xWPMUCA:0:pub"), null);
});

test("one probe in flight, a gap between probes, the answer is matched to its probe and consumed", () => {
  const c = createCapture();
  assert.equal(c.start(["Public", "Staff", "Code"]), 3);
  assert.equal(c.start(["Other"]), 0);                                              // a run is going
  assert.equal(c.busy(), true);
  const a = c.next(1000);
  assert.equal(a.line, "think WPMUCA:0:[comalias(me,Public)]");
  assert.equal(c.next(1100), null);                                                // one in flight
  assert.equal(c.reply("WPMUCA:1:staff"), null);                                   // not the probe in flight
  assert.deepEqual(c.reply("WPMUCA:0:pub"), { channel: "Public", alias: "pub" });
  assert.equal(c.reply("WPMUCA:0:pub"), null);                                     // once
  assert.equal(c.next(1200), null);                                                // the gap
  assert.equal(c.next(1500).channel, "Staff");
  assert.deepEqual(c.reply("WPMUCA:1:staff"), { channel: "Staff", alias: "staff" });
});

test("a probe that is not answered in 3 seconds is dropped and the run goes on", () => {
  const c = createCapture();
  c.start(["Public", "Staff"]);
  c.next(0);
  assert.equal(c.expire(TIMEOUT - 1), false);
  assert.equal(c.expire(TIMEOUT), true);
  assert.equal(c.next(TIMEOUT + 10).channel, "Staff");
  assert.equal(c.reply("WPMUCA:1:staff").alias, "staff");
  assert.equal(c.busy(), false);
  c.start(["A"]); c.cancel();
  assert.equal(c.busy(), false);
  assert.equal(createCapture().start(Array.from({ length: 100 }, (_, i) => "C" + i)), 40);   // bounded
});
