// SPDX-License-Identifier: GPL-3.0-or-later

// cmcp-0.2: the CMCP 0.2 presentation, in QuickJS (waypointmu docs/design/09-cmcp-0.3.md part 7,
// decision C26). The protocol (handshake, scopes, contexts, live data, packs, commands) is the
// engine's CMCP core; this extension reads it through wpmu.cmcp.* and turns the definition and the
// JSON layout packs into widget-standard nodes, binds them to the engine's "cmcp" data root and
// runs the packs' actions. It is a script library (ruling R6): installed next to the binary, never
// compiled into it.

import { HostView } from "./host";
import { checkPack, translate } from "./layout";
import { Source } from "./state";
import { registerThemes } from "./themes";
import { View } from "./view";

export { checkPack, translate };

export const VERSION = "0.4.0";

/** The themes this extension draws: "plain" (the window manager's own) and the CMCP reference themes. */
export const THEME_NAMES = ["plain", "tng", "klingon", "romulan", "ferengi"];

let src: Source | null = null;
let view: View | null = null;
let host: HostView | null = null;
let hostCells = false; // the host draws the screen itself (wpmu): cmcp.host
const subs: number[] = []; // events.on handles
const csubs: number[] = []; // cmcp.on handles
let noticeKey = "";
let packsKey = "";

export function start(): void {
  const s = new Source();
  src = s;
  view = new View(s);
  host = new HostView(s);
  s.refresh();
  const changed = (): void => {
    const st = s.refresh();
    if (hostCells) {
      host!.followGeneration();
      return;
    }
    if (st.alert !== view!.alert) {
      view!.alert = st.alert;
      view!.syncState();
    }
    const nk = st.notice ? JSON.stringify(st.notice) : "";
    if (nk !== noticeKey) {
      noticeKey = nk;
      if (st.notice) {
        view!.notice(st.notice.text);
        wpmu.events.raise("cmcp.notice", st.notice);
      }
    }
    // a verified pack arrived: contexts waiting for it on the built-in screen are drawn again
    const pk = st.packs.join(",");
    if (pk !== packsKey) {
      packsKey = pk;
      view!.packReady();
    } else view!.render();
  };
  csubs.push(wpmu.cmcp.on("change", changed));
  csubs.push(
    wpmu.cmcp.on("data", () => {
      if (!hostCells) view!.publishData();
    }),
  );
  // what the window plays and shows besides the screen: sounds, game events, typed echoes
  csubs.push(
    wpmu.cmcp.on("sound", (reqs: unknown) => {
      for (const r of (reqs ?? []) as { op: string; play?: unknown; stop?: unknown }[]) {
        if (r.op === "play") wpmu.events.raise("cmcp.sound", "Sound.Play", r.play);
        else if (r.op === "stop") wpmu.events.raise("cmcp.sound", "Sound.Stop", r.stop);
      }
    }),
  );
  csubs.push(wpmu.cmcp.on("event", (e: unknown) => wpmu.events.raise("cmcp.event", e)));
  csubs.push(wpmu.cmcp.on("echo", (t: unknown) => wpmu.events.raise("cmcp.echo", t)));
  registerThemes();
  // /cmcp screen <id> in the host (or any script): show a screen of the active console locally.
  subs.push(wpmu.events.on("cmcp.show", (name: unknown) => view?.show(typeof name === "string" ? name : "")));
  // A host that draws the screen with its own cell renderer (wpmu) says so; it then asks for the
  // screen to mount and runs the pack's actions here (host.ts).
  subs.push(
    wpmu.events.on("cmcp.host", () => {
      hostCells = true;
    }),
  );
  subs.push(wpmu.events.on("cmcp.mount", (req: unknown) => host?.mount((req ?? {}) as Record<string, unknown>)));
  subs.push(wpmu.events.on("cmcp.ctx", (ctx: unknown) => host?.setCtx(ctx)));
  subs.push(
    wpmu.events.on("cmcp.uiset", (id: unknown, key: unknown, value: unknown) => {
      if (host && typeof id === "string" && typeof key === "string") host.setUI(id, key, value);
    }),
  );
  changed();
}

export function stop(): void {
  for (const h of subs.splice(0)) wpmu.events.off(h);
  for (const h of csubs.splice(0)) wpmu.cmcp.off(h);
  host?.unmount();
  src = null;
  view = null;
  host = null;
  hostCells = false;
  noticeKey = "";
  packsKey = "";
}

/** For tests and diagnostics: the state this extension last read. */
export function current(): Source | null {
  return src;
}
