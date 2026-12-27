# waypoint-favlayouts

A client-wide JavaScript extension for the WaypointMU desktop client: named window layouts, kept per world.

## What it adds

- **WaypointMU menu and macOS Window menu, "Layouts"**: the recently applied and most used layouts of the world last worked in (the world's name is each entry's hint), a check on the one in effect, then Save Layout..., Load Layout..., Manage Layouts.... The desktop lists the same entries in Quick access (Cmd+K), and the macOS client puts the same group at the end of the native Window menu.
- **Layouts window** (also Tools > Layouts...): one screen of the world's layouts, each drawn in miniature, as cards or as a list (the choice is remembered). Tap one to use it; *Save current* saves under a name; a card's "..." renames, duplicates, exports or deletes; a layouts file can be dropped on the window or brought in with Import.... The presets are below.
- **`/favlayouts`**: opens the window. `/favlayouts save [-g] <name>` (`-g`: the general layouts), `/favlayouts load <name>`, `/favlayouts update [name]` (the layout in use when no name), `/favlayouts rm <name>`, `/favlayouts game <name|none>`, `/favlayouts type <kind|none>` act on the world they are typed in.
- **Update (0.4.2)**: after a panel or tab is dragged, the layout in use reads `(Custom)` and the Layouts section offers *Update "Name" to what is on screen*; the window shows the same note with an Update button, and each card's "..." has *Update to what is on screen*. A world can also *Keep "Name" up to date as I move things* (its own layouts only, applied after the windows have been still for a moment; a layout's own apply is not taken for a drag). Updating a general layout leaves the other worlds that use it a copy of the old one. Presets are not changed.
- **World connection settings**: *Layout* (applied each time the world connects) and *Use my layout anyway*. Without the second, the layout waits 1.5 s after the connection and is not applied if the game is presenting its own GMCP+ views or layout.

## Where layouts live (0.4.0)

- **This world only**: kept under the world's id (a rename loses nothing).
- **General layouts**: every world sees them. In the World Manager the Layout setting offers the general layouts only (plus the world's own choice, so the setting reads true).
- **A game's layout**: set in the Layouts window ("This game: host:port") or with `/favlayouts game`. It follows the exact game (host and port) under any name the player gave the world. It is not assigned to the world.
- Saving asks "This world only" or "The general layouts". Loading a layout on a world makes it that world's layout (its Layout setting). Editing or deleting a general layout leaves every world that used it a private copy.
- A world connecting uses, in order: its own layout, its game's layout, its game type's layout, the normal placement. A game that presents its own GMCP+ layout still wins unless *Use my layout anyway* is on.
- **Custom**: a world's Layout shows `Name (Custom)` when what is on screen has moved from the saved layout. Compared: docked panels per side (depth, which panels share a slot), floating panels' x/y/w/h, hidden panels, the widget tree (split shares, which widgets are in which region, floats, closed widgets). Not compared: which tab is on top, folds, locks, snap/free. Numbers match within 3%.

## What a layout holds (0.4.2)

- **The arrangement** as the client keeps it, taken whole: the snap regions (`left`, `top`, `right-top`, `right-middle`, `right-bottom` and the player's own, with their split shares and tabs), floating widgets, closed and folded ones, the mode, and the **input bar's mode** (pinned to the bottom, beside the text, or floating, with its box). Package windows are tabs named `win:<window>` (for example `win:waypoint-chat`, `win:waypoint-room`) and a window whose package is not installed or not on keeps its tab where it was saved: the shell holds the tabs of windows it is not offering and puts them back when they appear. Applying a layout never fails over an id it has not met; with the widget list available the window says which windows are *off* or *not installed* ("Left as it is").
- **The widget set (optional)**: *Also remember which widgets are on* when saving (needs `ui:widgets`; the checkbox is not shown without it). A layout that has a set is marked "N widgets". Applying it asks first: the window lists the widgets that are installed but off with a *Turn on* button (nothing is switched on by itself, and the menu shows *Turn on widgets for this layout (N)...*); widgets that are not installed are named and left (nothing is installed for you). Switching on goes through the general `wpmu.widgets.set`; the list is read with `wpmu.widgets.list`. Update keeps a recorded set current.
- **Not in a layout**: the shell's per-world *Show overlays*, *Allow overlays to dim the text* and *Show action bar* (the Layout button's own menu, separate state), and the Quick Actions Bar's per-world settings (see Left to do).

## Relay worlds and games

A world a relay holds is known under its tab (`@relay/session`, new with every reconnect) and under a canonical key (`host:port @relay`). `wpmu.worlds` lists such a world with the tab as `name`, the canonical key as `id`, group `@relay`, and layouts per world are kept under `id`; a relay world has no saved-world record, so its layout choice is kept by this package under the same key. A game's layout and a game type's rules are kept by `game` (`host:port`, the same for a direct world and a relay's).

## Game types (0.4.2)

In the Layouts window, *Game types*: a rule per family (mush, diku, lp, moo, evennia, muck, cold, coffeemud, ironrealms, custom) or per kind (cobramush, pennmush...): a general layout or a preset, and widgets to offer (chat, room, mapper, vitals). A connecting world uses its own layout, then its game's, then the rule of its game type (kind first, then family); widgets are only offered, as above. Built-in suggestions (mush, moo, evennia, muck: chat and room; diku, lp, cold, coffeemud, ironrealms: mapper and vitals) offer widgets only and set no layout until the player picks one; `*` marks a rule of the player's, Reset puts the built-in one back. The type of a world comes from its open session (`wpmu.worlds` `gameType`); *This game is...* in the same panel (or `/favlayouts type`) tells it for a game the client cannot name.

## Presets

| Preset | What it does |
|---|---|
| Default | An empty placement: every panel goes back to where it is proposed. |
| Compact | The current placement with every docked edge at most 18% deep. |
| Minimal | The current placement with every panel it knows about hidden. |

The client keeps one arrangement per world (`wpmu.ui.arrangement`). The named layouts are this extension's, in its own storage, per world; layouts an earlier build kept in the client are imported once.

## How it is built

- `main.js`: the extension. Uses `wpmu.ui.arrangement`, `wpmu.worlds`, `wpmu.world.gplus`, `wpmu.ui.menu.section`, `wpmu.screen`, `wpmu.store.kv`.
- `layouts.html`: the window, a sandboxed package screen with no dependencies.
- Permissions: `ui:arrangement`, `ui:worlds`, `ui:client`, `ui:screen`, `ui:widgets` (optional: only the widget set needs it), asked once each at start. `ui:worlds` is for the client's own extensions only (signed `c/waypointmu/*` AND shipped with the client or installed for everyone), and a screen needs a `c/waypointmu/*` signature or a folder linked in developer mode. Without `ui:client` the layouts still work but are not in the menus.

## Running and testing

```sh
npm test                     # unit tests, node 22, no dependencies
sh tests/engine/run.sh       # through the real desktop engine; needs Go and a waypointmu-client checkout
sh tests/engine/run.sh /path/to/waypointmu-client
```

The engine test is laid over the client checkout with `go test -overlay`; nothing is written into it.

To try it in the client: `/package developer on`, `/package link <this folder>`, `/package -g -e c/waypointmu/waypoint-favlayouts`.

## Menus

Layouts are in the brand launcher (the WaypointMU button, on every platform: as a divider block headed "Layouts" (its explicit `heading`), `order` 20; the section also carries the layout manager, Save and Load), Quick access and the macOS Window menu (the same section). The launcher contribution point is `wpmu.ui.menu.section` with `order`, `group` and `icon` (see the engine's docs/guide/abi/chrome.md); this package sets all three (and `heading`; a block has none by default). Order 20 sits among the built-in blocks, which needs `ui:chrome.arrange` or a c/waypointmu/* signature: this package is signed for c/waypointmu/*, so it needs no prompt; unsigned, its block would sort after the built-in ones and removes nothing itself: the engine drops the section when the package is switched off. A package with only fixed entries could instead declare `"launcher": [{id, label, icon, command}]` in its manifest. The shell's Layout button has its own menu (snap regions, Snap/Free, Lock, Input bar, Show action bar, Show overlays, Allow overlays to dim the text, Reset layout): none of those items is repeated here, and Save/Load/Update are not in that menu.

## Audit, 2026-12-22 (0.4.2)

Fixed: the Custom test did not know the input bar's floating mode, its box or region ids; the miniature and the window ignored the input mode; saving a general layout over one of the same name gave this world a private copy of the old one; relay worlds were kept under their tab name (lost on reconnect) and written to a record they do not have; no way to update a layout after a drag; widget sets and package windows had no handling; game types were a TODO; the window had no notes for windows left as they were.

Left to do (honest list):
- **Quick Actions Bar settings** are not in a layout: the bar keeps them in its own world-scoped store, and no API lets another package read or write them. It needs a settings point on the bar (read and write over its contributions point, as `waypoint-contrib` does for sections) or a general per-package setting exchange; then `extras.quickbar` can be saved beside `extras.widgets`.
- `cairn` has no `widgets` wrapper yet, so the widget API is read from the `wpmu` global (`wpmu.widgets.list` and `set`); when cairn gains one it is used first.
- The widget list does not say which `win:` window a widget draws, so a window is matched by its id or its package's name; a window nothing matches is not judged (and not reported).
- The type of a game is the open session's; a game the client cannot name needs *This game is...* once. A type is read when the connect wait is over, so a game that is named later by detection is not laid out until the next connect.
- A game's *recommended* layout (layer 3 of the design: a game publishing its own) and rules by text pattern or world are not built; the Widget Manager's suggestion rules are the engine's.
- Widgets offered and declined are offered again at the next connect.

## Known limits

- "Recent" follows the world last connected, opened, or used with this extension.
- There is no text prompt in the API, so naming happens in the layouts window or with `/favlayouts save <name>`. The window needs at least one open world to send through.
- Minimal can hide only panels the saved placement mentions; a panel still at its proposed place is not listed there.
