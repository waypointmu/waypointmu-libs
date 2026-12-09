# Softcode formatter (Format / Compact)

Code: `ui/src/lib/format/` (pure TypeScript, no DOM). UI: `ui/src/components/codeeditor/format.ts`,
toolbar buttons **Format** / **Compact**, keys Shift-Alt-F / Shift-Alt-C, checkbox **Store compact**.
The older **Expand** / **Collapse** buttons (`lib/mushcode/format.ts`, Mod-Alt-] / Mod-Alt-[) are
unchanged; Format is the full version of the same idea.

API: `expand(code, opts)`, `collapse(code, opts)`, `formatExpand` / `formatCollapse` (same, plus
diagnostics), `mapOffset` (cursor mapping).

## 1. The text model (what makes a reformat safe)

What the game stores is the compact single line. The expanded text is only a view of it. The client
send rule (the same as `umpp.pl`, which does `s/^\s+//` on each continuation line and appends it, and as
`joinContinuations` in `lib/mushcode/format.ts`) is:

> A line that starts with a space or tab continues the line above; its leading whitespace is dropped
> and nothing is inserted.

So layout may only ever insert `"\n"` + indentation, and only where the next character is not itself a
space or tab (it would be eaten). Every break the formatter makes is directly in front of `,` `)` `}`
`[` `;`-led commands, or after whitespace the normaliser has already removed. `collapse` is the exact
inverse, so `join(expand(x)) == collapse(x)` holds by construction and is asserted by the tests.

A *logical line* is a line plus its continuation lines. Each logical line is formatted on its own;
lines that do not start with whitespace are separate lines (separate commands) and stay separate.
Continuation lines are always indented at least one level (the first line is at column 0, everything
else sits one indent in), otherwise they would not be continuations.

## 2. Parsing (CobraMUSH `parse.c`, `process_expression`)

A tolerant parser (`parse.ts`) builds a lossless tree. Rules taken from the engine source:

* `name(` is a function call only when the name is the first thing of an expression: start of a
  function argument, after `[`, or the start of a command argument (`think foo(...)`, `@x a=foo(...)`).
  Elsewhere `(` is a plain parenthesised group (the engine looks the whole text since the expression
  start up as the function name). Commas are separators only directly inside a call.
* `[...]` evaluates (calls are recognised inside); `{...}` protects (the engine turns function
  checking off inside it), so a brace group is **copied verbatim** unless it is an action list (below).
* `\x` and `%x` are single atoms: `\,` `%,` `%(` `%)` `%;` `%q<name>` are never structure. A newline is
  never inserted inside one.
* `;` `=` and `,` are structural only at the command level (top of the line and inside action lists).
  Parentheses, brackets and braces all protect `;` (the engine recurses with only its own terminator).
* A `$pattern:` or `^pattern:` at the very start is one opaque token through the first unescaped `:`.
* A line starting with `@@` (comment) is never touched.
* Unbalanced `(` `[` `{` (an unclosed opener) means "unsure": the line is returned **unchanged** with a
  diagnostic. A stray closer is plain text, as in the engine. The parser never throws.

## 3. Whitespace that may be dropped ("normalize", default on)

The engine evaluates function arguments with `PE_COMPRESS_SPACES`: leading spaces of an argument are
skipped and one trailing space is dropped (`parse.c` lines ~648, ~1535, ~1566). `if`, `switch`, `iter`,
`cand`... are `FN_NOPARSE` but evaluate the arguments they use with `PE_DEFAULT`, which includes it. So:

| Where | Rule |
|---|---|
| around the commas / inside the parentheses of a call to a **known** function | leading and trailing spaces of each argument dropped |
| after `;` between commands, after a `$`/`^` pattern's colon, after `{` and before `}` when blank | dropped (the command parser skips leading spaces) |
| around `=` and `,` of `@switch @select @case @dolist @wait @force @break @assert @if @ifelse` | dropped |
| spaces after the command word (`@switch/first  x`) | kept as typed |

Never dropped: spaces in text, spaces next to an escape (`\ `), `%b`, tabs, anything inside `{}` that
is not an action list, anything inside **unknown** function names (a game `@function` or plain text
that looks like a call), and anything inside `lit()`, `@@()`, `regedit*()`, `reswitch*()`, `wait()`.
With `normalize: false` nothing is ever deleted (then `collapse(x)` equals `joinContinuations(x)`).

The canonical compact form is the flat rendering of the normalised tree. It is independent of the
layout, so `collapse(expand(x)) == collapse(x)` and `expand(collapse(expand(x))) == expand(x)`.

## 4. When to break (the decision basis)

Layout is a small Wadler-style pretty printer (`doc.ts`): a *group* stays on one line if it fits the
remaining width, else all of its separators break.

1. **Always** (class "branching"): `if ifelse switch switchall case caseall reswitch reswitchi
   reswitchall reswitchalli` break one argument per line, unless the call has fewer than two arguments
   or is trivial: only plain text arguments (no nested call, bracket or group) and at most
   `trivialInline` (24) characters wide (`if(%0,yes,no)` stays inline; `trivialInline: 0` never inlines).
2. **By depth**: a call nested `breakDepth` (3) calls deep breaks when wider than `breakMinWidth` (60).
3. **By argument count**: more than `maxInlineArgs` (6) arguments, wider than `breakMinWidth`.
4. **By width**: any call that does not fit `maxWidth` (80) breaks. Text that can not be broken after
   the call (apart from closing `) ] } , ;`) does not count, so a call is not broken just because of a
   long literal sentence behind it.
5. A broken call forces the calls around it to break (as in Prettier), so the structure stays regular.
6. A run of adjacent brackets, `[a][b][c]`, breaks between the brackets when it does not fit.
7. **Commands**: in a command list (value starts with `$pat:`, `@cmd`, `think`, or `semicolons:
   'always'`) every `;` ends the line. After a `$pattern:` the commands start on the next line. Action
   lists `{...}` (arms of `@switch/@select/@case/@if/@ifelse`, the action of `@dolist/@wait/@force/
   @break/@assert`, or a brace group starting a command) are blocks: `{`, commands one level in, `}`;
   they stay inline only when they hold one command and fit. `@switch` arms break between
   pattern,action pairs. Values that are not command lists (descriptions, `u()` functions) are never
   split at `;`: there it is literal text.

Style (owner's): **leading commas**, closing `)` on its own line, one level less than the commas:

```
if(cand(checkthis(),1)
    ,code eval on
    ,code eval two
  )
```

## 5. Options (`FormatOptions`)

| option | default | |
|---|---|---|
| `indent` | 2 | spaces per level (>= 1) |
| `maxWidth` | 80 | |
| `alwaysBreak` | the list in 4.1 | case-insensitive function names |
| `commaStyle` | `leading` | or `trailing` (`arg,` at the line end) |
| `semicolonStyle` | `trailing` | or `leading` (`;` starts the line) |
| `breakDepth` / `breakMinWidth` | 3 / 60 | |
| `maxInlineArgs` | 6 | |
| `trivialInline` | 24 | 0 = never inline an always-break call |
| `semicolons` | `auto` | `always` / `never` |
| `normalize` | true | false = never delete anything |

The editor reads user overrides from `localStorage["squat.editor.formatOptions"]` (JSON), and
"Store compact" from `squat.editor.storeCompact`. (When a style cannot be safe for a given line, for
example trailing commas where an argument starts with a space and `normalize` is off, the formatter
falls back to the leading style for that call instead of risking a change.)

## 6. In the editor

* **Format** / **Compact** (and `handle.format()` / `handle.compact()`) rewrite the selection, or the
  whole document. Only the changed characters are replaced; the cursor and both ends of a selection
  are carried over by counting non-whitespace characters, which a reformat never changes.
* The buffer text is the editable expanded view; what is sent is `collapse(text)` (existing behaviour:
  `pack` in `lib/editor/serialize.ts`), so edits in the expanded view cannot drift.
* **Store compact** (off by default): the value sent is the normalised canonical form (section 3).
  A stored value that differs from its compact form only by ignorable whitespace is not "dirty".
* Lines the parser is unsure about are left unchanged and the status line says so.

### 6.1 Context menu (right-click) in the code editors

Both CodeMirror editors (the attribute editor and the UMPP source editor) open a menu on right-click,
the menu key or Shift-F10: Cut, Copy, Paste, Select all, then

* **Expand selection** / **Collapse selection** - with nothing selected they act on the command under
  the cursor and the labels read "Expand command at cursor" / "Collapse command at cursor". They are
  disabled (`aria-disabled`) when the lines hold no command (a blank line, a comment, in UMPP a directive).
* **Expand all** / **Collapse all** - every command of the buffer.

Shift + right-click still opens the browser's own menu. Keyboard: arrows, Home, End, Enter or Space,
Escape (back to the editor), Tab closes; `role=menu`, `menuitem`, `separator`. Cut/Copy use the browser
command, then `navigator.clipboard`; Paste needs `clipboard.readText`, which a sandboxed page may be refused
(the status line then says to use Ctrl/Cmd-V). In a read-only editor everything that edits is disabled.

Rules (`lib/umpp/region.ts`, applied through `components/codeeditor/format.ts`, which uses the same
`formatExpand` / `formatCollapse` / `mapOffset` as Format / Compact):

1. A selection is extended to whole lines and to whole commands: a command's first line is at column 0 and
   its continuation lines are indented, so a selection that starts or ends inside a continuation takes the
   whole command.
2. In an UMPP source only the lines umpp.pl treats as MUSH commands are touched. Never: `#include`,
   `#define` (and its backslash-continued body), `#if/#ifdef/#else/#endif/...`, `#` and `@@` comments,
   `/@@ ... @@/` blocks and any line holding `/@@`, blank lines, a lone `-`, the `\COBRALAUNCH_USER:` marker
   lines (the profile's pattern), and a command that uses a trailing backslash. `#123` at the start of
   a line is a command. With `-uf` only column 0 starts a comment/directive.
3. The result stays valid UMPP: first line at column 0, continuation lines indented. A rewrite that would put
   a `#` (not `#digits`), a blank line, a backslash at a line end or a `/@@` into the middle of a command
   is not applied: the command is left as it was and the status line says so.
4. One transaction (one undo step); only the changed characters are replaced; the cursor and the ends of
   the selection are carried over by counting non-whitespace characters.
5. Shift-Alt-F / Shift-Alt-C keep their meaning (selection, else the whole buffer); the UMPP editor gets
   them too, command-aware. "Store compact" in the attribute editor is unchanged: the menu only edits the
   buffer, `collapse(buffer)` is still what is sent.

Property test (`ui/tests/umpp.region.test.ts`): for generated UMPP files (macros, directives, comments,
markers, commands that are already expanded), the commands umpp.pl produces from the original, the
expanded and the collapsed source are the same after collapsing each; expand -> collapse -> expand gives the
same text; every action is idempotent; lines that are not commands are untouched. Commands the expansion had to
refuse (rule 3) stay as written, and for them stability holds after one more cycle.

## 7. What is deliberately left alone

* Anything in a literal `{}` (the engine does not evaluate calls inside), `$`/`^` patterns, `@@`
  comments, escapes, substitutions, tabs.
* Text that merely looks like a call in the middle of text (`You (and others)`).
* Unknown function names are structured (so they can be broken) but never trimmed.
* Lines with an unclosed `(`, `[` or `{`, including lines that are one fragment of a multi-line
  construct and the `:)` family inside parentheses.
* `;` in values that are not command lists, `&attr obj=...` whole-line values (the engine does not
  split those at `;`), `%q<...>` style multi-character substitutions (kept as one atom).
* The semantic of `,` / `;` / `=` inside **unevaluated** unbraced command arguments of commands the
  formatter does not know (`@pemit`, `@set`, `@trigger` ...) is not modelled: they are copied as text.

## 8. Examples (synthetic code in the style of real softcode, default options)

`yield command`:

```
$yield:
  think setq(1,default(%#/duel-yield-to,#-1));
  @remit %L = switch(isdbref(%q1)
    ,1
    ,ansi(hy,DUEL: %n stops yielding to [name(%q1)].)
  );
  @pemit %# = switch(isdbref(%q1)
    ,0
    ,You weren't yielding to anyone.
  );
  &duel-yield-to %#;
```

`hand expanded, leading-comma style`:

```
$+guild/pick *:
  @swi pmatch(%0)=#-1,{@pe %#=No such character.}
  ,{
    @assert [match(get(%va/Open_List),#$)]=@pe %#=[name(#$)] is not on the open list.;
    @pe %#=[if(hasflag(#$,APPLICANT)
      ,u(fn.appreq,%#,#$)
      ,u(fn.nonapplicant,%#,#$)
    )]
  }
```

The full set of golden cases is in `ui/tests/format.golden.test.ts`.

## 9. Tests

`ui/tests/format*.test.ts*`: unit cases, golden expansions, generated softcode (random MUSHcode within
the grammar, six option sets) checking `join(expand) == collapse`, round trip, idempotence, indent and
whitespace-significance (an independent checker that does not use the parser), garbage robustness (never
throws; unparsed lines unchanged), a 100 KB benchmark, the author's own softcode tree (only where it exists on the machine; nothing of it is committed) and the editor integration.
