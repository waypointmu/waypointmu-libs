// node --test tests/*.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ansiRuns, stripAnsi } from "../src/ansi.ts";

const join = (r: { text: string }[]) => r.map((x) => x.text).join("");

test("stripAnsi removes colour codes behind a real ESC", () => {
  assert.equal(stripAnsi("\x1b[1;34m(\x1b[36mPublic\x1b[34m)\x1b[0m Casey has connected."), "(Public) Casey has connected.");
  assert.equal(stripAnsi("plain"), "plain");
  assert.equal(stripAnsi(""), "");
});
test("stripAnsi also reads the stand-ins for ESC", () => {
  const want = "(Public) Casey has connected.";
  for (const e of ["\x1b", "\u241b", "\ufffd", "\ufffc", "\\u001b", "\\U001B", "\\x1b", "\\033", "\\e", "^["]) {
    assert.equal(stripAnsi(`${e}[1;34m(${e}[36mPublic${e}[34m)${e}[0m Casey has connected.`), want, JSON.stringify(e));
  }
  assert.equal(stripAnsi("\u009b1;34mhi\u009b0m"), "hi");
});
test("stripAnsi drops OSC and simple ESC sequences", () => {
  assert.equal(stripAnsi("a\x1b]0;title\x07b"), "ab");
  assert.equal(stripAnsi("a\x1b]8;;http://x\x1b\\b"), "ab");
  assert.equal(stripAnsi("a\x1bMb\x1b(Bc"), "abc");
  assert.equal(stripAnsi("a\x1b[2Kb\x1b[?25lc"), "abc");
});
test("a bare [1;34m, or text that only looks like a code, is left alone", () => {
  assert.equal(stripAnsi("see [1;34m here"), "see [1;34m here");
  assert.equal(stripAnsi("a\ufffd[x] b"), "a\ufffd[x] b");
  assert.equal(stripAnsi("caf\ufffd is bad"), "caf\ufffd is bad");
  assert.equal(stripAnsi("\\e is not a code"), "\\e is not a code");
  assert.equal(stripAnsi("x ^[ y [1m"), "x ^[ y [1m");
  assert.deepEqual(ansiRuns("see [1;34m here"), []);
});
test("ansiRuns: plain text costs nothing", () => {
  assert.deepEqual(ansiRuns("hello"), []);
  assert.deepEqual(ansiRuns(""), []);
  assert.deepEqual(ansiRuns("\x1b[0mhello\x1b[m"), []);
  assert.deepEqual(ansiRuns("\x1b[2Khello"), []);
});
test("ansiRuns: the sidebar example", () => {
  const runs = ansiRuns("\x1b[1;34m(\x1b[36mPublic\x1b[34m)\x1b[0m Casey has connected.");
  assert.deepEqual(runs, [
    { text: "(", bold: true, fg: 4 },
    { text: "Public", bold: true, fg: 6 },
    { text: ")", bold: true, fg: 4 },
    { text: " Casey has connected." },
  ]);
});
test("ansiRuns: every variant of ESC gives the same runs", () => {
  const ref = ansiRuns("\x1b[1;34m(\x1b[36mPublic\x1b[0m) x");
  for (const e of ["\u241b", "\ufffd", "\ufffc", "\\u001b", "\\x1b", "\\033", "\\e", "^["]) {
    assert.deepEqual(ansiRuns(`${e}[1;34m(${e}[36mPublic${e}[0m) x`), ref, JSON.stringify(e));
  }
  assert.deepEqual(ansiRuns("\u009b31mred\u009b0m"), [{ text: "red", fg: 1 }]);
});
test("ansiRuns: attributes and their resets", () => {
  assert.deepEqual(ansiRuns("\x1b[1;2;3;4;7mA\x1b[22mB\x1b[23mC\x1b[24mD\x1b[27mE"), [
    { text: "A", bold: true, dim: true, italic: true, underline: true, inverse: true },
    { text: "B", italic: true, underline: true, inverse: true },
    { text: "C", underline: true, inverse: true },
    { text: "D", inverse: true },
    { text: "E" },
  ]);
});
test("ansiRuns: palette, bright, background, 256 and truecolour", () => {
  assert.deepEqual(ansiRuns("\x1b[31;42mA\x1b[91;102mB\x1b[39;49mC"), [
    { text: "A", fg: 1, bg: 2 }, { text: "B", fg: 9, bg: 10 }, { text: "C" },
  ]);
  assert.deepEqual(ansiRuns("\x1b[38;5;208mA\x1b[48;5;17mB\x1b[0mC"), [
    { text: "A", fg: 208 }, { text: "B", fg: 208, bg: 17 }, { text: "C" },
  ]);
  assert.deepEqual(ansiRuns("\x1b[38;2;255;128;0mA\x1b[48;2;0;0;5mB"), [
    { text: "A", fg: "#ff8000" }, { text: "B", fg: "#ff8000", bg: "#000005" },
  ]);
  assert.deepEqual(ansiRuns("\x1b[38;5;999mA"), []);
});
test("ansiRuns: other sequences are dropped, an empty param is a reset", () => {
  assert.deepEqual(ansiRuns("\x1b[1m\x1b[2Ka\x1b]0;t\x07b\x1b[mc"), [{ text: "ab", bold: true }, { text: "c" }]);
  assert.deepEqual(ansiRuns("\x1b[31;mA"), []);
});
test("round trip: the runs joined are the stripped text", () => {
  const samples = [
    "\x1b[1;34m(\x1b[36mPublic\x1b[34m)\x1b[0m Casey has connected.",
    "\ufffd[1;34m(\ufffd[36mPublic\ufffd[0m) hi \x1b[2K\x1b]0;x\x07there",
    "no colour [1m at all", "\x1b[31mred", "\x1b[31m\x1b[0m", "\x1b[38;2;1;2;3mx\x1b[0m\x1b[1my",
  ];
  for (const s of samples) {
    const r = ansiRuns(s);
    if (r.length) assert.equal(join(r), stripAnsi(s), s);
  }
});
