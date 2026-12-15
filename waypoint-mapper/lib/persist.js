// SPDX-License-Identifier: GPL-3.0-or-later
// Keeps the map in the package's own files folder, which the host keeps per world. Saves a little
// after the last change, and keeps the previous save beside it.

import { MapData } from "./mapdata.js";

export const FILE = "map.json";
export const BACKUP = "map.prev.json";

export function createPersist(host, getMap, delayMs = 1500) {
  let timer = null;
  let savedRev = -1;
  let chain = Promise.resolve();

  async function write() {
    const m = getMap();
    if (m.rev === savedRev) return;
    const rev = m.rev;
    let text = null;
    let last = null;
    try { last = await host.fs.read(FILE); } catch { /* the first save */ }
    if (last !== null) await host.fs.write(BACKUP, last);
    last = null;
    text = m.toText();
    await host.fs.write(FILE, text);
    savedRev = rev;
  }

  return {
    async load() {
      for (const name of [FILE, BACKUP]) {
        let text;
        try { text = await host.fs.read(name); } catch { continue; }
        try {
          const m = MapData.fromText(text);
          text = null;
          savedRev = m.rev;
          return m;
        } catch (e) { host.log?.warn?.(`waypoint-mapper: ${name}: ${e}`); }
      }
      return new MapData();
    },
    touch() {
      if (timer !== null) return;
      timer = host.timer.after(delayMs, () => {
        timer = null;
        chain = chain.then(write).catch((e) => host.log?.warn?.(`waypoint-mapper: save failed: ${e}`));
      });
    },
    flush() {
      if (timer !== null) { host.timer.cancel(timer); timer = null; }
      const p = chain.then(write);
      chain = p.catch(() => {});
      return p;
    },
  };
}
