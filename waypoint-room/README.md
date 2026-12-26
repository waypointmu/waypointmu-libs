# Waypoint Room (`c/waypointmu/waypoint-room`)

A world package in JavaScript with two parts, both drawn from the GMCP an ordinary game sends:

1. **An exits bar** (opt-in, off by default; the Quick Actions Bar replaces it) above the input line: one button for each exit of the room you are in. Click one and you walk through it.
2. **A Room and Inventory window**: the room's name and area, its exits as chips that work as buttons, who is here and what lies here, and a second tab with what you carry. Click an item to look at it.

Exits are always listed in the window itself and supplied to the Quick Actions Bar. Each part appears only when the game sends something for it. With no data there is no window and no bar.

## The exits bar

- It is the engine's action bar (`wpmu.ui.bar`), which exists on the desktop client and the web client. On the terminal and mobile fronts the call says it is not available; the package notices, does nothing and does not ask again.
- A standard direction is labelled with its word (north, southeast, up, out ...) and sends the short form (`n`, `se`, `u`, `out`). A named exit is labelled with the game's name and sends that name. If the game sends `Admin's Nexus;an;nexus` as the name, the first is the label and the shortest alias (`an`) is what is sent.
- Order: n ne e se s sw w nw u d in out, then the rest alphabetically. At most 32 buttons; labels are cut to 24 characters.
- A door shows `door` as its hint, a closed one `closed`, a locked one `locked` and is disabled.
- The bar is set again only when the exits change, emptied when the room has no exits, when you turn it off, and when the world disconnects.

## The window

- **Room** tab: name, area, description lines when the game sends them, exits (chips), `Here: ...` with the players, and the things lying in the room.
- **Inventory** tab: your items. Items with the same name are one row with a count: `A badge (x2)`.
- The tabs show only for parts that have data. Closing the window keeps it closed until the next connection.
- Steps aside when a GMCP+ world shows its own room view (layout-core's `shouldYield("room")`).

## Settings

Stored for each world in `wpmu.store.kv` (key `room.settings`). Open them with the Settings button in the window.

| Setting | Default | What it does |
|---|---|---|
| Old plain exits row | off | Draws the old plain `Exits [..]` row above the input line. The Quick Actions Bar replaces it, so it is off unless you switch it on; turning it off removes a row already drawn. Worlds that saved settings before this default changed are treated as off (a saved `bar` without settings version 2 is ignored) |
| Exit command prefix | empty | Put in front of a named exit's command, for example `go ` makes `go Cobranet`. Directions are never prefixed |
| Item click command | `look` | An item click sends `look <item name>` |

## What it reads

| Message | Used for |
|---|---|
| `Room.Info` | name, area, exits, description lines |
| `Room.UpdateExits` | exits changing in place |
| `Room.Players`, `Room.AddPlayer`, `Room.RemovePlayer` | who is here |
| `Char.Items.List`, `.Add`, `.Remove`, `.Update` | your inventory (and the room's and containers', when the game says `location`) |

A game that sends `Char.Items.List` with no `location` (CobraMUSH does) is taken to be listing what you carry. That rule lives in layout-core 0.1.3.

Real data from a CobraMUSH game:

```
Room.Info {"area":"OOC Nexus","exits":{"Admin's Nexus":1876,"Cobranet":850,"Defunct DSS":85}}
Room.Players [{"fullname":"Nveid","name":"Nveid"}]
Char.Items.List {"items":[{"id":"5981","name":"A bar of gold pressed latinum"},{"id":"4681","name":"..."}]}
```

## Suggested when

The widget set can suggest this package for any game family, MUSH included, once the game sends any of:
`Room.Info`, `Room.Players`, or `Char.Items.List`.

## Permissions

- `send`: to walk through an exit or look at an item when you click it.
- `ui:bar`: to put the exits above the input line.

## Files

| Path | What it is |
|---|---|
| `scripts/js/main.js` | The window, settings and wiring |
| `scripts/js/view.js` | Exit order and labels, item grouping, what the window shows (no host calls) |
| `scripts/js/bar.js` | The exits bar: sets it only on change, clears it, tolerates a front end without it |
| `widgets/room.layout.xml` | What the widget looks like: parts, `{@Room:...}` bindings and style roles |
| `sim/room.gmcp.json` | A timeline for Studio's simulator, from the CobraMUSH data above |
| `preview.json` | Scenes for Studio's preview |

There is no build step. It needs `cairn` and `layout-core` 0.1.3 or later.

## Trying and testing

```sh
node --test tests/*.test.mjs     # unit tests, with a stub of the bar; no install
tests/engine/run.sh              # loads the package in the engine's go-quickjs and feeds it GMCP
tools/studio-preview.sh          # a copy that Studio's Run panel can open
```

The engine test covers the window and that the package runs where there is no bar; the bar itself is tested
against a stub of the contract, because the headless host has no action bar.

## With the Quick Actions Bar

When `waypoint-quickbar` is installed in the world, this package supplies the room's exits to it as a section (data: id,
label, command, hint, locked, and `dir` for the standard directions) and draws no bar of its own; the exit prefix and the
bar switch leave this package's settings pane (they are the bar's). Without the Quick Actions Bar no plain row is drawn unless you switch the old one on (setting "Old plain exits row", off by default); the exits are in the window. A bar that is disabled while the world is open is noticed on the next reload.
