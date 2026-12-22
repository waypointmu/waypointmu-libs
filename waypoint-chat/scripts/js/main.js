// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Chat: the game's channels in one window, from base GMCP Comm.Channel messages. What it looks
// like is widgets/chat.layout.xml; this file loads that layout, feeds its bindings and answers its buttons.
import * as cairn from "cairn";
import { cairnHost, createStore, shouldYield, onYieldChange, stripAnsi, ansiRuns, supportsFor } from "layout-core";
import { ALL, createChat, createGate, fitRuns, speak } from "./history.js";
import { bindings, hueOf } from "./view.js";
import { createStrip, pick, ago, DM, sayChoices, sayDefault } from "./strip.js";
import { createDecor } from "./decor.js";
import { parse as parseColours, styled, MODES as COLOUR_MODES } from "./colours.js";
import { createThreads } from "./threads.js";
import { createKnowledge, MODES } from "./knowledge.js";
import { createDedupe, pageLine, lastPager } from "./pages.js";
import { parseTo, addNames, suggest, build, prefill } from "./recipients.js";

const KEY = "chat";
const STRIP_KEY = "chat.strip";
const KNOW_KEY = "chat.know";
const THREADS_KEY = "chat.threads";
const DECOR_KEY = "chat.decor";
const OPTS_KEY = "chat.opts";
const CAP = 1000;

export function start(api) {
  const store = createStore({ host: cairnHost(cairn) });
  const chat = createChat(CAP);
  const gate = createGate();
  const th = createThreads();                        // the Pages tab by person
  const tstrip = createStrip({ favs: [], keep: null }); // which threads are tabs under the Pages tab
  let decor = createDecor(null), colourMode = "keep", addMode = false;
  let sayOn = "", sayOpen = false, toList = [], toSug = [], toBad = new Set(), lastSent = [], thThread = ALL, pickerKind = "channels", matchOpen = false;
  let family = "", oobChat = false;                 // the game's family ("mush", "mud" or ""), and whether the game sends chat as OOB
  let table = { families: {} };
  try { table = JSON.parse(api.read("data/chat-families.json")); } catch (e) { api.log("warn", "chat families not read: " + e); }
  let know = createKnowledge(table, null);   // the baked table and the player's patterns
  const strip = createStrip();   // which channels are tabs; the rest are behind More
  let menuOpen = false, pickerOpen = false, query = "", stripSaver = null;
  const dedupe = createDedupe();
  let pageTrigger = null, pageTo = "", knowSaver = null;
  const pops = new Map();   // channel -> { win, layout, pkg }
  const problems = new Map(); // channel -> why the last line typed on it was not sent
  const editing = new Set();  // channels whose command the player is changing
  let ui = null, live = false, dismissed = false;   // ui: { win, layout, tabKey, pills }
  let saver = null, trigger = null, loaded = false, dirty = false, seq = 0;

  function save() {
    dirty = true;
    if (!loaded || saver !== null) return; // nothing is written over history that is still loading
    saver = cairn.timer.after(800, () => {
      saver = null; dirty = false;
      Promise.resolve(cairn.store.set(KEY, chat.save())).catch((e) => api.log("warn", "history not saved: " + e));
    });
  }

  function saveKnow() {
    if (knowSaver !== null) return;
    knowSaver = cairn.timer.after(800, () => {
      knowSaver = null;
      Promise.resolve(cairn.store.set(KNOW_KEY, know.save())).catch((e) => api.log("warn", "text matching not saved: " + e));
    });
  }

  const tOnly = () => (thThread !== ALL ? (it) => it.c !== "tell" || th.itemKey(it) === thThread : null);
  const opts = (name) => ({ problem: problems.get(name === ALL ? sayChannel() : name), editing: editing.has(name), pages: know, to: pageTo, matchOpen,
    thread: name === DM ? thThread : "", addMode: name === DM && addMode, threadTo: name === DM ? th.to(thThread) : "", only: name === DM ? tOnly() : null,
    recipients: name === DM ? toList : null, canReply: name === DM && !!lastPager(chat.all()), sugShow: name === DM && toSug.length > 0 });
  const ctx = () => ({ selected: chat.selected, unreadOf: (n) => chat.unread(n) });

  // The channel the All view talks on: the last one spoken on, else the first tab that is a channel.
  const sayList = () => sayChoices(strip.tabs());
  function sayChannel() { return sayDefault(sayOn, chat.channels().map((c) => c.name), strip.tabs()); }
  function paintSay() {
    if (!ui || !ui.saychoices) return;
    ui.saychoices.clear();
    sayList().forEach((n, i) => {
      const b = cairn.Button({ id: "saych:" + i, text: chat.caption(n), role: "quiet", tip: "Talk on " + chat.caption(n) });
      b.on("click", () => { sayOn = n; sayOpen = false; paintSay(); fill(); });
      ui.saychoices.add(b);
    });
    // paging is not saying: this goes to the Pages view (All pages, To: block) and never turns the composer here into a page composer
    const page = cairn.Button({ id: "saypage", text: "Page someone…", role: "quiet", tip: "Open Pages to choose who to page" });
    page.on("click", () => { sayOpen = false; thThread = ALL; th.select(ALL); select(DM); });
    ui.saychoices.add(page);
  }

  function saveOpts() { Promise.resolve(cairn.store.set(OPTS_KEY, { colour: colourMode })).catch((e) => api.log("warn", "options not saved: " + e)); }

  function saveStrip() {
    if (stripSaver !== null) return;
    stripSaver = cairn.timer.after(800, () => {
      stripSaver = null;
      Promise.resolve(cairn.store.set(STRIP_KEY, strip.save())).catch((e) => api.log("warn", "tabs not saved: " + e));
      Promise.resolve(cairn.store.set(DECOR_KEY, decor.save())).catch((e) => api.log("warn", "channel decorations not saved: " + e));
      Promise.resolve(cairn.store.set(THREADS_KEY, { ...th.save(), strip: tstrip.save() })).catch((e) => api.log("warn", "threads not saved: " + e));
    });
  }

  function makeTab(name) {
    const b = cairn.Button({ id: "tab:" + name, text: "" });
    const badge = cairn.Label({ id: "unread:" + name, text: "" });
    const pill = cairn.Stack({ id: "pill:" + name, dir: "row" }, b, badge);
    b.on("click", () => select(name));
    ui.tabs.add(pill);
    ui.pills.set(name, { b, pill, badge, hue: "hue" + hueOf(chat, name) });
  }

  // The strip: All, the primary channels, then one "More (N)" button with what the rest have unread.
  function paintTabs() {
    if (!ui) return;
    const all = chat.channels().map((ch) => ch.name);
    strip.fill(all);
    const names = [ALL, ...strip.tabs()];
    const rest = strip.more(all);
    const key = names.join("\n");
    if (key !== ui.tabKey) {
      ui.tabKey = key;
      ui.tabs.clear();
      ui.pills = new Map();
      names.forEach(makeTab);
      ui.more = cairn.Button({ id: "more", text: "", tip: "All channels: search, favourites (press / to open)" });
      ui.moreBadge = cairn.Label({ id: "moreun", text: "" });
      ui.morePill = cairn.Stack({ id: "morepill", dir: "row" }, ui.more, ui.moreBadge);
      ui.more.on("click", () => { pickerOpen && pickerKind === "channels" ? closePicker() : openPicker("channels"); });
      ui.tabs.add(ui.morePill);
    }
    names.forEach((name, i) => {
      const t = ui.pills.get(name);
      const on = name === chat.selected, muted = chat.muted(name), n = muted ? 0 : chat.unread(name), fresh = strip.isFresh(name);
      const state = (on ? " on" : "") + (muted ? " muted" : "");
      t.pill.set({ role: "tab " + t.hue + state });
      t.b.set({ text: chat.caption(name) + (muted ? " (muted)" : ""), state: on ? "down" : "up", role: "tab" + state,
        tip: chat.caption(name) + (n ? ", " + n + " unread" : "") + (i < 9 ? " (Ctrl+" + (i + 1) + ")" : "") });
      t.badge.set({ text: n ? (n > 99 ? "99+" : String(n)) : fresh ? "new" : "", visible: n > 0 || fresh, role: "badge" });
    });
    const moreUnread = rest.reduce((a, n) => a + (chat.muted(n) ? 0 : chat.unread(n)), 0);
    ui.more.set({ visible: rest.length > 0 || pickerOpen, text: rest.length ? "More (" + rest.length + ")" : "Channels", state: pickerOpen && pickerKind === "channels" ? "down" : "up", role: "tab" + (pickerOpen && pickerKind === "channels" ? " on" : "") });
    ui.morePill.set({ visible: rest.length > 0 || pickerOpen, role: "tab hue0" + (pickerOpen && pickerKind === "channels" ? " on" : "") });
    ui.moreBadge.set({ text: moreUnread ? (moreUnread > 99 ? "99+" : String(moreUnread)) : "", visible: moreUnread > 0, role: "badge" });
    paintThreads();
    if (pickerOpen) paintPicker();
  }

  // Under the Pages tab: All pages, a few people (most recent first), and More (N) for the rest.
  function paintThreads() {
    if (!ui || !ui.threads) return;
    const on = chat.selected === DM;
    const list = on ? th.list(chat.all()) : [];
    const keys = list.map((t) => t.key);
    tstrip.fill(keys);
    const names = on && keys.length ? [ALL, ...tstrip.tabs()] : [];
    const key = names.join("\n");
    if (key !== ui.thKey) {
      ui.thKey = key;
      ui.threads.clear();
      ui.thPills = new Map();
      names.forEach((k) => {
        const b = cairn.Button({ id: "thr:" + k.replace(/[^\w.-]+/g, "_"), text: "" });
        const badge = cairn.Label({ id: "thrun:" + k.replace(/[^\w.-]+/g, "_"), text: "" });
        const pill = cairn.Stack({ id: "thrpill:" + k.replace(/[^\w.-]+/g, "_"), dir: "row" }, b, badge);
        b.on("click", () => selectThread(k));
        ui.threads.add(pill);
        ui.thPills.set(k, { b, badge, pill });
      });
      if (names.length) {
        const more = cairn.Button({ id: "thrmore", text: "", tip: "Everyone you have paged or been paged by" });
        more.on("click", () => { if (pickerOpen && pickerKind === "threads") closePicker(); else openPicker("threads"); });
        ui.thMore = more;
        ui.thMoreBadge = cairn.Label({ id: "thrmoreun", text: "" });
        ui.threads.add(cairn.Stack({ id: "thrmorepill", dir: "row" }, more, ui.thMoreBadge));
      }
    }
    names.forEach((k) => {
      const t = ui.thPills.get(k), n = th.unread(k), fresh = tstrip.isFresh(k), sel = k === thThread;
      t.pill.set({ role: "tab hue" + (k === ALL ? 0 : 1 + (k.length % 5)) + (sel ? " on" : "") });
      t.b.set({ text: th.title(k), state: sel ? "down" : "up", role: "tab" + (sel ? " on" : ""), tip: th.title(k) + (n ? ", " + n + " unread" : "") });
      t.badge.set({ text: n ? (n > 99 ? "99+" : String(n)) : fresh ? "new" : "", visible: n > 0 || fresh, role: "badge" });
    });
    if (ui.thMore) {
      const rest = tstrip.more(keys);
      const un = rest.reduce((a, k) => a + th.unread(k), 0);
      ui.thMore.set({ visible: rest.length > 0 || (pickerOpen && pickerKind === "threads"), text: rest.length ? "More (" + rest.length + ")" : "People", state: pickerOpen && pickerKind === "threads" ? "down" : "up", role: "tab" });
      ui.thMoreBadge.set({ text: un ? String(un) : "", visible: un > 0, role: "badge" });
    }
  }

  // On a person's thread To is that person; on All pages it is the most recent partner, so a reply is one keystroke away.
  function setTo(k) {
    toList = k === ALL ? prefill(th.list(chat.all())) : th.to(k).split(", ").filter(Boolean);
    toBad.clear(); toSug = [];
  }

  function selectThread(k) {
    th.select(k); thThread = k; addMode = false;
    setTo(k);
    tstrip.choose(k, Date.now(), { selected: k, unreadOf: (x) => th.unread(x) });
    pickerOpen = false; menuOpen = false;
    saveStrip(); paintTabs(); fill();
  }

  // The picker: every channel, filtered by what was typed; each row brings the channel forward, stars it, or mutes it.
  function paintPicker() {
    if (!ui || !ui.plist) return;
    const now = Date.now(), threads = pickerKind === "threads";
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = threads
      ? th.list(chat.all()).filter((t) => words.every((w) => t.title.toLowerCase().includes(w)))
        .map((t) => ({ name: t.key, caption: t.title, fav: tstrip.isFav(t.key), unread: t.unread, muted: false, ago: ago(t.last, now) }))
        .sort((a, b) => Number(b.fav) - Number(a.fav))
      : pick(chat, strip, query, now);
    const key = JSON.stringify(rows);
    if (key === ui.pickKey) return;
    ui.pickKey = key;
    ui.plist.clear();
    rows.forEach((r, i) => {
      const star = cairn.Button({ id: "pstar:" + i, text: r.fav ? "★" : "☆", role: "quiet", tip: (r.fav ? "Remove " : "Make ") + r.caption + (r.fav ? " from" : "") + " favourites" });
      star.on("click", () => { (threads ? tstrip : strip).toggleFav(r.name, threads ? { selected: thThread } : ctx()); saveStrip(); ui.pickKey = ""; paintTabs(); });
      const detail = [r.unread ? r.unread + " new" : "", r.ago, r.muted ? "muted" : ""].filter(Boolean).join(" · ");
      const go = cairn.Button({ id: "pick:" + i, text: r.caption + (detail ? "   " + detail : ""), role: "quiet", tip: "Open " + r.caption });
      go.on("click", () => (threads ? selectThread(r.name) : select(r.name)));
      if (threads) { ui.plist.add(cairn.Stack({ id: "prow:" + i, dir: "row" }, star, go)); return; }
      const mute = cairn.Button({ id: "pmute:" + i, text: r.muted ? "Unmute" : "Mute", role: "quiet", tip: (r.muted ? "Unmute " : "Mute ") + r.caption });
      mute.on("click", () => { chat.toggleMute(r.name); save(); paintTabs(); fill(); });
      ui.plist.add(cairn.Stack({ id: "prow:" + i, dir: "row" }, star, go, mute));
    });
    ui.pickNone = rows.length === 0;
  }

  function openPicker(kind = "channels") { pickerKind = kind; pickerOpen = true; menuOpen = false; query = ""; if (ui) ui.pickKey = ""; paintTabs(); fill(); }
  function closePicker() { pickerOpen = false; paintTabs(); fill(); }

  function fill() {
    if (ui) {
      const b = bindings(chat, chat.selected, { tabbed: true, popped: pops.has(chat.selected), menu: menuOpen, picker: pickerOpen, strip, threadsShow: true, sayOn: sayChannel(), sayOpen, sayChoices: sayList().length + 1, addMode, colourMode, display: decor.override(chat.selected).mode, ...opts(chat.selected) });
      if (pickerOpen) b.picker.none = !!ui.pickNone;
      cairn.layout.publish("Chat", b);
      ui.layout.refresh();
    }
    for (const [name, p] of pops) {
      cairn.layout.publish(p.pkg, bindings(chat, name, opts(name)));
      p.layout.refresh();
    }
  }

  function select(name) {
    chat.select(name);
    strip.choose(name, Date.now(), ctx());
    if (name === DM && !toList.length) setTo(thThread);
    menuOpen = false; pickerOpen = false;
    saveStrip();
    paintTabs();
    fill();
  }

  // The layout of the chat window, or (with its own id and data package) of one channel's window.
  function load(id, pkg, channel) {
    let xml = api.read("widgets/chat.layout.xml");
    if (pkg !== "Chat") xml = xml.replace('id="chat" version', 'id="' + id + '" version').split("{@Chat:").join("{@" + pkg + ":");
    cairn.layout.publish(pkg, bindings(chat, channel(), { tabbed: pkg === "Chat", pages: know, to: pageTo }));
    const layout = cairn.layout.loadSource({ xml });
    // cairn reads a button's own style as its fill, so the role is set here
    for (const b of ["addpeople", "colours", "display", "sayon", "menu", "mute", "popout", "hide", "talk", "fav", "matching", "tabsize", "capture", "reset"]) layout.root.find(id + ":" + b).set({ role: "quiet" });
    const how = layout.root.find(id + ":how");
    how.on("submit", (e) => {
      const name = channel();
      if (name === ALL) return;
      chat.setOwn(name, String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : ""));
      editing.delete(name);
      problems.delete(name);
      how.set({ value: "" });
      save();
      fill();
    });
    const say = layout.root.find(id + ":say");
    say.on("submit", (e) => {
      const text = String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : "").trim();
      if (!text) return;
      const name = channel() === ALL ? sayChannel() : channel(), command = name === ALL || !name ? "" : chat.command(name);
      if (name === "tell" && command) return sendPage(name, command, text, say);
      // what was typed stays in the box unless it went to the game; the line above the box says why
      if (!command) { if (channel() === ALL && name) problems.set(name, "How do you talk on " + chat.caption(name) + "? Open its tab, menu, Talk here with…"); say.set({ value: text }); fill(); return; }
      try {
        api.send(speak(command, text));
        say.set({ value: "" });
        problems.delete(name);
        if (name !== DM) sayOn = name;   // the next line from All goes to the channel last spoken on
      } catch (err) {
        api.log("warn", "not sent: " + err);
        problems.set(name, "Not sent: " + (err && err.message ? err.message : err));
        say.set({ value: text });
      }
      fill();
    });
    const find = (n) => layout.root.find(id + ":" + n);
    find("capture").on("click", () => { know.setMode(MODES[(MODES.indexOf(know.mode()) + 1) % MODES.length]); saveKnow(); syncText(); fill(); });
    find("reset").on("click", () => { know.clear(); problems.delete("tell"); saveKnow(); fill(); });
    const field = (e) => String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : "").trim();
    const toin = find("toin");
    const sources = () => [th.list(chat.all()).flatMap((t) => t.title.split(", ")), tstrip.favourites().flatMap((k) => th.to(k).split(", ")),
      chat.all().filter((it) => it.c === "tell" && it.n).map((it) => it.n).reverse()];
    // choosing the people also picks (or starts) that person's thread; any name is taken as typed
    const keyThread = () => { if (toList.length) { const names = toList.map((n) => th.person(n)); const key = th.keyOf(names); th.note({ n: names.join(", "), d: "out" }); th.select(key); thThread = key; } };
    const paintTo = () => {
      const box = find("tochips"), sug = find("tosug");
      box.clear();
      toList.forEach((n, i) => {
        const bad = toBad.has(n.toLowerCase());
        const b = cairn.Button({ id: "tochip:" + i, text: (bad ? "⚠ " : "") + n + " ×", role: "quiet", tip: bad ? "The game did not take " + n + ". Click to remove" : "Remove " + n });
        b.on("click", () => { toList = toList.filter((_, j) => j !== i); toBad.delete(n.toLowerCase()); toSug = []; paintTo(); fill(); });
        box.add(b);
      });
      sug.clear();
      toSug.forEach((n, i) => {
        const b = cairn.Button({ id: "tosug:" + i, text: n, role: "quiet", tip: "Add " + n });
        b.on("click", () => { toList = addNames(toList, [n]); toSug = []; toin.set({ value: "" }); keyThread(); paintTo(); fill(); });
        sug.add(b);
      });
    };
    toin.on("change", (e) => {
      const typed = field(e);
      if (/,\s*$/.test(typed)) { toList = addNames(toList, parseTo(typed)); toin.set({ value: "" }); toSug = []; keyThread(); }
      else toSug = suggest(typed, sources(), toList);
      paintTo(); fill();
    });
    toin.on("submit", (e) => {
      toList = addNames(toList, parseTo(field(e)));   // exactly what was typed
      toin.set({ value: "" }); toSug = []; keyThread(); paintTo(); fill();
    });
    find("reply").on("click", () => { const who = lastPager(chat.all()); if (who) { toList = [th.person(who)]; toBad.clear(); toSug = []; keyThread(); paintTo(); fill(); } });
    chipsRepaint = paintTo;
    paintTo();
    find("pat").on("submit", (e) => {
      const t = field(e);
      const say = (note) => { if (note) problems.set("tell", note); else problems.delete("tell"); };
      const ctxl = () => ({ family, known: knownChannels(), oob: oobChat });
      const m = /^(channel|chan|in|out|note)\s+(.+)$/s.exec(t), n = /^(remove|on|off|up|down)\s+(\d+)$/.exec(t);
      let note = "", clear = true;
      if (m) {
        const kind = { channel: "channel", chan: "channel", in: "page-in", out: "page-out", note: "page-note" }[m[1]];
        note = know.add(kind, m[2]) || "";
        if (!note) { saveKnow(); syncText(); } else clear = false;
      } else if (n) {
        const i = Number(n[2]) - 1, ok = { remove: () => know.remove(i), on: () => (know.mine()[i]?.on === false ? know.toggle(i) : !!know.mine()[i]), off: () => (know.mine()[i]?.on !== false ? know.toggle(i) : !!know.mine()[i]), up: () => know.move(i, -1), down: () => know.move(i, 1) }[n[1]]();
        note = ok ? "" : "No pattern " + n[2];
        if (ok) saveKnow();
      } else if (t === "list") {
        note = know.mine().map((p, i) => (i + 1) + (p.on ? " " : " (off) ") + p.kind + " " + (p.template || p.re)).join("  |  ") || "No patterns of your own yet";
      } else if (/^test\s+/.test(t)) {
        const e2 = know.explain(t.replace(/^test\s+/, ""), ctxl()), r = e2.result;
        note = r ? "Classified: " + r.kind + (r.channel ? ", channel " + r.channel : "") + (r.sender ? ", from " + r.sender : "") + (r.recipient ? ", to " + r.recipient : "") + ', text "' + r.text + '", matched ' + r.by + " (" + r.source + ")"
          : "No pattern matches (" + e2.tried.length + " tried)";
        clear = false;
      } else if (/^learn\b/.test(t)) {
        const arg = t.replace(/^learn\s*/, ""), un = know.unsorted();
        const line = /^\d+$/.test(arg) ? un[Number(arg) - 1] : arg;
        const got = line ? know.learn(line) : null;
        if (!got) note = line ? "No pattern can be made from that line" : "Say: learn <a sample line>, or learn <n> from the unsorted list";
        else { note = know.add(got.kind, got.template) || "Learned " + got.kind + ": " + got.template; if (!/^[A-Z]/.test(note) || /^Learned/.test(note)) { saveKnow(); syncText(); } }
      } else if (t === "unsorted") {
        note = know.unsorted().map((l, i) => (i + 1) + " " + l).join("  |  ") || "Nothing unsorted";
        clear = false;
      } else if (t === "export") {
        find("pat").set({ value: know.exportJson() }); clear = false; note = "Copy this JSON; import <json> brings it back";
      } else if (/^import\s+/.test(t)) {
        note = know.importJson(t.replace(/^import\s+/, "")) || "Imported";
        if (note === "Imported") { saveKnow(); syncText(); }
      } else if (/^mode\s+/.test(t)) {
        const md = t.replace(/^mode\s+/, "");
        note = know.setMode(md) ? "Text matching: " + md : "Modes: " + MODES.join(", ");
        saveKnow(); syncText();
      } else if (t) note = "Say: channel|in|out <template>, test <line>, learn <line|n>, unsorted, list, remove <n>, export, import <json>, mode <m>";
      if (clear) find("pat").set({ value: "" });
      say(note);
      fill();
    });
    return layout;
  }

  let chipsRepaint = () => {};
  const knownChannels = () => new Set(chat.channels().flatMap((ch) => [ch.name, ch.caption]));

  // The page channel sends with the family's command to the To: names (the selected thread's people when none are set).
  function sendPage(name, command, text, say) {
    const names = toList.length ? toList : th.to(thThread).split(", ").filter(Boolean);
    if (!names.length) { problems.set(name, "Who to? Add a name in To:"); say.set({ value: text }); fill(); return; }
    try {
      for (const line of build(command, names, text, !!(table.families[family] || {}).multiPage)) api.send(line);
      say.set({ value: "" });
      problems.delete(name);
      lastSent = names; toBad.clear();
      if (!toList.length) toList = names;
      const people = names.map((n) => th.person(n));
      th.note({ n: people.join(", "), d: "out" });
      th.select(th.keyOf(people)); thThread = th.keyOf(people); addMode = false;   // the people chosen are a thread, opened and kept for quick replies
    } catch (err) {
      api.log("warn", "not sent: " + err);
      problems.set(name, "Not sent: " + (err && err.message ? err.message : err));
      say.set({ value: text });
    }
    paintTabs();
    chipsRepaint();
    fill();
  }

  // The text trigger exists while text matching is on: the player's mode, else standard until the game sends chat itself.
  function syncText() {
    const want = know.wants(oobChat);
    if (want && pageTrigger === null) {
      try {
        pageTrigger = cairn.triggers.add({ pattern: "\\S", style: "regex", fn: onTextLine });
      } catch (e) { api.log("warn", "chat cannot be recognised in text: " + e); }
    } else if (!want && pageTrigger !== null) {
      cairn.triggers.remove(pageTrigger);
      pageTrigger = null;
    }
  }

  function onTextLine() {
    const raw = String(cairn.line.text());
    const now = Date.now();
    let got = know.classify(raw, { family, known: knownChannels(), oob: oobChat, now });
    if (!got && know.wants(oobChat)) {
      // a channel whose decoration was learned from its OOB lines is recognised by it, whatever the table says
      const seen = decor.match(raw);
      if (seen) { const text0 = parseColours(raw).plain.replace(/[\r\n]+$/, ""); got = { kind: "channel", channel: seen.channel, sender: (/^(\S+)/.exec(seen.rest) || [])[1] || "", text: seen.rest, line: text0, by: "learned", source: "learned" }; }
    }
    if (!got) return;
    const text = got.line;
    // OOB data is exact and wins: a line that is also delivered as OOB (before or after) is kept once
    if (dedupe.double("text", got.text || text, now) || dedupe.double("text", text, now)) {
      if (got.kind === "channel" ? chat.hidden(got.channel) : chat.hidden("tell")) cairn.line.gag();
      return;
    }
    const pr = parseColours(raw, { mode: colourMode }), runs = styled(pr.runs) ? fitRuns(pr.runs, text) : undefined;
    let item;
    if (got.kind === "channel") item = { t: now, c: got.channel || "chat", f: got.sender || "", x: text };
    else {
      const out = got.kind === "page-out", note = got.kind === "page-note";
      if (got.alias) th.learnAlias(got.sender, got.alias);
      item = { t: now, c: "tell", f: out || note ? "" : th.person(got.sender || ""), x: text, d: out ? "out" : note ? "note" : "in",
        n: out ? got.recipient || "" : note ? got.recipient || lastSent.join(", ") : th.person(got.sender || "") };
      if (got.others) item.g = got.others;
      if (out && got.recipient) item.n = got.recipient;
      if (!item.n) item.n = got.sender || got.recipient || "";
    }
    if (runs) item.r = runs;
    if (item.c !== DM) { const dec = decor.read(item.c, item.f, text, raw, now); item.dp = dec.dp; item.tl = dec.tl; if (dec.ti) item.ti = dec.ti; if (dec.un) item.un = true; }
    item.s = "t";   // recognised from plain text: an OOB copy that arrives later replaces it
    if (!chat.add(item, pops.has(item.c))) return;
    if (item.c === DM && item.d === "note") { for (const n of (got.recipient ? [got.recipient] : lastSent)) if (!/is (?:away|idle)/.test(text)) toBad.add(n.toLowerCase()); chipsRepaint(); }
    if (item.c === DM) pageArrived(item, now);
    else if (strip.activity(item.c, now, { muted: chat.muted(item.c), ...ctx() })) saveStrip();
    if (item.c === DM) chat.evidence(text);
    if (chat.hidden(item.c)) cairn.line.gag();   // the line is exactly the captured one
    live = true;
    render();
    save();
  }

  // A page (or tell) joined a thread: the person's thread is unread, comes forward if it was behind More, and the tab does too.
  function pageArrived(item, now) {
    if (!toList.length) { setTo(thThread === ALL ? ALL : thThread); chipsRepaint(); }
    const key = th.note(item);
    if (key && item.d !== "out") th.arrived(key, true);
    if (key && tstrip.activity(key, now, { muted: false, selected: thThread, unreadOf: (k) => th.unread(k) })) saveStrip();
    if (strip.activity(DM, now, { muted: chat.muted(DM), ...ctx() })) saveStrip();
  }

  function popOut(name) {
    const had = pops.get(name);
    if (had) { pops.delete(name); had.win.close(); had.layout.dispose?.(); paintTabs(); fill(); return; }
    const id = "chatpop" + ++seq, pkg = "Chat." + id;
    const layout = load(id, pkg, () => name);
    const w = cairn.wm.window({ id: "waypoint-chat.pop." + name.replace(/[^\w-]+/g, "-"), title: chat.caption(name), role: "chat",
      surface: "float", size: { w: "32%", h: "35%" } }, layout.root);
    w.on("close", () => { if (pops.get(name)?.win === w) { pops.delete(name); layout.dispose?.(); paintTabs(); fill(); } });
    pops.set(name, { win: w, layout, pkg });
    chat.seen(name);
    paintTabs();
    fill();
  }

  // The line trigger exists only while some channel is hidden and our windows are showing.
  function syncGag() {
    const want = chat.anyHidden() && !!ui;
    if (want && trigger === null) {
      try {
        trigger = cairn.triggers.add({ pattern: "\\S", style: "regex", fn: () => {
          if (gate.take(stripAnsi(cairn.line.text()), Date.now())) cairn.line.gag();
        } });
      } catch (e) { api.log("warn", "channels cannot be hidden from the main text: " + e); }
    } else if (!want && trigger !== null) {
      cairn.triggers.remove(trigger);
      trigger = null;
      gate.clear();
    }
  }

  function open() {
    const layout = load("chat", "Chat", () => chat.selected);
    const at = (id) => layout.root.find("chat:" + id);
    const act = (fn) => () => { if (chat.selected === ALL) return; menuOpen = false; fn(chat.selected); };
    at("menu").on("click", () => { menuOpen = !menuOpen; fill(); });
    at("mute").on("click", act(() => { chat.toggleMute(chat.selected); save(); paintTabs(); fill(); }));
    at("popout").on("click", act((n) => popOut(n)));
    at("talk").on("click", act((n) => { if (!editing.delete(n)) editing.add(n); fill(); }));
    at("hide").on("click", act((n) => { chat.toggleHidden(n); save(); fill(); syncGag(); }));
    at("fav").on("click", act((n) => { strip.toggleFav(n, ctx()); saveStrip(); paintTabs(); fill(); }));
    at("matching").on("click", () => { menuOpen = false; matchOpen = !matchOpen; fill(); });
    at("tabsize").on("click", () => { menuOpen = false; strip.setSize(strip.size >= 8 ? 3 : strip.size + 1); saveStrip(); if (ui) ui.tabKey = ""; paintTabs(); fill(); });
    const finder = at("find");
    finder.on("change", (e) => { query = String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : ""); paintPicker(); fill(); });
    finder.on("submit", () => { const first = pick(chat, strip, query, Date.now())[0]; if (first) select(first.name); });
    at("colours").on("click", () => { menuOpen = false; colourMode = COLOUR_MODES[(COLOUR_MODES.indexOf(colourMode) + 1) % COLOUR_MODES.length]; saveOpts(); fill(); });
    at("display").on("click", act((n) => {
      const cur = decor.override(n).mode, next = cur === "auto" ? "all" : cur === "all" ? "custom" : "auto";
      const learned = decor.learned(n);
      decor.setOverride(n, next, next === "custom" ? (learned ? learned.text.replace(/#/g, "0") : "") : "");
      saveStrip(); fill();
    }));
    at("addpeople").on("click", () => { addMode = true; menuOpen = false; fill(); });
    at("sayon").on("click", () => { sayOpen = !sayOpen; paintSay(); fill(); });
    ui = { layout, saychoices: at("saychoices"), tabs: at("tabs"), threads: at("threads"), thKey: "", thPills: new Map(), plist: at("plist"), tabKey: "", pills: new Map(), pickKey: "", pickNone: false };
    paintTabs();
    const win = cairn.wm.window({ id: "waypoint-chat", title: "Chat", role: "chat", surface: "dock", dock: "right", size: { w: "30%", h: "55%" } }, layout.root);
    ui.win = win;
    win.on("close", () => { if (ui && ui.win === win) { ui.layout.dispose?.(); ui = null; dismissed = true; syncGag(); } });
    fill();
    syncGag();
  }

  function hide() {
    const was = ui, open = [...pops.values()];
    ui = null; pops.clear();
    for (const p of open) { p.win.close(); p.layout.dispose?.(); }
    if (was) { was.win.close(); was.layout.dispose?.(); }
    syncGag();
  }

  function render() {
    if (!live || dismissed || shouldYield("chat")) { if (ui || pops.size) hide(); return; }
    if (!ui) open(); else { paintTabs(); fill(); }
  }

  store.on("chat", (c) => {
    let changed = false;
    for (const ch of c.channels) {
      if (ch.command) changed = chat.setCommand(ch.name, String(ch.command)) || changed;
      changed = chat.channel(ch.name, ch.caption === ch.name ? "" : ch.caption) || changed;
    }
    if (c.channels.length || c.messages.length) live = true;
    if (changed) save();
    render();
  });

  store.onMessage((m) => {
    const raw = String(m.text ?? "");
    const parsed = parseColours(raw, { mode: colourMode });   // ANSI, xterm256, truecolor, HTML/MXP, mIRC: one parser
    const text = parsed.plain.replace(/[\r\n]+$/, "");
    if (!text || !m.channel) return;
    const item = { t: Date.now(), c: m.channel, f: m.from || "", x: text };
    const runs = styled(parsed.runs) ? fitRuns(parsed.runs, text) : undefined;   // the colours, kept only when there are any
    if (runs) item.r = runs;
    // the decoration (hidden: it is the badge) and the speaker's title, learned from the lines themselves
    const dec = m.channel === DM ? { dp: 0, tl: 0, ti: "", un: false } : decor.read(m.channel, m.from || "", text, raw, item.t);
    if (m.channel !== DM) { item.dp = dec.dp; item.tl = dec.tl; if (dec.ti) item.ti = dec.ti; if (dec.un) item.un = true; saveStrip(); }
    if (m.channel === "tell" && !chat.page()) learnKind();   // the game's kind may settle after the first lines
    if (!oobChat) { oobChat = true; syncText(); }            // the game sends chat itself: standard text matching steps aside
    if (dedupe.double("gmcp", text, item.t)) {               // the same message came as a text line: the exact OOB copy replaces it
      if (chat.upgrade(item)) { render(); save(); }
      return;
    }
    if (!chat.add(item, pops.has(m.channel))) return;
    if (m.channel === DM) { if (chat.evidence(text)) { paintTabs(); fill(); } pageArrived(item, item.t); }
    if (strip.activity(m.channel, item.t, { muted: chat.muted(m.channel), ...ctx() })) saveStrip(); else if (chat.unread(m.channel)) saveStrip();
    if (chat.hidden(m.channel) && trigger !== null) gate.expect(text, item.t);
    live = true;
    render();
    save();
  });

  // A "mush" game (PennMUSH, CobraMUSH, TinyMUX ...) pages; others tell. An older client without the
  // call, or a session that cannot say, keeps "tell".
  function learnKind() {
    try {
      const got = cairn.session.gameType();
      // the game's own type (detected or set by the player) decides; a type that cannot be told leaves it to the text
      const set = (g) => {
        if (g && g.family) {
          family = g.family === "mush" ? "mush" : "mud";
          chat.setDm((table.families[family] || {}).dmCommand || "");
          if (chat.setPage(family === "mush", true)) { paintTabs(); fill(); }
        }
        syncText();
      };
      if (got && typeof got.then === "function") got.then(set, () => {}); else set(got);
    } catch (e) { /* no gameType: "tell" stays */ }
  }

  onYieldChange("chat", render);
  api.on("connect", () => {
    dismissed = false;
    learnKind();
    for (const entry of supportsFor()) {
      try { cairn.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
    render();
  });

  Promise.resolve(cairn.store.get(KNOW_KEY)).then((saved) => { know = createKnowledge(table, saved); syncText(); fill(); },
    (e) => api.log("warn", "text matching not available: " + e));

  Promise.resolve(cairn.store.get(DECOR_KEY)).then((saved) => { decor = createDecor(saved); fill(); }, () => {});
  Promise.resolve(cairn.store.get(OPTS_KEY)).then((saved) => { if (saved && COLOUR_MODES.includes(saved.colour)) colourMode = saved.colour; fill(); }, () => {});
  Promise.resolve(cairn.store.get(STRIP_KEY)).then((saved) => { strip.restore(saved); if (ui) { ui.tabKey = ""; paintTabs(); fill(); } }, () => {});
  Promise.resolve(cairn.store.get(THREADS_KEY)).then((saved) => { th.restore(saved); if (saved && saved.strip) tstrip.restore(saved.strip); if (ui) { ui.thKey = ""; paintTabs(); fill(); } }, () => {});

  Promise.resolve(cairn.store.get(KEY)).then((saved) => {
    chat.restore(saved, Date.now());
    // first run with history: the direct messages, then the channels with the most messages
    if (!strip.hasState()) strip.seed(chat.counts());
    loaded = true;
    if (dirty) save();
    // after a reload the window comes back with what was said before (the channels and lines kept above),
    // without waiting for the game to say something new
    if (chat.channels().length) { live = true; render(); }
    learnKind();
    paintTabs(); fill(); syncGag();
  }, (e) => api.log("warn", "history not available: " + e));

  store.start();
}
