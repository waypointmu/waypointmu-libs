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
- Colour: the message text is stored and matched plain, and its colour codes (a real ESC, or the characters one can arrive as,
  such as U+FFFD or U+241B) are kept as `runs` on the messages-log row: `{ text, fg?, bg?, bold?, ... }[]` that join to the
  row's `text`. Only messages that have colour keep runs (at most 32 pieces, 600 characters). A client that does not
  draw `runs` shows the plain text.
- On a game the engine detects as a MUSH (`wpmu.session.gameType()` family `mush`: PennMUSH, CobraMUSH, TinyMUX, ...), the
  `tell` channel is labelled **page**. Its id stays `tell`, so saved history and mutes carry over. Other games, and a
  client without the call, keep **tell**. The call needs no permission.
- **Pages and whispers from text.** On a MUSH-family game (and as an opt-in elsewhere: the **Capture pages from text**
  button on the page tab cycles auto / on / off, kept per world) a trigger reads ordinary game lines and files pages and
  whispers into the same `tell` channel as GMCP tells, labelled **page**. It captures the speaker, the text and the direction
  (incoming or outgoing: `You paged X with '...'` shows in the tab as sent), with the line's colour kept. The patterns are
  data: seven defaults from CobraMUSH's `speech.c`/`bsd.c` (`X pages: ...`, `X (alias) pages: ...`, `From afar, X ...`,
  `Long distance to X: ...`, `You paged X with '...'`, `X whispers: ...`, `X whispers, "..."`, `You whisper, "..." to X.`).
  Edit them in the page tab's pattern box: `in <regex>`, `out <regex>`, `remove <n>`, `list`; **Reset page patterns**
  restores the defaults. Each is a regex with named parts `(?<from>)`, `(?<to>)`, `(?<text>)` (`text` required), at most
  200 characters and 12 patterns, no back references or nested repeats; only lines with a page/whisper word are tried,
  lines over 1,000 characters are skipped and at most 40 lines a second are matched. A page that also arrives over GMCP
  within two seconds is kept once. Pattern settings are kept per world in `wpmu.store.kv` (`chat.pages`).
- **Replying to a page.** On a MUSH the page channel sends `page <name>=<text>` by default (elsewhere it asks how, as for
  any channel; a command containing `<name>` has it replaced). The name is the **To:** box, else the last person who
  paged you. With **Hide from main text** on, a captured line is removed from the main text (it is exactly the line
  that matched).
- Steps aside when a GMCP+ world shows its own chat (layout-core's `shouldYield("chat")`); hiding lines stops too.

Permissions: `lines`, to hide those lines; `send`, for the line you speak on. It sends nothing else.

## Files

| Path | What it is |
|---|---|
| `widgets/chat.layout.xml` | What the widget looks like, in every client: parts, bindings and style roles |
| `scripts/js/main.js` | Loads the layout and answers its buttons |
| `scripts/js/view.js` | What the layout's bindings read, with each row's `runs` (no host calls) |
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
