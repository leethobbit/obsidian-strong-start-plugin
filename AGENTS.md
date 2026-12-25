# Strong Start — Agent Guide

## What this project is

**Strong Start** — TTRPG campaign manager built on the **Eight Steps of Lazy RPG Prep** (Lazy GM's Resource Document, CC-BY 4.0): guided session prep, secrets & clues that carry forward between sessions, rollable random tables (built-in + user-authored), a distraction-free run mode, and a settings-toggled 5e module. Plugin id `strong-start` (renamed from the working title `lazy-campaign` on 2026-07-14; the frozen `lazyCampaign` frontmatter namespace deliberately keeps the old name — see SCHEMA.md), desktop + mobile (`isDesktopOnly: false`). Markdown is the datastore — every entity is a real vault note under one `lazyCampaign` frontmatter namespace; the single host view is a lens, never a lock-in.

Full design plan (data model, UX, milestones): `docs/plan.md`. Frontmatter contract: `SCHEMA.md` (draft until 1.0, then frozen/additive-only).

**Status (2026-07-12): M0–M17 shipped and verified (M17 = full in-plugin editing: entity editor modal, Home World tab, section editors — see `docs/plan.md`). SCHEMA.md is FROZEN at contract 1.0 (additive-only). Naming DECIDED 2026-07-14: **Strong Start** (id `strong-start`). Remaining before store submission (all user-gated): a real-device mobile pass, the BRAT beta round, and the release/submission runbook itself. A drafted 5e-drawer-deepening milestone is sketched in `docs/plan.md`'s M16 note. M18 (2026-07-14) added the 5e Monster Builder: `type: monster` notes, builder modal, general-use presets, and boss/location reference tables — all gated on `dnd5e`.**

**Boundary**: `obsidian-draft-schemes-plugin` (sibling repo) is Draw Steel-specific bestiary/lorekeeper. This plugin stays system-agnostic prep-flow (+ optional 5e improv module). Quick CUSTOM monster stat blocks built from the Lazy GM's 5e Monster Builder RD (M18, `type: monster`, gated on `dnd5e`) live here — that's improv tooling. Full bestiaries, published-monster import/browsing, and rich statblock rendering still belong in the sibling repo, not here.

## Stack reference

Obsidian plugin conventions (toolchain, Vault API rules, deferred views, mobile, release runbook, gotchas) → `~/.claude/docs/obsidian-plugin-dev.md`

**Community-store review rules apply to this repo** even pre-release: `npm run lint` is the local mirror of that review and gates every tag.

## Commands

| Task | Command |
|------|---------|
| Dev (watch build, auto-deploys to scratch vault) | `npm run dev` |
| Production build | `npm run build` (`tsc -noEmit` then esbuild) |
| Typecheck only | `npm run typecheck` |
| Lint (store-review mirror — run before every release) | `npm run lint` |
| Tests (pure logic only) | `npm test` |
| Reload plugin in vault | use the `obsidian-cli` skill, not a manual restart |
| Deploy target | `lazy-dev-vault/` in this repo (git-ignored; named uniquely so Obsidian's vault switcher/CLI can target it) — override with `STRONG_START_VAULT`. Never a real user vault. |

## Architecture rules

- **Discovery**: query `app.metadataCache` for `frontmatter.lazyCampaign?.type` (`campaign | session | session-zero | pc | npc | location | quest | monster | table`). Never walk folders — folders are tidy defaults, a note dragged anywhere still works.
- **Frontmatter vs body**: state (ids, flags, link arrays, secrets) lives under the single `lazyCampaign` key via `processFrontMatter`; prose lives in the body under managed H2 sections edited only through `src/lib/sections.ts` (replace one section, never rewrite whole bodies). "Cleared = deleted": prune falsey flags/empty fields.
- **Joins**: wikilinks (`lazyCampaign.campaign: "[[Name]]"`) — Obsidian rename-updates them. Machine identity uses stable base36 ids (`s-8f3k2a`); never key logic off display text.
- **Secrets**: sessions are the sole source of truth; campaign-wide views are derived folds. Carry-forward is pure (`src/sessions/carryover.ts`), re-runnable, strictly additive; deletes of carried secrets are `archived: true` tombstones, never row removals.
- **data.json**: `{ settings, ui, hints }` through one `loadPersisted`/`persist` pair only. No note-describing data here.
- **View model**: one host `ItemView` (`src/views/lazy-view.ts`); every surface is a panel swapped inside it, driven by the declarative `src/views/nav-model.ts` (desktop rail + phone bottom bar from the same model). Never add a second view type.
- **Purity split**: `src/{sessions,tables,generators,dnd5e,content}/` core modules and `src/lib/{id,slug,rng,sections}.ts` must stay free of `obsidian` imports (vitest has no Obsidian runtime). Obsidian glue sits beside them (`*-files.ts`, `*-store.ts`, panels).
- **Rolls never auto-insert** — every inspiration roll renders a suggestion chip with Insert/Reroll/Dismiss; the GM stays the author.
- **Built-in content** is vendored TS in `src/content/` (CC-BY 4.0, attribution in `attribution.ts`, settings About, README). Never ship markdown into the vault. User tables shadow core tables by id — that IS the customization mechanism.

## Key files

| Path | Purpose |
|------|---------|
| `main.ts` | Plugin entry: settings load, view/command registration only; rest in `onLayoutReady` |
| `SCHEMA.md` | Frontmatter contract — every codec change updates it in the same commit |
| `src/sessions/` | Session codec, step registry, carry-over (pure) + session note ops |
| `src/tables/` | Dice + weighted roll engine + `{{...}}` expansion, user-table parser (pure) + table store |
| `src/content/` | Vendored CC-BY tables/checklists + attribution |
| `src/views/` | Host view, nav model, panels (home/, prep/, run, secrets, tables), phone shell |
| `src/lib/sections.ts` | Managed H2 body sections: parse / replace-one / heal. New managed heading → add it to its note kind in `NOTE_KINDS` |
| `src/lib/note-sections.ts` | `updateNoteSection`: the only way to change a section of an existing note |
| `src/lib/pending-writes.ts` | A panel's unsaved keystrokes and in-flight saves; `readSettled` before any re-read that reseeds editors |
| `src/settings/` | Settings tab + typed settings model |
| `styles.css` | All plugin CSS (`.strong-start-` prefix, Obsidian CSS variables) |

## Common operations

| Task | Pattern |
|------|---------|
| Read/write entity state | Codec module (`*-schema.ts`) → `processFrontMatter`; never ad-hoc frontmatter edits in panels |
| Edit note prose programmatically | `updateNoteSection` (`src/lib/note-sections.ts`) — one section at a time, computed from the content it hands you |
| Add a rollable table | Core: new module in `src/content/` + registry entry. User-facing: table note with `lazyCampaign.type: table` |
| Add a prep step behavior | `src/sessions/steps.ts` registry + a renderer in `src/views/prep/steps/` |
| New dialog | Extend `src/lib/form-modal.ts`, fields from `form-fields.ts` |
| Surface an async vault-write failure | Wrap at the UI entry point with `tryFileOp` from `src/lib/notify.ts` |
| 5e-specific anything | Gate on the `dnd5e` feature toggle (`src/features.ts`); zero 5e UI when off |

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
