# cairn-tf

WaypointMU's own TF library, the TF member of the cairn family (`cairn` for Lua and JavaScript, `cairn-tf`
for TF). It is the **boot layer** of both clients (waypointmu ruling R6a; `docs/design/08-tf-split.md`,
"Startup: TF is the boot layer"). The program loads only the entry point for its front end; everything
else about start-up is TF in these files, so it changes with a library release, not a client release.

| File | Loaded by | Holds |
|---|---|---|
| `stdlib.wpmu-tui.tf` | wpmu | the terminal's entry point: the shared start-up, then `cairn-kbbind.tf` |
| `stdlib.wpmu-gui.tf` | the WaypointMU Client | the window's entry point: the shared start-up, then `cairn-kbstyle.tf` (no panel keys: the window has its own menus and shortcuts) |
| `cairn-kbstyle.tf` | `stdlib.wpmu-gui.tf`, after tf-lib | the Client's keyboard style (`/keyboard auto\|pc\|mac\|tf`): on a PC and in a browser it takes the keys that collide with editing shortcuts (`^A` select all, `^F` find, `^Y` redo; in a browser every emacs Ctrl letter) off tf-lib's bindings. wpmu never loads it. Needs the engine's `%wpmu_os` |
| `stdlib.wpmu.tf` | both entry points, first | library checks and consent (`/lib offer`), tf-lib's `stdlib.tf`, the saved worlds, the startup files, activation, the daily update check |
| `cairn-connect.tf` | `stdlib.wpmu.tf`, after tf-lib | `/lconnect` (`/connect -L`: open a world on this computer) and `/rconnect` (`/connect -r`: open it on a relay) |
| `cairn-worlds.tf` | `stdlib.wpmu.tf`, after tf-lib | `/addworld` typed with no arguments opens the new-world form (wpmu) or the World manager (the Client); `/listworlds -g` opens the world manager, and in the Client so does `/listworlds` typed with no arguments; otherwise, and from scripts, both are TF's (`/@addworld`, `/@listworlds`). Uses the clients' `wpmu_typed()` and `wpmu_dialog()` |
| `cairn-charset.tf` | `stdlib.wpmu.tf`, after tf-lib | answers a game's character set menu at connect (UTF-8, else KOI8-R, else GBK) and sets that encoding; `/set wpmu_charset_menu=off` turns it off. Does nothing on a client without `/charset_menu` |
| `cairn-kbbind.tf` | `stdlib.wpmu-tui.tf` | the panel keys (`^Xn`/`^Xp`, `^O`, the `^X` family to `/winnav`, including `^X t`/`^X T` for tabs and `^X a` for attention, `^X e` to `/emoji pick`) |

The commands these files use (`/lib`, `/wpask`, `/wpstate`, `/wpmu_boot`, `/ext`) and the `lib_*` functions
are built into the clients (waypointmu `lang/tf/boot`); each client has its own `wpmu_dialog()` (and `/wpmu_dialog`),
which opens one of its windows by name, and `wpmu_typed()`, true in a macro a typed line ran (not a script).
tf-lib's own files are never edited; the user's
startup files load after this library and override it.

- Licence: GPL-3.0-or-later.
- Kept in step with waypointmu's tests: `lang/tf/boot/testdata/cairn-tf` holds a copy that the boot tests
  run.
- The TF compatibility gate (wpmu's `make compat`) never loads this library: its bindings take macro
  numbers, which would renumber TF's own output against the baseline.

Released: see `owner.json` (signed with the registry key; registry entry in waypointmu-packages).
