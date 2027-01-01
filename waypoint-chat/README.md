# Waypoint Chat (`c/waypointmu/waypoint-chat`)

A world package in JavaScript: the game's channels in one window, from GMCP `Comm.Channel.List` and `Comm.Channel.Text`.

- Hidden until the game sends a channel or a channel message.
- A tab for All and one for each channel the game lists or speaks on. Tabs count unread messages; lines carry the time.
- On each channel, a line to speak on it, sent with the command you gave under **Talk here with...**, else the command the
  game sent in `Comm.Channel.List` (saved, since games list them only on connect). With neither, it asks how; it never guesses.
- **Mute** takes a channel out of All and stops its count. **Own window** opens the channel in a floating window of its own.
- **Hide from main text** hides a game line only when it is exactly the text of a message that arrived over GMCP on that
  channel in the last two seconds, once per message. Anything else is shown, including a line that arrives before its
  GMCP message or that the game words differently.
- History (the newest 1,000 messages), mutes and hidden channels are kept per world in `wpmu.store.kv`. History is that of one session of the world: a disconnect, `/restart` or reconnect keeps it, but closing the world's tab (X) raises the engine's `forget` event (`api.on("forget")`, docs/guide/abi/events-and-triggers.md) and the window drops its lines, channels learned from them, unread counts and threads, in memory and in the store, so a world opened again starts empty. Mutes, hidden channels and the commands you set stay. Needs an engine that raises `forget`; an older one never does.
- Colour: the message text is stored and matched plain, and its colour codes (a real ESC, or the characters one can arrive as,
  such as U+FFFD or U+241B) are kept as `runs` on the messages-log row: `{ text, fg?, bg?, bold?, ... }[]` that join to the
  row's `text`. Only messages that have colour keep runs (at most 32 pieces, 600 characters). A client that does not
  draw `runs` shows the plain text.
- On a game the engine detects as a MUSH (`wpmu.session.gameType()` family `mush`: PennMUSH, CobraMUSH, TinyMUX, ...), the
  `tell` channel is labelled **page**. Its id stays `tell`, so saved history and mutes carry over. Other games, and a
  client without the call, keep **tell**. The call needs no permission.
  TinyMUX and RhostMUSH count too. While the type is not yet known the call is repeated (after 0.5 s, then less often, then
  every 15 s), and a known type is kept with the world's settings, so the next visit is labelled from the start (0.2.22).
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
- **Page forms per server (0.2.21).** The standard rules are in `data/chat-families.json`, taken from each server's
  source: `Name pages:`, `Name (a) pages:` and RhostMUSH's `Name(a) pages:`; multi-page `Name pages A and B:`,
  `(To: A and B) Name pages:` (RhostMUSH) and `To (A, B), Name pages:` (TinyMUX, TinyMUSH); the `From afar` pose
  pages of each; TinyMUX's curly quotes. A whisper shown as `Name whispers "text"` (RhostMUSH, TinyMUSH) is not
  taken, because a pose can print the same line.
- **Replying to a page.** On a MUSH the page channel sends `page <name>=<text>` by default (elsewhere it asks how, as for
  any channel; a command containing `<name>` has it replaced). The name is the **To:** box, else the last person who
  paged you. With **Hide from main text** on, a captured line is removed from the main text (it is exactly the line
  that matched).
- Steps aside when a GMCP+ world shows its own chat (layout-core's `shouldYield("chat")`); hiding lines stops too.

Permissions: `lines`, to hide those lines; `send`, for the line you speak on. It sends nothing else.

## Permissions

Besides `lines` and `send`, chat declares `waypointmu-engine/gmcp:Comm.Channel.List` (ask a CobraMUSH game for the full channel list) and `waypointmu-engine/gmcp:Comm.Channel.Redirect` (the opt-in redirect). The engine refuses a GMCP send a package of the standard has not declared. `scripts/check-packages.mjs` (run it before publishing) checks this for every package.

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

## The channel strip and Pages threads (0.2.5)

The window is laid out top down: a strip of a few channel tabs (All, favourites, the ones used or active most recently; five
by default, settable from the channel menu), the channel's name with a menu button (mute, own window, hide from main text,
talk-here command, favourite, text matching, how many tabs), the log taking all the spare height, and the composer at the
bottom. Every other channel is behind **More (N)**: a searchable list with unread counts and last activity, a star to make
a favourite and a mute switch. A channel that speaks while it is not a tab takes the least recently used slot (marked
"new"); unread pages always come forward. Keys: Ctrl/Cmd+1..9, Alt+Left/Right, and `/` for More. Favourites, recents and the
size are saved per world (`chat.strip`).

The direct-message tab is **Pages** in MUSH-family games (CobraMUSH, PennMUSH, TinyMUSH, TinyMUX, RhostMUSH) and **Tell**
elsewhere, from the world's game type (detected or set by the player); with no game type the text decides ("X pages:" or
"X tells you"). Its id stays `tell` so saved data survives. Under it, one thread per person (a group conversation per set of
people), most recent first, with unread badges; "Nveid (Nv)" and "Nv" are one person; replies go to the selected person.

### Chat in plain text (worlds without OOB chat)

OOB (GMCP Comm.Channel) is exact and always wins: a text line that also arrives as OOB is kept once, as the OOB copy.
For worlds without it, `data/chat-families.json` is the baked knowledge: families of regexes with named groups
(`channel`, `sender`, `text`, `recipient`, `others`, `alias`, `title`, `event`) and a kind (`channel`, `page-in`, `page-out`,
`page-note`). Add a family or pattern there; no code changes. Formats covered:

| Family | Channel lines | Pages and tells |
| --- | --- | --- |
| mush | `<Chan> Name says, "t"`, `<Chan> [Title] Name says,...`, `<Chan> Name poses`, `<Chan> Name has joined/left this channel.`, `[Chan] Name says, "t"` (TinyMUX, TinyMUSH, Rhost), `@cemit` forms, and `<X> ...`, `[X] ...`, `X: ...` only when X is a known channel | `Name pages: t`, `Nveid (Nv) pages: t`, `From afar, Name pages: t`, `Name pages you and A: t`, `You paged A, B with 't'`, `Long distance to Name: t`, `Long distance, Name poses`, whispers in and out, `Name is not connected.`, away/idle/not accepting replies |
| mud | `[Chan] Name: t`, `Name (Chan): t`, `Name gossips, 't'`, `Name tells the group, 't'`, `You gossip, 't'` | `Name tells you: t`, `You tell Name: t`, `You told Name 't'`, `Name whispers to you, 't'` |

Colour codes (ANSI, `%x`), timestamps and trailing blanks are looked through.

Setting (channel menu, "Text matching"): **auto** (standard for the game type, off once the game sends chat itself),
**standard**, **both** (standard + my patterns), **mine**, **off**. "My patterns" are edited in the box shown on the Pages tab
once Text matching is open: `channel|in|out|note <template or regex>` (a template is like `<{channel}> {sender} says, "{text}"`),
`test <line>` (what a line is and which pattern matched), `learn <line|n>` (make a pattern from a sample or from the
`unsorted` list of lines that looked like chat and matched nothing), `list`, `remove|on|off|up|down <n>`, `export`,
`import <json>`, `mode <m>`. Patterns are checked: length, no back references, no repeated group that repeats inside, and a
timing probe. Saved per world (`chat.know`).

### Decorations, titles and colours (0.2.10)

A game may decorate channel lines any way it likes (`(Directors)`, `<Public>`, `«~Director~»`, `=== BOARD ===`). The decoration is
not matched against the channel name: the line is read around the OOB `talker`. Everything before the speaker is the decoration plus the
speaker's chantitle; the decoration repeats and is learned per channel (`chat.decor`, with its colours), the title varies per speaker and is
kept and shown as its own part before the name. Lines with no speaker (emits, joins) use the learned decoration or the common prefix of the
channel's recent lines; when nothing can be told the whole line is shown and marked. The channel menu has Prefix: auto, whole line (show
everything) or custom, and Colours: keep, adapt, mono. Colours come from one parser (`scripts/js/colours.js`): ANSI 16/256/truecolor (both
separators), HTML/Pueblo/MXP markup (decoded, never passed on as markup) and mIRC codes; indices go through the client's theme palette as for the
main text. The All view hides the decoration (the badge says the channel). Pages: To appears only on All pages (or after "+" on a person's
thread, to start a group); a person's thread is fixed to them. Say on lists real channels only; "Page someone…" switches to Pages.

### Server notices (0.2.13)

The game's own announcements (`GAME: ... has connected`, shutdown and reboot notices) are never channel chat or pages: they stay in the main output. On CobraMUSH-family worlds a plain `Word: text` line is not a channel line (channels are `<Channel> ...` or `[Channel] ...`); the colon form is kept only for the mud family.

### Channel text styles, OOB worlds, and learning the channel list

Where a game sends its chat OOB (GMCP `Comm.Channel.*`), that data is exact and is all chat uses: no text matching of any kind decides channels,
speakers or pages there, and the player's own text patterns are off too. A world is OOB once any Comm.Channel data is seen (remembered per world,
so the next connect starts that way), and a CobraMUSH world is OOB by its game type from the moment of connect, for the whole session: it never
falls back to text, and it is not asked for a channel list. When a world turns out to be OOB, what text guessed before (channels, lines, page
threads, tabs, learned decorations) is dropped.

Without OOB chat, channel text is read per codebase. PennMUSH uses only `<Channel> ...`; TinyMUSH, TinyMUX and RhostMUSH the `[Channel] ...` forms;
an unknown MUSH type reads the angle form plus bracketed `says` lines. Plain game output such as the bulletin board (`Name (#4): 42 unread (...)`)
is never chat. A PennMUSH world is asked for its channel list silently on connect (read-only, one line, rate limited; the other families ask
first by default; Chat settings, "Asking the game", changes it) and again after the player's own join or leave. The learned list, kept per world,
is then the only set of channels text may attach to. Pages still come from text, since text is the only source of them in such a world.

CobraMUSH worlds are asked for their complete channel list over GMCP once the session is ready (`Comm.Channel.List`, answered like the one sent on connect:
name, caption and command per channel; allowed by the server after login). This needs the client's `cairn.gmcp.send`; where the host does not offer it
nothing is sent and a warning is logged (it never falls back to a text command). `Comm.Channel.Format` is left alone, because chat reads
`Comm.Channel.Text` as lines. Chat settings has "Channel lines only in Chat, not in the main text (CobraMUSH)" (shown only on a client whose cairn can send GMCP; the package asks for no GMCP permission until then), off by default: on, it sends
`Comm.Channel.Redirect true` (the server then sends channel lines only as chat messages for that connection; the setting ends with the connection),
and turning it off sends `false`.

PennMUSH channel text, from the server source (`src/extchat.c`; CobraMUSH differences noted, patterns in `data/chat-families.json`, family `penn`):

| What | Text | Source |
|---|---|---|
| speech | `<Chan> [Title ]Name says, "msg"` | channel_send 3880-3893 |
| pose / semipose | `<Chan> [Title ]Name msg` / `Name'smsg` | 3881-3887 |
| @cemit | `<Chan> msg` (no prefix with /silent) | 3871 |
| others join / leave | `<Chan> Name has joined|left this channel.` | 1279, 1300, 1368, 1406 |
| connect / disconnect | `<Chan> Name has connected|disconnected.` (combined: `<A | B> ...`, not handled) | 3171, bsd.c 5951, 6148 |
| you join / leave | `CHAT: You join|leave channel <Chan>.` | 1364, 1408 (CobraMUSH 1485, 1532) |
| joined / removed by someone | `CHAT: Name joins you to channel <Chan>.` / `removes you from` | 1272, 1303 |
| gag, mute, hide, combine, title | `You will no longer hear messages on channel <Chan>.` and kin | 2000-2126 |
| refusals | `CHAT: I don't recognize that channel.` and kin | 1337, 1344, 1512-1562 |
| not a member speaking | `To channel Chan: ...` / `Cemit to channel Chan: ...` | 3974 (CobraMUSH 1723, 1826) |

Your own join, leave and confirmations show as small notes on the channel (and stay in the main text); joins and leaves of others, and connects,
are events on channels already known and never make a channel. Not handled: a custom `@chatformat` or mogrifier (it changes the whole line),
combined connect lines, `Name'smsg` semipose told from a pose, and a speaker whose title has several words.

### How to talk on channels, and asking the game (0.2.12)

Enter always sends. A channel's talk command is, in order: what the player set, what the game's OOB list says, an alias learned from a
typed line (`+pub hello`, then a Public line carrying "hello") or from `comlist`, then the family default in `data/chat-families.json`:
`@chat <channel>=<message>` (PennMUSH, CobraMUSH, TinyMUSH), `+com <channel>=<message>` (RhostMUSH, its built-in comsys; aliases as
the fallback), aliases only for TinyMUX (`addcom <alias>=<channel>`, then `<alias> <message>`; `@cemit` needs channel control). A default or
learned command shows as a small "Talk with: ..." line with a Change button. "Chat settings..." (the channel menu, or Change) is a form stored
with the world: talk template, channel aliases (learned ones marked), page command, text matching mode, colours, and whether chat may
ask the game.

Asking the game is opt-in per world (Ask me first, Always, Never), read-only, one question at a time, at most one per 5 seconds and 20 per
hour. The preferred question is one line of softcode: `think WPMUPROBE:<id>:[iter(channels(%#,|),##:[cstatus(##,%#)]:[cusers(##)],|,|)]`
(PennMUSH and CobraMUSH: `channels(%#,|)` joined, `channels(|)` visible; TinyMUX: `channels(,|)`, `comalias(me,<channel>)`); the answer line is kept
out of the main text. If the game refuses (`#-1 ...`) the plain command (`@channel/list`, `@clist`, `comlist`, `+channel`, `who`) is run between
`WPMUBEGIN` and `WPMUEND` markers, and only lines that look like its answer are held back; after 3 seconds without an answer everything shows again.
Joined channels are the tabs; visible ones you have not joined are listed under "Channels you can join" with a Join button (`@channel/on`,
`+channel +<name>`, `addcom <alias>=<channel>` with a suggested alias); the channel menu has Leave channel. The data file says which queries
are verified against the reference sources and which are assumptions (`probes.verified` and `probes.verify`).
