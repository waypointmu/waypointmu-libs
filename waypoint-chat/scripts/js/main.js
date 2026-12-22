// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Chat: the game's channels in one window, from base GMCP Comm.Channel messages. What it looks
// like is widgets/chat.layout.xml; this file loads that layout, feeds its bindings and answers its buttons.
import * as cairn from "cairn";
import { createStore, shouldYield, onYieldChange, stripAnsi, ansiRuns, supportsFor } from "layout-core";
import { ALL, createChat, createGate, fitRuns, speak } from "./history.js";
import { bindings, hueOf } from "./view.js";
import { createPages, createDedupe, pageLine, lastPager } from "./pages.js";

const KEY = "chat";
const PAGES_KEY = "chat.pages";
const CAP = 1000;

export function start(api) {
  const store = createStore();
  const chat = createChat(CAP);
  const gate = createGate();
  let pages = createPages(null);   // replaced when the saved patterns have loaded
  const dedupe = createDedupe();
  let pageTrigger = null, pageTo = "", pagesSaver = null;
  const pops = new Map();   // channel -> { win, layout, pkg }
  const problems = new Map(); // channel -> why the last line typed on it was not sent
  const editing = new Set();  // channels whose command the player is changing
  let ui = null, live = false, dismissed = false;   // ui: { win, layout, tabKey, pills }
  let saver = null, trigger = null, loaded = false, dirty = false, seq = 0;

  function save() {
    dirty = true;
    if (!loaded || saver !== null) return; // nothing is written over history that is still loading
    saver = wpmu.timer.after(800, () => {
      saver = null; dirty = false;
      Promise.resolve(wpmu.store.kv.set(KEY, chat.save())).catch((e) => api.log("warn", "history not saved: " + e));
    });
  }

  function savePages() {
    if (pagesSaver !== null) return;
    pagesSaver = wpmu.timer.after(800, () => {
      pagesSaver = null;
      Promise.resolve(wpmu.store.kv.set(PAGES_KEY, pages.save())).catch((e) => api.log("warn", "page patterns not saved: " + e));
    });
  }

  const opts = (name) => ({ problem: problems.get(name), editing: editing.has(name), pages, to: pageTo });

  function makeTab(name, i) {
    const b = cairn.Button({ id: "tab:" + name, text: "" });
    const badge = cairn.Label({ id: "unread:" + name, text: "" });
    const pill = cairn.Stack({ id: "pill:" + name, dir: "row" }, b, badge);
    b.on("click", () => select(name));
    ui.tabs.add(pill);
    ui.pills.set(name, { b, pill, badge, hue: "hue" + hueOf(chat, name) });
  }

  function paintTabs() {
    if (!ui) return;
    const names = [ALL, ...chat.channels().map((ch) => ch.name)];
    const key = names.join("\n");
    if (key !== ui.tabKey) {
      ui.tabKey = key;
      ui.tabs.clear();
      ui.pills = new Map();
      names.forEach(makeTab);
    }
    for (const [name, t] of ui.pills) {
      const on = name === chat.selected, muted = chat.muted(name), n = muted ? 0 : chat.unread(name);
      const state = (on ? " on" : "") + (muted ? " muted" : "");
      t.pill.set({ role: "tab " + t.hue + state });
      t.b.set({ text: chat.caption(name) + (muted ? " (muted)" : ""), state: on ? "down" : "up", role: "tab" + state });
      t.badge.set({ text: n ? (n > 99 ? "99+" : String(n)) : "", visible: n > 0, role: "badge" });
    }
  }

  function fill() {
    if (ui) {
      cairn.layout.publish("Chat", bindings(chat, chat.selected, { tabbed: true, popped: pops.has(chat.selected), ...opts(chat.selected) }));
      ui.layout.refresh();
    }
    for (const [name, p] of pops) {
      cairn.layout.publish(p.pkg, bindings(chat, name, opts(name)));
      p.layout.refresh();
    }
  }

  function select(name) {
    chat.select(name);
    paintTabs();
    fill();
  }

  // The layout of the chat window, or (with its own id and data package) of one channel's window.
  function load(id, pkg, channel) {
    let xml = api.read("widgets/chat.layout.xml");
    if (pkg !== "Chat") xml = xml.replace('id="chat" version', 'id="' + id + '" version').split("{@Chat:").join("{@" + pkg + ":");
    cairn.layout.publish(pkg, bindings(chat, channel(), { tabbed: pkg === "Chat", pages, to: pageTo }));
    const layout = cairn.layout.loadSource({ xml });
    // cairn reads a button's own style as its fill, so the role is set here
    for (const b of ["mute", "popout", "hide", "talk", "capture", "reset"]) layout.root.find(id + ":" + b).set({ role: "quiet" });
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
      const name = channel(), command = name === ALL ? "" : chat.command(name);
      if (name === "tell" && command) return sendPage(name, command, text, say);
      // what was typed stays in the box unless it went to the game; the line above the box says why
      if (!command) { say.set({ value: text }); fill(); return; }
      try {
        api.send(speak(command, text));
        say.set({ value: "" });
        problems.delete(name);
      } catch (err) {
        api.log("warn", "not sent: " + err);
        problems.set(name, "Not sent: " + (err && err.message ? err.message : err));
        say.set({ value: text });
      }
      fill();
    });
    const find = (n) => layout.root.find(id + ":" + n);
    find("capture").on("click", () => { pages.setOn(pages.on() === null ? true : pages.on() ? false : null); savePages(); syncPages(); fill(); });
    find("reset").on("click", () => { pages.reset(); problems.delete("tell"); savePages(); fill(); });
    const field = (e) => String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : "").trim();
    find("to").on("submit", (e) => { pageTo = field(e); find("to").set({ value: "" }); fill(); });
    find("pat").on("submit", (e) => {
      const t = field(e), m = /^(in|out)\s+(.+)$/s.exec(t), r = /^remove\s+(\d+)$/.exec(t);
      let note = "";
      if (m) note = pages.add(m[1], m[2]) || "";
      else if (r) note = pages.remove(Number(r[1]) - 1) ? "" : "No pattern " + r[1];
      else if (t === "list") note = pages.patterns().map((p, i) => (i + 1) + " " + p.dir + " " + p.re).join("  |  ");
      else if (t) note = "Say: in <regex>, out <regex>, remove <n> or list";
      if (m || r) savePages();
      if (m || r || t === "list") find("pat").set({ value: "" });
      if (note) problems.set("tell", note); else problems.delete("tell");
      fill();
    });
    return layout;
  }

  // The page channel sends "page <to>=<text>": to is the To: box, else the last person who paged us.
  function sendPage(name, command, text, say) {
    const to = pageTo || lastPager(chat.all());
    if (!to) { problems.set(name, "Who to? Type a name in the To: box"); say.set({ value: text }); fill(); return; }
    try {
      api.send(pageLine(command, to, text));
      say.set({ value: "" });
      problems.delete(name);
    } catch (err) {
      api.log("warn", "not sent: " + err);
      problems.set(name, "Not sent: " + (err && err.message ? err.message : err));
      say.set({ value: text });
    }
    fill();
  }

  // The page trigger exists while capture is on (the player's choice, else the game being a MUSH-family one).
  function syncPages() {
    const want = pages.enabled(chat.page());
    if (want && pageTrigger === null) {
      try {
        pageTrigger = wpmu.triggers.add({ pattern: "pages|whisper|From afar|Long distance|You paged", style: "regex", fn: onPageLine });
      } catch (e) { api.log("warn", "pages cannot be captured from text: " + e); }
    } else if (!want && pageTrigger !== null) {
      wpmu.triggers.remove(pageTrigger);
      pageTrigger = null;
    }
  }

  function onPageLine() {
    const raw = String(wpmu.line.text()), text = stripAnsi(raw).replace(/[\r\n]+$/, "");
    const now = Date.now(), got = pages.match(text, now);
    if (!got || !got.text) return;
    if (dedupe.double("text", got.text, now)) { if (chat.hidden("tell")) wpmu.line.gag(); return; }
    const out = got.dir === "out";
    const item = { t: now, c: "tell", f: out ? "" : got.from, x: text, d: out ? "out" : "in", n: out ? got.to : got.from };
    const runs = fitRuns(ansiRuns(raw), text);
    if (runs) item.r = runs;
    if (!chat.add(item, pops.has("tell"))) return;
    if (chat.hidden("tell")) wpmu.line.gag();   // the line is exactly the captured one
    live = true;
    render();
    save();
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
        trigger = wpmu.triggers.add({ pattern: "\\S", style: "regex", fn: () => {
          if (gate.take(stripAnsi(wpmu.line.text()), Date.now())) wpmu.line.gag();
        } });
      } catch (e) { api.log("warn", "channels cannot be hidden from the main text: " + e); }
    } else if (!want && trigger !== null) {
      wpmu.triggers.remove(trigger);
      trigger = null;
      gate.clear();
    }
  }

  function open() {
    const layout = load("chat", "Chat", () => chat.selected);
    const at = (id) => layout.root.find("chat:" + id);
    at("mute").on("click", () => { if (chat.selected === ALL) return; chat.toggleMute(chat.selected); save(); paintTabs(); fill(); });
    at("popout").on("click", () => { if (chat.selected !== ALL) popOut(chat.selected); });
    at("talk").on("click", () => { const n = chat.selected; if (n === ALL) return; if (!editing.delete(n)) editing.add(n); fill(); });
    at("hide").on("click", () => { if (chat.selected === ALL) return; chat.toggleHidden(chat.selected); save(); fill(); syncGag(); });
    ui = { layout, tabs: at("tabs"), tabKey: "", pills: new Map() };
    paintTabs();
    const win = cairn.wm.window({ id: "waypoint-chat", title: "Chat", role: "chat", surface: "dock", dock: "right", size: { w: "30%", h: "45%" } }, layout.root);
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
    const text = stripAnsi(raw).replace(/[\r\n]+$/, "");
    if (!text || !m.channel) return;
    const item = { t: Date.now(), c: m.channel, f: m.from || "", x: text };
    const runs = fitRuns(ansiRuns(raw), text);   // the colours, kept only when there are any
    if (runs) item.r = runs;
    if (m.channel === "tell" && !chat.page()) learnKind();
    if (m.channel === "tell" && dedupe.double("gmcp", text, Date.now())) return;   // the same page came as a text line   // the game's kind may settle after the first lines
    if (!chat.add(item, pops.has(m.channel))) return;
    if (chat.hidden(m.channel) && trigger !== null) gate.expect(text, item.t);
    live = true;
    render();
    save();
  });

  // A "mush" game (PennMUSH, CobraMUSH, TinyMUX ...) pages; others tell. An older client without the
  // call, or a session that cannot say, keeps "tell".
  function learnKind() {
    try {
      const got = wpmu.session.gameType();
      const set = (g) => { if (chat.setPage(!!g && g.family === "mush")) { paintTabs(); fill(); } syncPages(); };
      if (got && typeof got.then === "function") got.then(set, () => {}); else set(got);
    } catch (e) { /* no gameType: "tell" stays */ }
  }

  onYieldChange("chat", render);
  api.on("connect", () => {
    dismissed = false;
    learnKind();
    for (const entry of supportsFor()) {
      try { wpmu.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
    render();
  });

  Promise.resolve(wpmu.store.kv.get(PAGES_KEY)).then((saved) => { pages = createPages(saved); syncPages(); fill(); },
    (e) => api.log("warn", "page patterns not available: " + e));

  Promise.resolve(wpmu.store.kv.get(KEY)).then((saved) => {
    chat.restore(saved, Date.now());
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
