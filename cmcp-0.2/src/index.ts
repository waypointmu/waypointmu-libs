// SPDX-License-Identifier: GPL-3.0-or-later

// cmcp-0.2: the built-in client extension that runs CMCP 0.2 game interfaces in QuickJS, written
// only against the public wpmu.* API (waypointmu docs/design/09-cmcp-0.3.md part 7, ruling R4).
// It is a script library (ruling R6): installed next to the binary, never compiled into it.

import { ClientInfo, Core } from "./core";
import { OPTIONAL_WIDGETS } from "./layout";
import { View } from "./view";

export { Model, chooseSurface, effectiveLevel, mergePatch, negotiate } from "./model";
export { Core, fillTemplate } from "./core";
export { checkPack, translate } from "./layout";

export const VERSION = "0.2.0";

let core: Core | null = null;
let view: View | null = null;
const claims: number[] = [];

/** What this display can present (Hello.client.kind, render.surfaces). */
export function clientInfo(display: { Frontend?: string }): ClientInfo {
  const front = String(display.Frontend || "headless");
  const kind = front === "gui" ? "gui" : front === "tui" ? "tty" : "headless";
  const surfaces = front === "gui" ? ["screen", "panel", "dock", "float"] : front === "tui" ? ["screen", "panel"] : ["screen"];
  const ci: ClientInfo = { name: "WaypointMU", version: VERSION, kind, surfaces, widgets: front === "headless" ? {} : { ...OPTIONAL_WIDGETS } };
  if (front !== "headless") ci.render = { kind: front === "gui" ? "gpu" : "cell", fps: front === "gui" ? 60 : 10, surfaces };
  return ci;
}

export function start(): void {
  // claimData is set below; a definition that arrives by download (not in a Cobra.Defs message)
  // must also lead to its data packages being claimed, so every change re-checks them.
  let claimData: () => void = () => {};
  const c = new Core(clientInfo(wpmu.display()), {
    changed: () => {
      claimData();
      view!.render();
    },
    data: () => view!.publishData(),
    notice: (t) => {
      wpmu.log.info("cmcp: " + t); // the host shows it (wpmu: a % line)
      wpmu.events.raise("cmcp.notice", t);
    },
    event: (e) => {
      if (e.type === "alert" && typeof e.level === "string") {
        try {
          wpmu.ui._raw.wm.theme.state(e.level === "normal" || e.level === "green" ? "normal" : e.level);
        } catch {
          // no window manager in this front end
        }
      }
      wpmu.events.raise("cmcp.event", e);
    },
    sound: (pkg, m) => wpmu.events.raise("cmcp.sound", pkg, m),
    echo: (t) => wpmu.events.raise("cmcp.echo", t),
    packReady: () => view!.packReady(),
  });
  core = c;
  view = new View(c);
  claims.push(wpmu.gmcp.claim("Cobra", (pkg, data) => c.handle(pkg, data as Record<string, unknown>)));
  claims.push(wpmu.gmcp.claim("Sound", (pkg, data) => c.handle(pkg, data as Record<string, unknown>)));
  // Data packages are claimed as their names appear in the definition (namespaces that do not
  // overlap one already claimed).
  // Each data package is asked for through wpmu.perm.request: the host grants a built-in extension
  // the packages its game's definition declares, for that world only, without prompting.
  const claimed = new Set<string>(["Cobra", "Sound"]);
  const pending = new Set<string>();
  const claim = (pkg: string): void => {
    try {
      claims.push(wpmu.gmcp.claim(pkg, (p, data) => c.handle(p, data as Record<string, unknown>)));
      claimed.add(pkg);
    } catch (e) {
      wpmu.log.warn("cmcp-0.2: cannot receive " + pkg + ": " + String(e));
    }
  };
  claimData = (): void => {
    for (const pkg of Object.keys(c.model.defs?.packages ?? {})) {
      const top = [...claimed].some((p) => pkg === p || pkg.startsWith(p + "."));
      if (top || pending.has(pkg)) continue;
      if (wpmu.perm.has("gmcp:" + pkg)) {
        claim(pkg);
        continue;
      }
      pending.add(pkg);
      wpmu.perm.request("gmcp:" + pkg, "a data package of this game's CMCP definition").then(
        (ok) => {
          pending.delete(pkg);
          if (ok && core === c) claim(pkg);
          else if (!ok) wpmu.log.warn("cmcp-0.2: " + pkg + " was not granted");
        },
        (e) => {
          pending.delete(pkg);
          wpmu.log.warn("cmcp-0.2: cannot receive " + pkg + ": " + String(e));
        },
      );
    }
  };
  const handle = c.handle.bind(c);
  c.handle = (pkg, m) => {
    handle(pkg, m);
    if (pkg.startsWith("Cobra.Defs") || pkg === "Cobra.Welcome" || pkg === "Cobra.Server") claimData();
  };
  wpmu.gmcp.supports.add("Cobra 2"); // the gate, while this extension is enabled for the world
  c.declare();
}

export function stop(): void {
  for (const h of claims.splice(0)) wpmu.gmcp.release(h);
  try {
    wpmu.gmcp.supports.remove("Cobra 2");
  } catch {
    // the session is gone
  }
  core = null;
  view = null;
}

/** For tests and diagnostics: the running core. */
export function current(): Core | null {
  return core;
}
