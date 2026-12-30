# cairn: boot, loading, relay and world commands (`BOOT-*`)

WaypointMU's own additions, the `cairn-gtf` library (`files/`), over the neutral library of gtfparser2
(its specs: `gtfparser2/docs/specs/stdlib/`; IDs of other prefixes are there, or in its `core/`). All are
**EXTENSION** relative to `tf`, and all `?` (no running client was used).

The one entry point is `cairn-gtf.tf`. The client puts the library's folder and the neutral library's in the
engine's library directories; every file is loaded by name, and no host path is built. No folder with files
of the same names (`tf-lib`) may come before them, and tf's library is not loaded.
**Protection**: start-up macros should be `lock` (they decide what code loads; see lanes study 1.3). The
replacements of `/connect`, `/world`, `/addworld`, `/listworlds` default open. `-lib cairn` names them all.
**Private helpers**: warning suppression, name look-up, update-check callbacks.
**Override points**: the user's startup files run after the library; `GTF_BOOT_DONE`; `wpstate_*`.

## Host interface (FEAT-HOST)
Variables: `%gtf_front` (`tui`/`gui`; unset: `%gtf_platform` `terminal` is tui, else gui), set by the client
before loading; `%gtf_dialogs` (empty or `0`: no dialogs) and `%gtf_os`, from the engine's `Platform`. The
client enables the hook `GTF_BOOT_DONE` and names its own startup files in `Locations.UserFiles`. A host that
lacks a command or function has that step passed over.

### Earlier names (BOOT-40)
Scripts written for the earlier names go on working (`cairn-names.tf`):

| Earlier | Now | How |
|---|---|---|
| `%wpmu_front`, `%wpmu_platform`, `_os`, `_terminal`, `_capabilities`, `_has_charset_menu`, `_clipboard`, `_reader`, `_keyboard`, `_own_editor` | `%gtf_<name>` | one variable under both names (`var_alias`) |
| hook `WPMU_BOOT_DONE` | `GTF_BOOT_DONE` | `hook_alias` |
| `wpmu_typed()` | `typed()` | a macro; a person's own stands |
| `%wpmu_charset_menu`, `%wpmu_cs_wait`, `%wpmu_cs_re_*` | `%gtf_*` | read ahead of the `gtf_` one |

| Command or function | Meaning |
|---|---|
| `lib_missing()` | ids of missing libraries not declined, separated by spaces |
| `/lib offer -c<macro> <ids>` | asks about them and calls `<macro>` once settled, whatever the outcome |
| `/wpmu_boot worlds\|startup\|restore\|done` | saved worlds; user startup files; restore; end of start-up |
| `/ext activate-enabled` | enabled extensions and modules |
| `/lib check -c<macro>` | calls `<macro>` with the ids that have updates |
| `lib_autoupdate(id)` | `on`, `ask` or otherwise off |
| `/lib update <id>`, `/lib update -a <ids>` | update; ask about several at once |
| `wpmu_dialog("worlds-add"\|"worlds")` | opens a world window; 0 if it cannot |
| `/wpstate load` | saved state into `%wpstate_*` (arguments not confirmed against the host) |
| `lib_check_due()` | optional: 0 if the registry was already asked today |

Order of calls, after the libraries and the front end's parts are loaded: `/wpstate load`; `/lib offer` if `lib_missing()` is non-empty; then, in the offer's macro
(or at once): `wpmu_front_boot`,
`/wpmu_boot worlds`, `/wpmu_boot startup`, `/ext activate-enabled`, `/wpmu_boot restore`,
`/wpmu_boot done`, `/lib check`. `/wpmu_boot done` raises `GTF_BOOT_DONE`. The host calls a `-c` macro in the lane that asked.

## Start-up
| ID | Rule | Example -> expected |
|---|---|---|
| BOOT-01 | The host loads `cairn-gtf.tf`; the neutral library, the parts for the front end and start-up follow from it. | tui -> panel keys (`52`); gui -> keyboard style |
| BOOT-02 | Order: libraries (neutral, connect, worlds, charset) and front-end parts; saved state into `%wpstate_*`; offer missing libraries once; saved worlds; user startup files; enabled extensions and modules; restore (connects start-up worlds); `GTF_BOOT_DONE`; then update check in the background. | a `/def` in `~/.tfrc` overrides a library macro |
| BOOT-08 | With `%cairn_boot_stage` set before loading (`app`), the libraries and the front end's parts load and no step runs: the client keeps the order itself. In the gui it then runs `/kbstyle_apply` after the person's files. | `/set cairn_boot_stage=app` -> no `/wpmu_boot` |
| BOOT-03 | Nothing is printed unless a question is needed. | normal start -> no cairn output |
| BOOT-04 | Missing, not-declined libraries are offered in one question; start-up continues after any outcome (installed, declined, offline). `/lib decide <id> ask` re-arms. FEAT-DONE | decline -> start completes, no re-ask next time |
| BOOT-05 | A front end may define `wpmu_front_boot`; it runs after the libraries and before user files. | a binding in the user file wins |
| BOOT-06 | Terminal front end sets `emojitype` on before user files. | `/set emojitype=off` in `~/.tfrc` stays off |
| BOOT-07 | A script can hook `GTF_BOOT_DONE`. | `/def -hGTF_BOOT_DONE r=/echo ready` -> `ready` once |
| BOOT-10 | Update check: at most one registry query a day, silent when offline. Per library preference `on`: update; `ask`: asked together; `off`: nothing. A refused version is not asked again. FEAT-DONE | two `on`/`ask` libraries -> one updated, one question |

`tf`'s `/require` and `/loaded` keep their meaning (BAS-10).

## Relay and names with spaces
| ID | Rule | Example -> expected |
|---|---|---|
| BOOT-20 | `/lconnect <args>` = `/connect -L <args>` (open on this computer). | `/lconnect h 1` |
| BOOT-21 | `/rconnect [relay] <args>` = `/connect -r [relay] <args>`. | `/rconnect home h 1` |
| BOOT-25 | The engine takes `-L` (connect from here, as ever) and `-r [relay]`. `-r` goes to the host's `ConnectRelay` (`RelayConnector`); a host without one gets `% Relay connections are not supported on this platform.` | `/rconnect h 1` on a bare host |
| BOOT-22 | `/connect` and `/world` accept a saved world's name typed with spaces: if the words together name a world (WLD-15), that world is used; leading options are kept. A two-word `<host> <number>` is never read as a name. Otherwise arguments pass unchanged. | world `Typhon_Accords`: `/connect Typhon Accords` connects it; `/connect h 4000` connects host `h` |
| BOOT-23 | With `-r`, a first word that is a relay name is skipped when looking for the world name. | `/connect -r home Typhon Accords` -> that world via `home` |
| BOOT-24 | Replacing `/connect` causes no conflict warning. | start -> silent |

## World windows
Active only when `%gtf_dialogs` is non-empty; otherwise the two commands are untouched.
| ID | Rule | Example -> expected |
|---|---|---|
| BOOT-30 | `/addworld` **typed with no arguments** opens the new-world window; if it cannot open, or with arguments, or from any script: the ordinary `/addworld` (WLD-01). | script `/addworld a h 1` defines `a` |
| BOOT-31 | `/listworlds -g` opens the world manager (status = window result). In the GUI, `/listworlds` typed bare also does; scripts and `$(...)` always get the engine listing. | `$(/listworlds -s)` -> names |
| BOOT-32 | A user's own `/def addworld` or `listworlds` wins; the replacement prints no redefinition or conflict warning. | - |
