# waypoint-favlayouts

A client-wide JavaScript extension for the WaypointMU desktop client: named window layouts, kept per world.

## What it adds

- **WaypointMU menu, "Recent"**: the recently applied and most used layouts of the world last worked in (the world's name is each entry's hint), a check on the one in effect, then Save Layout..., Load Layout..., Manage Layouts.... The desktop lists the same entries in Quick access (Cmd+K).
- **Layouts window** (also Tools > Layouts...): one screen of the world's layouts, each drawn in miniature, as cards or as a list (the choice is remembered). Tap one to use it; *Save current* saves under a name; a card's "..." renames, duplicates, exports or deletes; a layouts file can be dropped on the window or brought in with Import.... The presets are below.
- **`/favlayouts`**: opens the window. `/favlayouts save <name>`, `/favlayouts load <name>`, `/favlayouts rm <name>` act on the world they are typed in.
- **World connection settings**: *Use Layout* (applied each time the world connects) and *Use my layout anyway*. Without the second, the layout waits 1.5 s after the connection and is not applied if the game is presenting its own GMCP+ views or layout.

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
- Permissions: `ui:arrangement`, `ui:worlds`, `ui:client`, `ui:screen`. `ui:worlds` is for official extensions only, and a screen needs a `waypointmu/*` signature or a folder linked in developer mode.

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
