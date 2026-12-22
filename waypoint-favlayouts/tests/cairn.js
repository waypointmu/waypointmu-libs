// SPDX-License-Identifier: GPL-3.0-or-later
// A fresh copy of the cairn library for each fake client: the library reads globalThis.wpmu when it loads, so a test
// that installs its own wpmu loads cairn after it. The library is the one in the cairn-js repository beside this one
// (CAIRN_JS names another file, such as the engine's embedded copy pkg/stdlib/cairn/js/cairn.js).
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const here = new URL(".", import.meta.url);
const candidates = [
  process.env.CAIRN_JS && pathToFileURL(process.env.CAIRN_JS),
  new URL("../../../cairn-js/dist/cairn.wpmu.js", here),
  new URL("../../../waypointmu/pkg/stdlib/cairn/js/cairn.js", here),
].filter(Boolean);
const file = candidates.find((u) => existsSync(u));
let n = 0;
const standIn = (path) => new Proxy(() => undefined, {
  get: (_, k) => standIn(path + "." + String(k)),
  apply: () => ({ windows: [], console: null, heads: [], current: "main" }),
});

/** Loads cairn against the current globalThis.wpmu (which needs `ui._raw`; it is filled in if the fake has none). */
export async function freshCairn() {
  if (!file) throw new Error("cairn-js is not beside this repository: set CAIRN_JS to its dist/cairn.wpmu.js");
  const w = globalThis.wpmu;
  w.ui = w.ui || {};
  // the window manager and its primitives are not under test here: any call answers with an empty window-manager state
  w.ui._raw = w.ui._raw || new Proxy(() => undefined, {
    get: (_, k) => (k === "canvas" || k === "anim" ? undefined : standIn(String(k))),
  });
  return import(`${file.href}?fresh=${++n}`);
}
