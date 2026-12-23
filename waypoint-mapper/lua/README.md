# Waypoint mapper: Lua data layer

Pure Lua 5.1 port of the data layer of the `waypoint-mapper` package (the JavaScript in `lib/` stays as it is).
Nothing here calls the host: no windows, timers, files or GMCP. Text goes in and text comes out.

## Public operations

`require("mapper")` returns one table of these (each is also a module in this folder):

| Operation | JavaScript | What it does |
|---|---|---|
| `newMap()` / `MapData.new()` | `new MapData()` | an empty map |
| `newRoom(id, init)` | `newRoom` | a room with every default field, in JavaScript's key order |
| `fromText(text)` / `fromJSON(doc)` | `MapData.fromText` / `fromJSON` | read a saved file, or a parsed document |
| `map:add(room)`, `map:update(id, patch)`, `map:remove(id)` | same | rooms |
| `map:setExit(id, key, patch)`, `map:removeExit(id, key)` | same | exits |
| `map:get(id)`, `map:at(area, x, y, z)`, `map:find(text, limit)` | same | lookups |
| `map:edit(label, fn)`, `map:undo()`, `map:takeChanged()` | same | undo and change tracking |
| `map:toJSON()`, `map:toText()` | same | the document, and the saved file text |
| `map:size()` | `size` (getter) | number of rooms |
| `route(map, fromId, toId)` | `route` | shortest steps, or nil |
| `relayout(map, anchorId)` | `relayout` | re-derives an area's positions; returns how many moved |
| `findCell(map, area, from, key, arriving)` | `findCell` | where a new room goes |
| `createTracker(getMap)` | `createTracker` | `here()`, `setHere(id)`, `sent(cmd)`, `moveFailed()`, `knows(cmd)`, `reset()`, `room(seen)` |
| `direction`, `compass`, `exitKey`, `headingOf`, `lengthOf` | `dirs.js` | direction names and lengths |
| `OFFSETS`, `LONG`, `OPPOSITE`, `MAX_LENGTH` | `dirs.js` | direction tables (offsets are `{dx, dy, dz}`, 1-based) |
| `materialFor`, `kitFor`, `fillFor` | `terrain.js` | terrain names to materials, kits and fills |
| `importMudlet(map, doc)`, `exportMudlet(map)` | `mudlet.js` | Mudlet JSON map format |
| `FILE`, `BACKUP`, `saveText(map)`, `loadSaved(read, warn)` | `persist.js` (format and load only) | `map.json`, `map.prev.json`; `read(name)` returns text or nil |
| `parseSpeedwalk(text, max)` | `speedwalk.js` | `{ steps = {...} }` or `{ error = msg }` |
| `jsonEncode(v)`, `jsonDecode(text)` | `JSON.stringify` / `JSON.parse` | JSON with JavaScript's output and key order |
| `FORMAT`, `DOOR` | same | format number and door states |

Tables built for the library must be written with `jsobj` (`J.object`, `J.array`, `J.set`, `J.of(k, v, ...)`),
because key order is kept by the library. Keys that hold null are written with `J.set(t, k, nil)` or `J.of`.

## Tests

Each test file is a port of one JavaScript test file (`json.test.lua` and `roundtrip.test.lua` are additions).
Run from the repository root, one file at a time (each exits 1 on failure):

```
lua waypoint-mapper/lua/tests/json.test.lua
lua waypoint-mapper/lua/tests/mush.test.lua
lua waypoint-mapper/lua/tests/path.test.lua
lua waypoint-mapper/lua/tests/place.test.lua
lua waypoint-mapper/lua/tests/store.test.lua
lua waypoint-mapper/lua/tests/sim.test.lua
lua waypoint-mapper/lua/tests/roundtrip.test.lua
```

LuaJIT (Lua 5.1 semantics) runs the same files with `luajit` in place of `lua`. The JavaScript suite is unchanged:
`cd waypoint-mapper && npm test`.

Fixtures in `tests/fixtures/`:
- `js-saved-map.json`: `MapData.toText()` from `lib/mapdata.js` for a map that uses every field.
- `js-saved-map-whole.json`: `JSON.stringify(toJSON())` of the same map.
- `evennia-tour.rooms.json`, `evennia-tour-no-coordinates.rooms.json`: the room snapshots `layout-core`'s normaliser
  produced while replaying `sim/*.gmcp.json` (one per room change, in order). They were dumped by a node script that
  called `reduce` from `layout-core/files/lib/layout-core.js` and wrote `JSON.parse(JSON.stringify(model.room))`.

## Differences from the JavaScript

- **Null is nil.** A key set to null is kept in its place and written as `null`. Null and absent cannot be told apart
  when a value is only read. A null `area` is read as `""`.
- **Key order.** Objects keep their insertion order and integer-like keys come first, as in JavaScript. Keys added by
  plain assignment (not `J.set`) still work but are listed last, sorted.
- **`size` is a method.** `map:size()`.
- **Case.** `toLowerCase` is ASCII-only here, so `find` and exit matching ignore case for A to Z only.
  `trim` removes ASCII whitespace only.
- **Sorting.** `Array.prototype.sort` is stable; the library's sorts are stable too (`jsobj.sort`).
- **Shared empty objects.** JavaScript shares one frozen empty `flags` and `data`; here each room has its own.
  The output is the same.
- **Numbers.** Shortest round-trip digits and JavaScript's exponent rules (verified against node for the cases in
  `tests/json.test.lua`). A colour component that is not an integer is not printed as JavaScript prints it
  (`string.format("%x")` rejects it).
- **Arrays with null elements.** A `null` inside a JSON array is read as a hole; the rest of the array keeps its
  place, but the length of that array is not reliable.
- **Tests.** The Lua tests for the walker, the scene and the GMCP normaliser cases are not ported (see below). The
  sim tours replay the snapshots in `tests/fixtures/` instead of the GMCP messages.
- **Speed.** A 200,000-room Mudlet import takes about 16 s under `lua` 5.5 (the test has no time limit). A 50,176-room
  build and route takes about 2.5 s.

Verified identical to the JavaScript, byte for byte or step for step: the saved file and Mudlet export of both tours,
all 300 routes between the first ten rooms and every room of the evennia tour, and a 1,500-call random tracker
script (351 rooms) with the relayout that follows it.

## Not ported (host-facing or outside the data layer)

- `main.js`, `lib/ui.js`, `lib/scene.js`, `lib/walker.js`: the window, the timers and the drawing. They stay in JavaScript.
- `lib/persist.js`: the file reads and writes, the save timer and the write-after-burst rule. This port gives the
  file names, the text to write (`saveText`) and the load rule with the previous save as fallback (`loadSaved`).
  The host must call `read` and `write` itself.
- The walker tests and the scene tests in `tests/path.test.js` and `tests/mush.test.js`: they test `walker.js` and
  `scene.js`.
- The GMCP `Room.Info` and MSDP `ROOM` tests in `tests/mush.test.js`: they test `layout-core`, which is a separate package.
  The Lua side receives the normalised room (`seen`) that the tracker takes.
- The autosave timer test in `tests/store.test.js`: its load and fallback part is ported; the timer is not.

To port the rest: `walker.lua` needs a `send` and a `timer` supplied by the host (the walker's `start`, `arrived`,
`failed` and `walking` as pure state transitions with the timer as a callback); `scene.lua` is pure geometry over
`map` and can be ported as is; the host supplies the save timer and the file access, and calls `saveText` and
`loadSaved`.
