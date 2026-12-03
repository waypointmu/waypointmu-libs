# wpmu-ui

The object-oriented WaypointMU UI API (waypointmu `docs/design/13-ui-api.md`): `wpmu.ui.wm`, screens,
windows, elements, data binding, verbs, themes (LCARS built in) and workspaces. The classes are thin
handles over the Go window manager (`waypointmu/ui/wm`) through `wpmu.ui._raw`; nothing runs per frame.

- Source: `src/index.ts` (TypeScript). Build: `make ui` (esbuild's Go API, no Node), which writes
  `files/wpmu-ui.js`, the ES module lang/js loads from the library folder at run time (ruling R6:
  never compiled into a binary).
- Declarations: waypointmu `lang/js/types/wpmu-ui.d.ts`.
- Licence: GPL-3.0-or-later.

Status: built and tested in waypointmu (`lang/js/ui_api_test.go` runs it from a pinned copy).
Released: 0.1.0 (`owner.json`, signed with the registry key; registry entry in waypointmu-packages).
