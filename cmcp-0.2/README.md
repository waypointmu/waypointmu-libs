# cmcp-0.2

The CMCP 0.2 presentation: it draws a game's CMCP 0.2 interface (the definition and its JSON
layout packs) as widget trees, over the engine's CMCP protocol core. Since 0.4.0 the protocol
(handshake, scopes, contexts, live data with merge patches and resync, definition and pack
transfers with their checks, commands) is the engine's (waypointmu `cmcp`, owner ruling R7,
docs/design/09-cmcp-0.3.md part 7); this library reads that state through `wpmu.cmcp.*` and never
applies a protocol rule. It is written only against the public `wpmu.*` API. Per ruling R6 it is a
script library installed next to the binary, never compiled into it; a host starts it per world
with `js.Runtime.LoadExtension("cmcp-0.2", ...)`. Needs API version 5 (waypointmu v0.0.41 on).

Status: released, 0.4.0 (`owner.json`, signed with the registry key). `extension.json` is the
extension's manifest (docs/design/09); it stays outside `files/`, because a `.wpk` writes its own
`manifest.json` first and may not carry a second one. Permissions: `gmcp:Cobra` (its pack
actions send verbs through `wpmu.cmcp.cmd`) and `ui:world`.

## Layout

| src/ | |
|---|---|
| `state.ts` | the engine core as this library reads it: `wpmu.cmcp.state()` (the context stack with effective layouts and surfaces, the active context, scopes, the definition's context types and layout packs, held packs, alert, notice), `wpmu.cmcp.data`, the verified packs (`wpmu.cmcp.pack`, parsed once each) and commands through `wpmu.cmcp.cmd` |
| `layout.ts` | layout packs to widget trees: `cmcp.*` widgets, fallbacks, boxes, bindings in the native `=cmcp:` dialect (evaluated by the host against the core's `cmcp` data root), each node's class layout and actions |
| `view.ts` | the active screen context becomes the `cmcp` screen, framed by the theme's chrome (title band, status strip, the console's screens as the nav column, notices); the game text goes where the screen's textport is; on a terminal only the main screen is drawn, elsewhere other contexts dock or float; pack actions (`cmd`, `set`, `sound`, `show`) |
| `host.ts` | for a host that draws the screen with its own cell renderer (wpmu): mounts the screen the host chose (`cmcp.mount`, with its `$ctx`) as a window, reports each node's layout metadata (`cmcp.screen`), keeps the screen's `$ui` and runs the pack's actions for the host's widget events |
| `themes.ts` | the CMCP reference themes (tng, klingon, romulan, ferengi) as window-manager themes extending LCARS; the ship's suggested theme is shown unless the player chose one |
| `index.ts` | `start`/`stop`: follows the core's events (`change`, `data`, `sound`, `event`, `echo`), registers the themes, follows `cmcp.show` (the host's `/cmcp screen`) and the host-drawn requests |
| `wpmu.d.ts` | the parts of the wpmu API used |

## A host that draws the screen itself

A host with a CMCP cell renderer of its own (wpmu draws with waypointmu `front/tui/cmcpcell`)
raises `cmcp.host` once the extension has loaded. The host reads the protocol state from the
engine core directly, chooses the screen, and asks this extension to mount it (`cmcp.mount` with a
layout id, `$ctx` and, for a screen the host holds itself such as a built-in `std.*` screen, its
tree); `translate` makes every pack node a ui node as the SDK's `pack.BindNode` binds it (the
widget by the fallback rule, the `layout.cell` hint with its `order`, `order: 0` included, and
`hidden`, children in the class order) and reports each node's path, widget, layout, order and
actions (`cmcp.screen`). Widget events from the host run the pack's actions here (`cmd` through
the core, `set` of `ui.*` keys, `sound`; `show` goes back as `cmcp.override`). The host also sends
`cmcp.ctx` (the active context changed) and `cmcp.uiset`. wpmu's parity test compares this
presentation with its built-in Go screens over the same core, field for field and cell for cell,
at every step of a recorded session, and both with the goldens recorded before the protocol moved
into the engine.

Without `cmcp.host` (a front end that draws through the window manager, such as the WaypointMU
Client) the extension frames the screen itself (`view.ts`).

## Build and test

    make cmcp-0.2         # -> cmcp-0.2/files/cmcp-0.2.js (esbuild Go API, no Node)
    tsc -p cmcp-0.2       # strict type check (optional; needs TypeScript)

waypointmu's `lang/js` tests run a pinned copy of the bundle over the engine core: a whole session
from the gate to a command reply (`TestCMCP02Session`). The core itself runs the cmcp
`conformance/v2` vectors (waypointmu `cmcp`). Copy `files/cmcp-0.2.js` to
`waypointmu/lang/js/testdata/libs/cmcp-0.2/` and to `wpmu/testdata/libs/cmcp-0.2/` (and its
`script-libs.sum`) after changing the source.
