# Waypoint Showcase (`c/waypointmu/waypoint-showcase`)

Development only; it is not published. It previews the map, vitals and chat packages together in a full client view
in Studio. It has no code of its own: `preview.json` names the packages to load, a saved layout and a simulated game
for each scene. Whether a scene is drawn as the GUI or the terminal client comes from Studio's Display dropdown.

| Scene | Layout | Feed |
|---|---|---|
| Exploring | Text left; map over vitals over chat on the right | A walk from Greyhaven through the woods into Deepdelve Mine, with channel chatter |
| Combat | Vitals large, map small, chat below | A grey wolf fight: health falls to 18, Brenna heals, the group recovers |
| Roleplay | Large text, chat on the side; map and vitals not loaded | An evening scene at the Gilded Mug, with newbie, gossip and guild chat |

- `layouts/*.json` are layouts documents, the format waypoint-favlayouts exports and imports (one profile, `gui` and
  `tui`). Window keys are `pkg:<package id>/<window id>`. A layout that works here can become a preset in Waypoint Layouts.
- `sim/*.gmcp.json` are timelines in the format of Studio's simulator. Rooms, numbers, coordinates and channels are
  those of the Evennia `gmcp-demo` world.

Check it with `node --test tests/*.test.mjs`.
