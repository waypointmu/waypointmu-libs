Open in WaypointMU Studio: Cmd+O (Open package folder), and choose `/Users/rock/mush/squat/waypointmu-libs/waypoint-art-kit`.
Click `preview/01-map-waypointmu.mudart` first, then go down the `preview/` list (02-05 are the same map in the other themes, 06-09 are the widgets and the labelled kits).
To look only, do not press Build: the two kit files get their named colour slots from `src/build.py`, and Studio's Build would rewrite them without.

# Waypoint Art Kit (`waypointmu/waypoint-art-kit`)

The shared art for our map, widgets and other packages. One set of drawings: colours are slots and themes are
states, set from code. Never add a recoloured copy of a drawing.

An art library (`kind` library, `attributes.role` art, no code). Original flat vector art: no filters, gradients, pictures or fonts.

## Files

| Path | What it is | In the package |
|---|---|---|
| `map-kit.mudart`, `widget-kit.mudart` | The two kits: every part named, every colour a palette slot, themes as states | yes |
| `map-kit.svg`, `widget-kit.svg` | Their SVG sources (contact sheets, default theme) | no |
| `preview/*.svg`, `preview/*.mudart` | Composed scenes for review, colours baked in | no |
| `src/build.py`, `src/scenes.py` | The source of truth for the drawings and themes | no |

An art library may hold no code, so a `.mudcpk` of it takes only `mudpackage.json`, this file and the two kit `.mudart` files.

## Rebuild

    (cd ~/mush/squat/waypointmu-studio && GOWORK=off go build -o /some/path/studio ./cmd/studio)
    STUDIO=/some/path/studio python3 src/build.py

The script writes the SVGs, compiles them with `studio art`, then (kits only) renames the compiler's colour slots to the palette names and adds the theme states.

## Themes

Each kit has the states `theme.default`, `theme.dungeon`, `theme.scifi`, `theme.parchment`, `theme.contrast`. Setting one recolours the whole kit (it sets palette slots on `tag:kit`). Another theme is just another set of values for the same slots.

## Using a part

Parts sit where they are on the kit's sheet. `box` and `origin` in the file say where; a host offsets by `origin` to place a map symbol. Map symbols are drawn on a 48-unit cell about their origin: room tiles are about 38 units, made for a 64-unit room pitch. Markers draw well at scale 0.40-0.45 on a room corner, `marker.you` at 0.72 in the middle. Exits and doors are drawn along x, centred on the middle of the gap between two rooms: rotate them to the direction.

## Room states

`state.current` (under the tile), `state.visited`, `state.unvisited`, `state.selected`, `state.dark` (all over the tile). Terrains: indoor, city, road, forest, field, hills, mountain, water, cave, desert, unknown.

## Parts

### map-kit.mudart

| id | tags | slots |
|---|---|---|
| `room.indoor` | kit, room, terrain:indoor | `terrain_indoor`, `terrain_indoor_ink`, `terrain_indoor_edge` |
| `room.city` | kit, room, terrain:city | `terrain_city`, `terrain_city_ink`, `terrain_city_edge` |
| `room.road` | kit, room, terrain:road | `terrain_road`, `terrain_road_edge`, `terrain_road_ink` |
| `room.forest` | kit, room, terrain:forest | `terrain_forest`, `terrain_forest_ink`, `terrain_forest_edge` |
| `room.field` | kit, room, terrain:field | `terrain_field`, `terrain_field_edge`, `terrain_field_ink` |
| `room.hills` | kit, room, terrain:hills | `terrain_hills`, `terrain_hills_ink`, `terrain_hills_edge` |
| `room.mountain` | kit, room, terrain:mountain | `terrain_mountain`, `terrain_mountain_ink`, `terrain_mountain_edge` |
| `room.water` | kit, room, terrain:water | `terrain_water`, `terrain_water_edge`, `terrain_water_ink` |
| `room.cave` | kit, room, terrain:cave | `terrain_cave`, `terrain_cave_ink`, `terrain_cave_edge` |
| `room.desert` | kit, room, terrain:desert | `terrain_desert`, `terrain_desert_ink`, `terrain_desert_edge` |
| `room.unknown` | kit, room, terrain:unknown | `terrain_unknown`, `terrain_unknown_ink`, `terrain_unknown_edge` |
| `state.current` | kit, state | `accent` |
| `state.visited` | kit, state | `accent`, `bg` |
| `state.unvisited` | kit, state | `bg`, `ink_dim` |
| `state.selected` | kit, state | `ink` |
| `state.dark` | kit, state | `bg`, `ink_dim`, `stroke` |
| `exit.straight` | kit, exit | `exit` |
| `exit.diagonal` | kit, exit | `exit` |
| `exit.oneway` | kit, exit | `warn`, `exit` |
| `exit.oneway.diagonal` | kit, exit | `warn`, `exit` |
| `exit.stub` | kit, exit | `bg`, `exit` |
| `exit.special` | kit, exit | `note`, `bg` |
| `door.open` | kit, door | `ok` |
| `door.closed` | kit, door | `warn`, `bg` |
| `door.locked` | kit, door | `danger`, `marker_ink`, `bg` |
| `stairs.up` | kit, vertical | `surface_hi`, `accent`, `ink` |
| `stairs.down` | kit, vertical | `surface_hi`, `accent`, `ink` |
| `portal.in` | kit, vertical | `surface_hi`, `accent`, `ink` |
| `portal.out` | kit, vertical | `surface_hi`, `accent`, `ink` |
| `marker.you` | kit, marker | `you`, `accent_ink`, `bg` |
| `marker.party` | kit, marker | `party`, `marker_ink`, `bg` |
| `marker.player` | kit, marker | `player`, `marker_ink`, `bg` |
| `marker.mob` | kit, marker | `mob`, `marker_ink`, `bg` |
| `marker.shop` | kit, marker | `shop`, `marker_ink`, `bg` |
| `marker.note` | kit, marker | `note`, `marker_ink`, `bg` |
| `marker.badge` | kit, marker | `ink`, `bg` |
| `marker.badge.count` | kit, marker | `bg`, `stroke`, `text` |

### widget-kit.mudart

| id | tags | slots |
|---|---|---|
| `bar.track` | kit, vitals | `bg`, `height`, `line`, `width` |
| `bar.hp` | kit, vitals | `hp`, `height`, `stroke`, `width` |
| `bar.mp` | kit, vitals | `mp`, `height`, `stroke`, `width` |
| `bar.mv` | kit, vitals | `mv`, `height`, `stroke`, `width` |
| `icon.hp` | kit, vitals | `hp`, `stroke` |
| `icon.mp` | kit, vitals | `mp`, `stroke` |
| `icon.mv` | kit, vitals | `mv` |
| `party.card` | kit, party | `surface`, `surface_hi`, `bg`, `line`, `party` |
| `party.card.initial` | kit, party | `ink`, `stroke`, `text` |
| `party.card.name` | kit, party | `ink`, `stroke`, `text` |
| `party.card.detail` | kit, party | `ink_dim`, `stroke`, `text` |
| `party.card.hp` | kit, party | `hp`, `height`, `stroke`, `width` |
| `party.card.mp` | kit, party | `mp`, `height`, `stroke`, `width` |
| `party.leader` | kit, party | `warn`, `marker_ink`, `surface` |
| `tabs.strip` | kit, chat | `bg`, `height`, `line`, `width` |
| `tab.active` | kit, chat | `surface_hi`, `height`, `accent`, `width` |
| `tab.active.label` | kit, chat | `ink`, `stroke`, `text` |
| `tab.idle.label` | kit, chat | `ink_dim`, `stroke`, `text` |
| `tab.unread` | kit, chat | `accent`, `bg` |
| `tab.unread.count` | kit, chat | `accent_ink`, `stroke`, `text` |
| `row.plate` | kit, item | `surface_hi`, `line` |
| `item.weapon` | kit, item | `accent`, `ink` |
| `item.armor` | kit, item | `accent`, `ink` |
| `item.helmet` | kit, item | `accent`, `ink` |
| `item.shield` | kit, item | `accent`, `ink` |
| `item.potion` | kit, item | `accent`, `ink` |
| `item.food` | kit, item | `ink`, `accent` |
| `item.scroll` | kit, item | `ink`, `accent` |
| `item.key` | kit, item | `accent`, `ink` |
| `item.ring` | kit, item | `accent`, `ink` |
| `item.gem` | kit, item | `accent`, `ink` |
| `item.coins` | kit, item | `accent`, `ink` |
| `item.bag` | kit, item | `accent`, `ink` |
| `item.torch` | kit, item | `accent`, `ink` |
| `item.misc` | kit, item | `accent`, `ink` |

## Palette slots

`bg`, `surface`, `surface_hi`, `line`, `ink`, `ink_dim`, `accent`, `accent_ink`, `exit`, `danger`, `warn`, `ok`, `hp`, `mp`, `mv`, `you`, `party`, `player`, `mob`, `shop`, `note`, `marker_ink`, and for each terrain `terrain_<name>`, `terrain_<name>_edge`, `terrain_<name>_ink`. Their values per theme are in each kit's `states`. Besides colours, text parts have a `text` slot and bar parts a `width` slot where listed above.
