// SPDX-License-Identifier: GPL-3.0-or-later
// Who a page goes to: the To: names, suggestions while typing, and the line that sends it in the world's family.
// Any typed name is accepted as typed (partial names and aliases too: the game resolves them); suggestions are shortcuts.
// No host calls.
import { pageLine } from "./pages.js";

/** Names typed in the To: box: separated by comma, space or "and"; empty parts and doubles go. "Ann Marie" needs a comma. */
export function parseTo(text) {
  const out = [];
  const hasComma = /,/.test(text);
  for (const part of String(text).split(hasComma ? /\s*,\s*|\s+and\s+/i : /\s+/)) {
    const n = part.trim();
    if (n && !out.some((o) => o.toLowerCase() === n.toLowerCase())) out.push(n);
  }
  return out;
}

/** Add `names` to `list` without doubles (case does not matter); returns the new list. */
export function addNames(list, names) {
  const out = list.slice();
  for (const n of names) if (n && !out.some((o) => o.toLowerCase() === n.toLowerCase())) out.push(n);
  return out;
}

/**
 * Suggestions for what is typed: names that start with it first, then those that contain it; people already chosen are left out.
 * `sources` are lists in priority order (threads and favourites, recent names, the WHO list, the character's own name).
 */
export function suggest(typed, sources, chosen = [], max = 6) {
  const q = String(typed).trim().toLowerCase();
  if (!q) return [];
  const have = new Set(chosen.map((c) => c.toLowerCase()));
  const seen = new Set(), starts = [], within = [];
  for (const list of sources) for (const name of list) {
    const l = String(name).toLowerCase();
    if (!name || have.has(l) || seen.has(l)) continue;
    seen.add(l);
    if (l.startsWith(q)) starts.push(name); else if (l.includes(q)) within.push(name);
  }
  return starts.concat(within).slice(0, max);
}

/** The lines that send `text` to `names`: "page a b=text" when the family pages several at once, else one line each. */
export function build(command, names, text, multi) {
  if (!names.length) return [];
  if (!command.includes("<name>") && multi && names.length > 1) return [command + " " + names.join(" ") + "=" + text];
  return names.map((n) => pageLine(command, n, text));
}

/** The composer's placeholder: only exactly one recipient names the person. */
export function hint(names, page) {
  const verb = page ? "Page " : "Tell ";
  if (!names.length) return "Choose who to " + (page ? "page" : "tell") + " in To: first";
  return names.length === 1 ? verb + names[0] : verb + names.length + " people";
}

/** The people to pre-fill To: with: the most recent partner (threads come newest first), one chip. */
export function prefill(threads) {
  const t = threads[0];
  return t ? t.title.split(", ").filter(Boolean) : [];
}

/** Recent partners for one row: favourites first, then newest; at most `cap`, and how many are left for the dropdown. */
export function recentRow(threads, favs, cap = 5) {
  const fav = new Set(favs);
  const ordered = threads.filter((t) => fav.has(t.key)).concat(threads.filter((t) => !fav.has(t.key)));
  return { shown: ordered.slice(0, cap), more: Math.max(0, ordered.length - cap) };
}
