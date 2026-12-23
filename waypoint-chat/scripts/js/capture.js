// SPDX-License-Identifier: GPL-3.0-or-later
// Asking the game a question and catching only the answer: TinyMUX (and Rhost's alias fallback) keep one alias per channel,
// which `comalias(me,<Channel>)` returns. Each probe is a `think` carrying a token; the reply line carrying the token is the
// answer, and is kept out of the main text. One probe in flight, a 3 second timeout, a gap between probes. No host calls.

export const TOKEN = "WPMUCA";
export const TIMEOUT = 3000, GAP = 400, MAX_QUEUE = 40;

/** The probe line for the `n`th channel: think WPMUCA:3:[comalias(me,Public)] (the name is escaped for softcode). */
export function probeLine(n, channel) {
  const name = String(channel).replace(/[\\%;,\[\]\(\)\{\}]/g, (c) => "\\" + c);
  return "think " + TOKEN + ":" + n + ":[comalias(me," + name + ")]";
}

/** { n, alias } when `line` is an answer to a probe, else null. An empty or odd alias is answered with alias "". */
export function parseReply(line) {
  const m = new RegExp("^" + TOKEN + ":(\\d{1,3}):(.*)$").exec(String(line).replace(/\s+$/, ""));
  if (!m) return null;
  const a = m[2].trim();
  return { n: Number(m[1]), alias: /^\S{1,20}$/.test(a) && !/^#-\d/.test(a) ? a : "" };
}

export function createCapture() {
  let queue = [], inflight = null, last = -1e9, names = [];
  return {
    busy: () => queue.length > 0 || inflight !== null,
    /** Queue a probe for each channel name; returns how many were queued (nothing while one run is still going). */
    start(channels) {
      if (queue.length || inflight) return 0;
      names = channels.slice(0, MAX_QUEUE);
      queue = names.map((c, i) => i);
      return queue.length;
    },
    /** The next line to send, or null: one in flight, a gap between sends. */
    next(now) {
      if (inflight || !queue.length || now - last < GAP) return null;
      const n = queue.shift();
      inflight = { n, at: now };
      last = now;
      return { line: probeLine(n, names[n]), n, channel: names[n] };
    },
    /** A line from the game: { channel, alias } when it answers the probe in flight (the caller gags it), else null. */
    reply(line) {
      const r = parseReply(line);
      if (!r || !inflight || r.n !== inflight.n) return null;
      const channel = names[r.n];
      inflight = null;
      return { channel, alias: r.alias };
    },
    /** Gives up on a probe that did not answer in time; true when it did. */
    expire(now) {
      if (inflight && now - inflight.at >= TIMEOUT) { inflight = null; return true; }
      return false;
    },
    cancel() { queue = []; inflight = null; },
  };
}
