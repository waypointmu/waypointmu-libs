# waypointmu-libs

Script libraries for WaypointMU clients, published as signed `.wpk` releases (ruling R6:
no script library is compiled into a binary). Each library has a folder with its files,
a README stating its source, version and licence, and an `owner.json` listing its releases,
signed with the WaypointMU registry key. The registry
([waypointmu-packages](https://github.com/waypointmu/waypointmu-packages)) lists each
library with `kind: "library"` and points at its `owner.json`.

| Library | Contents | Licence |
|---|---|---|
| `tf-lib` | TinyFugue's standard library, unmodified; 5.0.8 | GPL (TinyFugue) |
| `cairn-tf` | WaypointMU's TF library: the boot layer of both clients (stdlib.wpmu*.tf), /lconnect and /rconnect, /addworld and /listworlds opening the world windows, and wpmu's panel keys; 0.1.4 | GPL-3.0-or-later |
| `cairn-gtf` | WaypointMU's library for gtfparser2, over gtfparser2's own `cairn-stdlib2`: the start-up, /lconnect and /rconnect, the world windows, the panel keys and keyboard style; not released yet | MIT |
| `mudlet-lua` | Mudlet's Lua library (Mudlet-5.1.2) with its translations, unmodified; 5.1.2 | GPL-2.0-or-later, plus MIT third-party files |
| `help` | the help both clients show: Markdown topics, rendered by each client (`help/README.md`) | GPL-3.0-or-later |

Note: the `offline-editor` package was removed from this repo (history keeps it); the client's built-in File Manager and IDE replace it.

## Releasing a library version

```
make release LIB=tf-lib VERSION=5.0.8 KEY=~/.config/waypointmu/keys/registry-2026.key
```

packs `LIB/files` into `LIB-VERSION.wpk` with `wpmupkg pack`, creates the GitHub release
`LIB-vVERSION` with it, adds the release to `LIB/owner.json` and signs it with `wpmupkg sign`.
Releases are never edited: a fix is a new version. Needs `wpmupkg` (from waypointmu) and `gh`.
