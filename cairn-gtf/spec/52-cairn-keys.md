# cairn: panel keys (terminal) and keyboard style (GUI) (`CKY-*`)

WaypointMU's own (`cairn-kbbind.tf`, `cairn-kbstyle.tf`). **EXTENSION** (FEAT-HOST: `/winnav`,
`/emoji pick`). All `?`. Both load after the default keys and before user files.
**Protection**: default open. **Private helpers**: unbinding and apply steps.
**Override points**: any `/bind`; `%keyboard_style`, `%kbstyle_pc`, `%kbstyle_web`.

Which keys are bound with no keyboard or an application's own editor is the neutral library's
(`20-keys.md`, CKY-20 to CKY-24); the panel keys and the style follow it, through `%gtf_key_parts`.

## Panel keys (tui)
| ID | Keys -> `/winnav` argument | Example -> expected |
|---|---|---|
| CKY-01 | `^Xn` `^O` `^Xo` next; `^Xp` `^XO` prev | `^O` runs `/winnav next` |
| CKY-02 | `^Xx` `^X^X` world; `^X0` close; `^X/` `^X?` numbers; `^Xf` focus toggle; `^Xz` zoom; `^Xw` mode; `^Xm` menu | - |
| CKY-03 | `^Xt` tab next; `^XT` tab prev; `^Xa` attention | - |
| CKY-04 | `^X-` resize -4; `^X+` `^X=` resize +4 | - |
| CKY-05 | `^X` + arrow (both arrow forms) up down left right; `^X1`-`^X9` goto n | `^X3` -> `goto 3` |
| CKY-06 | `^Xe` -> `/emoji pick` | - |
| CKY-07 | No default binding of `20-keys.md` is displaced. | all SKY-3x still work |

## Keyboard style (gui)
| ID | Rule | Example -> expected |
|---|---|---|
| CKY-10 | `/keyboard` shows `% Keyboard style: <s>. Change it with /keyboard auto\|pc\|mac\|tf.` (`<s>` for auto is `auto (<style in force>)`, after `/keyboard auto` too); with `auto pc mac tf` sets `keyboard_style`, applies, shows `% Keyboard style: <s>.`; else `% /keyboard: auto, pc, mac or tf.` | `/keyboard x` -> last |
| CKY-11 | `auto` picks from `%gtf_os`: `js` web, `darwin` mac, `windows`/`linux` pc, unknown tf. An engine without it: Windows by `OS`=`Windows_NT`, mac by a `/Users/` home, linux by `/home/` or `/root`. The style in force is `%keyboard_profile`. | darwin -> `mac` |
| CKY-12 | `pc` removes the default bindings of the keys in `kbstyle_pc` (`^A ^F ^Y`). | `^A` not bound |
| CKY-13 | web removes those in `kbstyle_web` (`^A ^B ^D ^E ^F ^K ^N ^P ^R ^T ^U ^W ^Y`). | - |
| CKY-14 | `mac` and `tf` keep the defaults. Switching to them from pc or web restores what was removed. A key not bound is skipped silently. | `/keyboard pc`, `/keyboard tf` -> `^A` back |
| CKY-15 | `/kbstyle_apply [<style>]` applies a style (the one asked for by default) and `/kbstyle_unbind <sequence>` takes one default binding away. Both are yours to run or redefine; start-up runs `/kbstyle_apply` again after your files. | `/def kbstyle_apply=/:` -> only the first application is the library's |
