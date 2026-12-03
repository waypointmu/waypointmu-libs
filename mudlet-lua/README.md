# mudlet-lua

Mudlet's Lua library (`src/mudlet-lua/lua`: LuaGlobal, GUIUtils, Geyser, StringUtils, TableUtils,
DB, GMCP, Other and the rest), **unmodified**, packaged for WaypointMU clients (waypointmu rulings
R5 and R6). It is never compiled into a binary: a client loads it from disk, from a copy installed
next to the binary or downloaded on first run, and runs it with `lua_mode` set to `mudlet` for a
world. The functions Mudlet implements in C++ are not here: WaypointMU supplies them as gopher-lua
wrappers over its Go Client API (waypointmu `lang/lua/mudlet`).

| | |
|---|---|
| Upstream | Mudlet, https://github.com/Mudlet/Mudlet |
| Pinned release | `Mudlet-4.22.0`, commit `eff918604d141a75d19a3977d746195d70347dd3` |
| Our version | `4.22.1`: Mudlet 4.22.0's files plus its `translations/lua/mudlet-lua.json` (4.22.0 lacked it); the patch number counts our packagings of one Mudlet release |
| Licence | GPL-2.0-or-later (`files/COPYING`), with MIT third-party files (`files/NOTICE.md`) |
| Contents | `files/`: exactly what is packed into the `.wpk` (`lua/` is Mudlet's `src/mudlet-lua/lua/`, `translations/lua/mudlet-lua.json` Mudlet's English Lua texts) |
| Entry point | `files/lua/LuaGlobal.lua`, run with `luaGlobalPath` set to `files/lua` |
| Owner manifest | `owner.json` (4.22.0, 4.22.1), signed with the registry key |

Never edit anything under `files/`. Differences from Mudlet belong in waypointmu's overlay.

## Bumping to a newer Mudlet release

```
scripts/vendor-mudlet-lua.sh Mudlet-4.23.0
```

clones that tag (depth 1), replaces `files/lua`, `files/COPYING`, `files/CONTRIBS` and
`files/README.md` with the tag's copies and prints the commit. Then:

1. update the tag and commit in this README and in `files/NOTICE.md`, and check the third-party
   table there against the new tree (new files under `lua/3rdparty`, new MIT headers);
2. copy the same tree, with `src/mudlet-lua/tests`, into waypointmu's pinned test copy
   (`lang/lua/mudlet/testdata/mudlet-lua`) and run its compatibility suite
   (`go test ./lang/lua/mudlet -run Spec -v`); new C++ functions in the release go into the
   inventory (`docs/design/14-mudlet-functions.md`);
3. pack and release a new version (`make release LIB=mudlet-lua VERSION=4.23.0 ...`): a
   release is never edited.
