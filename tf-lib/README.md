# tf-lib

The unmodified TinyFugue standard library (`lib/tf`: `stdlib.tf`, the other library
scripts and `tf-help`), packaged for WaypointMU clients (wpmu, the WaypointMU Client).
Per ruling R6 it is never compiled into a binary: clients load it from disk, from a copy
installed next to the binary or downloaded on first run.

| | |
|---|---|
| Upstream | TinyFugue 5.0 beta 8, Ken Keys and contributors |
| Our version | `5.0.8` (TinyFugue 5.0 beta 8 content, unmodified) |
| Licence | GNU General Public License (see `files/COPYING`, `files/TF-NOTICE.md`) |
| Contents | `files/`: exactly what is packed into the `.wpk` |
| Owner manifest | `owner.json` (+ `owner.json.sig`), listing every release |

A fix or upstream update is a new version: releases are never edited.
