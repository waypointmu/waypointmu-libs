// SPDX-License-Identifier: GPL-3.0-or-later
// layout-core: the shared library of the map, widgets, chat-windows and favlayouts packages.

export const version = "0.1.0";
export { ROLES, createModel } from "./model.ts";
export type {
  Channel, Chat, ChatMessage, Dialect, Exit, Extra, Group, Item, Items, Member, Model, Player, Role, Room, Status, Vitals,
} from "./model.ts";
export { MESSAGES, reduce, reduceMsdp, resetSession } from "./normalise.ts";
export type { Options, Result } from "./normalise.ts";
export { PROFILES, detectGmcp, supportsFor } from "./dialects.ts";
export type { Profile } from "./dialects.ts";
export { direction } from "./util.ts";
export { stripAnsi, ansiRuns } from "./ansi.ts";
export type { Run } from "./ansi.ts";
export { createStore } from "./store.ts";
export type { Store, StoreOptions } from "./store.ts";
export { createYielder, defaultYielder, shouldYield, onYieldChange } from "./yield.ts";
export type { Yielder } from "./yield.ts";
export type { Host } from "./host.ts";
export { cairnHost } from "./cairnhost.ts";
export type { CairnLike } from "./cairnhost.ts";
export { WIDGET_KINDS, WidgetSpecError, dataName, layoutId, safeId, widgetDoc, widgetXml, windowId } from "./widgets.ts";
export type { BarSpec, ColumnSpec, ItemSpec, WidgetKind, WidgetSpec } from "./widgets.ts";
