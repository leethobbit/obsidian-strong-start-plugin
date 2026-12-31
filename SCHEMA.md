# Strong Start — data schema

**Status: FROZEN — contract 1.0 (2026-07-12, M14).** From here the schema is **additive-only** until a 2.0: new note types and new optional fields may be added, but no existing field may change meaning, type, or default. Two exceptions, both in plugin 1.0, and neither changes what is in a note: a campaign's `system` now decides whether the 5e tools show, and a character's `level` may be 0-99 instead of 1-20. Every addition still lands in the same commit as its codec change.

All plugin state on a note lives under **one top-level frontmatter key: `lazyCampaign`** (a nested object). The key predates the plugin's rename to Strong Start (2026-07-14) and is deliberately KEPT — it is part of the frozen 1.0 contract, every existing vault carries it, and renaming it would be a 2.0 break for zero user-visible gain. Do not "modernize" it. Notes are discovered by scanning `app.metadataCache` for `frontmatter.lazyCampaign?.type` — never by folder location. Folders are tidy defaults; a note moved anywhere in the vault keeps working. The one exception is a pack: which tables, generators and reference cards belong to it goes by its folder (see "Pack").

General rules:

- **Writes** go through `fileManager.processFrontMatter` (state) or the managed-section helper (prose). Panels never edit frontmatter ad hoc — every note type has exactly one codec module.
- **Cleared = deleted.** Falsey flags and empty fields are removed on write; empty sub-objects are pruned. Absence is the false/empty state.
- **Unknown keys under `lazyCampaign` are preserved on write.** The additive-only promise above isn't just "future codec versions may add fields" — it's enforced at the single write seam (`src/lib/frontmatter.ts`'s `patchLazyFrontmatter`): an edit writes only the fields it changed, so every other key on the note's `lazyCampaign` object (e.g. a field a newer plugin version added) stays exactly as it is. A key a codec DOES own is still deleted when cleared — "unknown" means "this codec has never heard of it," not "missing from this write's payload."
- **Lists are edited item by item.** An edit to a list changes only the items it is about (`patchList` in `src/lib/lazy-list.ts`). The others stay as they are written, including items the reader skips, fields it doesn't know inside a secret, and rows whose id is already taken.
- **Wikilinks are join keys.** Child notes point at their campaign with `campaign: "[[<Campaign note>]]"`. Obsidian (≥1.4) rename-updates frontmatter links. If another note has the same name, the plugin writes the path: `"[[Campaigns/Mill/Mill|Mill]]"`. Without the quotes (`campaign: [[Mill]]`) YAML makes a list of it; that is read as the link it looks like. A name that fits several notes means a campaign, never a location or NPC called the same; between campaigns of one name it means the one whose folder the note is in. A path that leads nowhere counts by the name at its end. A link that leads to no campaign at all means the campaign that keeps its notes where the note is: `<campaign folder>/` or its `Sessions/`, `PCs/`, `NPCs/`, `Locations/`, `Quests/` or `Monsters/`, if only one does (`CampaignStore.campaignOf`).
- **Stable ids.** Machine identities are short random base36 strings with a type prefix (`c-` campaign, `s-` secret). Display text can be reworded freely; ids never change. A secret written by hand without an `id` gets one derived from its text (`textId` in `src/lib/id.ts`), so every read gives the same id; it is written down with the first change the plugin makes to that secret. Until then, rewording it by hand makes it another secret, also for copies already carried to later sessions. The derivation is part of the contract: changing it would turn carried copies into new secrets.
- **Lenient readers, strict writers.** Codecs tolerate missing/extra/misordered fields on read and emit the canonical shape on write. An id-bearing row (e.g. a secret) is never dropped for a missing/non-string secondary field such as `text` — a tombstone (`archived: true`) with pruned-empty `text` reads back as `text: ""` with its flags intact, never as a deleted row (see "Secret carry-over semantics" below).
- **Lists as people type them.** Where a list of text is expected, a value on its own is a list of one (`lines: spiders`), a number is text, and `- Violence: off-screen only`, which YAML makes an object of, is the text it looks like. So are `- [[Ann]]` and `- [spiders, snakes]`, which YAML makes lists of. A secret can be just its text. Empty items are skipped.

## Note types

### Campaign — `type: campaign`

Path default: `<campaignRoot>/<Name>/<Name>.md` (folder note).

```yaml
lazyCampaign:
  type: campaign
  id: c-4k2j9x          # stable; survives rename/move
  system: "5e"          # free string; decides whether the 5e tools show (since plugin 1.0)
  dnd5e: show           # optional: show | hide; absent = the system decides (added in plugin 1.0)
  packs: ["[[Packs/Shadowdark/Shadowdark|Shadowdark]]"]
                              # optional: the packs it uses, links to their notes, or
                              # built-in:<id> for one in the plugin (added in plugin 1.0)
  hiddenBuiltIns: [items, monsters]
                              # optional: categories whose built-in tables it doesn't list (added in plugin 1.0)
  status: active        # active | archived; absent = active
```

`system` is a free string, kept as typed; a number below 1000 without quotes (`system: 3.5`) counts as text. Up to plugin 0.9.0 nothing read it. Since plugin 1.0 it decides whether the campaign shows the 5e tools (features with `is5e` in `src/features.ts`): empty, any wording of 5e, or D&D without an older edition shows them, any other name hides them (`is5e` in `src/campaigns/game-system.ts`). `dnd5e` is the GM's own choice and wins over that. The "5e tools" box writes it when the choice differs from what the system says at that moment, and removes it when they agree; a later change of `system` leaves it alone. The feature toggles in the settings come first: what is off there shows in no campaign. All of this is about what is shown. No note data depends on it, so what counts as 5e may be refined later. By hand, `on`/`off`, `yes`/`no` and `true`/`false` work as well.

`packs` names the packs whose tables, generators and reference cards the campaign shows (see "Pack"). The order counts: if two of them have a table with the same id, the first one's is used. Only pack notes count, so a link that also fits the campaign itself, or a location, means the pack. The plugin always writes the path (`[[Packs/Shadowdark/Shadowdark|Shadowdark]]`), unless there is one of `# ^ | [ ]` in it, which no link can have. A name alone, written by hand, works too; if it fits several packs, the one whose folder the campaign note is in counts, then the one that Obsidian leads to, then the first by path. A link that leads to no pack is kept and does nothing: unlike a campaign link, a path is never taken for a pack somewhere else that only has the same name (it is enough if the end of the pack's path is the same). The one exception is a path to a campaign, or to a note that belongs to one, such as a location: Obsidian itself writes it when it takes the name for that note, so the name at its end counts. No pack is matched by `system`, but it has a say in whether the 5e tools show, and a built-in pack for those is on where they do (see "Built-in packs").

An entry `built-in:<id>` (`built-in:dnd-2024`) names a pack that is in the plugin's code (see "Built-in packs"). The ids never change. An entry that this version of the plugin doesn't know is kept and does nothing.

`hiddenBuiltIns` lists categories (`characters | places | plots | items | monsters`) whose built-in tables the campaign's lists leave out. Entries that are none of these are skipped and kept. It is only about those lists: prep, the generators and `{{...}}` still find the tables, and the GM's own tables and those of packs are listed whatever their `category`.

Managed body sections (scaffolded once, then user-owned; parsed leniently, never rewritten wholesale):
`## Campaign pitch` · `## Six truths` (bullet list) · `## Fronts` (one `### <Front>` each: goal line, `- [ ]` grim portents, doom line) · `## House rules`.
Grim-portent pips on the dashboard toggle individual `- [ ]` lines via targeted line edits.

### Session — `type: session`

Path default: `<campaign folder>/Sessions/Session <N>.md`, or `Session <N> (<Campaign>).md` when another note has that name.

```yaml
lazyCampaign:
  type: session
  campaign: "[[Greenhollow]]"
  session: 4                    # authoritative ordering key; title is free
  date: 2026-07-18              # ISO date, optional
  status: prep                  # prep | played; absent = prep
  stepsDone: [characters, strong-start]   # only done step ids stored
  secrets:
    - id: s-8f3k2a
      text: The mayor is a doppelganger reporting to the Veiled Hand.
      revealed: true            # absent = false
      note: Kara recognized the ring   # optional "how they learned it", captured at reveal
    - id: s-1c9d4e
      text: The mill hides a shrine to Zargon.
      archived: true            # tombstone — never carries again
  npcs: ["[[Mayor Elba]]", "Krek the ferryman"]   # wikilinks or ad-hoc strings
  locations: ["[[The Sunken Mill]]"]
  monsters: ["4 × goblin", "[[Grib the Ogre]]", "A troll and 5 [[goblin-warrior|goblin warriors]]"]
                                # a string can have links in it (rolled encounters do)
```

Step ids (frozen constants): `characters, strong-start, scenes, secrets, locations, npcs, monsters, rewards`.

Managed body sections: `## Strong start` · `## Scenes` (task-list bullets — `- [ ]`/`- [x]`, toggled one-tap in run mode; a plain `-` bullet reads as not-done) · `## Rewards` (task-list bullets since 0.9.0: `- [ ]` still to be handed out, `- [x]` handed out; a plain `-` bullet doesn't say, and gets its box when the GM ticks a reward in Prep or ends the session; indented lines belong to the reward above, as under Scenes; code blocks, `%%` comments and bullets with another mark, such as `- [-]`, aren't rewards) · `## Notes` (free-form GM scratchpad, edited from run mode's Notes tab; added to the scaffold post-1.0 — older notes gain it lazily on first write) · `## Log` (run-mode timestamped bullets, `- HH:MM <text>`). The end-session flow appends `## Recap` and `## Stars and wishes` (`**Stars:** <text>`, `**Wishes:** <text>`); the next session's prep reads the recap, the wishes and the rewards not handed out back. It also ticks what changed where that is kept: a quest's or NPC's `status`, a front's portent, a reward. A loose end becomes a secret of the session, or a quest note.

Scene detail blocks: a `## Scenes` bullet may be followed by indented lines (spaces or tabs) — its detail block, shown by run mode's expand chevron and edited per-row in prep. Detail round-trips verbatim (common indent normalized to four spaces); indented sub-bullets belong to the detail, not the scene list.

### Session zero — `type: session-zero`

Path default: `<campaign folder>/Session zero.md`, or `Session zero (<Campaign>).md` when that note belongs to another campaign in the same folder. One per campaign.

```yaml
lazyCampaign:
  type: session-zero
  campaign: "[[Greenhollow]]"
  done: [one-page-guide, safety-discussion]  # checked checklist item ids (src/content/session-zero.ts)
  lines: ["harm to children"]                # hard lines (never on screen)
  veils: ["torture"]                         # veils (off-screen/fade)
```

Checklist item ids are frozen constants: `one-page-guide, describe-theme, safety-discussion, choose-patron, build-characters, character-connections, short-adventure`.

Managed body sections (scaffolded once, then user-owned): `## Expectations` · `## Logistics`. Lines/veils feed run mode's safety card.

### Player character — `type: pc`

```yaml
lazyCampaign:
  type: pc
  campaign: "[[Greenhollow]]"
  player: Sarah
  role: wizard          # optional free string
  level: 4              # optional, 0-99; absent = unset (M10: sizes the 5e encounter benchmark)
```

Membership lives on the child: the party roster is a scan for `type: pc` + campaign link. There is no roster array on the campaign.

`level` is edited inline on the Characters step's roster rows (a stepper, not a text field; outside 5e only for a character who has a level, unless a pack has a `levelName` or `maxLevel`) and read leniently (tolerates a numeric string, drops anything outside 0-99). Up to plugin 0.9.0 the range was 1-20, and other levels were ignored; the 5e tools still ignore them. It's advisory-only outside the 5e module: the benchmark card falls back to a manual party-size/level override in-memory when it's unset on some or all PCs.

### NPC — `type: npc`

```yaml
lazyCampaign:
  type: npc
  campaign: "[[Greenhollow]]"
  role: fence            # optional free string
  location: "[[The Docks]]"   # optional
  status: alive          # alive | dead; absent = alive
```

Body freeform; generators write archetype/connection lines into the body.

### Location — `type: location`

```yaml
lazyCampaign:
  type: location
  campaign: "[[Greenhollow]]"
```

Body carries the three fantastic aspects as bullets under `## Aspects`.

### Quest — `type: quest`

Path default: `<campaign folder>/Quests/<Title>.md`. Created by the quest generator's "Save as note" (M15); linkable from scenes and session chips like any note.

```yaml
lazyCampaign:
  type: quest
  campaign: "[[Greenhollow]]"
  status: open           # open | done; absent = open
```

Body freeform; the generator seeds it with the quest outline.

### Monster — `type: monster` (added M18, additive)

Path default: `<campaign folder>/Monsters/<Name>.md`. Created by the 5e Monster Builder
(Lazy GM's 5e Monster Builder Resource Document, CC-BY 4.0); every surface that shows or
edits these notes gates on the `dnd5e` feature (`featureShown`), but the notes themselves are
plain vault notes and survive it being hidden.

```yaml
lazyCampaign:
  type: monster
  campaign: "[[Greenhollow]]"
  cr: 5                  # number; fractions as 0.125 / 0.25 / 0.5 (reader accepts "1/8" strings)
  role: bruiser          # optional: ambusher|artillery|bruiser|controller|defender|leader|skirmisher
  flavor: "Large fiend"  # optional free size/type line
  ac: 16
  dc: 15                 # save DC for the monster's own abilities (defaults equal to ac)
  hp: 95
  profBonus: 7           # attack bonus AND proficient save/check bonus (single number by design)
  attacks: 3             # attacks per round, before feature costs
  damagePerAttack: 12    # damage per round is always derived (attacks × damagePerAttack), never stored
  damageDice: "3d6 + 2"  # optional dice equation; absent = averages only
  damageTypes: slashing  # optional free string
  abilities: [str, con]  # proficient abilities (lowercase); may be absent/empty
  features: [knockdown, damaging-aura]  # ids from the Ten Useful Monster Features; unknown ids preserved
  template: brute        # optional provenance: which general-use preset seeded it
```

`campaign` and `cr` are required — a monster note missing either is ignored. Missing numeric
fields read back as the CR table's baseline for that CR (self-healing for hand-edited notes).
Ability-score arrays, skills, and multiattack prose stay in the body, not frontmatter.

Managed body sections (seeded once at creation, then user-owned): `## Stat block` (rendered
markdown stat block, or a preset's verbatim block. Saving the builder writes it again if it is still
exactly as the builder wrote it; in any other only armor class and hit points follow the fields, and
"Refresh stat block" rewrites it) · `## Notes` (freeform).

### Custom table — `type: table`

```yaml
lazyCampaign:
  type: table
  tableId: rumors-at-the-inn   # optional; defaults to filename slug. Same id as a
                               # built-in table SHADOWS (replaces) that built-in.
  category: places             # optional: characters | places | plots | items | monsters. The heading
                               # it goes under in its pack's list (added in plugin 1.0)
```

Rows are parsed from the body, first match wins:

1. **Die-range markdown table** — the first table whose first column parses as die ranges (`1`, `2-5`, `6-10`, `96-00`); range width = row weight.
2. **Bullet list** — each top-level bullet (`-` or `*` at the very start of its line) is a row. They all weigh the same, except that a number ahead of the text (`3x A wolf`) makes a row that much likelier, and `0x` switches it off.

The filename slug is lowercase with dashes, and keeps the letters of every alphabet (`Слухи.md` → `слухи`). The slugs of 0.7.0 and older, which kept only a-z and digits, still work in `{{...}}`. When a note without a `tableId` is renamed while other tables, generators or a pack refer to it, the plugin writes the old id into it, unless it is a built-in's. If two notes have the same id, the one named like the id keeps it, else the first by path, and the other goes by its name. That is among the GM's own tables, and within each pack: tables of two packs, or of a pack and the GM, can have the same id. A table whose old slug is a built-in's id (`NPC names (имена).md`) replaces that built-in, as it always did.

Row text may contain `{{...}}` placeholders: a dice expression (`{{1d4}}`), another table's id (`{{npc-names}}`), or the name of a custom table (`{{Rumors at the inn}}`). Expansion is recursive (depth cap 8, cycle-safe); unresolvable placeholders render literally. An id or name is looked up in this order: the pack of the table that asks, the GM's own tables, the open campaign's packs, the built-ins, and last, only if what asks is one of the GM's own, the packs in the vault that the campaign doesn't use. A name alone doesn't take a built-in's id. So a built-in that the open campaign doesn't list (5e monsters, in a campaign of another game) still works in placeholders, because the GM's own tables are shared by all campaigns, and so does a table of a pack that isn't used there. A table in a pack doesn't find such a pack: what it names has to be in its own pack or in one that is used with it, or it would work only where the other pack happens to be.

### Generator — `type: generator` (added in plugin 1.0)

Path default: `<campaignRoot>/Generators/<Name>.md`, or the pack's folder.

```yaml
lazyCampaign:
  type: generator
  makes: npc                   # optional: npc | location | quest | treasure. What a result is
```

```markdown
- Name: {{npc-names}}
- Weapon: a {{colors}} {{weapons}}
- 2x Rumor: {{Rumors at the inn}}
- {{2d6}} silver
```

The lines are the top-level bullets of the body (`-` or `*` at the very start of a line), as in a table without die ranges. Everything else in the note is the author's, a die-range table too: that says to pick one of its rows, while a generator rolls all its lines, top to bottom. A line's label ends at the first colon that has a space, `{{` or the end of the line behind it, or at a full-width one (`：`); two colons count as one (`Name:: Ann`), and the label can be in bold or italics. A line without such a colon has no label, nor has one with a brace or square bracket ahead of it. A number ahead of the line (`2x`) is how often it is rolled, up to 20 times; `0x` leaves it out. `{{...}}` works as in a table's row, and is looked up in the same order, starting with the pack that the generator is in. What can't be rolled stays as written, and the card says so of what the generator's own lines name.

A result is called what its line `Name` says (in any capitals; the first one, if there are several). Without such a line, a result with `makes: npc`, `location` or `quest` is called what the first line says. Any other is called what the generator is called, and so is one whose naming line is empty or can't be rolled.

`makes` decides what kind of note "Save as note" makes, and which prep step a result goes to: NPCs, locations, scenes for a quest, rewards for treasure. Treasure is saved as a plain note in the campaign's folder. So is a result without `makes`, and it can go to any step the GM picks. A step gets the texts without their labels, and the NPC step only the name if there is one. Capitals don't matter in `makes`, and a value that is none of these counts as none and is kept, so that a later version can add some.

A generator is called what its note is called, and has no id: nothing refers to one. In a pack's folder it belongs to that pack and shows only in campaigns that use it; all others are the GM's own and show in every campaign. The built-in ones always show, also beside one of the same name.

### Reference card — `type: card` (added in plugin 1.0)

```yaml
lazyCampaign:
  type: card
  showIn: [run, monsters]      # optional: run | monsters | rewards. Without it: run
```

A note to look things up in. Its text shows where `showIn` says: `run` is the Reference drawer in run mode, `monsters` and `rewards` are those prep steps. A single value works too, and so do capitals. Values that are none of these are skipped and kept, so that a later version can add places; if none is known, the card shows in run mode. The card is called what the note is called, and the whole body is the author's: the plugin only shows it, without a first heading that repeats the note's name.

A card in a pack's folder belongs to that pack and shows only in campaigns that use it. All other cards are the GM's own and show in every campaign. The GM's own come first, then each pack's in the order of `packs`, by name (numbers count as numbers: "2 Dying" before "10 Torches").

"Show this note as a reference card" writes nothing beyond this. Unticking every place there takes `type` and `showIn` out again, with any value in it that this version doesn't know, and `lazyCampaign` with them if nothing else is in it.

### Pack — `type: pack` (added in plugin 1.0)

```yaml
lazyCampaign:
  type: pack
  # All optional: what the prep steps show in the campaigns that use the pack.
  monstersName: Adversaries     # what the game calls monsters
  levelName: Rank               # what it calls a character's level
  maxLevel: 10                  # the highest one, 1-99
  encounterTables: [level-1, level-2]
                                # the tables behind "Roll an encounter" on the monsters step
  treasureTables: [tier-1-loot, tier-2-loot]
                                # those behind "Roll treasure" on the rewards step
  copyOf: built-in:draw-steel   # written by "Copy to my vault": what it is a copy of
```

A pack is a folder with a pack note in it. It is called what the note is called, and the body is the author's. Every `type: table`, `type: generator` and `type: card` note in that folder or below belongs to the pack, by its place alone, so that a folder copied into the vault works at once; if pack notes are nested, the nearest one counts, and the inner pack stands on its own: the outer one's tables aren't its own, and a campaign picks each by itself. Of two pack notes in one folder the one with the shorter name has the tables, so that a copy ("Dark 1", "Copy of Dark") doesn't take them from the original; if both are as long, the first by path. A table moved out of the folder is one of the GM's own again. A pack note in the vault's root has no folder of its own, and no tables.

`monstersName` stands wherever the plugin shows the monsters step or a session's list of monsters. The field in the session note stays `monsters`, and the 5e tools keep their own words. If the pack has a `levelName` or a `maxLevel`, the characters step shows a level for everyone; a character's `level` can still be higher than `maxLevel`. `encounterTables` and `treasureTables` can be a single name too. If several of them are there, the GM picks one beside the button, and the plugin remembers it for the campaign on that device (`data.json`, not a note); until then it is the first. Without any the monsters step has no roll button, and without `treasureTables` "Roll treasure" uses the built-in generator.

A table is named as in `{{...}}`, by its id or its name. It is looked up among the pack's own tables, then the GM's own, then the built-ins, and never in another pack. A link to its note works too, but only the note's name in it counts, so of several tables with one name only the first by path can be named, unless the others have a `tableId`. When a table without a `tableId` is renamed while a pack names it, the plugin writes the old id into it, as it does for `{{...}}`.

If a campaign uses several packs, the first in `packs` that has a field counts, for each field on its own. A pack whose table isn't there is passed over.

"Make a pack from a folder" writes nothing beyond `type: pack` in the pack's note and `type: table` in the notes that the GM picks. It uses the folder's own note of the pack's name if that isn't of another type, and makes a new one otherwise.

A pack's tables show, and replace built-ins, only in campaigns that name the pack in `packs`. All other custom tables are the GM's own and show in every campaign.

**Built-in packs** are in the plugin's code (`src/content/packs/`), not in the vault, and work like any other: the same tables, generators, cards and fields. A campaign names one as `built-in:<id>`. One that belongs to the 5e tools is also on without being named, wherever a campaign shows them, after the packs that the campaign names; where they are switched off in the settings it is neither listed nor used, though a campaign's entry for it stays. The GM's own tables find what is in a built-in pack only where it is used. "Copy to my vault" makes ordinary notes of a pack in a folder of its own, `Packs/<name>` in the campaigns folder, and only when asked. Nothing ties that copy to the original but `copyOf`: if a campaign names a pack with it, the pack it was copied from isn't on by itself there. It also keeps the copy's reference cards closed until the GM opens them, as the built-in ones are. Removing `copyOf` brings the original back beside the copy.

## Secret carry-over semantics

- Sessions are the **sole source of truth**; every campaign-level secret view is a derived fold.
- A secret's identity is its `id`, copied forward verbatim. The **authoritative version** of an id is its copy in the highest-numbered session containing it (tie-break: `date`, then path, ascending).
- `carryForward(priorSessions)`: for each id take the authoritative version; carry `{id, text}` for every one that is neither `revealed` nor `archived`, ordered by first appearance. State flags never copy.
- Carry runs at session creation and via "Sync carried secrets", which is **strictly additive** — it inserts missing ids and never removes or overwrites rows.
- Deleting a carried secret writes `archived: true` (tombstone). True row removal is allowed only when the id appears in no earlier session (otherwise the prior copy would resurrect it).
- A tombstone's `text` is typically empty and gets pruned from frontmatter on write ("cleared = deleted"); the reader never treats a missing/non-string `text` as a reason to drop the whole row — an id-bearing row always survives with `text: ""`. Dropping the row would silently un-tombstone the secret on the next carry-over sync.
- Revealing, hiding, retiring or restoring a secret in session N applies the same change to the copies in later sessions, because the latest copy decides its state. Retiring skips a later copy that is already `revealed`. Sessions before N are left alone, and no copy is ever added this way.
- Duplicate ids within one session: readers dedupe keep-first and report a notice.
- Carried-count badges are derived at render time, never stored.

## Plugin-local storage (`data.json`)

Outside this compatibility contract; documented for completeness.

```jsonc
{
  "settings": { /* typed settings model, src/settings/settings.ts */ },
  "ui":       { "lastCampaignId": "c-4k2j9x", "lastMode": "prep",
                "lastSessionPath": "Campaigns/Greenhollow/Sessions/Session 4.md",
                "runTextSize": "md" },
  "hints":    { "dismissed": ["prep-board"] }
}
```

Written only through the single `loadPersisted`/`persist` pair in `main.ts`.
