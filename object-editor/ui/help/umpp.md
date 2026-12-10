---
title: Uploading mushcode with UMPP
order: 6
keywords: UMPP, umpp.pl, preprocessor, upload, #define, #include, #ifdef, macro, defines, includes, user marker, profile, dry run, mushcode file, .mush, .minc, .umpp
aliases: UMPP, mushcode upload, preprocessor
---

UMPP (the Ultimate MUSH Pre-Processor) turns a source file into the plain MUSH commands a game understands, and the Object Editor uploads them for you. The editor runs a port of the real `umpp.pl` (version 1.4 beta), so a file gives the same commands here as it does there. This page explains the syntax and what the upload screen does.

## The idea

You write your softcode in a file, one command per line, with comments, macros and other files pulled in. UMPP does the typing for you: it removes the comments, joins the lines that belong together, replaces macros, includes the other files and drops what a condition turns off. What is left is a list of commands, which the editor sends to the game.

## Opening it

Use **Tools > Offline Code Editor**, the **Offline Code Editor** button in the Object Editor's world row, or type `/objedit --offline` in a world.

## The screen

- **Open..., Open folder..., Open recent..., Save, Save as...** The file you work on. Opening a file also reads the files next to it, so `#include` can find them. **Include files** adds files from elsewhere.
- **File tabs** above the editor: the main file, then every file it includes (nested ones too). You can edit an included file in its tab. A missing one is shown as `name (missing)`; click it to choose the file.
- **Includes** strip: every `#include` and whether a file was found for it.
- **Commands** tab: the commands that would be sent, each with the line it came from.
- **Problems** tab: warnings and errors from the preprocessor.
- **Defines** tab: every macro name, where it is defined, and names that look like macros and are not defined (see below).
- **Dry run** tab: exactly what an upload would do, without sending anything. Look at it before you upload.
- **Profile**, **Profiles...** and **Upload...** at the top right: who the code is uploaded as, and the upload itself.

## Writing a script

One command per line. A line that starts with white space continues the command above it, and so does a trailing backslash:

    &CMD_HELLO me=$+hello *:
        @pemit %#=Hello, %0!

Comments are not sent:

    # a comment (a line starting with # and no number: #123 is a dbref)
    @@ a MUSH-style comment
    /@@ a block comment
        over several lines @@/

Blank lines are ignored.

## #define: macros

    #define GREETING Hello there
    &HI me=GREETING

Every `GREETING` after the definition is replaced by `Hello there`. A macro can take arguments:

    #define SHOW(who,text) @pemit who=text
    SHOW(%#,Hello)

Keep argument names distinctive. UMPP (like `umpp.pl`) replaces an argument name **anywhere** in the body, so `#define ADD(a,b) add(a,b)` turns the `a` of `add` into the first argument as well. Use names like `ARG_A`.

`#undef NAME` removes a macro. Built-in names: `__FILE__`, `__LINE__`, `__BASE_FILE__`, `__INCLUDE_LEVEL__`, `__DATE__`, `__TIME__`, `__ISO_DATE__`, `__VERSION__`.

Macro names are written in capitals by habit (`NPCSYS_OBJ`), and a typical use is a placeholder for an object's number: `#define NPCSYS_OBJ #8717` once, and the rest of the script says `NPCSYS_OBJ`.

## #include: other files

    #include "npc-trek.minc"

The text of that file is read in place. The editor looks next to the including file first, then in the profile's include paths. Put the settings that change from game to game (`#define`s of object numbers) in a small file of their own, and include it from the script.

## Conditions

    #ifdef INSTALL
    think installing
    #else
    think updating
    #endif

`#ifdef NAME` and `#ifndef NAME` test whether a macro exists. `#if EXPRESSION` and `#elif` test a Perl-style expression (numbers, comparisons, `&&`, `||`, `defined(NAME)`). `#else` and `#endif` close the block. Only the part that is on goes into the upload. The Defines tab lists every name a condition tests and how many blocks are on or off.

## Messages and options

- `#warning text`, `#error text` (stops), `#echo text`: your own diagnostics.
- `#pragma filepp Define NAME body`, `Undef`, `AddIncludePath dir`, `SetWordBoundaries 1`, and the others `umpp.pl` has.
- Other options (`-D NAME=value`, `-I dir`, `-w`) are set in the profile, not on a command line.

## Who the code is uploaded as

A line that starts with a backslash and a word names the account that owns the code after it:

    \COBRALAUNCH_USER: TANPCSystem

(`\USERNAME:` and `\USER:` work too.) Everything up to the next such line is uploaded as that account. A **profile** chooses how that is done:

- **Upload as the logged-in user** ignores the lines and uploads everything as you.
- **su** switches with `@su`, uploads, and logs back out.
- **reconnect** logs in as each account in turn.
- **launcher** runs the game's own launcher program for each account.

Passwords are only used by *reconnect*, are never shown, and never appear in a dry run.

## The Defines tab

- **Not defined**: names the script uses that nothing defines. The editor guesses which capitalised names are meant as macros: *likely* means the name is only ever used as an object (`@chown NAME=...`, `&ATTR NAME=...`), *possible* means it is also used in other places. Give a name a value to use it in this upload (like `-D`), or choose **Ignore** or **Not a define**.
- **Defined**: each macro with its value, where it is defined (a link that goes there), how often it is used, and an **Override** box. An override replaces the value at every `#define` of that name for uploads from here; the file is not changed.
- **Conditional flags**: names tested by `#ifdef` and friends, with what that does to the upload.
- Attribute names (`&NAME`, `obj/NAME`, `get(obj,NAME)`) are never offered as macros; they are in a collapsed list in case one is.
- If an `#include` was not found, the tab says so: macros defined in it are not seen until you add the file.

## Keys

| Key | Does |
|---|---|
| F12, or Ctrl/Cmd-click on a name | go to the place the name is `#define`d, in whichever file it is |
| Shift-F12 | open the Defines tab on the name, where its override box is |
| Cmd/Ctrl+F in the editor | search the file |
| Cmd/Ctrl+F elsewhere | find in the result pane (Commands, Problems, Defines, Dry run); Enter and Shift+Enter step, Esc closes |
| Shift-Alt-F, Shift-Alt-C | expand or compact the selected commands, or all of them |

## A good order

1. Open the main file (its folder is read, so includes are found).
2. Look at **Problems** and **Defines**: fix what is flagged, give values to names that are really placeholders.
3. Read the **Dry run**.
4. Pick the **Profile** and press **Upload...**.

## Where it differs from umpp.pl

`#if` evaluates the part of Perl that such conditions use; anything else is a warning and counts as false. An unclosed `/@@` comment is an error here (it loops forever in `umpp.pl`). The editor never touches the file system by itself: it reads only the files you opened or the folder around the one you opened.
