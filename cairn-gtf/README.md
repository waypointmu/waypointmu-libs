# cairn-gtf

The standard library of the WaypointMU clients on the gtfparser2 engine, as one package: all of gtfparser2's `gtflib`
(`stdlib.tf` and what it loads) together with WaypointMU's parts over it (start-up, `/lconnect` and `/rconnect`, the world
windows, the terminal's panel keys, the other front ends' keyboard style). No client carries TF script inside its program:
it loads this library from where libraries are installed, so a fix here reaches users without a new client release.

| | |
|---|---|
| Contents | `files/*.tf` (WaypointMU's) and gtfparser2's `gtflib/*.tf` at the release named in `ENGINE`; the entry point is `cairn-gtf.tf` |
| Needs | an engine of the same major version as `ENGINE` |
| Specs | `spec/` |
| Licence | MIT (`LICENCE`; gtflib's is `LICENSE.gtflib` in the package) |

## Building a release

`sh build.sh x.y.z` writes `dist/`: `cairn-gtf.gtfx` (the whole library, compiled) and every `.tf` source beside it. A client
whose engine runs another instruction set than the bundle's loads `cairn-gtf.tf` from the sources instead. The package
sources (`cairn-gtf/recipe.json` there) run it in a copy of the pinned commit. To take a newer standard library, change
`ENGINE` and release. Releases are never edited: a fix is a new version.

Compatibility: 0.2.x is for engine 2 (`gtfparser2/v2`); clients ask for `^0.2.0`. A library that needs a newer client says so
in the release's `targets`.

## Loading

A client puts the package's folder in the engine's library directories (`%TFLIBDIR`) and loads `cairn-gtf.gtfx`, or `cairn-gtf.tf`.

- Every file is loaded by name. Some names are also in TinyFugue's library (`tf-lib`), so no folder of that library may come before
  this one, and it is not to be loaded first: what it defines would stand over the neutral library's definitions.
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
