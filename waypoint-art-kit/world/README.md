# Waypoint world art

Original pixel art for the mapper's **Tiles** and **Graphical RPG** modes. The flat icon art in the parent folder stays
as the Nodes / schematic look. Everything here is drawn by the code in `src/`; no third-party pictures, tiles or sprites
are used or sampled.

See `preview/` for both modes, the whole set on one sheet, and the same scene under two client themes.

## Form

Every asset is an **indexed PNG** (palette index 0 is transparent), allowed in an art library by gmcpkg-std 03 section 4.3.
Vector `.mudart` is the wrong container for pixel art. `world.json` gives, per asset, its size, its anchor point and its
**palette slots**: `slot -> shade (0 dark .. 4 light) -> palette indices`. Sprites are drawn at 1x and shown at 3x with
nearest-neighbour scaling.

| Folder | Contents | Recolour from code |
|---|---|---|
| `terrain/` | cobble, flag (stone floor), plank (wood floor), dirt, grass, sand, water, cave, rock. 64x64, seamless on both axes (checked pixel by pixel on export) | by material slot (`cobble`, `water`, ...) |
| `walls/` | Tiles-mode wall edge h/v, door segment h/v; four RPG wall faces | `stone`, `timber`, `plaster`, ...; door segments have a `door` slot, fed from theme `warn` |
| `buildings/` | tavern, chandler (slate on stone), bakery (thatch), boathouse (boards) | `roof` slot, plus material slots and `glass` for window light |
| `structures/` | arched door, square door, stairs | material slots |
| `nature/` | oak, pine, bush | `leaf`, `bark` |
| `props/` | crate, barrel, lamp, stall, fountain, boat, mooring post, net, cat | material slots; boat has `hull`; lamp carries a `light` anchor and radius |
| `tokens/` | ranger, smith, mage, shopkeeper, guard, tide-crab | `hair`, `cloth`, `legs`, `skin`, `gear` |

There is one drawing per asset. A red ranger, a green ranger or a teal tavern roof is the same file with other colours
written into the slot's palette indices at load time. No recoloured copies are shipped. `fixed` indices (eyes and other
single details) are not meant to change.

## Client theme -> art

The art has no theme variants. The client passes its active theme's colours.

| Theme colour | Feeds |
|---|---|
| `background` | viewport surround, name-plate fill (84% alpha), non-room void in Tiles, brightness and main hue of the ambient tint over all natural materials |
| `panel` | title bar, mode switch track, void speckle in Tiles |
| `border` | viewport, minimap, zoom-button and mode-pill outlines |
| `text` | room title, name-plate text, time/weather line |
| `textDim` | subtitle (room id, area), inactive modes, area label |
| `accent` | current-room frame and glow, your ring, your marker, active-mode fill; secondary hue of the ambient tint |
| `accentText` | active-mode label, zoom glyphs, current-room corner brackets |
| `danger` | hostile ring, hostile plate and marker, health below 25% |
| `warn` | NPC plate and marker, door segments in Tiles, health 25-50%, colour of lamp and window light |
| `ok` | party plates and markers, health above 50% |

Ambient tint (RPG), per channel: `hue = background*4 + accent*0.6 + 40`, `amb = base * (0.55 + 0.45 * hue / mean(hue))`,
`base = 0.72 + mean(background)/255 * 0.5`. Lights add `l * light`, with `light` derived from `warn`. The exact code is
in `src/pix.js` (`sceneA`) and `src/tiles.js` (`sceneTiles`).

## Animation

Nothing needs extra frames of art:

- tokens: `rig` in `world.json` (4 frames at 7 fps: alternate leg halves lift 2 px, body bobs 1 px; 1 px breath when idle);
- water: scroll the sample position and phase of the water material;
- lamps and windows: modulate the light radius/intensity with two sines;
- smoke, rain, splashes, fireflies, gulls: small particle code in `sceneA`;
- camera: eased follow of the player's position, integer pixel snapping.

## Auto-tiling

Outdoor materials meet along a noisy edge: sample the neighbouring cell's material at a position displaced by low-frequency
noise (see `sceneTiles`). Walls are placed on every cell edge with no exit, door segments on edges with a door. No
47-tile blob atlas is needed.

## Rebuilding

`src/` is author-side source. It is code, so it must be left out of the packaged art library (section 4.3).

```sh
python3 -m http.server 8931 -d waypoint-art-kit/world/src
# open http://127.0.0.1:8931/a.html               Graphical RPG (?mode=tiles, ?theme=dungeon|scifi)
# open http://127.0.0.1:8931/export.html, run JSON.stringify(exportAll()) once per page load, save as export.json
python3 waypoint-art-kit/world/src/build.py export.json waypoint-art-kit/world /tmp/sheet.png   # needs Pillow
```
