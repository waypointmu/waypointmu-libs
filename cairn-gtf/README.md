# cairn-gtf

WaypointMU's script library for clients on the gtfparser2 engine. It holds what is WaypointMU's: the start-up, `/lconnect` and
`/rconnect`, `/addworld` and `/listworlds` opening the world windows, the terminal's panel keys and the keyboard style of the other
front ends. The standard library itself is `gtflib/stdlib.tf`, which comes from gtfparser2 and works alone in any application.

| | |
|---|---|
| Contents | `files/*.tf`; the entry point is `cairn-gtf.tf` |
| Needs | gtfparser2 and its `gtflib` folder (`stdlib.tf`) |
| Specs | `spec/` |
| Our version | none released yet (`owner.json`) |
| Licence | MIT |

A release is one packed script file, `cairn-gtf.gtfx` (the sources, not compiled), with the licence. It is built and published from
the package sources (`cairn-gtf/recipe.json` there), which run, in a copy of the pinned commit's `cairn-gtf` folder:

```
go run github.com/waypointmu/gtfparser2/cmd/gtfx@v0.1.2 pack -name cairn-gtf -version x.y.z -entry cairn-gtf.tf -o dist/cairn-gtf.gtfx files
```

Releases are never edited: a fix is a new version.

## Loading

A client puts two folders in the engine's library directories, the neutral library's and this one, and loads `cairn-gtf.tf` by name.

- Every file is loaded by name. Some names are also in TinyFugue's library (`tf-lib`), so no folder of that library may come before
  these two, and it is not to be loaded first: what it defines would stand over the neutral library's definitions.
- The front end is `%gtf_front` (`tui` or `gui`), set before loading; without it `%gtf_platform` `terminal` is the tui.
- The client's part of start-up is the commands and functions under "Host interface" in `spec/50-cairn-boot.md`. A step it does not
  supply is passed over.
- A client that runs its own start-up, or loads `cairn-gtf.tf` from inside it (a system startup file), sets
  `cairn_boot_stage=app` first (BOOT-08). Otherwise the library would run the client's later steps early.

## Checking

The tests run the library on the gtfparser2 version `tests/go.mod` requires (`GTFLIB` names another folder for the neutral
library):

```
cd cairn-gtf/tests && GOWORK=off go test ./...
```
