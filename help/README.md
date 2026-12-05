# help

WaypointMU's help: the topics both clients show (wpmu's `/help` and the WaypointMU Client's help window), one body of content edited
here and rendered by each front end in its own way. The code that reads it (parser, front-end and version filter, renderer, terminal
pages, search, wiki) is the Go module `github.com/itsnotyoutoday/waypointmu/help`; it embeds none of this (ruling R6).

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
  since <= its version < until, for its own name only. Most topics carry neither. A topic for one front end only says so with `only:`.
- **A floor, never a ceiling.** Each client requires a minimum help version: the first that documents all its commands (`>=` that
  version, in its library needs). Any newer help is accepted. Its every-command-has-a-page test runs against that minimum version, so a
  client cannot ship with help that lacks its commands; it raises the minimum when it adds a command.
- **Version bumps.** The minor version goes up whenever a topic for a new or changed command or setting is added; the patch version for
  corrections.

## A topic file

```
---
title: /def                      # the page title, the wiki page name and a /help name
topics: /def, define             # more names /help answers to; the file name and the title always work
section: Commands                # the group in /help topics, the wiki sidebar and the client's help window
order: 100                       # position in the section (then by title)
only: tui                        # optional: one front end only: tui (wpmu) or gui (the WaypointMU Client)
since: wpmu 0.2.0                # optional: the first client version with this (wpmu, waypointmu-client; comma-separated)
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

- **A whole topic for one front end**: `only: tui` or `only: gui` in the front matter. wpmu's contents page (`help-main`) and its
  `newbie` page are `tui` topics, and so is everything only wpmu has (installing it, its screen and keys, `/restart`, `/attach`,
  the squatter, panels and canvases, its world form): wpmu compiles in no topics of its own and reads only this package. A page
  about the desktop client's dialogs or menus would be `gui`.
- **Part of a topic for one front end**: an HTML comment on a line of its own starts a block, and `<!-- end -->` ends it. A plain Markdown
  viewer hides the markers (and shows both versions); each client keeps only its own.

```
To open the world list,
<!-- tui -->
press Ctrl-O.
<!-- gui -->
choose World > Open in the menu.
<!-- end -->
```

## Voice

- Write for a player who wants to get something done. Lead with what a command is for, then its syntax, then examples, then details.
- Our own words, always. WaypointMU's language is **TinyFugue-compatible**: say so where a command behaves exactly like TinyFugue's, and say
  plainly where it differs. Never copy or paraphrase TinyFugue's manual; write from what the program does. Do not credit TinyFugue's
  authors here: the TinyFugue copyright notice ships with the tf-lib library and `/help copyright` shows it.
- Examples are real: run them and show the output you got.
- When the two clients differ, use a front-end block, or say which client: "wpmu" (the terminal client) and "the WaypointMU Client" (the
  desktop app).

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

They check, for every client (both front ends, all versions): links, names, the content guards, that nothing for one front end reaches the
other, that every TinyFugue manual name finds a topic, and that every terminal page fits 20 lines of 78 columns. Each client's own tests
check that every command it has opens a page.
