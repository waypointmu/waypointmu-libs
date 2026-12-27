# Parting the Offline Code Editor out of the Object Editor

Note: the `offline-editor` package described below was removed from this repo (see ad69e91; it was replaced by the client's built-in File Manager and IDE). This page is kept as history.

Status when it was written: done on branch `split-offline-editor` (libs repo only). Nothing here is released or wired into the
client, web client or installer yet; the follow-up list is at the end.

## Before

One package, `c/waypointmu/object-editor-client` (`object-editor/`), one page (`ui/` built to `editor.html`),
two screens registered by `entry.ts`: `object-editor` (online, needs a MU* world) and `offline-code-editor`
(Tools > Offline Code Editor, opens the same page with `--offline`, works with no world: the UMPP workbench
that edits mushcode files, preprocesses them and uploads the result).

## After

Three folders next to each other:

| folder | what it is | ships |
|---|---|---|
| `object-editor/` | the online editor only. Package id `c/waypointmu/object-editor-client` (unchanged), screen `object-editor`. | yes, as before |
| `offline-editor/` | the UMPP workbench. New package id `c/waypointmu/offline-editor-client`, screen `offline-code-editor` (same id, title and menu path `Tools > Offline Code Editor`), its own page, its own `entry.ts`. | yes, new package |
| `editor-common/` | source both of the above import by relative path. Not a package: no manifest, nothing built or shipped on its own. | no |

The same layout is kept inside each (`ui/src`, `ui/tests`, `src/ops`, `tests`), so a file keeps its path
below the package folder when it moves. Imports of the shared code are relative (`../../editor-common/...`),
not aliases: the web client already imports this repo's UI source by relative sibling path, and an alias
would have to be repeated in its build.

## What is shared, and why (everything else stays with its one user)

Shared means: both pages need it, and copying it would let two copies drift.

* `lib/format`, `lib/mushcode`, `FORMAT.md`: the formatter and tokenizer. The workbench highlights and
  formats mushcode, the editor formats attributes; one set of rules.
* `lib/region.ts` + `components/codeeditor/{format,contextMenu}.ts`: Expand / Collapse of the commands under
  a selection. The UMPP line rules (what is a command in a preprocessed file) were inside it; they now come
  in as a `RegionRules` object (`offline-editor/ui/src/lib/umpp/regionRules.ts`), so the shared planner
  knows nothing of UMPP. Same output (the offline tests prove it).
* The page shell, which both pages are: `frame/{connect,engine,boot,keys,protocol,storage}`, `state/stores`,
  `themes`, `api/types` (the window's state only), `components/dialogs`, `styles/{app,codeeditor}.css`, the
  brand sheet and its artwork, `lib/{worldkey,editcommands}`. `connect` and `engine` took what is a screen's
  own (what opening means, which methods exist, what leaving tells the window) as hooks; each package says
  those in about 30 lines.
* Extension side (`ops/`): `capture`, `errors`, `text`, `validate`, `core` (the failure codes and the styled
  text a capture returns): the quiet-read capture both the editor's reads and the upload run on; and
  `screen.ts`, the page-message handling of `entry.ts`.
* Build and test plumbing: `ui/vite/config.ts` (single-file page), `ui/scripts/build-entry.mjs`,
  `ui/tests/shims.ts`, `tests/game.ts` (the scripted game the ops tests run over).

Each screen adds its own operations to the shared `EngineAPI` interface by TypeScript module augmentation
(`ui/src/api/types.ts` of each package), so the shared code never names an operation.

## What moved to `offline-editor/`

`ui/src/lib/umpp` (parser port, uploader, profiles, symbols, language, markers, pool, resolve, gutter),
`ui/src/components/umpp`, `styles/umpp.css`, `help/umpp.md`, the UMPP types and operations
(`src/ops/{upload,files}.ts`), the offline half of `entry.ts` (profiles, file panels, upload host), the UMPP
and file tests and fixtures, `docs/UMPP.md`, `docs/host-exec.md`, `scripts/umpp-golden.mjs`.

## Behaviour that stays the same

Screen ids, titles and the Tools menu entry; `~/.wpmu/objedit/profiles.json` (v1 to v3) and its
fallbacks (a file `umpp-profiles.json` in the package's private folder, key `umpp-profiles`); the storage key
`screen` with its `squat.*` keys; the permissions the offline half used (moved to the new manifest).

## Behaviour that changes (unavoidable with two packages)

1. The Object Editor's header no longer has an "Offline Code Editor" button, and its idle text no longer
   offers the workbench; the entry point is Tools > Offline Code Editor.
2. The workbench's Back button leaves the screen (tells the window to close it); it used to go to the
   Object Editor view of the same page.
3. A package's storage is per package: what the workbench kept under `squat.*` in the old package's
   `screen` key (format preferences, dialog sizes) starts empty in the new one. Profiles are not affected.
4. `/objedit --offline` typed as a command is the Object Editor's command; it no longer reaches the
   workbench. The menu entry does (the screen declares its own `menu`). Needs a client-side decision
   (an alias command for the new screen, or the Object Editor forwarding); see the follow-up list.
5. Installed users need the new package installed to keep the Offline Code Editor (the client ships both).
