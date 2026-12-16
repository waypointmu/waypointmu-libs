# Waypoint Mapper (`waypointmu/waypoint-mapper`)

The map package for WaypointMU: a JavaScript world package that maps the rooms a game reports and draws them in a
window named Map, through the client's `mapview` widget. It reads GMCP through the shared library `layout-core`.

## Use

- Walk. Rooms are placed by the game's coordinates when it sends them, else by numbered exits, else by the direction you type.
- Click a room to walk there. Right-click a room for its note, symbol, colour, doors, lock, position and Delete.
- Commands: `mapper help`. For example `mapper walk 3n2e s`, `mapper find inn`, `mapper exit touch mirror`,
  `mapper export mudlet town.json`, `mapper import town.json`, `mapper undo`.
- The map saves itself, per world, in the package's folder for that world (`map.json`, with the previous save beside it).
  Export writes there and import reads from there.

## The widget

What the window looks like is `widgets/map.layout.xml`, drawn by each client's own painters: a row for the view mode, a
row for zoom, centre and floor, and the map part (the `mapview`) in all the height that is left. `lib/ui.js` loads it,
feeds its bindings and puts the mapview in its stage.

## What a painter receives

Every room entry of the scene has, besides `id x y z name states slots` (y grows down):

| Field | Value |
|---|---|
| `terrain`, `material` | floor, street, ruins, grass, hills, forest, swamp, water, deep, sand, snow, rock, cave, sewer, catacomb, lava, sky |
| `sides` | an integer, 2 bits per side from the low bits in the order n, e, s, w: 0 wall, 1 open, 2 closed door, 3 locked door |
| `exits` | exit (a direction or a special command) to room id, `""` when unknown |
| `doors` | exit to `open`, `closed` or `locked`; only exits with a door |

Links have `dir`, `special` for non-compass exits, and `slots.stroke` / `slots.door`. The view mode is `view.mode`:
`nodes`, `plain`, `tiles` or `rpg`. An area of more than 2,500 rooms is sent as the part within 24 cells of the player.

## Art

`art/map-symbols.mudart` is made from the shared kit by `tools/make-art.py`: the same drawings and colour slots, each
centred in its own box, which is how a mapview draws a symbol.

## Developing

```sh
node --test 'tests/*.test.js'     # store, placement, routes, walking, Mudlet JSON, the demo tour
tests/engine/run.sh               # the package in the engine's JavaScript runtime
MAPPER_BIG=20000 tests/engine/run.sh -v -run TestMapperBigMapInEngine
python3 -I tools/make-sim.py <gmcp-demo>/world/data.py   # regenerate sim/*.gmcp.json
```

`sim/*.gmcp.json` are walk timelines in the format of Studio's simulator.
