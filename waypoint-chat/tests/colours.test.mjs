// node --test tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { adapt, contrast, cssColour, parse, xtermRgb } from "../scripts/js/colours.js";

const SAMPLE = "\u001b[1m\u001b[38;5;9m(\u001b[0m\u001b[38;5;3mDirectors\u001b[1m\u001b[38;5;9m)\u001b[0m Nveid says, \"test\"";
const texts = (r) => r.runs.map((x) => x.text);

test("the OOB sample: runs with xterm indices and bold, no escape bytes left", () => {
  const r = parse(SAMPLE);
  assert.equal(r.plain, '(Directors) Nveid says, "test"');
  assert.deepEqual(texts(r), ["(", "Directors", ")", ' Nveid says, "test"']);
  assert.deepEqual([r.runs[0].fg, r.runs[0].bold, r.runs[1].fg, r.runs[1].bold, r.runs[3].fg], [9, true, 3, false, undefined]);
  assert.ok(!/\x1b/.test(r.plain));
});

test("ANSI 16 colours, bright, backgrounds and the resets", () => {
  const r = parse("\x1b[31ma\x1b[92mb\x1b[44mc\x1b[39md\x1b[49me\x1b[1;4;7;9;3;2;5mf\x1b[22;23;24;25;27;29mg");
  const f = (i) => r.runs[i];
  assert.deepEqual([f(0).fg, f(1).fg, f(2).bg, f(3).fg, f(3).bg, f(4).bg], [1, 10, 4, undefined, 4, undefined]);
  assert.deepEqual([f(5).bold, f(5).underline, f(5).inverse, f(5).strike, f(5).italic, f(5).dim, f(5).blink], [true, true, true, true, true, true, true]);
  assert.deepEqual([f(6).bold, f(6).underline, f(6).inverse, f(6).strike, f(6).italic, f(6).dim, f(6).blink], [false, false, false, false, false, false, false]);
  assert.deepEqual(texts(r), ["a", "b", "c", "d", "e", "f", "g"]);
});

test("xterm 256 extremes, truecolor in semicolon and colon forms", () => {
  assert.equal(parse("\x1b[38;5;0mx").runs[0].fg, 0);
  assert.equal(parse("\x1b[38;5;255mx").runs[0].fg, 255);
  assert.equal(parse("\x1b[48;5;196mx").runs[0].bg, 196);
  assert.equal(parse("\x1b[38;2;255;128;0mx").runs[0].fg, "#ff8000");
  assert.equal(parse("\x1b[48;2;1;2;3mx").runs[0].bg, "#010203");
  assert.equal(parse("\x1b[38:2::10:20:30mx").runs[0].fg, "#0a141e");
  assert.equal(parse("\x1b[38:2:10:20:30mx").runs[0].fg, "#0a141e");
  assert.equal(parse("\x1b[38:5:100mx").runs[0].fg, 100);
  assert.equal(xtermRgb(16), "#000000"); assert.equal(xtermRgb(231), "#ffffff"); assert.equal(xtermRgb(232), "#080808"); assert.equal(xtermRgb(255), "#eeeeee"); assert.equal(xtermRgb(9), "#ff0000");
});

test("nested resets, malformed and truncated sequences degrade without leftovers", () => {
  assert.equal(parse("\x1b[1m\x1b[31mA\x1b[0mB").runs[1].bold, false);
  assert.equal(parse("\x1b[mA").runs[0].fg, undefined);
  for (const bad of ["\x1b[38;5mx", "\x1b[38;2;1;2mx", "\x1b[38;9;9mx", "\x1b[99999mx", "\x1b[31", "\x1b[", "\x1b", "x\x1b[0", "\x1b]0;title\x07x", "\x1b[?25lx", "\x1b[1;;;mx", "\x1b[38;5;999mx"]) {
    const r = parse(bad);
    assert.ok(!/\x1b/.test(r.plain), JSON.stringify(bad));
  }
  assert.equal(parse("\x1b[38;5;999mx").runs[0].fg, 255);
  assert.equal(parse("a\x07b\x00c").plain, "abc");
});

test("bold as bright, monochrome", () => {
  assert.equal(parse("\x1b[1;31mx", { boldBright: true }).runs[0].fg, 9);
  assert.equal(parse("\x1b[1;31mx").runs[0].fg, 1);
  const m = parse("\x1b[31;44mx", { mode: "mono" });
  assert.deepEqual([m.runs[0].fg, m.runs[0].bg], [undefined, undefined]);
});

test("HTML, Pueblo and MXP colours decode; unknown tags are dropped, nothing is passed on as markup", () => {
  assert.deepEqual(parse('<font color="#ff0000">red</font> plain').runs.map((r) => [r.text, r.fg]), [["red", "#ff0000"], [" plain", undefined]]);
  assert.equal(parse("<font color=blue>x</font>").runs[0].fg, "#0000ff");
  assert.equal(parse('<span style="color: #0f0; background-color: rgb(1,2,3); font-weight:bold">x</span>y').runs[0].bg, "#010203");
  assert.equal(parse('<span style="color:#0f0">x</span>').runs[0].fg, "#00ff00");
  assert.deepEqual(parse("<b>a</b><i>b</i><u>c</u>d").runs.map((r) => [r.text, r.bold, r.italic, r.underline]),
    [["a", true, false, false], ["b", false, true, false], ["c", false, false, true], ["d", false, false, false]]);
  assert.equal(parse("<color fore=green back=white>x</color>").runs[0].fg, "#008000");
  assert.equal(parse("<c fore=#00f>x</c>").runs[0].fg, "#0000ff");
  assert.equal(parse("a &lt;b&gt; &amp; &#65;&#x42; &quot;q&quot;").plain, 'a <b> & AB "q"');
  const bad = parse('<script>alert(1)</script><img src=x onerror=alert(1)>text<a href="javascript:x">l</a>');
  assert.ok(!/href/.test(bad.plain));
  assert.equal(parse("1 < 2 and 3 > 2").plain, "1 < 2 and 3 > 2");
  assert.equal(parse("&unknown; &#0; &#27;").plain, "&unknown;  ");
});

test("mIRC colour codes and toggles", () => {
  const r = parse("\x0304red\x03 plain \x0302,08blue on yellow\x0f \x02b\x02 \x1fu\x1f \x1di\x1d \x16v\x16");
  assert.deepEqual([r.runs[0].text, r.runs[0].fg], ["red", "#ff0000"]);
  assert.equal(r.runs[1].fg, undefined);
  assert.deepEqual([r.runs[2].fg, r.runs[2].bg], ["#00007f", "#ffff00"]);
  assert.equal(r.runs.find((x) => x.text === "b").bold, true);
  assert.equal(r.runs.find((x) => x.text === "u").underline, true);
  assert.equal(r.runs.find((x) => x.text === "i").italic, true);
  assert.equal(r.runs.find((x) => x.text === "v").inverse, true);
  assert.equal(r.plain.includes("\x03"), false);
});

test("theme contrast: a dark colour on a dark panel is lightened toward the text colour", () => {
  assert.ok(contrast("#000000", "#ffffff") > 20);
  const dark = "#1c1f26", text = "#e6e8ee", low = "#1a1a80";
  assert.ok(contrast(low, dark) < 3);
  assert.ok(contrast(adapt(low, dark, text, 3), dark) >= 3);
  assert.equal(adapt("#ffcc00", dark, text, 3), "#ffcc00");
  assert.ok(contrast(adapt("#000000", "#000000", "#ffffff"), "#000000") >= 3);
  assert.equal(cssColour("#abc"), "#aabbcc");
  assert.equal(cssColour("nonsense"), undefined);
});

test("limits: long lines are cut, many runs collapse to one, parsing is quick", () => {
  assert.equal(parse("x".repeat(20000)).plain.length, 8192);
  let s = "";
  for (let i = 0; i < 400; i++) s += "\x1b[" + (31 + (i % 6)) + "m" + (i % 10);
  assert.equal(parse(s).runs.length, 1);
  const t0 = Date.now();
  for (let i = 0; i < 2000; i++) parse(SAMPLE);
  assert.ok(Date.now() - t0 < 1000);
});
