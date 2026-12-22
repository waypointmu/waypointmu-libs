# help

WaypointMU's help: the topics both clients show (wpmu's `/help` and the WaypointMU Client's help window), one body of content edited
here and rendered by each front end in its own way. The code that reads it (parser, front-end and version filter, renderer, terminal
pages, search, wiki) is the Go module `github.com/waypointmu/waypointmu/help`; it embeds none of this (ruling R6).

| | |
|---|---|
| Contents | `files/topics/*.md` (one topic per file), `files/tf-manual-topics.txt` (TinyFugue's manual topic names, names only) |
| Our version | see `owner.json`; the minor version goes up whenever a command or setting is added or changed |
| Licence | GPL-3.0-or-later |
| Coverage | `TF-COVERAGE.md`: every TinyFugue manual name and the topic of ours it finds |

Releases are never edited: a fix is a new version. `make pack LIB=help VERSION=x.y.z` builds `dist/help-x.y.z.wpk`; the owner releases
and signs it (`make release`).

## Installing and versions

- **Installed like tf-lib.** The installers place the package beside the program (`share/waypointmu/libs/help`); otherwise each client
  offers it at first start with its other start libraries and installs it into the shared libraries folder (`~/.wpmu/libs`). The normal
  library update check updates it. A client without it says one line: `Help is not installed: /lib install help`.
- **One package for every client version.** Versions are per topic, not per package. A topic may carry `since: wpmu 0.2.0` (the first
  version that has what it describes) and `until: wpmu 0.5.0` (the version that removed it); a client shows a topic when
  since <= its version < until, for its own name only. Most topics carry neither. A topic for some front ends only says so with `only:`; the client names are `wpmu` (terminal, `tui`), `waypointmu-client` (desktop, `gui`), `waypointmu-web` (`web`) and `waypointmu-mobile` (`mobile`).
- **A floor, never a ceiling.** Each client requires a minimum help version: the first that documents all its commands (`>=` that
  version, in its library needs). Any newer help is accepted. Its every-command-has-a-page test runs against that minimum version, so a
  client cannot ship with help that lacks its commands; it raises the minimum when it adds a command.
- **Version bumps.** The minor version goes up whenever a topic for a new or changed command or setting is added; the patch version for
  corrections. Adding a front end name (a new `only:` value, block marker or client name) raises the minor version, because older loaders reject names they do not know.

## A topic file

```
---
title: /def                      # the page title, the wiki page name and a /help name
topics: /def, define             # more names /help answers to; the file name and the title always work
section: Commands                # the group in /help topics, the wiki sidebar and the client's help window
order: 100                       # position in the section (then by title)
only: tui                        # optional: front ends: tui (wpmu), gui (desktop), web, mobile; a list works: only: gui, web
since: wpmu 0.2.0                # optional: the first client version with this (wpmu, waypointmu-client, waypointmu-web, waypointmu-mobile; comma-separated)
until: wpmu 0.5.0                # optional: the client version that removed it
help: no                         # optional: wiki only (not shown by /help)
wiki: no                         # optional: /help only (not published to the wiki)
---
# /def

Text...
```

- The body starts with the `# Title` heading.
- **Names.** Commands are named with their slash (`/def`); functions with parentheses (`strlen()`). `/help def`, `/help /def`, `/help strlen`
  and `/help strlen()` all work. A name may belong to one topic only, except that a topic marked `only:` may take a name of a topic for
  both front ends: in its front end it wins (wpmu's short `newbie` page; the WaypointMU Client's `newbie` is the welcome page).
- **Links** are `[[Macros]]` or `[[how macros work|Macros]]` (text first, then the target: a title, a file name or any `topics:` name).
  Topics may also link to the names each client provides: `[[client]]` (the client's own overview), `[[keys]]` (its keyboard) and
  `[[install]]` (installing it). Every link must resolve for every client.
- **Markdown**: `#` / `##` / `###` headings, paragraphs, `*` and `1.` lists, `|` tables, fenced code blocks, `> ` quotes, `**bold**`,
  `` `code` `` and `[text](https://...)` links. No HTML except the front-end markers below, no images, no italics, no nested tables. Code
  lines stay under 72 columns (the terminal does not re-wrap them).
- The help describes the program, not its source: no repository paths, file names of source code or of these Markdown files, and no
  developer jargon. The tests list what they refuse.

## Front ends: one topic, two renderings

wpmu (`tui`) shows a topic as terminal pages of at most 20 lines, split where it renders: `/help def`, `/help def2`..., each ending with
"(continued in /help def2)". The WaypointMU Client (`gui`) shows the same topic as one scrolling page. So write topics whole, with
headings between their parts (a page breaks before a heading when it can), and never split a topic into files by hand.

- **Four front ends**: `tui` (wpmu, the terminal), `gui` (the WaypointMU Client, the desktop app), `web` (the web client) and `mobile`
  (the mobile client, coming). The web client does not borrow the desktop's pages: what is for `gui` is not shown on the web, and the
  other way round.
- **A whole topic for some front ends**: `only: tui`, `only: gui`, `only: web`, `only: mobile`, or a comma list such as `only: gui, web`
  in the front matter. wpmu's contents page (`help-main`) and its `newbie` page are `tui` topics, and so is everything only wpmu has
  (installing it, its screen and keys, `/restart`, `/attach`, the squatter, panels and canvases, its world form): wpmu compiles in no
  topics of its own and reads only this package. A page about the desktop client's native dialogs, menus, window layouts or local files
  is `gui`; a page about the web client's account, sign-in or cloud features is `web`. A page that applies to both the desktop and the
  web is left without `only:`, or says `only: gui, web`, or uses a block for each.
- **Part of a topic for some front ends**: an HTML comment on a line of its own starts a block (`<!-- tui -->`, `<!-- gui -->`,
  `<!-- web -->` or `<!-- mobile -->`), and `<!-- end -->` ends it. A block runs to the next marker; blocks do not nest. A plain Markdown
  viewer hides the markers (and shows every version); each client keeps only its own. A `<!-- gui -->` block is not shown on the web.

```
To open the world list,
<!-- tui -->
press Ctrl-O.
<!-- gui -->
choose World > Open in the menu.
<!-- web -->
use the World menu at the top of the page.
<!-- mobile -->
tap the menu button.
<!-- end -->
```

## Voice

- Write for a player who wants to get something done. Lead with what a command is for, then its syntax, then examples, then details.
- Our own words, always. WaypointMU's language is **TinyFugue-compatible**: say so where a command behaves exactly like TinyFugue's, and say
  plainly where it differs. Never copy or paraphrase TinyFugue's manual; write from what the program does. Do not credit TinyFugue's
  authors here: the TinyFugue copyright notice ships with the tf-lib library and `/help copyright` shows it.
- Examples are real: run them and show the output you got.
- When the clients differ, use a front-end block, or say which client: "wpmu" (the terminal client), "the WaypointMU Client" (the
  desktop app), "the web client" and "the mobile client".

## Command pages

```
# /name

One sentence: what it is for.

## Usage            (a code block: wpmu shows it first, under the title)

## Options          (a table: option, meaning)

## Examples

## Details          (rules, return value, edge cases)

## Compatibility    (TinyFugue-compatible, or how it differs)

## See also         ([[links]])
```

## Checking

The checks are the help module's tests, run against this folder:

```
cd waypointmu/help && WAYPOINTMU_HELP_DIR=/path/to/waypointmu-libs/help/files GOWORK=off go test ./...
```

They check, for every client (all four front ends, all versions): links, names, the content guards, that nothing for one front end reaches the
other, that every TinyFugue manual name finds a topic, and that every terminal page fits 20 lines of 78 columns. Each client's own tests
check that every command it has opens a page.
