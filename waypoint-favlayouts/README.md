# waypoint-favlayouts

A client-wide JavaScript extension for the WaypointMU desktop client: named window layouts, kept per world.

## What it adds

- **WaypointMU menu and macOS Window menu, "Layouts"**: the recently applied and most used layouts of the world last worked in (the world's name is each entry's hint), a check on the one in effect, then Save Layout..., Load Layout..., Manage Layouts.... The desktop lists the same entries in Quick access (Cmd+K), and the macOS client puts the same group at the end of the native Window menu.
- **Layouts window** (also Tools > Layouts...): one screen of the world's layouts, each drawn in miniature, as cards or as a list (the choice is remembered). Tap one to use it; *Save current* saves under a name; a card's "..." renames, duplicates, exports or deletes; a layouts file can be dropped on the window or brought in with Import.... The presets are below.
- **`/favlayouts`**: opens the window. `/favlayouts save [-g] <name>` (`-g`: the general layouts), `/favlayouts load <name>`, `/favlayouts rm <name>`, `/favlayouts game <name|none>` act on the world they are typed in.
- **World connection settings**: *Layout* (applied each time the world connects) and *Use my layout anyway*. Without the second, the layout waits 1.5 s after the connection and is not applied if the game is presenting its own GMCP+ views or layout.

## Where layouts live (0.4.0)

- **This world only**: kept under the world's id (a rename loses nothing).
- **General layouts**: every world sees them. In the World Manager the Layout setting offers the general layouts only (plus the world's own choice, so the setting reads true).
- **A game's layout**: set in the Layouts window ("This game: host:port") or with `/favlayouts game`. It follows the exact game (host and port) under any name the player gave the world. It is not assigned to the world.
- Saving asks "This world only" or "The general layouts". Loading a layout on a world makes it that world's layout (its Layout setting). Editing or deleting a general layout leaves every world that used it a private copy.
- A world connecting uses, in order: its own layout, its game's layout, (later: the game type's defaults, see the Game types TODO in main.js), the normal placement. A game that presents its own GMCP+ layout still wins unless *Use my layout anyway* is on.
- **Custom**: a world's Layout shows `Name (Custom)` when what is on screen has moved from the saved layout. Compared: docked panels per side (depth, which panels share a slot), floating panels' x/y/w/h, hidden panels, the widget tree (split shares, which widgets are in which region, floats, closed widgets). Not compared: which tab is on top, folds, locks, snap/free. Numbers match within 3%.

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
- Permissions: `ui:arrangement`, `ui:worlds`, `ui:client`, `ui:screen`, asked once each at start. `ui:worlds` is for the client's own extensions only (signed `waypointmu/*` AND shipped with the client or installed for everyone), and a screen needs a `waypointmu/*` signature or a folder linked in developer mode. Without `ui:client` the layouts still work but are not in the menus.

## Running and testing

```sh
npm test                     # unit tests, node 22, no dependencies
sh tests/engine/run.sh       # through the real desktop engine; needs Go and a waypointmu-client checkout
sh tests/engine/run.sh /path/to/waypointmu-client
```

The engine test is laid over the client checkout with `go test -overlay`; nothing is written into it.

To try it in the client: `/package developer on`, `/package link <this folder>`, `/package -g -e waypointmu/waypoint-favlayouts`.

## Known limits

- "Recent" follows the world last connected, opened, or used with this extension.
- There is no text prompt in the API, so naming happens in the layouts window or with `/favlayouts save <name>`. The window needs at least one open world to send through.
- Minimal can hide only panels the saved placement mentions; a panel still at its proposed place is not listed there.
