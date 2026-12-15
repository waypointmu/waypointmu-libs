# Waypoint Chat (`waypointmu/waypoint-chat`)

A world package in JavaScript: the game's channels in one window, from GMCP `Comm.Channel.List` and `Comm.Channel.Text`.

- Hidden until the game sends a channel or a channel message.
- A tab for All and one for each channel the game lists or speaks on. Tabs count unread messages; lines carry the time.
- **Mute** takes a channel out of All and stops its count. **Own window** opens the channel in a floating window of its own.
- **Hide from main text** hides a game line only when it is exactly the text of a message that arrived over GMCP on that
  channel in the last two seconds, once per message. Anything else is shown, including a line that arrives before its
  GMCP message or that the game words differently.
- History (the newest 1,000 messages), mutes and hidden channels are kept per world in `wpmu.store.kv`.
- Steps aside when a GMCP+ world shows its own chat (layout-core's `shouldYield("chat")`); hiding lines stops too.

Permission: `lines`, to hide those lines. It sends nothing to the game.

## Files

| Path | What it is |
|---|---|
| `scripts/js/main.js` | The windows |
| `scripts/js/history.js` | History, unread, mutes and the line matcher (no host calls) |
| `scripts/js/look.js` | Colours from the client theme |
| `sim/channels.gmcp.json` | A timeline for Studio's simulator, with the matching game lines |

There is no build step: the sources are what ships. It needs `cairn` (built into the client) and `layout-core`.

## Trying and testing

```sh
node --test tests/*.test.mjs     # unit tests, no install
tests/engine/run.sh              # loads the package in the engine's go-quickjs and feeds it GMCP
tools/studio-preview.sh          # a copy that Studio's Run panel can open (see the script)
```

## Not done yet

- A pop-out is a window inside the client; OS windows for packages are a platform hook still to come.
- No sending from the window, and no text-pattern fallback for games without GMCP chat.
- Colour in messages is not kept (ANSI is stripped).
