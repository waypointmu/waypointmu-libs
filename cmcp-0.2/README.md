# cmcp-0.2

The CMCP 0.2 client extension: it speaks the CMCP 0.2 wire protocol (gate `Cobra 2`) and draws the
game's layout packs through the window manager, written only against the public `wpmu.*` API
(waypointmu docs/design/09-cmcp-0.3.md part 7). Per ruling R6 it is a script library installed
next to the binary, never compiled into it; waypointmu starts it per world with
`js.Runtime.LoadExtension("cmcp-0.2", ...)`. Needs API version 4, from waypointmu v0.0.31 on
(`gmcp.send` keeps the script's own JSON, `wm.theme.get` reports the player's theme; on an older
host the Hello's members go out sorted).

Status: released, 0.2.0 (`owner.json`, signed with the registry key). `extension.json` is the extension's
manifest (docs/design/09); it stays outside `files/`, because a `.wpk` writes its own
`manifest.json` first and may not carry a second one.

## Layout

| src/ | |
|---|---|
| `model.ts` | negotiation, definitions, scopes, contexts, layouts, presentation, levels and live data (RFC 7386 merge, seq/resync): a port of the cmcp repository's `tools/cmcp_ref2.py` |
| `core.ts` | the client state machine: Server/Hello/Welcome/Bye, definition and pack transfer (URL or inline base64 chunks, sha256-checked), the command catalogue, argument checks, rate limits, `Cobra.Cmd` and replies, `Context.Close`, events and sound |
| `layout.ts` | layout packs to widget trees: `cmcp.*` widgets, fallbacks, boxes, bindings in the native `=cmcp:` dialect, pack validation |
| `view.ts` | the active screen context becomes the `cmcp` screen, framed by the theme's chrome (title band, status strip, the console's screens as the nav column, notices); the game text goes where the screen's textport is; on a terminal only the main screen is drawn, elsewhere other contexts dock or float; pack actions (`cmd`, `set`, `sound`, `show`) |
| `themes.ts` | the CMCP reference themes (tng, klingon, romulan, ferengi) as window-manager themes extending LCARS; the ship's suggested theme is shown unless the player chose one |
| `index.ts` | `start`/`stop`: claims `Cobra`, `Sound` and the definition's data packages, declares the gate, registers the themes, follows the `cmcp.show` event (the host's `/cmcp screen`) |
| `wpmu.d.ts` | the parts of the wpmu API used |

## Same bytes as wpmu's built-in client

A game sees the same messages from this extension as from wpmu's native Go client, byte for byte
(wpmu's parity test replays a recorded session through both and compares what each sent):

* `Cobra.Hello` has the CMCP Go SDK's member order (proto, client, max, render, widgets, themes,
  theme, audio, packs, defs) and leaves empty members out as it does. The client is the host
  application (`display().Client`: name and version), not this library. On a terminal it announces
  `render {kind: "cell", fps: 4, surfaces: ["screen", "panel"]}`, no optional widgets (a pack's
  `scope` and `joystick` fall back to radar and helm-controls), the themes it draws and the player's
  theme (`plain` when the player chose none), and `max` 65536. No audio is claimed.
* `Cobra.Cmd` arguments are sent with their members sorted (as Go encodes a map), whatever order a
  pack wrote them in.
* The gate: wpmu holds `Cobra 2` for the extension from the start, so it is in `Core.Supports.Set`;
  the extension's own `supports.add` is then already advertised and sends nothing.

## Build and test

    make cmcp-0.2         # -> cmcp-0.2/files/cmcp-0.2.js (esbuild Go API, no Node)
    tsc -p cmcp-0.2       # strict type check (optional; needs TypeScript)

waypointmu's `lang/js` tests run a pinned copy of the bundle: every model check of the cmcp
`conformance/v2` vectors (`TestCMCP02Conformance`), a whole session from the gate to a command
reply (`TestCMCP02Session`) and the exact Hello bytes on a terminal (`TestCMCP02HelloBytes`). Copy
`files/cmcp-0.2.js` to `waypointmu/lang/js/testdata/libs/cmcp-0.2/` and to
`wpmu/testdata/libs/cmcp-0.2/` (and its `script-libs.sum`) after changing the source.

Data packages are game-defined: for each one its definition lists, the extension asks with
`wpmu.perm.request("gmcp:<Package>")`; a package under another one of the definition's
(`Space.Power.Group` under `Space.Power`) comes with that one's claim. The host grants a built-in
extension the packages its game's definition declares automatically, for that world only and only
while CMCP is on there (wpmu records them as automatic session grants and revokes them when CMCP is
switched off); a package that is refused is logged and skipped.
