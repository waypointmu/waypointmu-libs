// SPDX-License-Identifier: GPL-3.0-or-later
// How the player talks on a channel: learning an alias from typed lines ("+pub hello" then a Public line with "hello"), and the
// world's chat settings as text (templates, the aliases list). No host calls.

const VERBS = new Set(["say", "pose", "page", "tell", "whisper", "look", "l", "go", "get", "drop", "think", "emote", "help", "who", "inventory", "i", "give", "take", "ask", "shout", "yell", "reply", "mail", "news", "+help", "+who", "@pemit", "@emit", "@dig", "@set", "@create"]);

/** { alias, body } for a typed line that looks like "<alias> <message>", else null. */
export function typedAlias(line) {
  const m = /^\s*([+@/.][\w-]{1,14}|[A-Za-z][\w-]{0,11}) +(\S.{2,400})$/.exec(String(line));
  if (!m) return null;
  const alias = m[1];
  if (VERBS.has(alias.toLowerCase()) || /^[:;"'\\]/.test(alias)) return null;
  return { alias, body: m[2].trim() };
}

const norm = (s) => String(s).replace(/\s+/g, " ").trim().toLowerCase();

/** A small memory of what was typed lately; `match` finds the alias for a channel line that carries the typed message. */
export function createTyped(ttl = 4000) {
  let list = [];
  return {
    typed(line, now) {
      const t = typedAlias(line);
      if (t) list = list.filter((x) => x.until >= now).concat([{ ...t, body: norm(t.body), until: now + ttl }]).slice(-8);
    },
    /** The alias whose message is in `text` (a channel line), once; "" when none. */
    match(text, now) {
      list = list.filter((x) => x.until >= now);
      const n = norm(text);
      const i = list.findIndex((x) => x.body.length >= 3 && n.includes(x.body));
      if (i < 0) return "";
      const [hit] = list.splice(i, 1);
      return hit.alias;
    },
  };
}

/** A settings template ("@chat {channel}={message}") as the command that speaks ("@chat <channel>="): the message goes after it. */
export function templateToCommand(tpl) {
  const t = String(tpl || "").trim();
  if (!t) return "";
  return t.split("{message}")[0].split("{channel}").join("<channel>").split("{to}").join("<name>").replace(/\s+$/, "");
}
/** The other way, for showing a command in a settings field. */
export function commandToTemplate(cmd, kind = "channel") {
  const c = String(cmd || "");
  if (!c) return "";
  const body = c.split("<channel>").join("{channel}").split("<name>").join("{to}");
  return body + (body.endsWith("=") ? "" : " ") + "{message}";
}

/** Rows "Channel | alias" (one per line) from a settings text; blank lines and lines without both parts are skipped. */
export function parseAliasLines(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = /^\s*(.+?)\s*[|=]\s*(\S.*?)\s*$/.exec(line.replace(/\s+\(learned:[^)]*\)\s*$/, ""));
    if (m && m[1] && m[2]) out.push([m[1], m[2]]);
  }
  return out;
}

/** The settings text for the aliases: one row per channel seen; learned aliases are marked as suggestions. */
export function aliasLines(chat) {
  return chat.channels().filter((c) => c.name !== "tell").map((c) => {
    const own = chat.own(c.name), learned = chat.alias(c.name);
    return c.caption + " | " + (own || learned || "") + (!own && learned ? "   (learned: edit or keep)" : "");
  }).join("\n");
}

/** One line of a family's channel-list output (TinyMUX/Rhost `comlist`) as { alias, channel, status, title }, or null. The parser is data. */
export function parseListLine(parser, line) {
  if (!parser || !parser.re) return null;
  const t = String(line).replace(/\s+$/, "");
  for (const sk of parser.skip || []) if (new RegExp(sk).test(t)) return null;
  const m = new RegExp(parser.re).exec(t);
  if (!m || !m.groups || !m.groups.alias || !m.groups.channel) return null;
  return { alias: m.groups.alias, channel: m.groups.channel.trim(), status: m.groups.status || "", title: (m.groups.title || "").trim() };
}

/** The talk command a family's template makes for a channel ("@chat Public="), "" for an alias-based family or none. */
export function defaultCommand(fam) {
  const t = fam && fam.talk;
  if (!t || /\{alias\}/.test(t)) return "";
  return templateToCommand(t);
}

/** A short alias to suggest for a channel with none ("Public" gives "public", "Code Help" gives "code"): lower case, first word, not one already used. */
export function suggestAlias(channel, taken = []) {
  const used = new Set(taken.map((t) => String(t).toLowerCase()));
  const word = (String(channel).toLowerCase().match(/[a-z0-9]+/g) || ["ch"])[0].slice(0, 6) || "ch";
  if (!used.has(word)) return word;
  for (let i = 2; i < 100; i++) if (!used.has(word + i)) return word + i;
  return word;
}
