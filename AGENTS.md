# Strong Start — Agent Guide

## What this project is

**Strong Start** — TTRPG campaign manager built on the **Eight Steps of Lazy RPG Prep** (Lazy GM's Resource Document, CC-BY 4.0): guided session prep, secrets & clues that carry forward between sessions, rollable random tables (built-in + user-authored), a distraction-free run mode, and a settings-toggled 5e module. Plugin id `strong-start` (renamed from the working title `lazy-campaign` on 2026-07-14; the frozen `lazyCampaign` frontmatter namespace deliberately keeps the old name — see SCHEMA.md), desktop + mobile (`isDesktopOnly: false`). Markdown is the datastore — every entity is a real vault note under one `lazyCampaign` frontmatter namespace; the single host view is a lens, never a lock-in.

Full design plan (data model, UX, milestones): `docs/plan.md`. Frontmatter contract: `SCHEMA.md` (draft until 1.0, then frozen/additive-only).

**Status (2026-07-12): M0–M17 shipped and verified (M17 = full in-plugin editing: entity editor modal, Home World tab, section editors — see `docs/plan.md`). SCHEMA.md is FROZEN at contract 1.0 (additive-only). Naming DECIDED 2026-07-14: **Strong Start** (id `strong-start`). Remaining before store submission (all user-gated): a real-device mobile pass, the BRAT beta round, and the release/submission runbook itself. A drafted 5e-drawer-deepening milestone is sketched in `docs/plan.md`'s M16 note. M18 (2026-07-14) added the 5e Monster Builder: `type: monster` notes, builder modal, general-use presets, and boss/location reference tables — all gated on `dnd5e`.**

**Boundary**: `obsidian-draft-schemes-plugin` (sibling repo) is Draw Steel-specific bestiary/lorekeeper. This plugin stays system-agnostic prep-flow (+ optional 5e improv module). Quick CUSTOM monster stat blocks built from the Lazy GM's 5e Monster Builder RD (M18, `type: monster`, gated on `dnd5e`) live here — that's improv tooling. Full bestiaries, published-monster import/browsing, and rich statblock rendering still belong in the sibling repo, not here. The built-in Draw Steel pack is tables and cards only, like any pack.

## Stack reference

Obsidian plugin conventions (toolchain, Vault API rules, deferred views, mobile, release runbook, gotchas) → `~/.claude/docs/obsidian-plugin-dev.md`

**Community-store review rules apply to this repo** even pre-release: `npm run lint` is the local mirror of that review and gates every tag.

## Commands

| Task | Command |
|------|---------|
| Dev (watch build, auto-deploys to scratch vault) | `npm run dev` |
| Production build | `npm run build` (`tsc -noEmit` then esbuild) |
| Typecheck only | `npm run typecheck` |
| Lint (store-review mirror — run before every release; warnings fail) | `npm run lint` (ESLint, then `lint:css`: stylelint on `styles.css`) |
| Tests (pure logic + write paths on a fake vault) | `npm test` |
| Reload plugin in vault | use the `obsidian-cli` skill, not a manual restart |
| Deploy target | `lazy-dev-vault/` in this repo (git-ignored; named uniquely so Obsidian's vault switcher/CLI can target it) — override with `STRONG_START_VAULT`. Never a real user vault. |

## Architecture rules

- **Discovery**: query `app.metadataCache` for `frontmatter.lazyCampaign?.type` (`campaign | session | session-zero | pc | npc | location | quest | monster | table | generator | card | pack`). Never walk folders — folders are tidy defaults, a note dragged anywhere still works. The exception: a table, generator or reference card belongs to the pack whose folder it is in (`packOf` in `src/tables/packs.ts`).
- **Frontmatter vs body**: state (ids, flags, link arrays, secrets) lives under the single `lazyCampaign` key; prose lives in the body under managed H2 sections (`src/lib/sections.ts`). "Cleared = deleted": prune falsey flags/empty fields.
- **Every write to an existing note is an edit, never a copy.** Don't write a model a panel or `metadataCache` holds: pass a change to `patchLazyFrontmatter` (or its wrappers `patchSession`, `patchSessionZero`), which runs it on the note as it is at write time and writes only the fields that changed. The change must build its result from its argument and be safe to apply twice (add this row if it's missing, not "set the list to mine"). Lists are patched item by item (`src/lib/lazy-list.ts`), so what a codec skips survives. A codec reads hand-written lists with `readTextList`, and must read an item on its own the same as in its list. New notes: `createLazyNote`, in one write, so a failure leaves nothing half made. `tests/write-paths.test.ts` fails on any new write path.
- **Section editors save through `SectionSaver`** (`src/lib/section-saver.ts`), which merges the typed text with the note line by line, going back to the text the editor was drawn from. So a panel must call `draw(path, body)` with every body it draws editors from, and `redrawn` after changing a section another way. Before drawing: `readSettled`, then `pointer.settle()`, and read again if `pending.busy`. Drawing over a save in progress loses other devices' lines. Save to the path given to `draw`, never one looked up again later: the base for the merge is stored under it.
- **Own saves are told apart only by timing** (`isSelfWrite`), so a panel that skips a redraw for one must check `SectionSaver.isCurrent` and redraw if it is false.
- **A failed save says so and keeps the text.** Wrap in `tryFileOp`, hand typed text back to its field (`handBack`), retry with the next edit (`SectionSaver` does this for sections). A field saved only on Enter gets a `data-draft` attribute, so half-typed text survives redraws, and a panel keeps it for when its field is gone for a while (`Drafts` in `focus-preserve.ts`).
- **A redraw caused by a note change waits for the mouse**: `view.pointer.whenFree` / `settle` (`src/lib/pointer-hold.ts`). Otherwise the save triggered by a click's blur replaces the button before the click lands.
- **A redraw must not lose the GM's place.** Redraw through `preserveFocus` (`src/lib/focus-preserve.ts`), which keeps focus, caret, drafts and scroll. It finds a control by its `data-key`, else by its label among those in the same keyed row. So a row gets a `data-key` made from what it shows (not its index, if it can move), and so does a button whose label changes when pressed. What scrolls gets a `data-scroll` naming what it shows (a log also `data-scroll-end`, so it stays at its newest line). Return a promise from the redraw if text comes later: after `renderMarkdown` also await `codeBlocksDrawn`, because other plugins fill their code blocks (stat blocks) late. Where rows can move (Prep, Foundation), a redraw for an edit from elsewhere checks `isEditingWithin` again once the note is read. If the focused control goes away on purpose, say where the focus goes: `focusKey` or `focusRegion`.
- **Reading a note can be slow, or fail** (a sync, a virus scanner, a file still in the cloud). When Prep moves to another session, the old one's fields go before the new note is read (`PrepPanel.clearBoard`): what is typed in them is saved in the old note. Every panel does this (`clearBoard`, `clearCards`, `clear`), also Run, where the clock and "End session" are the new session's at once. If the read fails, tell the GM once (`src/lib/unreadable-note.ts`), say so on screen, and ask for a retry with `rebuildQueue.requestLater()`; a retry doesn't repeat saves that failed, and only redraws if there is something new to show. If it hangs, there is no error: call `renderOpening` after emptying a view. A read behind a button goes through `tryFileOp`. A note that only adds something is read beside the board, with its own `catch`, never ahead of it (`readOtherNotes`).
- **Access**: what can be clicked is a `<button>` or a link, also inside a clickable card. Its label names the item ("Remove Tilly"). Choices use `markChosen` (`src/views/panel-kit.ts`), roll results `announce` (`src/lib/announce.ts`), menus `showMenu` (a click from the keyboard has no position). An option that creates something doesn't belong in a dropdown: arrow keys choose it in passing. Obsidian shows `aria-label` as a tooltip, so a face-down secret's text never goes into one, nor into an announcement. Tap targets are 44px under `body.is-mobile` (block "Touch targets" in `styles.css`).
- **Narrow layout** follows the pane, not the window: `@container strong-start` is the whole view; the Run and Prep shells are containers of their own (no name). Phones only: `body.is-phone`.
- **Joins**: wikilinks (`lazyCampaign.campaign: "[[Name]]"`) — Obsidian rename-updates them. Names aren't unique: write links with `noteLink`/`campaignLink`, and to a pack only with `packLink` (`src/lib/note-link.ts`), never `` `[[${name}]]` ``, and read campaign links with `CampaignStore.campaignOf` and pack links with `linkedPack` (a missing pack is never guessed by name, a missing campaign is), never `getFirstLinkpathDest`, which prefers a location of that name in the same folder. Rename notes with `renameNote` (`src/campaigns/campaign-link.ts`): Obsidian re-links by name alone, so other notes would leave their campaign. Machine identity uses stable base36 ids (`s-8f3k2a`); never key logic off display text.
- **Secrets**: sessions are the sole source of truth; campaign-wide views are derived folds. Carry-forward is pure (`src/sessions/carryover.ts`), re-runnable, strictly additive; deletes of carried secrets are `archived: true` tombstones, never row removals.
- **What is unresolved comes back in prep** (`src/sessions/since-last-time.ts`): read on every draw from the note it lives in (previous session, quest, front), never copied into the session. Whether a line is a scene, secret or reward already is told by its text. A session's lists say what was *planned*, so don't claim an NPC appeared. **What is resolved is ticked in End session** (`src/views/run/end-review.ts`): each answer is an edit of the note it belongs to, set to a state rather than toggled, so a second try after a failure is safe. The session only counts as played once all of it is saved.
- **data.json**: `{ settings, ui, hints }` through one `loadPersisted`/`persist` pair only. When a sync replaces the file, `onExternalSettingsChange` takes over settings, hints and clocks, keeps this device's other `ui`, doesn't save, and only redraws if a setting changed: a running clock is saved every minute. No note-describing data here. The session clock (`src/lib/run-clock.ts`) is a stopwatch, not a fact about the session, so it lives in `ui`.
- **The view can move to another window.** Timers: `view.every`. Listeners on the document: `view.perWindow`. Never `registerInterval` with another window's timer: it always clears in the main window. In a click handler use `evt.composedPath()`, not `contains()`: the target may have been redrawn by then.
- **View model**: one host `ItemView` (`src/views/lazy-view.ts`); every surface is a panel swapped inside it, driven by the declarative `src/views/nav-model.ts` (desktop rail + phone bottom bar from the same model). Never add a second view type.
- **Purity split**: `src/{sessions,tables,generators,dnd5e,content}/` core modules and `src/lib/{id,slug,rng,sections}.ts` must stay free of `obsidian` imports. Obsidian glue sits beside them (`*-files.ts`, `*-store.ts`, panels). vitest maps `obsidian` to a small stub (`tests/support/obsidian.ts`), only so the write paths can be tested against `tests/support/fake-vault.ts`; panels are checked in the live app.
- **Rolls never auto-insert** — every inspiration roll renders a suggestion chip with Insert/Reroll/Dismiss; the GM stays the author.
- **Built-in content** is vendored TS in `src/content/` (CC-BY 4.0, attribution in `attribution.ts`, settings About, README; the Draw Steel pack is under the DRAW STEEL Creator License instead). Never ship markdown into the vault; the one exception is a built-in pack's "Copy to my vault", when asked and after saying how many notes and where. User tables shadow core tables by id — that IS the customization mechanism.
- **A built-in pack is a folder of notes that isn't on disk** (`src/tables/built-in-packs.ts`, content in `src/content/packs/`). What is in it has a `path` and a `pack` too (`built-in:<id>/…`), and the vault's readers read it, so everything works by path as for a pack in the vault. But no note is there: before opening, editing or linking what a `path` or `pack` names, ask `isBuiltIn` (`src/tables/packs.ts`). In a campaign's `packs` it is `packEntry(app, path)`, never a link. `tests/built-in-packs.test.ts` checks the content of every one, and its notice in the README.
- **Table ids aren't unique**: two packs, or a pack and the GM, can have the same one. Tell listed tables apart by `tableKey` (`src/tables/packs.ts`). What an id means depends on the open campaign's packs and on the table that asks: `registry.get(id, from)`, order in SCHEMA.md. Ask `plugin.tables` each time, never keep a table; to ask a lot at once (a list, a search), take one `snapshot()` first, or a big vault gets slow. To roll one that is on screen, pass the table to `rollTable`, not its id.

## Key files

| Path | Purpose |
|------|---------|
| `main.ts` | Plugin entry: settings load, view/command registration only; rest in `onLayoutReady` |
| `SCHEMA.md` | Frontmatter contract — every codec change updates it in the same commit |
| `src/sessions/` | Session codec, step registry, carry-over (pure) + session note ops |
| `src/tables/` | Dice + weighted roll engine + `{{...}}` expansion, user-table parser, packs, built-in packs, registry (pure) + table store, making a pack from a folder, copying a built-in one |
| `src/generators/` | Generators: the built-in ones as data (`built-in.ts`), the GM's own from their notes (`own.ts`), rolling either (`generate.ts`), sending and saving a result (`insert.ts`, not pure) |
| `src/cards/` | Reference cards: which notes show where (pure), and making or undoing one |
| `src/content/` | Vendored tables/checklists (CC-BY) + attribution; `packs/`: built-in packs, each under its own licence |
| `src/views/` | Host view, nav model, panels (home/, prep/, run, secrets, tables), phone shell |
| `src/lib/sections.ts` | Managed H2 body sections: parse / replace-one / heal. New managed heading → add it to its note kind in `NOTE_KINDS` |
| `src/lib/note-sections.ts` | `updateNoteSection`: the only way to change a section of an existing note |
| `src/lib/section-saver.ts`, `merge-lines.ts` | Saves of typed sections: three-way merge, retry of failed text, "does the note still say what is shown?" |
| `src/lib/frontmatter.ts` | `patchLazyFrontmatter`: the only way to change plugin data in an existing note; `createLazyNote`; `withEdits` for forms |
| `src/lib/find-note.ts` | `findNote`/`currentPath`/`isSameNote`: find a note by a path that may have been renamed since; never compare two held paths with `===` |
| `src/lib/pending-writes.ts` | A panel's unsaved keystrokes and in-flight saves; `readSettled` before any re-read that reseeds editors |
| `src/features.ts`, `src/campaigns/game-system.ts` | What shows: the settings' toggles, and for 5e tools the campaign's System field or its own choice |
| `src/settings/` | Settings tab + typed settings model |
| `styles.css` | All plugin CSS (`.strong-start-` prefix, Obsidian CSS variables) |

## Common operations

| Task | Pattern |
|------|---------|
| Change entity state | `patchLazyFrontmatter` with the type's `*_CODEC` (`*-schema.ts`); sessions: `patchSession` |
| Reveal, hide, retire or restore a secret | `patchSecretFrom` (`session-files.ts`): also reaches later sessions' copies |
| Save a section the GM types in | `SectionSaver.save` |
| Create a note with plugin data | `createLazyNote`; entities: `createPcNote` and siblings (`src/roster/entity-files.ts`). Path from `ensureFolder` + `freeNotePath` (`src/lib/new-note.ts`): names can be taken |
| Edit note prose programmatically | `updateNoteSection` (`src/lib/note-sections.ts`) — one section at a time, computed from the content it hands you. In a prep step: `ctx.editSection`, which also redraws |
| Show a note's Markdown | `renderMarkdown` (`src/lib/rendered-text.ts`), never `MarkdownRenderer.render`: links do nothing without it |
| Add a note to a session's NPCs, locations or monsters | `addNoteLink` (`src/sessions/link-list.ts`) with `noteLink`: turns a plain entry of that name into the link |
| Which note a typed name means, or what a field's list offers first | `noteCalled`, `rankChoices` (`src/sessions/note-choice.ts`): the GM's own notes before those of another tool. Null means there are several: then it stays text |
| A note that another tool made (TTRPG Convert CLI, Draw Steel Elements): its real name, CR or level, book | `readToolNote` (`src/lib/tool-notes.ts`). Its file is a slug, so never show or match `basename` alone, and link with `noteLink`'s `shownAs`. Read only: never write to one, copy it or ship its content |
| Links in a rolled encounter | `linkEncounter` (`src/sessions/encounter-links.ts`); `monsterCalled` (`note-choice.ts`) says which note a name means: notes that are monsters for sure (`game`) before ordinary ones, unlike `noteCalled`. Whose notes a built-in pack or its copy leads to: `monsters` in the pack, `CampaignStore.monstersIn` |
| Follow a link in a session's lists or text | `resolveLink` with the campaign's own notes (`CampaignStore.npcNotesOf`, `notesOf`): by name alone, Obsidian can take another campaign's |
| Add a rollable table | Core: new module in `src/content/` + registry entry. User-facing: table note with `lazyCampaign.type: table` |
| Add a built-in generator | An entry in `src/generators/built-in.ts`: lines with `{{table-id}}`, like the GM's own (SCHEMA.md "Generator"), which `TableStore` reads |
| Add a prep step behavior | `src/sessions/steps.ts` registry + a renderer in `src/views/prep/steps/` |
| New dialog | Extend `src/lib/form-modal.ts`, fields from `form-fields.ts`; set `guardsDraft` if closing it could lose real work. A submit handler that has saved calls `finish()`; if that returns false the GM left meanwhile, so show a notice and don't change the view |
| Field for one line of a note | `createWrappingField` (`src/lib/wrapping-field.ts`): shows all of the text. Read it with `fieldLine`, not `value`: pasted line breaks stay in it, because setting `value` after a paste breaks undo. Set its text with `setFieldText`. With `renderAddButton` beside or below it if Enter adds something |
| Button or command that starts a session | `view.startSession(campaign)`, or `plugin.createSessionAndOpen(campaign)` without a view: no second session from a double click, and it ends in Prep |
| Surface an async vault-write failure | Wrap at the UI entry point with `tryFileOp` from `src/lib/notify.ts`. If the GM can do something about it, throw a `NoticeError`: its message is shown |
| Which packs a campaign uses | `CampaignStore.packsOf`; the open one: `plugin.packsInUse()`. Change it with `setPackUsed` (`src/campaigns/campaign-files.ts`) |
| What the campaign's packs say about the steps | `CampaignStore.packSays(campaign, field)`; their tables: `plugin.stepTables`, looked up at each roll (`step-table.ts`) with `registry.inPack`, not `get`, which also finds other packs'. A step's name on screen: `plugin.stepsOf(campaign)`, not `STEPS`. A new field: `pack-schema.ts`, `PackModal`, SCHEMA.md |
| Add a built-in pack | A module in `src/content/packs/`, listed in its `index.ts`; its notice into the README, and into its License section what isn't CC-BY. A pack for 5e: `feature: "dnd5e"`, on where the 5e tools show. For another game: `isSystem`, for the wizard's tick |
| Make notes of a built-in pack | `planCopy`, `writeCopy` (`src/tables/copy-pack.ts`), then `usePackCopy`; the dialog: `CopyPackModal` |
| Turn notes into tables or a folder into a pack | `markAsTables`, `makePackNote` (`src/tables/make-pack.ts`); the dialog: `MakePackModal` |
| A list of tables for the GM to pick from | `withoutHidden(tables.all(), plugin.hiddenBuiltIns())` (`src/tables/registry.ts`). `all()` itself keeps the categories a campaign hides: the treasure generator goes by it |
| Which reference cards show in a place | `CampaignStore.cardsOf(campaign, place)`; draw them with `ReferenceCards` (`src/views/reference-cards.ts`). Those of a built-in pack, or of a copy of one, start closed. A new place: `CARD_PLACES` in `card-schema.ts`, plus SCHEMA.md |
| Make an ordinary note something of the plugin's, or undo it | `patchOrDropLazyFrontmatter` (`src/lib/frontmatter.ts`); reference cards: `setCardPlaces`. Decide inside the write: another device can have changed the note since the dialog opened |
| A section that is dear to build (reads a note) | `renderCollapsibleSection` with `{ whenOpen: true }`; closed at first: `new SectionState(true)` |
| A checkbox with a line of explanation | `renderBoxRow` (`src/views/panel-kit.ts`) |
| 5e-specific anything | Gate on `featureShown(settings, "dnd5e", campaign)` (`src/features.ts`); zero 5e UI when it is false. `featureEnabled` reads only the settings: for features that aren't about 5e |
| A built-in table with one game's rules in it (CR, spells, DCs) | Give it a `feature`: it is listed only where that shows. `registry.get` still finds it, for a GM's own table that names it. A built-in generator leaves out a line that names it there (`linesToRoll` in `generate.ts`) |

## Adding or changing a frontmatter field (in order)

1. Update the codec (`src/sessions/session-schema.ts` or sibling) — lenient reader, strict writer.
2. Update `SCHEMA.md` in the same commit.
3. Add/extend a vitest case for the pure-logic part (codec round-trip + edge cases).
4. `npm run typecheck && npm test`, then reload via the `obsidian-cli` skill and verify the raw note in the dev vault matches SCHEMA.md.

## Versioning

Semver; pre-1.0 breaking changes bump MINOR. Keep `package.json`, `manifest.json`, `versions.json` in lockstep — never edit one by hand. Release runbook: `~/.claude/docs/obsidian-plugin-dev.md` → "Releasing a version (in order)". Tag = manifest version, **no `v` prefix**.

**Changelog discipline**: every user-facing change adds a line under `## [Unreleased]` in CHANGELOG.md in the same commit (Keep a Changelog). A PreToolUse hook blocks commits that stage source without a CHANGELOG entry; bypass with `[skip changelog]` only for genuinely non-user-facing work.

## Gotchas

1. `vault.process`'s callback receives the whole raw file (frontmatter + body) — `sections.ts`'s H2 helpers get away with treating that as "the body" because frontmatter always precedes the first heading, so it's never inside any section's span. A note type that doesn't use managed H2 sections (custom tables' free-form body) can't rely on that trick and must split/rejoin frontmatter explicitly — see `src/lib/body-split.ts`.
2. A note's text is garbled after a rename → something wrote to it between the vault's `rename` event and the end of Obsidian's link update, which replaces links by position without looking at what is there → write only after `await fileManager.renameFile(…)`, as `renameNote` does, never from a `rename` handler. The one exception, `TableStore.keepId`, skips notes with a link of their own to update.
3. Escape in Strong Start shows another tab → Obsidian does that in any view with `navigation = false`, unless the key press is already marked as handled → `lazy-view.ts` calls `preventDefault()` on it. Don't set `navigation = true`: a click in the file explorer would then replace the view.
4. A Ctrl/Cmd+digit shortcut does nothing → Obsidian uses those for "Go to tab" → Prep uses Alt+digit, read from `evt.code` because Option+digit types a symbol on a Mac.
5. The phone's bottom bar creeps up → its place was worked out from where it was → work it out from its column (`navbarLift` in `phone-shell.ts`).
6. Dismissed tips and session clocks are gone after a settings change → Obsidian's own `setControlValue` (settings tab, 1.13+) saves `plugin.settings` as the whole of data.json → `settings-tab.ts` overrides it and saves through `persist()`. Add a setting to `sections()` there, and its key to `getControlValue`/`setControlValue`: that one list feeds both Obsidian 1.13+ and `display()` for older versions.
7. The store reports a lint warning after a release that `npm run lint` didn't → its set isn't quite ours: it also lints `styles.css` (browser support at `minAppVersion`) and still runs rules that `eslint-plugin-obsidianmd` replaced → add the rule to `eslint.config.mjs` or `.stylelintrc.json`, check that it reports exactly the store's lines on the released tag, then fix the code. When `minAppVersion` moves, move `Chrome N` in `.stylelintrc.json` with it.
8. On an iPhone or iPad an edit is gone after a redraw → WebKit sends no `blur` when a focused field is removed, Chrome does → a field that saves on `blur` also registers its save with `ctx.registerDebounce`, and anything that redraws it saves first (`saveTyped` in `secrets.ts`).
9. A link in the middle of a property ("5 [[goblin-warrior|goblin warriors]]") leads nowhere after a rename → Obsidian only knows properties that are a link as a whole, so it doesn't update this one or list it as a backlink → draw it as plain text if it leads nowhere, and never keep a fact in such a link.
