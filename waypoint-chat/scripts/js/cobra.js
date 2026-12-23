// SPDX-License-Identifier: GPL-3.0-or-later
// What chat says to a CobraMUSH world over GMCP, and how it reads the answer. CobraMUSH (src/oob_cmd.c) sends Comm.Channel.List on
// connect and whenever the player's channels change; a client may ask for it at any time (allowed after login), and may switch channel
// lines to arrive only as Comm.Channel.Text (Comm.Channel.Redirect true|false, a per-connection setting that ends with the connection).
// No host calls here.

export const LIST = "Comm.Channel.List", REDIRECT = "Comm.Channel.Redirect";

/**
 * The channels of a Comm.Channel.List body: [{name, caption, command}] as oob_channels_send builds it (oob_cmd.c: name, caption (the
 * same as name) and command ("+name", or "@chat name=" for a name with a space). A JSON string is parsed; anything else is empty.
 */
export function parseChannelList(body) {
  let v = body;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { return []; } }
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const c of v) {
    if (!c || typeof c.name !== "string" || !c.name.trim()) continue;
    const name = c.name.trim();
    out.push({ name, caption: typeof c.caption === "string" && c.caption.trim() ? c.caption.trim() : name, command: typeof c.command === "string" ? c.command : "" });
  }
  return out;
}

/**
 * The GMCP messages to send for a world, as [{name, data?}]. A request for the channel list when the world is CobraMUSH; the redirect
 * switch only when the player turned it on (never on by default) or `change` says it was just switched (so turning it off is sent).
 * The Format message is not sent: the widget reads Comm.Channel.Text as lines, not as parts.
 */
export function cobraMessages({ cobra = false, redirect = false, change = false } = {}) {
  if (!cobra) return [];
  const out = [];
  if (!change) out.push({ name: LIST });
  if (redirect || change) out.push({ name: REDIRECT, data: !!redirect });
  return out;
}
