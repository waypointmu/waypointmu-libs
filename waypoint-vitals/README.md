# Waypoint Vitals (`waypointmu/waypoint-vitals`)

A world package in JavaScript: one window with health, mana and moves, the character's status line,
what you are fighting and your group, drawn from the GMCP an ordinary game sends.

- Hidden until the game sends something for it. Each part appears only when the game sends it.
- Bars ease to a new value. Health turns `warn` at half and `alert` at a quarter; colours are theme tones.
- Closing the window keeps it closed until the next connection.
- Steps aside when a GMCP+ world shows its own vitals (layout-core's `shouldYield("vitals")`) and comes back after.
- Reads through layout-core: `Char.Vitals`, `Char.MaxStats`, `Char.Status`, `Char.Worth`, `Group`, `Char.Group` and the
  other shapes it knows. No permissions are declared; it sends nothing to the game.

## Files

| Path | What it is |
|---|---|
| `scripts/js/main.js` | The window |
| `scripts/js/view.js` | What it shows, worked out from the model (no host calls) |
| `scripts/js/look.js` | Colours from the client theme, and the three bar icons (the art kit's shapes, tinted by the theme) |
| `sim/fight.gmcp.json` | A timeline for Studio's simulator: a fight, healing, then a group |

There is no build step: the sources are what ships. It needs `cairn` (built into the client) and `layout-core`.

## Trying and testing

```sh
node --test tests/*.test.mjs     # unit tests, no install
tests/engine/run.sh              # loads the package in the engine's go-quickjs and feeds it GMCP
tools/studio-preview.sh          # a copy that Studio's Run panel can open (see the script)
```

## Not done yet

- The look (cards, rounded bars, icons) is CSS on the widgets, which the graphical client applies; a terminal draws the plain labels and gauges.
- MSDP games: layout-core reads MSDP, but the client does not pass MSDP to packages yet.
