# layout-core

The JavaScript library shared by the default map, widgets, chat-windows and layout packages.
It turns what a game sends over GMCP (and MSDP) into one model, keeps that model per world, and
answers whether a default package should stand aside on a GMCP+ world. It opens no windows and
asks for no permissions.

Version 0.1.0. Licence: GPL-3.0-or-later. Language: js.

## Using it

Declare it on the entry that needs it and import it by name:

```json
"entries": [ { "lang": "js", "file": "main.js", "priority": 1,
               "libraries": [ { "id": "layout-core", "version": "^0.1" } ] } ]
```

```js
import { createStore, shouldYield, onYieldChange } from "layout-core";

export function start() {
  const store = createStore();
  store.on("vitals", (v) => draw(v.hp, v.maxHp));
  store.onMessage((msg) => addLine(msg.channel, msg.from, msg.text));
  store.start();

  if (shouldYield("vitals")) hide();
  onYieldChange("vitals", (yields) => (yields ? hide() : show()));
}
```

Permissions: listening and reading need none. The override of the yield helper uses the package's
own `wpmu.store.kv`. Asking a game for modules (`wpmu.gmcp.supports.add`) is left to the package,
which declares `gmcp:supports`; `supportsFor()` gives the entries.

## The model

Unknown numbers are `null`, unknown text is `""` or `null` as typed below. Room and item ids are
strings. Whatever a game sends beyond the named fields is kept under `extra` (keys lowercased,
numeric strings as numbers). Treat every value as read-only: an update replaces objects.

| Role | Value |
|---|---|
| `room` | `null` until a room is known, else `{ id: string\|null, name, area, x, y, z: number\|null, terrain, environment, exits, details: string[], extra }` |
| `room.exits` | `{ [dir]: { to: string\|null, door: boolean, locked: boolean, closed: boolean, name?: string, flags?: string[] } }`; `dir` is `n ne e se s sw w nw u d in out`, or the game's own name for a special exit |
| `vitals` | `{ hp, maxHp, mp, maxMp, mv, maxMv: number\|null, extra }`; `mp` is mana (or guild points), `mv` is moves (or endurance) |
| `status` | `{ name: string\|null, level: number\|null, class, race, position, enemy: string\|null, enemyPct: number\|null, extra }` |
| `items` | `{ inv: Item[], room: Item[], containers: { [containerId]: Item[] } }`, `Item = { id, name, icon: string\|null, attrib: string }` |
| `players` | `{ name, fullname }[]`, the players in the room |
| `group` | `{ name: string\|null, leader: string\|null, members: { name, hp, maxHp, mp, maxMp, mv, maxMv, level: number\|null, here: boolean\|null, extra }[] }` |
| `chat` | `{ channels: { name, caption, command: string\|null }[], messages: { seq, channel, from: string\|null, text }[], seq }`; channels are those listed plus those heard; `messages` holds the newest `chatLimit`; `text` may contain ANSI (`stripAnsi` removes it, `ansiRuns` turns it into styled pieces); a `tell Someone` channel is `tell` |

Some `extra` keys with a fixed meaning: `room.extra.coordArea` (the game's numeric map or area
index), `room.extra.continent` with `areaX`/`areaY` (Aardwolf: outside a continent the coordinates
place the area, so `x`/`y` stay null), `room.extra.map` and `room.extra.writtenmap` (text maps).

## What is read

GMCP names and keys are matched without regard to case.

| Role | GMCP | MSDP |
|---|---|---|
| room | `Room.Info`, `Room.UpdateExits`, `Room.Map`, `Room.WrittenMap` | `ROOM` table; `ROOM_VNUM`, `ROOM_NAME`, `AREA_NAME`, `ROOM_TERRAIN`, `ROOM_EXITS` |
| vitals | `Char.Vitals` (partial updates merge), `Char.MaxStats` | `HEALTH`, `MANA`, `MOVEMENT` and their `_MAX` |
| status | `Char.Status`, `Char.Base`, `Char.Name`, `Char.Info`, `Char.Stats`, `Char.Worth` | `CHARACTER_NAME`, `LEVEL`, `CLASS`, `RACE`, `OPPONENT_*`, `EXPERIENCE*`, `ALIGNMENT`, `MONEY`, `AFFECTS` |
| items | `Char.Items.List/Add/Remove/Update` | |
| players | `Room.Players`, `Room.AddPlayer`, `Room.RemovePlayer` | |
| group | `Group`, `Group.Info`, `Char.Group`, `Char.Group.List`, `Party.Info` | |
| chat | `Comm.Channel.Text`, `Comm.Channel.List`, `Comm.Channel` | |

## Dialects

One normaliser reads all the shapes; `model.dialect` says which family was recognised
(`generic` until a message identifies one), and `PROFILES` / `supportsFor(dialect)` say what to
ask each family for.

| Dialect | Recognised by | Where the shapes come from |
|---|---|---|
| `aardwolf` | `coord.cont`, `char.maxstats`, `comm.channel` with `chan`/`msg`, `group` members with `info` | the game's public wiki, `aardwolf.com/wiki/index.php/Clients/GMCP` |
| `ire` | `coords` string, `Char.Vitals` with string values and `ep`/`wp` | the public page `nexus.ironrealms.com/GMCP`. Not checked against a live game |
| `discworld` | `room.writtenmap`, `gp`/`burden` in vitals, `identifier` in `room.info` | **Assumed.** The game's help page lists the messages and what they carry, but no key names |
| `generic` | anything else | our Evennia demo world; exit objects with `flags` as on `mume.org/help/gmcp_room`; `Group.Info` and `Party.Info` are assumed |
| `msdp` | MSDP variables | `tintin.mudhalla.net/protocols/msdp`; the flat `ROOM_*` / `AREA_NAME` variables are assumed |

Every case in `fixtures/<dialect>/*.json` has a `source` line saying whether it is documented or assumed.

## API

```ts
// Store: one per world (a world package's realm belongs to one world)
createStore(opts?: { chatLimit?: number; pollMs?: number; host?: Host }): Store
store.start(); store.stop();
store.model(): Model
store.get(role): Model[role]
store.on(role, (value, model) => void): () => void   // called at once, then on change; returns unsubscribe
store.onMessage((message, model) => void): () => void // once per new channel message
store.feed(name, data): Role[]                        // apply one GMCP message by hand
store.feedMsdp(vars): Role[]                          // apply MSDP variables by hand
store.reset()                                         // also done on "connect"; chat history stays

// Pure normaliser (no host needed)
createModel(): Model
reduce(model, name, data, { chatLimit? }?): { model, changed: Role[], chat: ChatMessage[] }
reduceMsdp(model, vars): { model, changed, chat }
resetSession(model): Model
MESSAGES: string[]      // lowercased GMCP names that are read
ROLES: Role[]

// Dialects
PROFILES: Profile[]
detectGmcp(lowercasedName, data): Dialect | null
supportsFor(dialect?): string[]   // Core.Supports entries

// Yield to GMCP+
shouldYield(role: string): boolean
onYieldChange(role: string, (yields: boolean) => void): () => void
defaultYielder(): Yielder         // .override(), .setOverride(on), .ready, .stop()
createYielder(host?): Yielder

// Helpers
stripAnsi(text): string           // colour codes and other terminal sequences out
ansiRuns(text): Run[]            // SGR colour codes as styled pieces; [] when the text has no colour
direction(exitName): string
version: string
```

`stripAnsi` and `ansiRuns` read a real ESC and also the characters a body can arrive with in its place:
U+FFFD, U+FFFC, U+241B, the 8-bit CSI U+009B, and the literal text `\u001b`, `\x1b`, `\033`, `\e`
and `^[`. A stand-in counts only in front of a colour sequence (`[1;34m`); a bare `[1;34m` is text.
OSC (`ESC ] ... BEL`) and simple `ESC x` sequences are dropped too.

`ansiRuns(text)` returns `{ text, fg?, bg?, bold?, dim?, italic?, underline?, inverse? }[]`. `fg` and
`bg` are a palette index 0-255 or `"#rrggbb"`; an omitted one is the default colour. SGR handled: 0, 1,
2, 3, 4, 7, 22, 23, 24, 27, 30-37, 90-97, 40-47, 100-107, 39, 49, 38/48 with `;5;n` and `;2;r;g;b`.
The runs' text joined equals `stripAnsi(text)`. Plain text gives `[]`, so it costs nothing.

`shouldYield(role)` is true when `wpmu.world.gplus()` reports `active` and either a `layout` is
assigned or `views` contains that role, and the player has not set "use my layout anyway"
(`defaultYielder().setOverride(true)`, kept in the calling package's storage for this world). On a
host without `wpmu.world.gplus` it is always false. It re-reads on the event `gplus.changed`.
The override is per package and world, because a library has the storage of the package that uses it.

## Widget templates (0.1.5)

The layout XML behind `cairn.widget.log/text/bars/list/buttons` (cairn-js and cairn-lua), so no caller writes XML by
hand. Pure functions, no host and no window; the same parts the packages use (style roles, bindings, accessible
labels), theme tokens only (a bar's `colour` is the name of a style role such as `mana`, never a colour value).

```ts
import { widgetXml, widgetDoc, layoutId, dataName, windowId } from "layout-core";
widgetXml("bars", { id: "my-vitals", title: "Vitals", dock: "left", bars: [{ id: "hp", label: "HP" }] }); // layout XML
widgetDoc("bars", spec);   // the data document its `{@CW_my-vitals:...}` bindings read (publish it as `dataName(id)`)
```

Kinds: `log`, `text`, `bars`, `list`, `buttons` (`WIDGET_KINDS`). Bad ids, roles, colours, columns and buttons throw
`WidgetSpecError` (`code: "BAD_OPTION"`). The cairn libraries cannot import layout-core (cairn is below it), so each
carries a transcription of these functions, tested byte for byte against `tests/golden/widget-templates.json`
(regenerate with `UPDATE=1 node --test tests/widgets.test.ts`). Nothing that packages import changed.

## How the store listens

- `wpmu.gmcp.on` for `Room`, `Char`, `Comm`, `Group`, `Party` (in Title, lower and UPPER case, since
  event names are case-sensitive), then `wpmu.gmcp.get` for the body.
- Until the first such event arrives it also reads `wpmu.gmcp.tree()` every `pollMs` (250 ms). This
  is for hosts that keep the tree but raise no `gmcp.*` events, which is the desktop client today.
  While polling, two messages of one name inside one interval are seen as the last one only, so
  chat lines can be missed until the host raises the events.
- If the host gains `wpmu.msdp.on(fn)` / `wpmu.msdp.get()`, the store uses them. Until then MSDP
  reaches the model only through `store.feedMsdp`.

## Developing

```sh
node --test 'tests/*.test.ts'   # fixtures, store, yield (node 22.18+, no install)
tsc -p tsconfig.json            # type check
tools/build.sh                  # files/lib/layout-core.js (bun)
tests/engine/run.sh             # the built file in the engine's go-quickjs, all GMCP fixtures
```
