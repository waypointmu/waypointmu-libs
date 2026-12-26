# Waypoint Starship (`c/waypointmu/waypoint-starship`)

A starship automapper demo. Walk the ISV Meridian and a window named **Deck plan** maps her deck by deck: 66 rooms on
decks 1 Bridge, 3 Operations, 5 Habitat, 8 Shuttlebay and 11 Engineering, joined by turbolifts and Jefferies-tube
ladders. It draws with the client's `mapview` widget and its own tile pack (`tilepack/`), and reads rooms through
`layout-core`. It does not need `waypoint-mapper`.

## Open it

Studio: open `Waypoint.mudsln`, pick `waypoint-starship`, and choose a scene in the preview:

| Scene | What happens |
|---|---|
| Tour | The bridge alone on the map, the turbolift to deck 5, a lap of the habitat ring, then down the tubes to the warp core |
| Red alert | Lighting turns red, a bulkhead seals on the way to sickbay, and the route goes the long way round |
| Away team | Three officers from the briefing room to the shuttle Kestrel |
| Like a MUSH | Eight rooms with no coordinates, mapped by `waypoint-mapper` in its Map window: a hallway six rooms long, exits called `TF` and `sickbay door`, ship directions, and a lab that says it is to port |

Play, pause and step are the simulator's. The buttons take the turbolift to a deck, and **Alert** switches red alert.
In the window, the deck buttons look at any deck already mapped.

## What a game sends

`Room.Info` with `coord {x, y, z}` (z is the deck number, so a floor label reads as the deck), `terrain`, `exits` and `doors`, plus three optional keys:
`deck` (number), `deckname` and `fixtures` (names of sprites in the tile pack, such as `console` or `warp-core`).

`Ship.Status` with `alert` (`green` or `red`), and optionally `sealed` (a list of `[roomA, roomB]`) and `route`
(a list of room ids to highlight).

Terrains: `command`, `plating`, `corridor`, `quarters`, `sickbay`, `grating`, `shuttlebay`, `turbolift`, `jefferies`,
`warp-floor`, `viewscreen`.

Commands: `/ship deck 5`, `/ship alert`.

## Developing

```sh
tests/engine/run.sh                                                   # the three feeds, in the engine's JavaScript runtime
python3 -I ../art-sources/starship/ship.py sim                        # the ship and her feeds
python3 -I ../art-sources/starship/build.py tilepack /tmp/sheet.png   # the art; needs Pillow
```

All art is original and drawn by `art-sources/starship/build.py`. The tile pack is loose PNGs, the form `mapview`
loads today; it moves into one `.mudart` when the raster `.mudart` atlas lands.
