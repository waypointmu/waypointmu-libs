# Waypoint Vitals (`c/waypointmu/waypoint-vitals`)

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
| `widgets/vitals.layout.xml` | What the widget looks like: parts, `{@Vitals:...}` bindings and style roles. The only description of it, for every client |
| `sim/fight.gmcp.json` | A timeline for Studio's simulator: a fight, healing, then a group |

There is no build step: the sources are what ships. It needs `cairn` (built into the client) and `layout-core`.

## Trying and testing

```sh
node --test tests/*.test.mjs     # unit tests, no install
tests/engine/run.sh              # loads the package in the engine's go-quickjs and feeds it GMCP
tools/studio-preview.sh          # a copy that Studio's Run panel can open (see the script)
```

## Not done yet

- The package has no CSS and no per-client variant. It names style roles (`card`, `health`, `mana`, `badge`, `members`); the desktop client draws them as cards and rounded bars and wpmu as boxes and cell bars, both in the player's theme.
- MSDP games: layout-core reads MSDP, but the client does not pass MSDP to packages yet.
