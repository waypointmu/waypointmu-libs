# Quick Actions Bar (waypoint-quickbar)

One bar above the input line. It replaces the plain `Exits [..] [..]` row of Waypoint Room.

```
 [ (eye) Look ][ (bag) Inventory ][ (people) Who ] | [ ^ N ][ NE ][ > E ] ... | [ Admin's Nexus ][ Cobranet ][ Vault ] ...  [ ... ]
```

Layout, left to right: **common commands** (Look, Inventory, Who; the commands follow the game's family: a MUSH-family
game gets `look`, `inventory` (alias `i`), `WHO`; any other game `look`, `inventory`, `who`), a divider, the **compass**
(arrows for the directions the room has, in the order N NE E SE S SW W NW Up Down In Out), a divider, the **named exits**
(name only; door, closed and locked hints; a locked exit is disabled with a dashed outline), and at the right end the
**... menu** (commands you moved there, and a Settings entry that opens the package's settings). The row has no title text and no line under it: just the buttons. The icons are the shell's own monochrome set (look, inventory, who, score, arrows), drawn in the button's theme colour.

It is on by default in every world (`attributes["waypointmu-client"].activeByDefault`; a copy installed before 0.1.1 keeps the player's choice: switch it on in the Package Manager). It is a bar, not a widget: it does not appear in the Widget Manager; switch it on or off per world in the Package Manager.
Settings are the package's standard settings (manifest `settings`): Package Manager, Quick Actions Bar, Settings, or `/package settings c/waypointmu/waypoint-quickbar`; per world, with Reset. They are the look (theme, blocks, pills), the row height (compact, normal, comfortable, touch or a custom 22 to 60 px; normal, 30 px, is the default and makes the whole row about 38 px), many exits (scroll or wrap), which groups show, the exit prefix, commands moved to the ... menu, and up to ten commands of your own as `Label | command | icon` lines (all empty: the game's standard Look, Inventory, Who). The standard settings have no list field type yet, so the command list is ten text settings; a `list` type (add, remove, move rows) needs a change to the standard (gmcpkg) and the Package Manager's form. The bar's Settings entry pops up the bar's own settings dialog (`cairn.dialog.form`, `scripts/js/settingsform.js`): sections Look, Show and Commands, one slider for the row height (22 to 60 px with the marks Compact 26, Normal 30, Comfortable 38, Touch 44) and a live preview of the bar at the chosen look and height. It writes the same standard settings the Package Manager's page edits (`rowHeight` and `customHeight`). A client without form dialogs gets the package's generic settings dialog (`cairn.pkg.settings.open()`), an older one is told where the settings are.

It works without Room.Info: the commands group always shows; compass and exits are hidden until the room's exits are
known. Exits come from, in order: a section contributed by another package (Waypoint Room supplies one), else read from
GMCP Room.Info through layout-core.

## Design (as built)

The package holds only data and logic (`scripts/js/model.js`: family command tables, compass order, ids, sections,
the item spec). Everything visual is the shell's **generic button-row renderer** and the theme:

* Two looks, chosen by the player or by the theme (`shape.buttonRow`): **rounded blocks** (big, equal-width, rounded
  buttons that fill the row, calm raised fill, bold labels) and **pills** (fully rounded, hairline outline, wide
  letter-spaced small caps, one glowing active pill).
* **Layered surfaces**: the bar sits on its own surface (`--ui-row-surface`), told apart from the text area above and the
  input below by its fill and two hairlines (`--ui-row-edge`), spanning the input box's width and taking no room when empty.
* **Colour roles from the theme**: commands are neutral raised buttons with an accent icon; the compass is the
  `tertiary` hue; named exits the `accent` hue; locked and closed exits `warn` with a dashed outline; dividers a hairline
  with a soft glow; the ... button muted. The hot exit (last used) or `active` item gets the gradient fill and glow.
* Targets are at least 38 px high (44 px on a touch pointer); hover lifts the outline, pressed moves 1 px, focus shows the
  theme's focus ring, transitions are short and switched off under reduced motion; forced-colours has fallbacks.
* **Responsive**: wide shows icon and label; narrower hides labels of buttons that have an icon (the label stays the
  accessible name); a long row
  scrolls sideways with fading edges, so the named exits stay on it; with many exits set to wrap, a narrow row folds them
  into the ... menu instead.
* **Keyboard**: the bar is one toolbar: Tab enters and leaves, arrow keys, Home and End move between buttons (disabled
  ones are skipped); the ... menu opens with Enter, arrows move, Escape closes and returns focus.
* Colour is never the only signal: icons, labels, the active item's underline and glow, the dashed outline of a locked exit.

Before (first build): a title and a room line; now neither. Before that: a flat row of identical text chips, the same colour as the text area, so it read as a gap. After: a defined
surface with grouped, weighted, hued buttons.

## What the general API gained (nothing here is private to this package)

All of it is in the slot item spec, rendered by the shell for **any** package, validated for JS and Lua by one checker
(`lang/slotspec`, parity test), with docs in `docs/guide/abi/ui-targets.md` (Button rows) and the ABI reference:

| Capability | Spec |
|---|---|
| dividers, flexible gap | item `kind: "divider" \| "spacer"` |
| groups | item `group` |
| weight and colour family | item `role` (primary, secondary, ghost, danger), `hue` (accent, tertiary, quaternary, ok, warn, danger) |
| hot or current item | item `active` (glow, `aria-pressed`, underline) |
| overflow | item `menu` (only in the menu), `fold` (moves there when narrow); the shell draws the ... button |
| row look | entry `variant` (blocks, pills), `fill` (span the width), `wrap`, `caption` |
| row height | entry `density` (compact 26, normal 30, comfortable 38, touch 44 px) or `height` (22 to 60 px); text, icons, gaps, dividers and the active mark follow `--row-h` |
| more items | 64 per entry (was 32) |
| theme | tokens `--ui-row-*` (surface, edge, per-hue ink, tint, edge, fill, on, glow) held to WCAG in every theme; optional theme keys `chrome.rowSurface`, `shape.buttonRow` |
| icons | item `icon` takes a name from the shell's icon set (`look`, `inventory`, `who`, `score`, `settings`, `help`, `say`, `map`, `more`, `arrow-n` ... `arrow-nw`, `arrow-up`, `arrow-down`, `arrow-in`, `arrow-out`), drawn as a monochrome SVG in the theme colour; any other icon text (a letter, an emoji) stays text; kept when labels collapse |

cairn: `cairn.bar.set(id, spec)` passes the spec through, so JS and Lua packages use these fields as they are. Gap
found: cairn has no `events.raise` (waypoint-contrib calls `wpmu.events.raise` directly).

## Contributing a section (any package)

Quick Actions Bar watches the point `c/waypointmu/waypoint-quickbar/section` (library `waypoint-contrib`). A package that
wants something on the bar provides a section; the bar owns the layout, ordering and look.

```js
import { provide } from "waypoint-contrib";
const POINT = "c/waypointmu/waypoint-quickbar/section";
const mine = provide(POINT, "pages", { title: "Pages", order: 30, items: [
  { id: "pages", label: "Pages (2)", icon: "mail", hint: "open pages", run: () => openPages(), hue: "tertiary", active: true } ] },
  { provider: "c/waypointmu/waypoint-chat", onConsumer: (there) => /* draw your own fallback when !there */ });
mine.update(newSection);  mine.remove();
```

Items have `id`, `label`, one of `command` (sent to the game) or `run` (runs in the provider's own package; only the id
travels), and optionally `icon`, `hint`, `group`, `role`, `hue`, `active`, `disabled`, `dir` (a standard direction: the
bar draws it as a compass arrow). Sections sort by `order` (commands 0, compass 10, exits 20); the owner's name is the
tooltip source. A provider that throws loses only its own section. Declare it in the manifest:
`attributes["waypointmu-client"].contributes.provides: [{point, section}]` (the consumer declares `accepts`).

What is enforced: names, sizes and shapes are checked by the library on both sides (a malformed section is refused,
at most 16 sections, 24 items each); a function never leaves its package. What is **not** yet enforced: that a provider
declared the point in its manifest, and that the `provider` name in a message is true: the world's event bus does not
say who raised an event. That needs the engine to read `contributes` (phase 1 and 2 of the package-contributions plan)
and tag events with their package. Until then the contribution is a convention between first-party packages.

Not built, to be done the same way: Vitals contributes a gauge strip section (it would sit directly above the bar:
the shell lays rows out in the order of the entries in `input.above`, so a vitals entry with a lower `order` comes
first), Chat an unread or Pages shortcut, Mapper a Map toggle.

## Tests

`node --test tests/*.test.mjs` (model: family tables, compass order, id sanitising, sections, overflow, settings);
`tests/engine/run.sh` loads the package in the engine's headless host. Shell side: ui-common `tests/slots.rich.test.tsx`,
`tests/rows.contrast.test.ts` (every shipped theme, text 4.5:1, edges 3:1), `tests/rows.preview.test.tsx`
(`QUICKBAR_PREVIEW=<dir>` writes a page with the bar in every theme and both looks).

## Limits the shell checks (0.1.1)

Button labels are 1 to 24 characters: the package clips longer names (an exit, a contributed item) with an ellipsis and keeps the
full name in the tooltip. If the shell still refuses the bar, the package logs one warning and draws a plain version (labels
only), so the row is never blank. `tests/engine/run.sh` feeds the real CobraMUSH exits to the engine's own validator.
