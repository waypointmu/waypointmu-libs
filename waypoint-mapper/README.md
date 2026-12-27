# Waypoint Mapper (`c/waypointmu/waypoint-mapper`)

The map package for WaypointMU: a JavaScript world package that maps the rooms a game reports and draws them in a
window named Map, through the client's `mapview` widget. It reads GMCP through the shared library `layout-core`.

## Use

- Walk. Rooms are placed by the game's coordinates when it sends them, else by numbered exits, else by the direction you type.
- Click a room to walk there. Right-click a room for its note, symbol, colour, doors, lock, position and Delete.
- Commands: `mapper help`. For example `mapper walk 3n2e s`, `mapper find inn`, `mapper exit touch mirror`,
  `mapper export mudlet town.json`, `mapper import town.json`, `mapper undo`.
- The map saves itself, per world, in the package's folder for that world (`map.json`, with the previous save beside it).
  Export writes there and import reads from there.

## Games that do not build every room

A MUSH often has a room, a long hallway to another, and exits with names instead of directions (`TF`, `sickbay door`).
Nothing needs to be configured for those to map; a game that says a little more gets a better map.

- An exit whose name is a direction places the room that way. Ship directions count: `fore`, `aft`, `port`,
  `starboard`, `fore-port`, `fore-starboard`, `aft-port`, `aft-starboard` (short: `f a p sb fp fsb ap asb`), with fore
  as north and starboard as east. Walking still sends the game's own name.
- An exit whose name says nothing about direction (`TF`) puts the room somewhere free and is drawn as a dotted link
  under the exit's name. It opens no wall and claims no direction.
- Two rooms on one floor that are joined but not adjacent are drawn with a corridor between them.
- An exit that a saved map already holds as a special exit (an `aft` recorded before ship directions existed, or one
  taught with `/mapper exit`) stays special.

### Fields a game can add to an exit

The plain form is exit name to room id. Where an exit needs more, send an object in its place:

```json
{
  "num": 101, "name": "Deck 10, forward junction", "area": "Hermes",
  "exits": {
    "fore": 102,
    "aft": { "to": 103, "length": 6 },
    "TF": { "to": 110 },
    "lounge": { "to": 111, "dir": "port", "length": 2 }
  }
}
```

| Field | Meaning |
|---|---|
| `to` | the id of the room the exit leads to |
| `length` | optional: how many rooms' distance the exit spans, 1 to 12 (more is read as 12) |
| `dir` | optional: which way it leads, when the name does not say: a compass or ship direction |

This is read from GMCP `Room.Info` and from the `EXITS` table of MSDP `ROOM` (or `ROOM_EXITS`), with the same keys.
`length` and `dir` place a room when it is first seen; rooms already placed stay where they are (`/mapper relayout`
places them again). Both forms can be mixed in one room, and a game that sends neither field is unaffected.

For a MUSH builder, the natural home for the two values is the exit object itself. For example, pick two attribute
names of your own, say `MAP_LENGTH` and `MAP_DIR`, set `MAP_LENGTH` to `6` on the hallway's `aft` exit and `MAP_DIR` to
`port` on its `lounge` exit. Then, in whatever code on your game already builds the GMCP or MSDP room message, emit
`{"to": <destination>}` for each exit and add `"length"` or `"dir"` when the exit has that attribute. How a game reads
attributes and sends GMCP or MSDP differs by server, so that part is up to your server's own documentation.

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

Links have `dir`, `special` for non-compass exits, `named` and `label` for an exit with no known direction, and `slots.stroke` / `slots.door`. The view mode is `view.mode`:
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
