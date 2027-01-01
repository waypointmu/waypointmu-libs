// SPDX-License-Identifier: GPL-3.0-or-later
// Waypoint Chat: the game's channels in one window, from base GMCP Comm.Channel messages. What it looks
// like is widgets/chat.layout.xml; this file loads that layout, feeds its bindings and answers its buttons.
import * as cairn from "cairn";
import { cairnHost, createStore, shouldYield, onYieldChange, stripAnsi, ansiRuns, supportsFor } from "layout-core";
import { ALL, createChat, createGate, fitRuns, speak } from "./history.js";
import { bindings, hueOf } from "./view.js";
import { createStrip, pick, ago, DM, sayChoices, sayDefault } from "./strip.js";
import { createDecor } from "./decor.js";
import { createCapture } from "./capture.js";
import { createProbe, parseProbe, joinable, joinLeave, autoChannels, channelNames, startPolicy, GAP as PROBE_GAP } from "./probe.js";
import { createTyped, suggestAlias, templateToCommand, commandToTemplate, parseAliasLines, aliasLines, parseListLine, defaultCommand } from "./talk.js";
import { parse as parseColours, styled, MODES as COLOUR_MODES } from "./colours.js";
import { createThreads } from "./threads.js";
import { createKnowledge, isGameNotice, isBoardLine, textFamilyOf, gameKindOf, isCobra, MODES } from "./knowledge.js";
import { cobraMessages } from "./cobra.js";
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
  const typed = createTyped(), cap = createCapture(), probe = createProbe("ask");
  let joinedList = null, visibleList = [], knownNames = [], probeTimer = null;
  let capTimer = null, comlistUntil = 0;
  let howValue = "", talkOverride = "", pageOverride = "";
  let decor = createDecor(null), colourMode = "keep", addMode = false;
  let sayOn = "", sayOpen = false, toList = [], toSug = [], toBad = new Set(), lastSent = [], thThread = ALL, pickerKind = "channels", matchOpen = false;
  let optsLoaded = false, savedKind = "", kindTimer = null, kindTries = 0;   // the game's kind is kept per world; asked again while unknown
  let family = "", textFamily = "", oobChat = false, probed = new Set(), policySaved = false, autoTimer = null, autoTries = 0, oobData = false, cobra = false, cobraLog = null, redirect = false, noSendLogged = false, cobraAsked = false, cobraTries = 0;                 // the game's family ("mush", "mud" or ""), and whether the game sends chat as OOB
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
  let batching = false;   // a history batch is being taken in: draw and save once, at its end

  function save() {
    dirty = true;
    if (batching) return;
    if (forgotten && chat.size() === 0) return;
    if (!loaded || saver !== null) return; // nothing is written over history that is still loading
    saver = cairn.timer.after(800, () => {
      saver = null; dirty = false;
      Promise.resolve(cairn.store.set(KEY, chat.save())).catch((e) => api.log("warn", "history not saved: " + e));
    });
  }

  // Whether this world sends its chat as OOB (GMCP Comm.Channel) is settled early and kept: the first sign
  // (a Comm.Channel value in the session, even a replayed one, or any Comm.Channel message) sets it, and it is
  // stored with the world so the next connect starts in OOB mode before any message arrives.
  let oobFresh = false, restored = false;   // oobFresh: the game was found to be OOB this session (all guessed text is dropped)
  // oobData: OOB chat data was really seen (sticky, stored). byType: the game type (CobraMUSH, which sends all its channel
  // data OOB) says so before any data came; that is permanent for the session and never falls back to text.
  function flagOob(byType = false) {
    if (!byType && !oobData) { oobData = true; saveOpts(); }
    if (oobChat) return;
    oobChat = true; oobFresh = true;
    saveOpts(); syncText();
  }
  // The game sends chat OOB: what text guessing made is thrown away, only OOB knowledge stays. `confirm` are channel
  // names the game itself just named. Runs after every saved store is loaded, so nothing old comes back over it.
  function settle(confirm = []) {
    if (!oobChat || !restored) return;
    const before = chat.size(), all = oobFresh;
    oobFresh = false;
    const gone = chat.purgeText({ all, confirm });
    if (!gone.length && chat.size() === before) return;
    decor.forget(gone); strip.forget(gone);
    th.reset(); thThread = ALL; tstrip.forget(tstrip.tabs().concat(tstrip.favourites()));
    saveStrip(); save(); paintTabs(); fill();
  }
  function markOob(confirm = []) { flagOob(); settle(confirm); }
  function detectOob() {
    try { const v = cairn.gmcp.get("Comm.Channel"); if (v !== undefined && v !== null) flagOob(); } catch (e) { /* no gmcp */ }
  }
  for (const n of ["Comm.Channel", "Comm.Channel.List", "Comm.Channel.Text", "Comm.Channel.Players"]) {
    try { cairn.gmcp.on(n, () => flagOob()); } catch (e) { /* no gmcp: the first OOB message sets it */ }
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

  // gmcp-sends: Comm.Channel.List, Comm.Channel.Redirect (cobra.js says which; each is declared in mudpackage.json as waypointmu-engine/gmcp:<name>; scripts/check-packages.mjs checks it)
  // Sends one GMCP message to the game. The package's cairn.gmcp has `send` only where the host provides it; without it nothing is sent (never a text command in its place).
  function sendGmcp(name, data) {
    try {
      if (typeof cairn.gmcp.send !== "function") { if (!noSendLogged) { noSendLogged = true; api.log("warn", "this client cannot send GMCP (cairn.gmcp.send is missing): " + name + " not sent"); } return false; }
      if (data === undefined) cairn.gmcp.send(name); else cairn.gmcp.send(name, data);
      return true;
    } catch (e) { api.log("warn", "GMCP " + name + " not sent: " + e); return false; }
  }
  // a CobraMUSH world: ask for the complete channel list (the answer arrives like the one sent on connect), and apply the opt-in redirect
  function cobraHello(change = false) {
    for (const m of cobraMessages({ cobra, redirect, change })) sendGmcp(m.name, m.data);
  }

  function saveOpts() { Promise.resolve(cairn.store.set(OPTS_KEY, { colour: colourMode, talk: talkOverride, page: pageOverride, oob: oobData || undefined, redirect: redirect || undefined, ask: policySaved ? probe.policy() : undefined, askChosen: policySaved && probe.policy() === "ask" ? true : undefined, chans: probed.size ? [...probed] : undefined, kind: family ? { family, text: textFamily } : undefined })).catch((e) => api.log("warn", "options not saved: " + e)); }

  function saveStrip() {
    if (batching) return;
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
    if (!ui || batching) return;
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
    // channels the player can see but has not joined: a Join button each (a normal player action, never automatic)
    const can = !threads ? joinable(visibleList, joinedList || chat.channels().map((c) => ({ name: c.name }))).filter((c) => !query || c.name.toLowerCase().includes(query.toLowerCase())) : [];
    if (can.length) {
      ui.plist.add(cairn.Label({ id: "joinhead", text: "Channels you can join", role: "dim" }));
      can.forEach((c, i) => {
        const b = cairn.Button({ id: "join:" + i, text: "Join " + c.name, role: "quiet", tip: "Join " + c.name });
        b.on("click", () => doJoin(c.name));
        ui.plist.add(b);
      });
    }
    ui.pickNone = rows.length === 0 && can.length === 0;
  }

  function openPicker(kind = "channels") { pickerKind = kind; pickerOpen = true; menuOpen = false; query = ""; if (ui) ui.pickKey = ""; paintTabs(); fill(); }
  function closePicker() { pickerOpen = false; paintTabs(); fill(); }

  function fill() {
    if (batching) return;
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
    for (const b of ["leave", "chatset", "talkset", "addpeople", "colours", "display", "sayon", "menu", "mute", "popout", "hide", "talk", "fav", "matching", "tabsize", "capture", "reset"]) layout.root.find(id + ":" + b).set({ role: "quiet" });
    const how = layout.root.find(id + ":how");
    how.on("change", (e) => { howValue = String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : ""); });
    how.on("submit", (e) => {
      const name = channel();
      if (name === ALL) return;
      const v = String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : howValue).trim();
      chat.setOwn(name, v);
      editing.delete(name);
      if (v) problems.set(name, "Saved: talk with " + v); else problems.delete(name);   // a visible confirmation; the message box is right below
      howValue = "";
      how.set({ value: "" });
      save();
      fill();
    });
    const say = layout.root.find(id + ":say");
    say.on("submit", (e) => {
      const text = String(e && e.value !== undefined && typeof e.value !== "object" ? e.value : "").trim();
      if (!text) return;
      const name = channel() === ALL ? sayChannel() : channel();
      let command = name === ALL || !name ? "" : chat.command(name);
      // Enter never goes nowhere: a command typed in the box above but not yet submitted is taken and kept
      if (!command && name && name !== ALL && howValue.trim()) { chat.setOwn(name, howValue.trim()); command = chat.command(name); howValue = ""; save(); }
      if (name === "tell" && command) return sendPage(name, command, text, say);
      // what was typed stays in the box unless it went to the game; the line above the box says why
      if (!command) { if (name && name !== ALL) problems.set(name, fam().aliasBased ? "No alias for " + chat.caption(name) + ": add one in Chat settings, or run addcom <alias>=" + chat.caption(name) : "Set how to talk on " + chat.caption(name) + " first (the command box above, or Chat settings)"); say.set({ value: text }); fill(); return; }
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
      chat.all().filter((it) => it.c === "tell" && it.n).map((it) => it.n).reverse(), knownNames];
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
      const ctxl = () => ({ family: textFamily, known: textKnown(), oob: oobChat, strict: probed.size > 0 });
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
  // the channels text may attach to: a world with a learned channel list (not OOB) takes only that list
  const textKnown = () => (probed.size && !oobChat ? new Set(probed) : knownChannels());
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
    const want = know.wants(oobChat) || cap.busy() || probe.busy() || Date.now() < comlistUntil;
    if (want && pageTrigger === null) {
      try {
        pageTrigger = cairn.triggers.add({ pattern: "\\S", style: "regex", fn: onTextLine });
      } catch (e) { api.log("warn", "chat cannot be recognised in text: " + e); }
    } else if (!want && pageTrigger !== null) {
      cairn.triggers.remove(pageTrigger);
      pageTrigger = null;
    }
  }

  // Asking the game for read-only information, when the player allows it (policy: ask, always, never). Family queries are in the data file.
  function askGame(kind, opts = {}) {
    const now = Date.now(), c = probe.can(table, family, kind, now);
    if (!c.ok) { problems.set(chat.selected, "Chat did not ask the game: " + c.reason); fill(); return false; }
    const go = () => {
      for (const line of probe.start(table, family, kind, Date.now(), opts)) { try { api.send(line); } catch (e) { api.log("warn", "probe not sent: " + e); probe.cancel(); return; } }
      syncText();
      if (probeTimer === null) {
        const tick = () => { probeTimer = null; if (probe.expire(Date.now())) { problems.set(chat.selected, "The game did not answer the channel question; channels are read by strict text rules."); syncText(); fill(); } if (probe.busy()) probeTimer = cairn.timer.after(500, tick); else syncText(); };
        probeTimer = cairn.timer.after(500, tick);
      }
    };
    if (!c.ask) { go(); return true; }
    Promise.resolve(cairn.dialog.form({ id: "chat-ask", title: "Let chat ask the game?", description: "Chat would send a read-only command to " + (famOf(family).probes?.[kind]?.soft ? "think the answer to a function" : famOf(family).probes?.[kind]?.command) + " to learn about channels and players. The answer is kept out of the main text.",
      fields: [], buttons: [{ id: "once", label: "Ask this time", default: true }, { id: "always", label: "Always" }, { id: "never", label: "Never", cancel: true }] })).then((r) => {
      if (!r || r.button === "never" || r.cancelled) { if (r && r.button === "never") { probe.setPolicy("never"); policySaved = true; saveOpts(); } return; }
      if (r.button === "always") { probe.setPolicy("always"); policySaved = true; saveOpts(); }
      go();
    }, () => {});
    return true;
  }
  function doJoin(name) {
    const al = chat.alias(name) || chat.own(name);
    const cmd = joinLeave(fam(), "join", name, al || (fam().aliasBased && fam().join && fam().join.includes("{alias}") ? suggestAlias(name, chat.channels().map((c) => chat.command(c.name))) : ""));
    if (!cmd || !cmd.line) { problems.set(chat.selected, "This game needs an alias to join " + name + ": add one in Chat settings"); fill(); return; }
    try { api.send(cmd.line); } catch (e) { api.log("warn", "not sent: " + e); return; }
    if (joinedList) joinedList = joinedList.concat([{ name }]);
    if (ui) ui.pickKey = ""; paintTabs(); fill();
  }
  function doLeave(name) {
    const cmd = joinLeave(fam(), "leave", name, chat.alias(name) || chat.own(name));
    if (!cmd || !cmd.line) { problems.set(chat.selected, "This game needs the channel's alias to leave it: add it in Chat settings"); fill(); return; }
    try { api.send(cmd.line); } catch (e) { api.log("warn", "not sent: " + e); return; }
    if (joinedList) joinedList = joinedList.filter((c) => c.name !== name);
    fill();
  }
  // The game's own channel list (probed) is the authority for a world without OOB chat, as OOB data is elsewhere: text may only
  // attach to these channels, and the channels text guessed earlier are dropped. Kept per world so the next connect is strict at once.
  function learnChannelList(names) {
    if (!names || oobChat) return;
    probed = new Set(names);
    for (const n of names) chat.channel(n, "", "o");
    const before = chat.size(), gone = chat.purgeText({ confirm: names, only: true, pages: true });
    decor.forget(gone); strip.forget(gone);
    saveOpts(); saveStrip(); save(); syncText();
    if (gone.length || chat.size() !== before) { if (ui) ui.pickKey = ""; paintTabs(); fill(); }
  }
  // Ask for the channel list on connect, and again (rate limited, within the player's consent) after a join or leave.
  function scheduleAuto(ms) {
    if (autoTimer !== null) return;
    autoTimer = cairn.timer.after(ms, () => {
      autoTimer = null;
      if (oobChat) return;
      if (!family && autoTries++ < 3) { scheduleAuto(3000); return; }   // the game type is not settled yet
      const a = autoChannels(probe, table, family, { oob: oobChat, now: Date.now() });
      if (!a.run) { if (probe.policy() === "never") { problems.set(chat.selected, "Chat is not allowed to ask the game for its channels; they are read by strict text rules (Chat settings, Asking the game)."); fill(); } return; }
      askGame("channels");
    });
  }
  function onProbeDone(done) {
    const res = parseProbe(table, family, done.kind, done.lines, !!done.soft);
    if (!res || done.error || (res && res.error)) {
      // a softcode answer the game refused: the plain command is the fallback, a moment later
      const spec = famOf(family).probes?.[done.kind];
      if (done.soft && spec && spec.command) cairn.timer.after(PROBE_GAP + 100, () => { if (probe.can(table, family, done.kind, Date.now()).ok) { for (const line of probe.start(table, family, done.kind, Date.now(), { command: true })) { try { api.send(line); } catch (e) { probe.cancel(); return; } } syncText(); } });
      return;
    }
    if (res.channels && done.kind === "channels") { joinedList = res.channels; for (const c of res.channels) chat.channel(c.name, c.name, "o"); }
    if (done.kind === "channels") learnChannelList(channelNames(res));
    if (res.channels && done.kind === "visible") { visibleList = res.channels; }
    if (res.aliases) for (const a of res.aliases) { const ch = chat.channels().find((c) => c.name.toLowerCase() === a.channel.toLowerCase()); if (ch && a.alias) chat.setAlias(ch.name, a.alias); }
    if (res.names) knownNames = res.names;
    save(); syncText(); if (ui) ui.pickKey = ""; paintTabs(); fill();
  }

  // Asking TinyMUX (or Rhost's alias fallback) for the aliases: one probe at a time, each answer kept out of the main text
  function pumpCapture() {
    if (capTimer !== null) return;
    const tick = () => {
      capTimer = null;
      const now = Date.now();
      cap.expire(now);
      const nxt = cap.next(now);
      if (nxt) { try { api.send(nxt.line); } catch (e) { api.log("warn", "alias probe not sent: " + e); cap.cancel(); } }
      if (cap.busy()) capTimer = cairn.timer.after(250, tick); else { syncText(); paintTabs(); fill(); }
    };
    capTimer = cairn.timer.after(0, tick);
  }
  function refreshAliases() {
    const names = chat.channels().filter((c) => c.name !== DM).map((c) => c.caption);
    if (!names.length || !cap.start(names)) return 0;
    syncText();   // the text trigger must be on to catch the answers
    pumpCapture();
    return names.length;
  }

  // a channel list the game printed (TinyMUX/Rhost comlist): each row teaches one alias
  function learnFromList(plain) {
    const row = parseListLine(fam().listParser, plain);
    if (!row) return false;
    if (Date.now() < comlistUntil) { try { cairn.line.gag(); } catch (e) { /* no gag */ } }   // the table the player asked for is not repeated in the main text
    const known = chat.channels().find((c) => c.name.toLowerCase() === row.channel.toLowerCase() || c.caption.toLowerCase() === row.channel.toLowerCase());
    const name = known ? known.name : row.channel;
    chat.channel(name, row.channel);
    if (chat.setAlias(name, row.alias)) { save(); paintTabs(); fill(); }
    return true;
  }

  // The game's own words about your channels (you joined, you left, a refusal): the channel list follows them, and a small note
  // appears on the channel. The line stays in the main text too. Never makes a channel that is not known.
  function ownNote(got, now) {
    const lc = (x) => String(x || "").trim().toLowerCase();
    const find = (n) => (n ? [...textKnown(), ...knownChannels()].find((k) => lc(k) === lc(n)) || "" : "");
    let name = find(got.channel);
    if (got.kind === "own-join" && got.channel) {
      name = name || got.channel.trim();
      chat.channel(name, "", "o");
      if (probed.size) { probed.add(name); saveOpts(); }
      scheduleAuto(1000);   // the channel list is read again, silently and rate limited
    } else if (got.kind === "own-leave" && name) {
      probed.delete(name); strip.forget([name]); saveOpts(); saveStrip();   // no longer a channel to attach to; its history stays
      scheduleAuto(1000);
    }
    const c = name || (got.channel ? "" : chat.selected);
    if (!c || c === ALL || c === DM || !chat.channels().some((x) => x.name === c)) { paintTabs(); fill(); return; }
    chat.add({ t: now, c, f: "", x: got.line, un: true, sy: true, s: "t" }, pops.has(c));
    live = true; render(); save();
  }

  // What a line of text says, to chat: null when it is not chat.
  function recognise(raw, now) {
    const got = know.classify(raw, { family: textFamily, known: textKnown(), oob: oobChat, strict: probed.size > 0, now });
    if (got || !know.wants(oobChat) || isGameNotice(raw)) return got;
    // a channel whose decoration was learned from its OOB lines is recognised by it, whatever the table says
    const seen = decor.match(raw);
    if (!seen || !((!oobChat && !probed.size) || knownChannels().has(seen.channel))) return null;
    const line = parseColours(raw).plain.replace(/[\r\n]+$/, "");
    return { kind: "channel", channel: seen.channel, sender: (/^(\S+)/.exec(seen.rest) || [])[1] || "", text: seen.rest, line, by: "learned", source: "learned" };
  }

  // The item chat keeps for a recognised line.
  function itemOf(got, raw, now) {
    const text = got.line;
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
    if (item.c !== DM) {
      learnAlias(item, now);
      const dec = decor.read(item.c, item.f, text, raw, now);
      item.dp = dec.dp; item.tl = dec.tl; if (dec.ti) item.ti = dec.ti; if (dec.un) item.un = true;
    }
    item.s = "t";   // recognised from plain text: an OOB copy that arrives later replaces it
    return item;
  }

  // What the relay kept while we were away, all at once: nothing is asked of the game, nothing gagged, one redraw.
  // The GMCP copies go first, so a line that is one of them is left out.
  function takeHistory(h) {
    batching = true;
    try {
      const msgs = h.gmcp.slice(-CAP), copies = new Map();
      const key = (x) => String(x).replace(/\s+/g, " ").trim();
      for (const g of msgs) {
        const x = key(parseColours(String((g.data && g.data.text) ?? ""), { mode: colourMode }).plain);
        copies.set(x, (copies.get(x) || 0) + 1);
        store.feed("Comm.Channel.Text", g.data);
      }
      const copy = (x) => { const n = copies.get(key(x)); if (!n) return false; copies.set(key(x), n - 1); return true; };
      if (!know.wants(oobChat)) return;
      for (const l of h.lines || []) {
        const raw = String(l.text), now = Date.now(), plain = parseColours(raw).plain;
        if (isBoardLine(raw) || parseListLine(fam().listParser, plain)) continue;
        const got = recognise(raw, now);
        if (!got || got.kind === "own-join" || got.kind === "own-leave" || got.kind === "chan-note") continue;
        if (copy(got.text || got.line) || copy(got.line)) continue;
        const item = itemOf(got, raw, now);
        if (!chat.add(item, pops.has(item.c))) continue;
        if (item.c === DM) { pageArrived(item, now); chat.evidence(got.line); }
        else strip.activity(item.c, now, { muted: chat.muted(item.c), ...ctx() });
        live = true;
      }
    } finally {
      batching = false;
      chat.expectAgain(Date.now());   // the newest body of each is still in the store, which may hand it over again
      saveStrip(); save(); paintTabs(); fill(); render();
    }
  }

  function onTextLine() {
    const raw = String(cairn.line.text());
    const now = Date.now();
    // the answer to a question chat asked the game (channels, who ...): kept out of the main text; other lines are never held back
    if (probe.busy()) {
      const r = probe.feed(parseColours(raw).plain.replace(/[\r\n]+$/, ""));
      if (r.gag) { try { cairn.line.gag(); } catch (e) { /* no gag */ } if (r.done) onProbeDone(r.done); return; }
    }
    // the answer to an alias probe: learned, and kept out of the main text
    const ans = cap.busy() ? cap.reply(parseColours(raw).plain.replace(/[\r\n]+$/, "")) : null;
    if (ans) {
      try { cairn.line.gag(); } catch (e) { /* no gag */ }
      const ch = chat.channels().find((c) => c.caption === ans.channel);
      if (ch && ans.alias && chat.setAlias(ch.name, ans.alias)) save();
      return;
    }
    if (/ has (?:joined|left) this channel\.?\s*$/.test(parseColours(raw).plain)) scheduleAuto(1500);   // the channel list may have changed
    if (isBoardLine(raw)) return;   // the CNET bulletin board is game output, never chat
    if (learnFromList(parseColours(raw).plain)) return;
    const got = recognise(raw, now);
    if (!got) return;
    if (got.kind === "own-join" || got.kind === "own-leave" || got.kind === "chan-note") { ownNote(got, now); return; }
    const text = got.line;
    // OOB data is exact and wins: a line that is also delivered as OOB (before or after) is kept once
    if (dedupe.double("text", got.text || text, now) || dedupe.double("text", text, now)) {
      if (got.kind === "channel" ? chat.hidden(got.channel) : chat.hidden("tell")) cairn.line.gag();
      return;
    }
    const item = itemOf(got, raw, now);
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
    if (had) { pops.delete(name); had.layout.destroy(); had.win.close(); paintTabs(); fill(); return; }
    const id = "chatpop" + ++seq, pkg = "Chat." + id;
    const layout = load(id, pkg, () => name);
    const w = cairn.wm.window({ id: "waypoint-chat.pop." + name.replace(/[^\w-]+/g, "-"), title: chat.caption(name), role: "chat",
      surface: "float", size: { w: "32%", h: "35%" } }, layout.root);
    w.on("close", () => { if (pops.get(name)?.win === w) { pops.delete(name); layout.destroy(); paintTabs(); fill(); } });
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
    at("leave").on("click", act((n) => doLeave(chat.caption(n))));
    at("chatset").on("click", () => { menuOpen = false; openSettings(); });
    at("talkset").on("click", () => openSettings());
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
    win.on("close", () => { if (ui && ui.win === win) { ui.layout.destroy(); ui = null; dismissed = true; syncGag(); } });
    fill();
    syncGag();
  }

  function hide() {
    const was = ui, open = [...pops.values()];
    ui = null; pops.clear();
    // the layout goes first, while its window is still there: one that is left keeps following its data
    // and patches a tree that has gone (a front end need not send the window's "close")
    for (const p of open) { p.layout.destroy(); p.win.close(); }
    if (was) { was.layout.destroy(); was.win.close(); }
    syncGag();
  }

  function render() {
    if (batching) return;
    if (!live || dismissed || shouldYield("chat")) { if (ui || pops.size) hide(); return; }
    if (!ui) open(); else { paintTabs(); fill(); }
  }

  store.on("chat", (c) => {
    let changed = false;
    for (const ch of c.channels) {
      if (ch.command) changed = chat.setCommand(ch.name, String(ch.command)) || changed;
      changed = chat.channel(ch.name, ch.caption === ch.name ? "" : ch.caption, "o") || changed;
    }
    if (c.channels.length) markOob(c.channels.map((ch) => ch.name));   // the game declared channels itself: it is an OOB world
    if (c.channels.length || c.messages.length) live = true;
    if (changed) save();
    render();
  });

  store.onMessage((m) => {
    const raw = String(m.text ?? "");
    const parsed = parseColours(raw, { mode: colourMode });   // ANSI, xterm256, truecolor, HTML/MXP, mIRC: one parser
    const text = parsed.plain.replace(/[\r\n]+$/, "");
    if (!text || !m.channel) return;
    if (m.channel !== DM && isGameNotice(text)) return;   // a game announcement ("GAME: ... has connected") is not channel speech; it stays in the main text
    const item = { t: Date.now(), c: m.channel, f: m.from || "", x: text };
    const runs = styled(parsed.runs) ? fitRuns(parsed.runs, text) : undefined;   // the colours, kept only when there are any
    if (runs) item.r = runs;
    // the decoration (hidden: it is the badge) and the speaker's title, learned from the lines themselves
    const dec = m.channel === DM ? { dp: 0, tl: 0, ti: "", un: false } : decor.read(m.channel, m.from || "", text, raw, item.t);
    if (m.channel !== DM) learnAlias(item, item.t);
    if (m.channel !== DM) { item.dp = dec.dp; item.tl = dec.tl; if (dec.ti) item.ti = dec.ti; if (dec.un) item.un = true; saveStrip(); }
    if (m.channel === "tell" && !chat.page()) learnKind();   // the game's kind may settle after the first lines
    markOob([m.channel]);                                    // the game sends chat itself: guessed text is dropped, and this is remembered
    if (dedupe.double("gmcp", text, item.t)) {               // the same message came as a text line: the exact OOB copy replaces it
      if (chat.upgrade(item)) { render(); save(); }
      return;
    }
    if (!chat.add(item, pops.has(m.channel))) return;
    if (m.channel === DM) { if (chat.evidence(text)) { paintTabs(); fill(); } pageArrived(item, item.t); }
    if (strip.activity(m.channel, item.t, { muted: chat.muted(m.channel), ...ctx() })) saveStrip(); else if (chat.unread(m.channel)) saveStrip();
    if (chat.hidden(m.channel) && trigger !== null && !batching) gate.expect(text, item.t);   // no line trigger runs for old lines
    live = true;
    render();
    save();
  });

  // The world's chat settings: a form (the general dialog API), stored with the world in the package's store.
  function openSettings() {
    const f = fam();
    const spec = {
      id: "chat-settings", title: "Chat settings", description: "Stored with this world.",
      fields: [
        { id: "s1", kind: "section", label: "Talking" },
        { id: "talk", kind: "text", label: "Talk on channels", value: talkOverride || f.talk || "", hint: "{channel} and {message}; e.g. @chat {channel}={message}" + (f.aliasBased ? ". This game uses aliases: {alias} {message}" : "") },
        { id: "aliases", kind: "textarea", label: "Channel aliases", value: aliasLines(chat), hint: "One per line: Channel | what you type to talk on it. Learned ones are suggestions." },
        { id: "page", kind: "text", label: "Page command", value: pageOverride || f.page || "", hint: "{to} and {message}; e.g. page {to}={message} or tell {to} {message}" },
        ...(f.aliasBased ? [{ id: "probe", kind: "button", label: "Refresh aliases (asks the game: think comalias(me,<channel>))" }] : []),
        ...(f.addCommand ? [{ id: "addcom", kind: "button", label: "Run " + f.addCommand.split("{alias}").join("<alias>").split("{channel}").join("<channel>") + " for channels without an alias (suggested names)" }] : []),
        ...(f.listCommand ? [{ id: "list", kind: "button", label: "Run " + f.listCommand + " to learn the aliases" }] : []),
        { id: "s4", kind: "section", label: "Asking the game" },
        { id: "ask", kind: "choice", label: "Let chat ask the game for channel information", value: probe.policy(), options: [{ value: "ask", label: "Ask me first" }, { value: "always", label: "Always" }, { value: "never", label: "Never" }], hint: "Read-only commands only; the answers are kept out of the main text. " + probe.note() },
        ...(typeof cairn.gmcp.send === "function" ? [{ id: "redirect", kind: "choice", label: "Channel lines only in Chat, not in the main text (CobraMUSH)", value: redirect ? "on" : "off", options: [{ value: "off", label: "Off: lines also stay in the main text" }, { value: "on", label: "On: only Chat shows them" }], hint: "Asks the game to send channel lines only as chat messages for this connection. It ends with the connection; turning it off here sends the reverse." }] : []),
        { id: "pch", kind: "button", label: "Refresh channels (joined and visible)" },
        { id: "pwho", kind: "button", label: "Refresh player names (for page suggestions)" },
        { id: "s2", kind: "section", label: "Recognising chat in text" },
        { id: "mode", kind: "choice", label: "Detect chat from text", value: know.mode(), options: MODES.map((m) => ({ value: m, label: m })) },
        { id: "s3", kind: "section", label: "Colours" },
        { id: "colour", kind: "choice", label: "Colours", value: colourMode, options: COLOUR_MODES.map((m) => ({ value: m, label: m })) },
      ],
      buttons: [{ id: "ok", label: "Save", default: true }, { id: "cancel", label: "Cancel", cancel: true }],
      onChange: (values, id) => {
        if (id === "pch" || id === "pwho") {
          const kinds = id === "pch" ? ["channels", "visible"] : ["who"];
          const ok = askGame(kinds[0]);
          if (ok && kinds[1]) cairn.timer.after(PROBE_GAP + 200, () => { askGame(kinds[1]); });
          return { message: ok ? "Asked the game; the answer fills in a moment" : "Chat could not ask: " + probe.note() };
        }
        if (id === "probe" && f.aliasBased) {
          // the player pressed the button: that is the consent. The answers are kept out of the main text.
          const n = refreshAliases();
          return { message: n ? "Asking the game about " + n + " channel(s): the aliases fill in as it answers (a few seconds)" : "Nothing to ask yet, or a question is still being answered" };
        }
        if (id === "list" && f.listCommand) comlistUntil = Date.now() + 3000;
        if (id === "addcom" && f.addCommand) {
          // the player pressed the button: that is the confirmation. Each channel without an alias gets a suggested one.
          const taken = chat.channels().map((c) => chat.command(c.name));
          let n = 0;
          for (const c of chat.channels()) {
            if (c.name === DM || chat.command(c.name)) continue;
            const alias = suggestAlias(c.caption, taken); taken.push(alias);
            try { api.send(f.addCommand.split("{alias}").join(alias).split("{channel}").join(c.caption)); chat.setAlias(c.name, alias); n++; } catch (e) { api.log("warn", "not sent: " + e); }
          }
          save();
          return { message: n ? "Sent addcom for " + n + " channel(s); edit the aliases in the list if you like" : "Every channel already has an alias" };
        }
        if (id !== "list" || !f.listCommand) return undefined;
        try { api.send(f.listCommand); } catch (e) { api.log("warn", "not sent: " + e); }
        return { message: "Sent " + f.listCommand + ": the aliases fill in as the game answers" };
      },
    };
    Promise.resolve(cairn.dialog.form(spec)).then((r) => {
      if (!r || r.cancelled || r.button !== "ok") return;
      const v = r.values || {};
      talkOverride = String(v.talk || "").trim() === (f.talk || "") ? "" : String(v.talk || "").trim();
      pageOverride = String(v.page || "").trim() === (f.page || "") ? "" : String(v.page || "").trim();
      for (const [cap, alias] of parseAliasLines(v.aliases)) {
        const ch = chat.channels().find((c) => c.caption.toLowerCase() === cap.toLowerCase() || c.name.toLowerCase() === cap.toLowerCase());
        if (ch) chat.setOwn(ch.name, alias);
      }
      if (v.ask) { if (v.ask !== probe.policy()) policySaved = true; probe.setPolicy(v.ask); }
      if (v.redirect === "on" || v.redirect === "off") { const on = v.redirect === "on"; if (on !== redirect) { redirect = on; if (cobra) cobraHello(true); } }
      if (MODES.includes(v.mode)) know.setMode(v.mode);
      if (COLOUR_MODES.includes(v.colour)) colourMode = v.colour;
      applyFamily(); save(); saveKnow(); saveOpts(); syncText(); paintTabs(); fill();
    }, (e) => api.log("warn", "chat settings: " + e));
  }

  // the family's entry with what it inherits ("mux" dresses like "mush" for text and pages)
  const famOf = (n) => { const f = (table.families || {})[n] || {}; return f.inherits ? { ...famOf(f.inherits), ...f } : { ...f }; };
  const fam = () => famOf(family);
  // the world's chat settings win; else the family's: "@chat <channel>=" on PennMUSH/CobraMUSH/TinyMUSH, aliases on TinyMUX/Rhost, "tell <name>" on MUDs
  function applyFamily() {
    const f = fam();
    if (!policySaved) probe.setPolicy(startPolicy(textFamily, family, null).policy);   // the family's starting consent; a saved choice wins
    chat.setDm(pageOverride ? templateToCommand(pageOverride) : f.dmCommand || (f.page ? templateToCommand(f.page) : ""));
    chat.setChannelDefault(talkOverride ? templateToCommand(talkOverride) : defaultCommand(f));
  }

  // A "mush" game (PennMUSH, CobraMUSH, TinyMUX ...) pages; others tell. An older client without the
  // call, or a session that cannot say, keeps "tell".
  function learnKind() {
    try {
      const got = cairn.session.gameType();
      // the game's own type (detected or set by the player) decides; a type that cannot be told leaves it to the text
      const set = (g) => {
        // TinyMUX and RhostMUSH are MUSH-family (they page) with families of their own: they talk on comsys aliases
        const kind = gameKindOf(g);
        if (kind.family) {
          kindTries = 0;
          family = kind.family;
          // the codebase decides how channels look as text: PennMUSH/CobraMUSH angle, TinyMUSH/TinyMUX/Rhost bracket; else unknown
          textFamily = kind.text;
          if (isCobra(g)) {
            // CobraMUSH sends all its channel data OOB: its type alone makes this an OOB world, now, for the session (no text matching, no probe, no fallback)
            cobra = true; flagOob(true);
            if (cobraLog === null) cobraLog = cairn.timer.after(30000, () => { if (!oobData) api.log("info", "CobraMUSH world: no Comm.Channel data has arrived 30 s after login"); });
          }
          applyFamily();
          if (chat.setPage(family !== "mud", true)) { paintTabs(); fill(); }
          keepKind();
        } else askKindAgain();   // detection (banner, MSSP, the version question, a relay) may settle later, and raises no event here
        syncText();
      };
      if (got && typeof got.then === "function") got.then(set, () => {}); else set(got);
    } catch (e) { /* no gameType: "tell" stays */ }
  }

  function keepKind() {
    const now = family + " " + textFamily;
    if (!optsLoaded || !family || now === savedKind) return;   // never written over options still loading
    savedKind = now; saveOpts();
  }
  // soon at first, then every 15 s, until the type is known
  function askKindAgain() {
    if (kindTimer !== null) return;
    const wait = [500, 1000, 2000, 3000, 5000][kindTries++] || 15000;
    kindTimer = cairn.timer.after(wait, () => { kindTimer = null; learnKind(); }, (e) => api.log("warn", "game type: " + e));
  }

  // what the player types: "+pub hello", then a Public line carrying "hello", makes "+pub" the channel's alias (a suggestion they can edit)
  try { cairn.game.on("input", (t) => { typed.typed(String(t), Date.now()); if (/^\s*(?:@chan(?:nel)?\/(?:on|off|join|leave|add|del\w*|remove|gag|ungag)|@chat\/\w+|addcom\b|delcom\b|\+channel\s+[+-])/i.test(String(t))) scheduleAuto(2500); }); } catch (e) { /* no input hook: aliases come from Chat settings and comlist */ }
  function learnAlias(item, now) {
    const a = typed.match(item.x, now);
    if (a && item.c && item.c !== DM && chat.setAlias(item.c, a)) { save(); paintTabs(); fill(); }
  }

  // The player closed the world (its tab): the history of that session goes, in memory and in the store, and nothing
  // restored or saved afterwards brings it back. A /dc, a /restart or a reconnect does not raise this.
  let forgotten = false;
  api.on("forget", () => {
    forgotten = true;
    if (saver !== null) { try { cairn.timer.cancel(saver); } catch (e) { /* ignore */ } saver = null; }
    dirty = false;
    chat.forget(); th.reset(); thThread = ALL; probed = new Set();
    tstrip.forget(tstrip.tabs().concat(tstrip.favourites()));
    const drop = () => { for (const k of [KEY, THREADS_KEY]) Promise.resolve(cairn.store.delete(k)).catch((e) => api.log("warn", "history not forgotten: " + e)); };
    drop(); Promise.allSettled(loading).then(drop);   // again once the stores still loading are in, so a late read cannot bring it back
    if (ui) { ui.tabKey = ""; ui.thKey = ""; paintTabs(); fill(); }
  });

  onYieldChange("chat", render);
  api.on("connect", () => {
    dismissed = false;
    kindTries = 0;
    if (kindTimer !== null) { try { cairn.timer.cancel(kindTimer); } catch (e) { /* ignore */ } kindTimer = null; }
    learnKind();
    detectOob();
    autoTries = 0; scheduleAuto(4000);
    cobraTries = 0; cobraAsked = false;
    const ask = () => { if (cobraAsked) return; if (cobra) { cobraAsked = true; cobraHello(); } else if (cobraTries++ < 3) cairn.timer.after(3000, ask); };   // once, when the session is ready and the type is known
    cairn.timer.after(2000, ask);   // by then the game type and any OOB chat have settled
    for (const entry of supportsFor()) {
      try { cairn.gmcp.supports.add(entry); } catch (e) { break; } // without the permission the game decides
    }
    render();
  });

  const loading = [];
  const got = (k) => { const p = Promise.resolve(cairn.store.get(k)); loading.push(p); return p; };
  got(KNOW_KEY).then((saved) => { know = createKnowledge(table, saved); syncText(); fill(); },
    (e) => api.log("warn", "text matching not available: " + e));

  got(DECOR_KEY).then((saved) => { decor = createDecor(saved); fill(); }, () => {});
  got(OPTS_KEY).then((saved) => { if (saved && COLOUR_MODES.includes(saved.colour)) colourMode = saved.colour; if (saved) { const sp = startPolicy(textFamily, family, saved); probe.setPolicy(sp.policy); policySaved = sp.chosen; if (saved.ask === "ask" && saved.askChosen === true) policySaved = true; } if (saved && saved.redirect === true) redirect = true; if (saved && Array.isArray(saved.chans)) probed = new Set(saved.chans.filter((n) => typeof n === "string" && n)); if (saved && typeof saved.talk === "string") talkOverride = saved.talk; if (saved && typeof saved.page === "string") pageOverride = saved.page; if (saved && saved.oob === true) { oobData = true; if (!oobChat) { oobChat = true; syncText(); } } const kept = saved && saved.kind; if (kept && ["mush", "mux", "rhost", "mud"].includes(kept.family)) { savedKind = kept.family + " " + String(kept.text || ""); if (!family) { family = kept.family; textFamily = String(kept.text || ""); if (chat.setPage(family !== "mud", true)) paintTabs(); syncText(); } } optsLoaded = true; keepKind(); applyFamily(); fill(); }, () => { optsLoaded = true; });
  got(STRIP_KEY).then((saved) => { strip.restore(saved); if (ui) { ui.tabKey = ""; paintTabs(); fill(); } }, () => {});
  got(THREADS_KEY).then((saved) => { if (forgotten) return; th.restore(saved); if (saved && saved.strip) tstrip.restore(saved.strip); if (ui) { ui.thKey = ""; paintTabs(); fill(); } }, () => {});

  got(KEY).then((saved) => {
    if (!forgotten) chat.restore(saved, Date.now());
    // first run with history: the direct messages, then the channels with the most messages
    if (!strip.hasState()) strip.seed(chat.counts());
    loaded = true;
    if (dirty) save();
    // after a reload the window comes back with what was said before (the channels and lines kept above),
    // without waiting for the game to say something new
    if (chat.channels().length) { live = true; render(); }
    learnKind(); detectOob();
    paintTabs(); fill(); syncGag();
  }, (e) => api.log("warn", "history not available: " + e));

  // every saved store is in: a world known to be OOB (stored from an earlier run, or found this run) is cleaned of what
  // earlier versions or the first lines guessed from text, once, keeping the player's own settings
  Promise.allSettled(loading).then(() => { restored = true; settle(); });

  // What the game said while nobody was watching comes as one batch (client API 64), and raises no events:
  // every message is filed, and the windows are drawn and the history saved once. Older clients have no
  // wpmu.history and send it all as ordinary messages.
  if (typeof wpmu !== "undefined" && wpmu.history) {
    // (after the saved stores: a package that started late is given the batch at once)
    wpmu.history.on((h) => { if (restored) takeHistory(h); else Promise.allSettled(loading).then(() => takeHistory(h)); },
      { lines: true, gmcp: ["Comm.Channel.Text"] });
  }

  store.start();
}
