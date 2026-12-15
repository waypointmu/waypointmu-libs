# waypoint-favlayouts

A client-wide JavaScript extension for the WaypointMU desktop client: named window layouts, kept per world.

## What it adds

- **WaypointMU menu, "Recent"**: the recently applied and most used layouts of the world last worked in (the world's name is each entry's hint), a check on the one in effect, then Save Layout..., Load Layout..., Manage Layouts.... The desktop lists the same entries in Quick access (Cmd+K).
- **Layouts window** (also Tools > Layouts...): save under a name, load, rename, delete, export, import, and the presets.
- **`/favlayouts`**: opens the window. `/favlayouts save <name>`, `/favlayouts load <name>`, `/favlayouts rm <name>` act on the world they are typed in.
- **World connection settings**: *Use Layout* (applied each time the world connects) and *Use my layout anyway*. Without the second, the layout waits 1.5 s after the connection and is not applied if the game is presenting its own GMCP+ views or layout.

## Presets

| Preset | What it does |
|---|---|
| Default | An empty placement: every panel goes back to where it is proposed. |
| Compact | The current placement with every docked edge at most 18% deep. |
| Minimal | The current placement with every panel it knows about hidden. |

A preset that has been applied is stored in the world's layouts file as `<Name> (preset)`.

## How it is built

- `main.js`: the extension. Uses `wpmu.ui.layouts`, `wpmu.worlds`, `wpmu.world.gplus`, `wpmu.ui.menu.section`, `wpmu.screen`, `wpmu.store.kv`.
- `layouts.html`: the window, a sandboxed package screen with no dependencies.
- Permissions: `ui:layout`, `ui:worlds`, `ui:client`, `ui:screen`. `ui:worlds` is for official extensions only, and a screen needs a `waypointmu/*` signature or a folder linked in developer mode.

## Running and testing

```sh
npm test                     # unit tests, node 22, no dependencies
sh tests/engine/run.sh       # through the real desktop engine; needs Go and a waypointmu-client checkout
sh tests/engine/run.sh /path/to/waypointmu-client
```

The engine test is laid over the client checkout with `go test -overlay`; nothing is written into it.

To try it in the client: `/package developer on`, `/package link <this folder>`, `/package -g -e waypointmu/waypoint-favlayouts`.

## Known limits

- The client does not tell a client-wide extension which world is in front when one of its menu-section entries is clicked. "Recent" therefore follows the world last connected, opened, or used with this extension.
- The options of a world field are asked without the world being edited, so *Use Layout* lists the layout names of all worlds (plus the presets). A name the world does not have is logged and not applied.
- There is no text prompt in the API, so naming happens in the layouts window or with `/favlayouts save <name>`. The window needs at least one open world to send through.
- Minimal can hide only panels the saved placement mentions; a panel still at its proposed place is not listed there.
