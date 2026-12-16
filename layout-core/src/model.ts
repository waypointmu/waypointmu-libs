// SPDX-License-Identifier: GPL-3.0-or-later
// The one internal model every dialect normalises into. See README.md.

export type Role = "room" | "vitals" | "status" | "items" | "players" | "group" | "chat";
export const ROLES: readonly Role[] = ["room", "vitals", "status", "items", "players", "group", "chat"];

export type Dialect = "generic" | "ire" | "aardwolf" | "discworld" | "msdp";

export type Extra = Record<string, unknown>;

export interface Exit {
  to: string | null; // destination room id, null when the game does not say
  door: boolean;
  locked: boolean;
  closed: boolean;
  name?: string; // door name, when the game gives one
  flags?: string[];
  length?: number; // how many rooms' distance the exit spans, when the game says
  dir?: string; // which way the exit leads, when its name does not say
}

export interface Room {
  id: string | null; // null: unknown or unmappable
  name: string;
  area: string;
  x: number | null;
  y: number | null;
  z: number | null;
  terrain: string;
  environment: string;
  exits: Record<string, Exit>;
  details: string[];
  extra: Extra;
}

export interface Vitals {
  hp: number | null;
  maxHp: number | null;
  mp: number | null;
  maxMp: number | null;
  mv: number | null;
  maxMv: number | null;
  extra: Extra;
}

export interface Status {
  name: string | null;
  level: number | null;
  class: string | null;
  race: string | null;
  position: string | null;
  enemy: string | null;
  enemyPct: number | null; // 0..100
  extra: Extra;
}

export interface Item {
  id: string;
  name: string;
  icon: string | null;
  attrib: string; // the game's flag letters, "" when none
}

export interface Items {
  inv: Item[];
  room: Item[];
  containers: Record<string, Item[]>; // by container id
}

export interface Player {
  name: string;
  fullname: string;
}

export interface Member {
  name: string;
  hp: number | null;
  maxHp: number | null;
  mp: number | null;
  maxMp: number | null;
  mv: number | null;
  maxMv: number | null;
  level: number | null;
  here: boolean | null;
  extra: Extra;
}

export interface Group {
  name: string | null;
  leader: string | null;
  members: Member[];
}

export interface Channel {
  name: string;
  caption: string;
  command: string | null;
}

export interface ChatMessage {
  seq: number; // increases by one per message in this model
  channel: string;
  from: string | null;
  text: string; // as sent, may contain ANSI escapes
}

export interface Chat {
  channels: Channel[];
  messages: ChatMessage[]; // the newest `limit` messages, oldest first
  seq: number;
}

export interface Model {
  dialect: Dialect;
  room: Room | null;
  vitals: Vitals;
  status: Status;
  items: Items;
  players: Player[];
  group: Group;
  chat: Chat;
}

export const emptyVitals = (): Vitals =>
  ({ hp: null, maxHp: null, mp: null, maxMp: null, mv: null, maxMv: null, extra: {} });
export const emptyStatus = (): Status =>
  ({ name: null, level: null, class: null, race: null, position: null, enemy: null, enemyPct: null, extra: {} });

export function createModel(): Model {
  return {
    dialect: "generic",
    room: null,
    vitals: emptyVitals(),
    status: emptyStatus(),
    items: { inv: [], room: [], containers: {} },
    players: [],
    group: { name: null, leader: null, members: [] },
    chat: { channels: [], messages: [], seq: 0 },
  };
}
