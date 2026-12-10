# UMPP in the object editor

The object editor opens an outside mushcode file (`.umpp`, `.mush`, `.minc`, `.txt`), shows it
highlighted, preprocesses it with a JavaScript port of the owner's `umpp.pl` (Ultimate MUSH
Pre-Processor 1.4 beta) and uploads the resulting commands to the connected game.

Code: `ui/src/lib/umpp/` (parser, uploader, profiles), `ui/src/components/umpp/` (screen),
`src/ops/upload.ts` and `entry.ts` (the privileged side). Open it with the "Offline Code Editor" button in
the editor's world row.

## 1. The parser

`parse(text, options) -> { commands[], diagnostics[], defines, macroArgs, fatal }`
(`lib/umpp/engine.ts`). It is a line-by-line port: the same processor chain (`@@` block comments,
keywords, macro replacement, `#` comments, "mushify"), the same globals and the same order of side
effects, so the output is the same byte for byte. Every command carries its `origin`: file, first
and last physical line, and the `#include` chain. A command made by a macro maps to the line that
used the macro.

Verified against the real `umpp.pl` (perl 5.34):

* `tests/fixtures/umpp/*.golden` are committed outputs of `umpp.pl` (regenerate with
  `node scripts/umpp-golden.mjs`); stdout and the warnings are compared. These run without perl.
* The 73 files of `~/mush/softcode/code` (`.mush .umpp .minc .txt`): 73 identical (one file prints
  `__TIME__`, so it differs only when the clock's second changes between the two runs).
* About 3000 generated files (random directive/macro/comment/continuation soup, options `-uf -w -b
  -D`) compared the same way: 0 differences. `tests/umpp.parser.test.ts` also runs a few of the owner's
  files against the live `umpp.pl` when it is on the machine (skipped otherwise).

### Feature coverage

| umpp.pl | here |
|---|---|
| `#include "f"` / `<f>`, include paths, recursion limit 98 | yes; files come from the opened files and (host `readFile`) from disk |
| `#define NAME body`, `#define NAME(a,b) body`, `a,b...` varargs with `##b` | yes |
| `#undef`, `#ifdef`, `#ifndef`, `#if`, `#elif`, `#else`, `#endif` | yes (`#if` see below) |
| `#pragma filepp Fn args` | yes for: Define Undef Warning Error Echo Comment AddIncludePath SetWordBoundaries SetMacroPrefix SetKeywordchar RemoveKeyword RemoveAllKeywords FlushOutput OutputSave OutputRestore Include; any other name is a fatal error (Perl dies there). Other `#pragma` lines (`#pragma umpp ...`) are ignored, as in umpp.pl |
| `#warning`, `#error` (stops), `#echo`, `#comment` | yes (diagnostics) |
| `/@@ ... @@/` block comments, `@@` MUSH comments, `#` comments (not `#123`) | yes |
| backslash line continuation, indented continuation, blank lines, `-` separator | yes |
| `-uf` / `USE_ADAMS_UNFORMAT`, `-w`, `-b`, `-D`, `-I`, `-imacros` | yes (profile / options) |
| `__FILE__ __LINE__ __BASE_FILE__ __INCLUDE_LEVEL__ __DATE__ __TIME__ __ISO_DATE__ __VERSION__ __NEWLINE__ __TAB__ __NULL__ __INPUT__` | yes |
| closing `@wait 0=@wait 0=@wait 0=think/noeval Upload Complete.` | option `trailer`, off for the editor |
| `-e` (environment), `-dpre/-dpost/-d*` debugging, `-tf`, `-c`, `-h`, `-v`, `-s`, `-u` | not ported (`-s` and `-u` are in the help of umpp.pl but not implemented there either) |

### Pragma table

`#pragma` does nothing unless the text starts with `filepp` **and** the function has arguments
(umpp.pl calls the function only when `$args` is true).

| `#pragma filepp ...` | effect |
|---|---|
| `Define NAME body` / `Undef NAME` | as `#define` / `#undef` |
| `Warning text` / `Error text` / `Echo text` | diagnostic; Error stops |
| `AddIncludePath dir` | adds an include path |
| `SetWordBoundaries 1` | as `-w` |
| `SetMacroPrefix chars` / `SetKeywordchar char` | change which characters may precede a macro / start a directive |
| `RemoveKeyword name` / `RemoveAllKeywords` | forget directives |
| `FlushOutput x` / `OutputSave x` / `OutputRestore x` | the internal buffer calls |
| `Include "f"` | as `#include` |

### Where it differs from umpp.pl

* `#if` is Perl `eval` in umpp.pl. Here an evaluator for the part of Perl those expressions use
  (numbers, strings, comparison, logic, arithmetic, `defined` handled as umpp.pl does, a few
  functions). Anything else (a bareword, a variable, a call) gives "no value": a warning and false,
  as a failing `eval` does. The text of the error message differs from Perl's.
* An unterminated `/@@` comment loops forever in umpp.pl; here it is a fatal diagnostic.
* Files are read through a function, not the file system; strings are bytes' worth of text and the
  character classes are Perl's byte classes (`\s` is ASCII whitespace only).
* Diagnostics are objects, not text on stderr; their text is the same.

### umpp.pl behaviours kept on purpose (bugs, noted)

* `-imacros` does not discard the output of the macro file (its help says it does).
* A macro with arguments replaces its argument names **anywhere** in the body, not as words
  (`#define F(a) alpha(a)` also changes the `a`s of `alpha`) unless `-w`.
* The "wrong number of arguments" warning prints the count minus one (`$#Argvals`).
* The "`#else` found without preceding `#if`" warning shows a backslash (`\#else`, `\#[else]ifword`).
* A stray `#endif` pushes the nesting level below zero; Perl then reads arrays from the end, and so does this port.
* Any warning flushes the command being assembled, so a warning in the middle of a multi-line command splits it.
* `#define NAME 0`-style values `"0"` are false in the Perl truth test in a few places (a command that is exactly `0` is dropped).
* `#define USE_ADAMS_UNFORMAT x` (non-numeric) switches unformat off.
* Tabs become spaces everywhere; a line continued with a trailing backslash loses the leading whitespace of the next line, and a blank continued line is swallowed.
* Arguments of a macro are expanded with only the macros already in use (a "nasty hack" in the source).

### Includes: how files reach the page

The editor page runs in a sandboxed iframe with no origin and no file system access
(`allow-scripts allow-forms`). It sees only the files the user hands it with `<input type=file>` or
drops, and picking one file gives no access to its folder. So the workbench keeps an **include pool**
of files, each with a path (the name, or `File.webkitRelativePath` for a folder).

| control | does |
|---|---|
| `Choose File` | the main file (its name is its path, so includes next to it are searched at the pool's root) |
| `Open folder...` | `<input webkitdirectory>`: reads the whole tree into the pool with relative paths (`proj/sub/a.minc`). With one candidate (`.mush .umpp .txt`) it becomes the main file; with several a `Main file` list asks. Hidden folders (`.git`), `node_modules`, files over 1 MB and more than 2000 files are left out; the status line says how many |
| `Include files` | add files to the pool (several at once) |
| Problems tab, `Choose file...` | for each `Include file "x" not found` warning: a multi-select picker; the files go into the pool and the file is parsed again |
| `Includes` strip | every `#include` of the last run with `found (path)`, `missing` or `ambiguous: a, b` and a `Choose file...` button for the missing ones |

The pool is kept for the session (leaving the workbench and coming back keeps it, as does the open
file); it is never written anywhere.

**Resolution order** (`lib/umpp/resolve.ts`, `includeFallback` in the engine): 1. the path as umpp.pl
builds it: next to the including file (so a nested include is relative to its includer), exact match
against the pool's paths; 2. each `-I` path of the profile, `-I/name`, exact; 3. files the host can read
by path (when the client offers `readFile`), same order; 4. only when all failed: a file with the same
name when **exactly one** file of the pool has it; if several do, the include is not made and the
warning says `Include file "x" is ambiguous: a/x, b/x; not included` (the Includes strip shows it too).
Note the order differs from the plain wording "exact path, then relative to the includer": umpp.pl
tries the includer's directory first and so does this port, so with a main file at the pool's root
the two are the same thing.

**Drag and drop.** Dropping files or a folder on the workbench is implemented through the standard
`DataTransfer` (folders through `webkitGetAsEntry`): a drop with a folder behaves like `Open folder...`;
a drop of plain files with no main file open makes the first source file the main file, otherwise they
join the pool. **It is not verified in the real client.** The client is a Wails (WKWebView) app and the
frame is `sandbox="allow-scripts allow-forms"`; whether a drag from Finder reaches an iframe, or is
taken by the host window first (the client has its own window-level file drop), cannot be tested
without the app and was not. If drops do not arrive, use `Open folder...`; nothing in the UI promises
that drops work.

### Open and save (native file panels)

Where the client has them (the WaypointMU desktop app; its `wpmu.dialog`, waypointmu
`docs/design/28-client-level-packages.md` "File panels"), the workbench is an external mushcode editor:
it opens and saves real files through the system's own panels. The page still has no file system. It
asks (`fileOpen`, `fileOpenFolder`, `fileOpenRecent`, `fileSave`, `fileSaveAs`, `fileRecent`,
`fileClearRecent`, `fileCapabilities`; `src/ops/files.ts`); the extension (`entry.ts`) calls
`wpmu.dialog`; the text comes back as a result. Where the client has no panels (the terminal client,
or the extension was not granted `waypointmu-engine/dialog:files`) `fileCapabilities` says
`available: false` and the workbench is exactly the `<input type=file>` one above.

| control | does |
|---|---|
| `Open...` | native Open panel, starting in the **last location** (start key `umpp`, remembered by the client in `<data>/dialog-state.json`, shared by Open, Open folder, Save as and "Choose file..." for includes). The file becomes the main file; the files directly next to it become the include pool (engine grant for that folder; no hidden files, no links out, 2000 files / 1 MiB each) |
| `Open folder...` | native folder panel: the whole tree (visible files, no `node_modules`, links not followed) is the pool; one candidate becomes the main file, several give the `Main file` list. A folder is read, not written: `Save` there asks for a place (Save as) the first time |
| `Open recent...` | the last 10 files opened or saved, newest first. After a restart a recent file can be read (and its folder's files come back for includes) but **not saved in place**: `Save` then shows the Save panel |
| `Save` / Ctrl-S / Cmd-S | writes the text back to the opened file (atomic: a temporary file next to it, then rename; mode 0644; the text keeps the encoding the file was read with, UTF-8 or Latin-1). For a file with no path yet, or one this run may not write, it is `Save as...` |
| `Save as...` (Ctrl/Cmd-Shift-S) | native Save panel (the name and folder of the file are suggested); the chosen file is then the one `Save` writes |
| dirty marker `*` | beside the file name when the text differs from what was last read or saved |
| unsaved changes | Open, Open folder, Open recent, a drop and Back first ask: Save, Don't save, Cancel |

Include resolution is unchanged (includer directory, `-I` paths, then a unique basename), over the pool
the panel gave. A relative path the preprocessor asks the machine for (`-I lib`) is looked up under the
opened file's folder; an absolute `-I` path is read through the same grants, else the existing
folder question (`fs:read:<dir>`) applies. Subfolders of an opened *file*'s folder are not granted
(opening a file in a big folder must not hand over the folder): use `Open folder...` for projects with
`#include "sub/x.minc"`.

What the page can ask is what the player chose: the engine writes only a file picked in an Open or Save
panel in this run (never a path the page names by itself), and refuses `..`, hidden files and links out.
Not verifiable without the real app: the native panels themselves, the "last location" starting
folder on each platform, and whether Ctrl/Cmd-S reaches the sandboxed frame or is taken by the app's menu first (the page handles it
when its frame has the keyboard; the Save button always works).

**Not done on purpose.** The page does not get file system access, native panels or not: everything
above goes through the extension.

## 2. Syntax highlighting and the gutter

`lib/umpp/language.ts` returns ranges (directives, macro definitions and uses, `#include` names,
conditions, the user marker, all three kinds of comment, line continuation) and, for everything
else, the editor's own mushcode tokens (functions, `%` substitutions, `[] () {}`). The CodeMirror
plug-in is `components/umpp/UmppEditor.tsx`. `lib/umpp/gutter.ts` turns parser diagnostics and the
bracket balance of each command into gutter markers on lines of the open file; a problem in an
included file is shown on the `#include` line with the real place in the message.

## 3. The user marker

`cobradeploy.pl` defines it: a line

    \COBRALAUNCH_USER: <account name>

after preprocessing. The backslash is the game's `@emit` shortcut, so umpp.pl passes the line through
untouched and any other upload method just emits it to the room. Everything up to the next marker
is uploaded as that account; code before the first marker has no account. A chunk with nothing but
blank commands is dropped. The name is one word (`\S+`). The owner's name for it, `\USERNAME`, and
`\USER:` are accepted too; a profile can set its own pattern (group 1 is the account).

Decisions: code before the first marker uses the profile's *default user*, else the logged-in
user (`su`, `reconnect`, `none`) - the launcher mode refuses it, as `cobradeploy.pl` does without
`--default-user`. In the `none` mode marker lines are not sent (they would be emitted to the room).
A command's trailing `\r` is removed; any other control character blocks the command.

## 4. The four ways of acting as another user (per profile)

| # | mode | how | status |
|---|---|---|---|
| 1 | `launcher` | runs the game's `cobralaunch console --user NAME --timeout N --socket DIR/cobraipc.sock`, commands on stdin, once per chunk, exactly as `cobradeploy.pl` | **package side complete and tested against a fake**; needs the host `wpmu.exec` capability (`docs/host-exec.md`) |
| 2 | `su` | `@su {user}` (template), verify with `think [name(%#)]`, upload, `LOGOUT` (template) to go back; leaves an account before entering the next so `@su` levels never pile up | **working** |
| 3 | `reconnect` | closes the session, logs in as each account with `connect {user} {password}`, verifies, uploads, optionally logs in again as the first account | **package side complete and tested against a fake**; needs `wpmu.session.reconnect` (`docs/host-exec.md`) - the session API has `disconnect()` but no way to connect again |
| 4 | `none` | ignore markers, upload as whoever is logged in | **working** |

CobraMUSH facts (from `~/mush/CobraMUSH-gmcplus-pkg`): `@su <player>` works without a password only
when the user has `@SU` power over the target (`POWER_OVER_EXEC(..., AT_SU)`); otherwise the game
prompts `Password:` and takes the next line as the password. `LOGOUT` leaves an `@su` session. Every
attempt is logged by the game. Limits of the `su` mode:

* No password is ever sent: the quiet reads send a marker line after each command, and a marker
  taken as a password would only fail a login. If the game answers `Password:` or `No such player`
  the account is not switched and its code is not sent.
* The verification compares `name(%#)` with the marker's name, so use the exact name, not an alias
  (turn "verify" off to use aliases).
* Each command is one quiet read; `@wait`/queue effects of a command are not awaited.

Safety rules of the runner: one command at a time, a minimum delay between commands (`rateMs`), the
game's reply read for every command and checked against error patterns (default: `Permission
denied`, `I can't see that here`, `I don't see that here`, `No such object`, `cannot be changed by
you`, `Huh?`; `cobradeploy.pl`'s list plus two), stop on the first error (option), cancel at any time,
and always return to the first account. A dry run prints exactly what would be sent; it never sends.

### The user table (script name -> game account)

The workbench collects the accounts the open script names: every marker line as the profile's marker
pattern reads it, markers in included files too, plus the profile's "user for code before the first
marker". They are rows of `SCRIPT USERNAME | GAME USERNAME | GAME PASSWORD` in the Profiles dialog and in
the upload dialog.

* The game username defaults to the script name and can be changed (the script says `TASpace`, this game's
  account is `TASpace_test`). Blank game username is an error for that part (nothing is sent for it).
* The password is optional, masked, write-only (typed in, taken on Enter or leaving the box, never shown
  again; the Show/Hide button only reveals what is being typed). Blank: asked once when the upload starts,
  for that run only (mode 3), never stored.
* Saved in the profile as `users: [{name (script), gameName?, password?}]`, so each profile has its own
  table. Profile `version` is now 2; version 1 files load unchanged (a user without `gameName` maps to
  itself). Saved rows the open script does not use go to a collapsed "Other saved users" list with Delete.
* Every mode that names an account uses the game name: `su` sends the template with it (verification
  compares with it), `reconnect` logs in as it with its password, the launcher gets it as `--user`.
  Mode 4 ignores the table; the dialogs say so.
* The upload dialog shows the same table (changes and typed passwords there are for that upload only), the
  list of accounts `script -> game`, and a flag `password missing` for mode 3; Start stays disabled until
  every password is given. The dry run prints `# users`, a `part as script -> game` line per part, and
  `(no mapping saved)` / `(PASSWORD MISSING)` where that applies. Passwords never reach the dry run, the
  log or an error (every known password is replaced by `********` in game replies and errors).
* The warning that the file is plain text stays under the table (section 6).

## 5. Profiles

Plain JSON, `version: 3` (`lib/umpp/profiles.ts`; 3 added `defineValues`, `ignoredNames`, `defineNames`, `definePatterns`, see section 5a; older files are migrated with those empty or at their defaults):

```json
{ "version": 3, "activeId": "cobra",
  "profiles": [{
    "id": "cobra", "name": "CobraMUSH test", "mode": "su",
    "rateMs": 150, "timeoutMs": 10000, "stopOnError": true,
    "errorPatterns": ["Permission denied", "..."],
    "defines": [{"name": "INSTALL", "value": ""}],
    "defineValues": {"ACME_OBJ": "#42"}, "ignoredNames": [], "defineNames": [],
    "definePatterns": ["^[A-Z][A-Z0-9_]{2,}$"], "includePaths": ["/home/me/code"],
    "strictAdam": false, "wordBoundaries": false, "blankSuppress": false,
    "markerPattern": "^\\\\(?:COBRALAUNCH_USER|USERNAME|USER):...", "defaultUser": "",
    "users": [{"name": "Root"}, {"name": "TASpace", "password": "..."}],
    "su": {"command": "@su {user}", "logout": "LOGOUT", "verify": true, "whoami": "think [name(%#)]"},
    "reconnect": {"login": "connect {user} {password}", "restoreUser": ""},
    "launcher": {"path": "/games/c/cobralaunch", "gameDir": "/games/c/game", "timeoutS": 30} }] }
```

Loading never throws: a damaged file keeps the good profiles and says what was dropped; text that is
not JSON is kept aside (`profiles.corrupt-<time>.json`) and never overwritten; a bare list (version 0)
is migrated; a newer version is read and its unknown fields dropped on the next save; duplicate ids
are renamed; at least one profile always exists.

**Where they are kept.** Chosen: `~/.wpmu/objedit/profiles.json`, read and written by the extension
through the fs capability (`fs:read:` / `fs:write:` for that folder, asked once), so one file serves
every world and the owner can edit, back up and share it. When the client does not offer that, a file
in the package's private folder (`wpmu.fs`), then the package key/value store (`api.storage`). The
page (the sandboxed iframe) never touches files: it asks the extension over the message channel.
Which place is in use is reported by `umppCapabilities().profiles` (`shared`, `file`, `kv`).

The profile editor (create, duplicate, delete, per-user entries) is `components/umpp/ProfileEditor.tsx`.

## 5a. Defines (the Defines tab)

The tab summarises every macro the scripts use, over the whole run: the open file, the whole include
tree, the profile's `-D` list and the values given in the tab. Code: `lib/umpp/symbols.ts` (analysis),
`components/umpp/DefinesPanel.tsx`. The parser records what it did when called
with `trace: true` (`ParseResult.trace`: each define with file, line and include chain, each `#undef`,
each `#if`/`#ifdef`/`#ifndef`/`#elif` with the names it tested and whether the branch was taken, each
macro expansion with its place, and the text of every file read). Tracing never changes the output.

**Sections** (the tab label counts the unresolved names: `Defines (3 undefined)`):

* *Not defined*: names that look like defines and have no definition. Per row: confidence badge, "used
  N times" (a list of the lines; each moves the editor), a value box (Enter or leaving the box commits),
  Ignore, Not a define. A name that was given a value stays in the section as `assigned` (with Remove),
  so the value can be changed; it counts its uses.
* *Defined*: value, where (`file:line via main:3 > inc:1`, a link: in the open file the cursor moves and
  selects the name; in an included file that file's tab opens with the line selected), `-D`/profile
  definitions, redefinitions and `#undef`, uses, and an *Override* box. An overridden name shows the
  `overridden` badge and Reset.
* *Conditional flags*: every name a condition tests, whether it is defined, how many tested blocks are
  on or off, and links to the tests. An undefined flag is also in *Not defined* (badge "tested by
  #ifdef") because that is where its value is given.
* Collapsed: *Attribute names, not defines* (names that only stand where an attribute name goes:
  `&NAME obj=`, `obj/NAME`, the attribute argument of `xget`, `hasattr`, `default`, `v` and the like;
  never offered as defines, with Treat as a define if one is), *Other names used in capitals* (Treat as
  a define / Ignore) and *Ignored names* (Restore). A name used both as an object and as an attribute
  stays a candidate, with the reason.
* If an `#include` was not found, a notice above the lists says definitions in it are not seen, with
  Choose file....
* A filter box and "Show only problems" (hides defined names without trouble, defined flags and the
  weak list).

**Where values live.** In the active profile (`defineValues: {NAME: value}`), by name only: they apply
to every script uploaded with that profile and survive switching files while the names match. Stale
values (the name is no longer used) stay listed as `assigned, not used` until removed. Values are one
line (newlines become spaces). Names must be macro names (letters, digits, `_`).

**Semantics of a value** (`ParseOptions.overrides`). Before the file is read every override is defined
like `-D NAME=value` (after the profile's own `-D` list, so it wins over it). Then, each time a
`#define NAME ...` is met (in the file or an include), its body is replaced by the value; the original is
kept in the trace for the "defined at" report and nothing is warned. Consequences:

* For a name nothing defines this is exactly `umpp.pl -DNAME=value`.
* A guard such as `#ifndef NAME` / `#define NAME x` / `#endif` sees NAME as defined, so the source
  define is skipped: same as `umpp.pl -DNAME=value`. The report then lists the name as *assigned*
  (no source location), not as defined.
* Replacing the body of a `#define` that is not guarded has **no umpp.pl equivalent** (umpp.pl lets
  the source win over `-D`). It is an extension of this editor; uploads made with the plain script give
  the source value.
* A function-like macro `#define F(a,b) ...` keeps its parameters; only the body is replaced. No
  per-parameter handling.
* A later `#undef NAME` still removes it (source semantics).
* With no overrides the output is unchanged (the perl golden tests are the proof).

**The "used but not defined" heuristic.** umpp.pl leaves an unknown word as it is, so nothing tells a
forgotten macro from an ordinary word. The tab guesses from the commands as they would be uploaded
(macros already expanded, so a defined macro never shows up here), with these rules:

1. *Conditional flags* (strong): a name tested by `#ifdef`, `#ifndef`, `defined(NAME)`/`defined NAME`
   in `#if`/`#elif`, or a bare word of an `#if` expression, that is not defined. The row says what the
   false branch does (an `#ifdef` block is left out of the upload and its `#else` part used; an
   `#ifndef` block is included).
2. *Object position*: a word of capitals, digits and `_`, three characters or more (profile
   `definePatterns`, default `^[A-Z][A-Z0-9_]{2,}$`) that is the object in `&ATTR OBJ=...`, `OBJ/ATTR`
   anywhere, `@verb OBJ...` (any `@command` except `@dolist @switch @select @if @ifelse @wait @break
   @assert @notify ...`), or the first argument of an object function (`u get xget name owner loc
   lattr hasattr controls ...`). `high` when every occurrence of the name is in an object position
   and it occurs twice or more, otherwise `possible`. Ranked: marked, high, possible, then by use
   count. Not candidates: `ME HERE NEARBY ENACTOR EXECUTOR CASTER LOC OWNER ...`, dbrefs, a word
   followed by `(` (a function), and the attribute in `&ATTR`/`OBJ/ATTR`.
3. *Marked by you* ("Treat as a define"): listed whatever it looks like, if it is not defined.
4. *Everything else* in capitals with an underscore (`CMD_NPC_LIST`, `DATA_X`) goes only to the
   collapsed list *Other names used in capitals*; attribute names are in capitals too, so these are
   never counted as undefined.

Known false positives: a placeholder-looking real object name written in capitals (`&DATA CENTRAL_ROOM=`)
is reported as `high`; Ignore it. Known false negatives: a placeholder used only inside text or as a
lowercase or mixed-case word; one in a position this list does not know (for example the second
argument of `locate()`, or `@dolist` lists); a placeholder without an underscore outside object
positions. Use "Treat as a define" for those, or change `definePatterns` in Profiles. Names with
fewer than three characters never match. Use counts count each occurrence; the lines list collapses a
line that has several. Ignoring is by name and per profile (`ignoredNames`).

Upload and Dry run show the effective values (overrides and assigned values) and warn about every
unresolved, non-ignored name; a warning is never a blocker.

## 6. Security note: passwords

* Passwords are stored in the profile as **plain text JSON**. Anyone who can read the file can read
  them. The extension does not encrypt: a key stored beside the data would add no protection, and
  the client has no OS keychain API yet.
* They are used only by the `reconnect` mode, in the one `connect` line sent at the login screen.
  They are never logged, never in a dry run (shown as `********`), never in an error text or the
  upload log (every known password is scrubbed from game replies and errors), masked in the UI, and
  never shown again after they are typed: the box is write-only.
* **Recommendation**: prefer `su` (needs `@SU` power, no password) or `launcher` (no password; the
  launcher talks to the game's local socket). For `reconnect`, leave the password out of the file:
  the upload dialog asks for each missing password and keeps it in memory for that run only.
* If passwords must be stored: keep `~/.wpmu/objedit` private to the user (mode 0700), do not
  sync it to cloud folders, and use throw-away passwords for upload accounts. The best fix is a
  host secret store (`wpmu.secrets` over the OS keychain); that is proposed, not built.
* Honest limits: the password does cross the extension message channel and the connection as typed,
  and a game that echoes the `connect` line would show it in the session's own history (the
  reconnect happens before the quiet-read markers, but the client's own log is the client's).

## 7. Tests

`ui/tests/umpp.parser.test.ts` (golden), `umpp.lib.test.ts` (`#if` evaluator, highlighting, gutter,
includes), `umpp.uploader.test.ts` (fake game: order, rate, errors, stop/cancel, `@su`, reconnect,
launcher, password scrubbing), `umpp.profiles.test.ts` (load/save/migrate/corrupt, version 3 fields), `umpp.symbols.test.ts` (trace, overrides, the heuristic), `umpp.defines.ui.test.tsx` (the Defines tab),
`umpp.ui.test.tsx` (screen), `umpp.includes.test.tsx` (include resolution order, Open folder, Choose file..., drop), `umpp.users.test.ts` / `umpp.users.ui.test.tsx` (user table), `umpp.region.test.ts` (expand/collapse of commands in a source, generated files), `editor.contextmenu.test.tsx`, `tests/upload.test.ts` (the operations).


## 5b. Files as tabs, go to definition

Above the editor there is one tab for the main file and one for every file it includes (nested ones
too, in the order the run met them). An included file from the pool is edited in place (the pool keeps
the change and the run starts again); one the host read from disk is shown read-only. A missing
include is an italic `name (missing)` tab: it opens the file picker. **F12** or **Ctrl/Cmd-click** on a
name goes to the place it is `#define`d, in whichever file that is; with no `#define` in a file (a `-D`
option, the profile, or nothing) the Defines tab opens filtered to the name and the status line says
why, and which includes were not found. **Shift-F12** opens the Defines tab on the name, where the
override box is. Code: `UmppEditor.tsx` (keys, click), `UmppWorkbench.tsx` (tabs, `goToDefinition`).

**Find.** Cmd/Ctrl+F in the editor is CodeMirror's own search. Anywhere else in the window it opens a find bar
over the result pane (Commands, Problems, Defines, Dry run): every match is painted (CSS Custom Highlight
where the webview has it), the current one is selected and scrolled to, Enter / Shift+Enter step, Esc
closes. Code: `PaneFind.tsx`.

**Opening it.** The "Offline Code Editor" button in the editor's world row, **Tools > Offline Code Editor** in the client's
menu bar, or `/objedit --offline` typed in a world: the last two open the Object Editor's screen straight on the
mushcode view (`lib`: `frame/connect.ts`, `openPending`). The menu item is the client's (`menu.go`, `MenuBar.tsx`,
`screens/objectEditor.ts`); like the editor it needs the foreground world to be a MU* with the package on.
