// SPDX-License-Identifier: GPL-3.0-or-later
// The map of one world: rooms, their exits and areas, with an occupancy index, change tracking
// and undo. No host calls: persistence is in persist.js.

import { exitKey } from "./dirs.js";

export const FORMAT = 1;
/** Door states of an exit, in increasing order of how shut they are. */
export const DOOR = { none: 0, open: 1, closed: 2, locked: 3 };

const cellKey = (area, x, y, z) => `${area}\u0000${x}\u0000${y}\u0000${z}`;

export function newRoom(id, init = {}) {
  return {
    id: String(id), name: "", area: "", x: null, y: null, z: null, pos: "none",
    terrain: "", exits: {}, weight: 1, locked: false, note: "", color: "", symbol: "",
    flags: [], data: {}, visited: false, ...init,
  };
}

export class MapData {
  constructor() {
    this.rooms = new Map();
    this.areas = new Map(); // name -> set of room ids
    this.cells = new Map(); // cell key -> set of room ids
    this.seq = 0; // for rooms the game gives no id
    this.undoStack = [];
    this.batch = null; // id -> room before (or null), while an undoable change runs
    this.changed = new Set();
    this.rev = 0;
  }

  get size() { return this.rooms.size; }
  get(id) { return this.rooms.get(String(id)); }
  nextId() { let id; do { id = `r${++this.seq}`; } while (this.rooms.has(id)); return id; }

  at(area, x, y, z) {
    const s = this.cells.get(cellKey(area, x, y, z));
    return s && s.size ? this.rooms.get(s.values().next().value) : null;
  }

  _index(r, add) {
    let a = this.areas.get(r.area);
    if (add) {
      if (!a) this.areas.set(r.area, (a = new Set()));
      a.add(r.id);
    } else if (a) {
      a.delete(r.id);
      if (!a.size) this.areas.delete(r.area);
    }
    if (r.x === null) return;
    const k = cellKey(r.area, r.x, r.y, r.z);
    let c = this.cells.get(k);
    if (add) {
      if (!c) this.cells.set(k, (c = new Set()));
      c.add(r.id);
    } else if (c) {
      c.delete(r.id);
      if (!c.size) this.cells.delete(k);
    }
  }

  _record(id) {
    this.changed.add(id);
    this.rev++;
    if (this.batch && !this.batch.has(id)) {
      const r = this.rooms.get(id);
      this.batch.set(id, r ? JSON.parse(JSON.stringify(r)) : null);
    }
  }

  /** Runs fn as one undoable step. */
  edit(label, fn) {
    if (this.batch) return fn();
    this.batch = new Map();
    try { return fn(); } finally {
      if (this.batch.size) {
        this.undoStack.push({ label, before: this.batch });
        if (this.undoStack.length > 50) this.undoStack.shift();
      }
      this.batch = null;
    }
  }

  undo() {
    const step = this.undoStack.pop();
    if (!step) return null;
    for (const [id, before] of step.before) {
      const cur = this.rooms.get(id);
      if (cur) this._index(cur, false);
      this.changed.add(id);
      if (before) { this.rooms.set(id, before); this._index(before, true); }
      else this.rooms.delete(id);
    }
    this.rev++;
    return step.label;
  }

  add(room) {
    const r = newRoom(room.id, room);
    r.id = String(r.id);
    this._record(r.id);
    const old = this.rooms.get(r.id);
    if (old) this._index(old, false);
    this.rooms.set(r.id, r);
    this._index(r, true);
    return r;
  }

  update(id, patch) {
    const r = this.get(id);
    if (!r) return null;
    this._record(r.id);
    this._index(r, false);
    Object.assign(r, patch);
    this._index(r, true);
    return r;
  }

  remove(id) {
    const r = this.get(id);
    if (!r) return false;
    this._record(r.id);
    this._index(r, false);
    this.rooms.delete(r.id);
    for (const o of this.rooms.values()) {
      for (const [k, x] of Object.entries(o.exits)) {
        if (x.to === r.id) this.setExit(o.id, k, { to: null });
      }
    }
    return true;
  }

  /** Merges fields into one exit ({to, door, weight, locked, special}); creates it if needed. */
  setExit(id, key, patch) {
    const r = this.get(id);
    if (!r) return;
    const k = exitKey(key);
    const next = { to: null, door: 0, weight: null, locked: false, ...r.exits[k], ...patch };
    if (next.to !== null) next.to = String(next.to);
    this._record(r.id);
    r.exits = { ...r.exits, [k]: next };
  }

  removeExit(id, key) {
    const r = this.get(id);
    if (!r || !r.exits[exitKey(key)]) return;
    this._record(r.id);
    const exits = { ...r.exits };
    delete exits[exitKey(key)];
    r.exits = exits;
  }

  takeChanged() {
    const c = this.changed;
    this.changed = new Set();
    return c;
  }

  find(text, limit = 50) {
    const q = String(text).toLowerCase();
    const out = [];
    for (const r of this.rooms.values()) {
      if (r.id.toLowerCase() === q || r.name.toLowerCase().includes(q) || r.note.toLowerCase().includes(q)) {
        out.push(r);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  toJSON() {
    return { format: FORMAT, seq: this.seq, rooms: [...this.rooms.values()] };
  }

  static fromJSON(doc) {
    if (!doc || doc.format !== FORMAT || !Array.isArray(doc.rooms)) throw new Error("not a waypoint-mapper map file");
    const m = new MapData();
    m.seq = Number(doc.seq) || 0;
    for (const r of doc.rooms) {
      if (r && r.id !== undefined && r.id !== null) m.add(r);
    }
    m.changed.clear();
    return m;
  }
}
