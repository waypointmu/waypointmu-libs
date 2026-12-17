# Waypoint Chat (`waypointmu/waypoint-chat`)

A world package in JavaScript: the game's channels in one window, from GMCP `Comm.Channel.List` and `Comm.Channel.Text`.

- Hidden until the game sends a channel or a channel message.
- A tab for All and one for each channel the game lists or speaks on. Tabs count unread messages; lines carry the time.
- On each channel, a line to speak on it, sent with the command you gave under **Talk here with...**, else the command the
  game sent in `Comm.Channel.List` (saved, since games list them only on connect). With neither, it asks how; it never guesses.
- **Mute** takes a channel out of All and stops its count. **Own window** opens the channel in a floating window of its own.
- **Hide from main text** hides a game line only when it is exactly the text of a message that arrived over GMCP on that
  channel in the last two seconds, once per message. Anything else is shown, including a line that arrives before its
  GMCP message or that the game words differently.
- History (the newest 1,000 messages), mutes and hidden channels are kept per world in `wpmu.store.kv`.
- Steps aside when a GMCP+ world shows its own chat (layout-core's `shouldYield("chat")`); hiding lines stops too.

Permissions: `lines`, to hide those lines; `send`, for the line you speak on. It sends nothing else.

## Files

| Path | What it is |
|---|---|
| `widgets/chat.layout.xml` | What the widget looks like, in every client: parts, bindings and style roles |
| `scripts/js/main.js` | Loads the layout and answers its buttons |
| `scripts/js/view.js` | What the layout's bindings read (no host calls) |
| `scripts/js/history.js` | History, unread, mutes and the line matcher (no host calls) |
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
- In wpmu the line to speak on is drawn, but typing into a package's input needs wpmu work. No text-pattern fallback for games without GMCP chat.
- Colour in messages is not kept (ANSI is stripped).
