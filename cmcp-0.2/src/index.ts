// SPDX-License-Identifier: GPL-3.0-or-later

// cmcp-0.2: the built-in client extension that runs CMCP 0.2 game interfaces in QuickJS, written
// only against the public wpmu.* API (waypointmu docs/design/09-cmcp-0.3.md part 7, ruling R4).
// It is a script library (ruling R6): installed next to the binary, never compiled into it.

import { ClientInfo, Core } from "./core";
import { OPTIONAL_WIDGETS } from "./layout";
import { registerThemes } from "./themes";
import { View } from "./view";
import { HostView } from "./host";

export { Model, chooseSurface, effectiveLevel, mergePatch, negotiate } from "./model";
export { Core, fillTemplate } from "./core";
export { checkPack, translate } from "./layout";

export const VERSION = "0.3.0";

let core: Core | null = null;
let view: View | null = null;
let host: HostView | null = null;
let hostCells = false; // the host draws the screen itself (wpmu): cmcp.host
const claims: number[] = [];
const subs: number[] = []; // events.on handles

/** The display record's parts this extension reads (waypointmu display.Caps). */
export interface DisplayInfo {
  Frontend?: string;
  Client?: { Name?: string; Version?: string };
}

/**
 * What this display can present (Hello.client, render, widgets). The client is the host
 * application (its name and version from the display record), as the game sees one client
 * whichever CMCP implementation runs inside it. A terminal announces what wpmu's built-in client
 * announces, so a game sees the same Hello from either: four frames a second, no optional
 * widgets (a pack's scope and joystick fall back to radar and helm-controls there).
 */
export function clientInfo(display: DisplayInfo): ClientInfo {
  const front = String(display.Frontend || "headless");
  const kind = front === "gui" ? "gui" : front === "tui" ? "tty" : "headless";
  const surfaces = front === "gui" ? ["screen", "panel", "dock", "float"] : front === "tui" ? ["screen", "panel"] : ["screen"];
  const name = String(display.Client?.Name || "WaypointMU");
  const version = String(display.Client?.Version || VERSION);
  const ci: ClientInfo = { name, version, kind, surfaces, widgets: front === "gui" ? { ...OPTIONAL_WIDGETS } : {} };
  if (front !== "headless") ci.render = { kind: front === "gui" ? "gpu" : "cell", fps: front === "gui" ? 60 : 4, surfaces };
  if (front !== "headless") {
    ci.themes = THEME_NAMES;
    ci.theme = currentTheme;
  }
  return ci;
}

/** The themes this extension draws: "plain" (the window manager's own) and the CMCP reference themes. */
export const THEME_NAMES = ["plain", "tng", "klingon", "romulan", "ferengi"];

/** The theme the player chose in the window manager when it is one of ours, else plain. */
function currentTheme(): string {
  try {
    const t = wpmu.ui._raw.wm.theme.get("") as { player?: string };
    if (t.player && THEME_NAMES.includes(t.player)) return t.player;
  } catch {
    // no window manager in this front end
  }
  return "plain";
}

export function start(): void {
  // claimData is set below; a definition that arrives by download (not in a Cobra.Defs message)
  // must also lead to its data packages being claimed, so every change re-checks them.
  let claimData: () => void = () => {};
  const hostChanged = (acts: string[]): void => {
    const h = host!;
    h.actions(acts);
    h.publishData(); // a context that left may have taken its packages' data with it
    const a = c.model.active();
    if (a) c.refreshWanted(h.activeLayout());
    h.syncCtx();
    h.publish();
  };
  const c = new Core(clientInfo(wpmu.display()), {
    changed: (acts) => {
      claimData();
      if (hostCells) hostChanged(acts);
      else view!.render();
    },
    data: () => {
      if (hostCells) {
        host!.publishData();
        host!.publish();
      } else view!.publishData();
    },
    notice: (t, n) => {
      wpmu.log.info("cmcp: " + t); // the host shows it (wpmu: a % line)
      if (!hostCells) view?.notice(t); // and the frame's title band, for a few seconds
      wpmu.events.raise("cmcp.notice", n ?? { id: "", kind: "info", text: t });
    },
    event: (e) => {
      if (!hostCells && e.type === "alert" && typeof e.level === "string") {
        view!.alert = e.level;
        view!.syncState();
        view!.render();
      }
      wpmu.events.raise("cmcp.event", e);
    },
    sound: (pkg, m) => wpmu.events.raise("cmcp.sound", pkg, m),
    echo: (t) => wpmu.events.raise("cmcp.echo", t),
    packReady: () => {
      if (hostCells) hostChanged([]);
      else view!.packReady();
    },
  });
  core = c;
  view = new View(c);
  host = new HostView(c);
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
    const pkgs = Object.keys(c.model.defs?.packages ?? {});
    for (const pkg of pkgs) {
      // a package under another of the definition's (Space.Power.Group under Space.Power) comes
      // with that one's claim: claiming both would fail for whichever is granted second
      const under = pkgs.some((p) => pkg.startsWith(p + "."));
      const top = [...claimed].some((p) => pkg === p || pkg.startsWith(p + "."));
      if (under || top || pending.has(pkg)) continue;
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
    // the ship's record (name, class, suggested theme) for the frame, before the change redraws
    if (pkg === "Cobra.Scope" && typeof m?.scope === "string") {
      view!.scopes.set(m.scope, (m.owner as Record<string, unknown>) ?? null);
      host!.scopes.set(m.scope, (m.owner as Record<string, unknown>) ?? null);
    }
    host!.noteBefore();
    handle(pkg, m);
    if (pkg.startsWith("Cobra.Defs") || pkg === "Cobra.Welcome" || pkg === "Cobra.Server") claimData();
  };
  registerThemes();
  // /cmcp screen <id> in the host (or any script): show a screen of the active console locally.
  subs.push(wpmu.events.on("cmcp.show", (name: unknown) => view?.show(typeof name === "string" ? name : "")));
  // A host that draws the screen with its own cell renderer (wpmu) says so; it then asks for the
  // screen to mount and gets the interpreted state as events (host.ts).
  subs.push(
    wpmu.events.on("cmcp.host", (cfg: unknown) => {
      hostCells = true;
      const o = (cfg ?? {}) as { level_cap?: unknown };
      host!.levelCap = typeof o.level_cap === "number" ? o.level_cap : 0;
      host!.publish();
    }),
  );
  subs.push(
    wpmu.events.on("cmcp.cmd", (name: unknown, args: unknown) => {
      if (typeof name === "string") void c.command(name, (args ?? {}) as Record<string, unknown>);
    }),
  );
  subs.push(wpmu.events.on("cmcp.close", (reason: unknown) => void c.close(typeof reason === "string" ? reason : "user")));
  subs.push(wpmu.events.on("cmcp.mount", (req: unknown) => host?.mount((req ?? {}) as Record<string, unknown>)));
  subs.push(
    wpmu.events.on("cmcp.local", (id: unknown) => {
      if (host && typeof id === "string" && host.showLocal(id)) hostChanged([]);
    }),
  );
  subs.push(
    wpmu.events.on("cmcp.uiset", (id: unknown, key: unknown, value: unknown) => {
      if (host && typeof id === "string" && typeof key === "string") host.setUI(id, key, value);
    }),
  );
  wpmu.gmcp.supports.add("Cobra 2"); // the gate, while this extension is enabled for the world
  c.declare();
}

export function stop(): void {
  for (const h of claims.splice(0)) wpmu.gmcp.release(h);
  for (const h of subs.splice(0)) wpmu.events.off(h);
  try {
    wpmu.gmcp.supports.remove("Cobra 2");
  } catch {
    // the session is gone
  }
  host?.unmount();
  core = null;
  view = null;
  host = null;
  hostCells = false;
}

/** For tests and diagnostics: the running core. */
export function current(): Core | null {
  return core;
}
