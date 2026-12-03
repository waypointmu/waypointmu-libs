# cmcp-0.2

The CMCP 0.2 client extension: it speaks the CMCP 0.2 wire protocol (gate `Cobra 2`) and draws the
game's layout packs through the window manager, written only against the public `wpmu.*` API
(waypointmu docs/design/09-cmcp-0.3.md part 7). Per ruling R6 it is a script library installed
next to the binary, never compiled into it; waypointmu starts it per world with
`js.Runtime.LoadExtension("cmcp-0.2", ...)`. Needs API version 3.

Status: built, not yet released (no `.wpk`).

## Layout

| src/ | |
|---|---|
| `model.ts` | negotiation, definitions, scopes, contexts, layouts, presentation, levels and live data (RFC 7386 merge, seq/resync): a port of the cmcp repository's `tools/cmcp_ref2.py` |
| `core.ts` | the client state machine: Server/Hello/Welcome/Bye, definition and pack transfer (URL or inline base64 chunks, sha256-checked), the command catalogue, argument checks, rate limits, `Cobra.Cmd` and replies, `Context.Close`, events and sound |
| `layout.ts` | layout packs to widget trees: `cmcp.*` widgets, fallbacks, boxes, bindings in the native `=cmcp:` dialect, pack validation |
| `view.ts` | the active screen context becomes the `cmcp` screen (pack screen tiled above the game text), other contexts dock or float; pack actions (`cmd`, `set`, `sound`, `show`) |
| `index.ts` | `start`/`stop`: claims `Cobra`, `Sound` and the definition's data packages, declares the gate |
| `wpmu.d.ts` | the parts of the wpmu API used |

## Build and test

    make cmcp-0.2         # -> cmcp-0.2/files/cmcp-0.2.js (esbuild Go API, no Node)
    tsc -p cmcp-0.2       # strict type check (optional; needs TypeScript)

waypointmu's `lang/js` tests run a pinned copy of the bundle: every model check of the cmcp
`conformance/v2` vectors (`TestCMCP02Conformance`), and a whole session from the gate to a command
reply (`TestCMCP02Session`). Copy `files/cmcp-0.2.js` to `waypointmu/lang/js/testdata/libs/cmcp-0.2/`
after changing the source.

Data packages are game-defined: for each one its definition lists, the extension asks with
`wpmu.perm.request("gmcp:<Package>")`. The host grants a built-in extension the packages its game's
definition declares automatically, for that world only and only while CMCP is on there (wpmu
records them as automatic session grants and revokes them when CMCP is switched off); a package that
is refused is logged and skipped.
