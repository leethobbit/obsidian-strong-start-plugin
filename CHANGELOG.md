# Changelog

All notable changes to this project are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning: semver (pre-1.0, breaking changes bump MINOR).

Every user-facing change adds a line under `[Unreleased]` **in the same commit** — a pre-commit hook enforces this (`[skip changelog]` bypasses it for non-user-facing work).

## [Unreleased]

### Added

- Each campaign shows the 5e tools only if it plays 5e. The System field decides: if it names another game ("Shadowdark", "Pathfinder 2e"), the encounter benchmark, monster builder, 5e reference in Run, solo rules, and the tables of 5e monsters, spells, magic items and stress effects are gone from that campaign. "Roll treasure" and the treasure generator leave out their line of 5e magic items there. Without a system, with any wording of 5e, or with D&D, unless it names an older edition ("D&D 3.5", "AD&D"), everything stays. If it guesses wrong, there's a "5e tools" box below the system on the Foundation tab. What you switched off in the settings stays off everywhere.
- Packs: keep the tables for a game in one folder, with a note in it that has `type: pack` under `lazyCampaign`. A pack's tables show only in the campaigns that use it, each pack under its own name in Tables. Pick a campaign's packs on the Foundation tab, or when you create it. Two packs can have tables of the same name, and a pack's table can replace a built-in one just for its campaigns. Your other tables show everywhere, as before. A table can say which heading it goes under in its pack with `category` (characters, places, plots, items or monsters). What a table or generator in a pack names in braces is never taken from a pack that the campaign doesn't use. It stays as written instead, so you notice that the pack relies on another one.
- "Make a pack from a folder" turns a folder of ordinary notes into a pack, without writing any properties by hand. It's a command, a button on the Foundation tab, and an entry in a folder's menu in the file explorer. It shows which notes hold a table or a list, you tick the ones you want, and their text stays as it is. Run it again on the same folder to add notes that came later.
- A pack can say what prep calls things in its campaigns: a name for monsters ("Adversaries"), a name for level ("Rank") and the highest level there is. It can also name some of its tables: encounter tables give the Monsters step a "Roll an encounter" button, and treasure tables are what "Roll treasure" rolls on instead of the built-in generator. If there are several (one for each level, say), you pick one beside the button and it stays picked. Set these with the pencil beside a pack on the Foundation tab, or with "Edit this pack" in the menu of the pack's note. Whatever a pack leaves empty stays as it was.
- Reference cards: show a note with rules to look up in Run's Reference drawer, below the Monsters step or below the Rewards step, in any game. Choose "Make a reference card" in the note's menu, or run "Show this note as a reference card", and tick where it goes. A card in a pack's folder shows only in the campaigns that use the pack, any other card in all of them. The note itself stays as it is, and unticking everything makes it an ordinary note again.
- D&D 2024: every campaign that shows the 5e tools now has a pack for the 2024 rules, from the System Reference Document 5.2.1, without any setup. The Monsters step gets "Roll an encounter", with tables for level 1 to 20 (made for four characters, each within the rules' XP budget) and the XP budget to look up. Run's Reference drawer gets the conditions and the travel pace, folded up at first. Tables gets the document's magic items by rarity (all but its one artifact) and its 100 trinkets. "Roll treasure", the 5e tables that were there and your own tables stay as they were.
- Draw Steel: a pack for MCDM's game. The guided way to create a campaign ticks it if the system is "Draw Steel". For any other campaign it's among the packs on the Foundation tab. The Monsters step gets "Roll an encounter", with tables for level 1 to 10 (made for five heroes, each within the rules' budget) and that budget to look up. "Roll treasure" rolls on the game's treasures, by echelon or leveled (all but its three artifacts), with a card on handing them out. Run's Reference drawer gets the conditions, montage tests and negotiation.
- Built-in packs: a pack that comes with the plugin puts nothing in your vault. "Copy to my vault…", beside its name on the Foundation tab and in Tables, makes ordinary notes of it that you can change. It says first how many notes it adds and in which folder, and lets you choose whether the campaign uses the copy.
- Your own generators: a note that lists labels and tables (`- Weapon: {{weapons}}`) becomes a card in Tables → Generators, beside the built-in ones. Every line is rolled, and each can be rerolled by itself. "New generator" makes one without writing any properties: "Add a table…" puts in a line for a table you pick, and a table that isn't there is pointed out. Say what it makes (an NPC, a location, a quest or treasure) and "Save as note" and "Send to prep" follow that. Otherwise you choose the prep step each time, with secrets, monsters and the strong start among them. A generator in a pack's folder shows only in the campaigns that use the pack, and rolls on that pack's tables first.
- Tables: "New table" beside a pack's name puts a table in that pack. Tables in a pack have a category field in the editor.
- Tables: an open table shows what to write to roll on it from another table (`{{npc-names}}`), with a copy button. Search finds these ids too.
- Tables: "Choose…" beside the built-in tables hides whole categories of them in this campaign. The roll buttons in prep and the generators still use them.
- The guided way to create a campaign asks for the system too.
- Monsters from other tools: if TTRPG Convert CLI (5e) or the Draw Steel Elements plugin has put notes into your vault, the Monsters step finds them by their real names. "goblin warrior" finds `goblin-warrior-xmm.md`, with its CR or level below the name, and its book if two books have one. The link you add shows the real name, and so does the title when you open such a note in Run. If a name could mean several monsters, Enter adds only the name, and you pick the one you want from the list. Those notes are only read, never copied or changed.
- "Roll an encounter" links its monsters: when you add "A goblin boss and 5 goblin warriors" to the session, each monster that has a note in your vault becomes a link, and you can open its stat block from the encounter in Run. The words stay as they were rolled, and what you add to them yourself stays plain text. Your own notes count too. A name that could be several notes stays plain text, but the D&D 2024 pack takes the one from the 2024 book, and a built-in pack never links to another game's monsters.
- Characters can have any level from 0 to 99. In campaigns that don't play 5e, a level is optional: Prep shows it only for characters who have one.

### Changed

- When you type in the Monsters step's field, the list below it starts with the monsters you built for this campaign. Notes that came into the vault while the step was open are found too, and in a big vault it's faster.
- A link in the middle of an entry ("3 [[Ghouls]]") can be opened from Prep too, in the lists of NPCs, locations and monsters.
- Tables: the built-in tables are together under one heading, with their categories below it.
- Run: "5e reference" is called "Reference" now, because your own reference cards are in it too. They come first. In a campaign that doesn't play 5e it's there once you have a card.
- A new table whose name is taken gets a number behind it ("Rumors 2") instead of a row of random characters.
- If a campaign's system is a name of your own ("Homebrew"), its 5e tools are hidden after this update. Tick "5e tools" on its Foundation tab to get them back.
- Run: a note open at the side is wider when there is room, so that stat blocks from Fantasy Statblocks fit.
- Prep's last step is called "Select rewards" instead of "Select magic item rewards", so that it fits any game.
- "Add front" gives each new front a name of its own ("New front 2"). With two of the same name, an edit from another device could end up in the wrong one.

### Fixed

- Generators: rerolling the first line of a monument or quest left the old one in the title, and in the name of the note saved from it. The title follows now.
- Generators: a second treasure saved as a note gets a number behind its name instead of a row of random characters.
- Run, Foundation and session zero: while a note was slow to open or couldn't be read (held by a sync, still in the cloud), the previous session or campaign stayed on screen. In Run, the clock, scene ticks and "End session" already belonged to the new session. Now the old one goes at once, the view says when a note takes a while or can't be read, and keeps trying. The dashboard's fronts and the note preview in Run do the same. The editors and the "Copy…" commands say when a note can't be read.
- Settings changed on another device are taken over as soon as they sync, without a restart, and each session keeps the clock that was used last, whichever device that was on. Before, the device that saved last undid the other one's changes.
- Half-typed text in an add field is still there when you come back to that step, session or campaign.
- Foundation: a front or system name that couldn't be saved isn't lost when you open another campaign. It's still in its field when you come back. If another device has changed the system since, that one stays and you're told.
- An edit from another device that comes in just as you start typing waits until you're done. In Prep it could put the cursor in another row, in Fronts in another front.
- Fronts: if you cleared a goal, doom or portent that another device had just reworded, nothing happened. Now you're told, and shown the new text. "Remove this front?" stays on its front when others are added, removed or moved on another device. If that front itself has changed, the question goes, and nothing else is removed in its place. Text you type in a front while another one is being removed stays in its front, and so does the cursor. Ticking a portent whose text couldn't be saved saves both. An empty `- [ ]` line in the note no longer puts a new portent in the wrong place, and has no dot on the dashboard.
- Tables: of two tables with the same name, the second goes by a number (`{{weather-2}}`). Renaming it broke that reference. Now it's kept.
- On a phone, the folders of a note in the list below a field ran past its edge. Now they wrap.
- An NPC, location or monster typed with a link inside ("3 [[Skeleton]]") showed its brackets in Prep and Run. Now it shows the name, and in Run it's a link.
- A campaign link written by hand without quotes (`campaign: [[Mill]]`) works. Such notes weren't listed.
- Run: text between two `---` lines at the start of a strong start or an NPC's note was missing. Now it shows.
- One table note that can't be read no longer hides the tables after it. You're told which one, or how many.
- Tables: if a table's note was renamed or moved while you were editing the table, saving failed. Now it saves.
- Tables: the die next to the number of entries counts their weights, so it's the die you would roll.
- Tables: a built-in table that you had open no longer says "replaced by your table" after your table is gone.
- Quick clicks on + or − of a character's level all count.
- A dialog that can't finish saving can be left after ten seconds, and says so. If the save comes through later, you're told and stay where you are.
- Tables: renaming a table that was called like dice ("d20") no longer writes that name into its note as an id. `{{d20}}` rolls the die, so the id was of no use to any table.
- Dialogs: screen readers say what each field is for.
- Dialogs: Enter on "Cancel" cancels. In most small dialogs it created or renamed the thing instead.
- The campaign list no longer says "New campaign…" after you cancel creating one.

## [0.9.1] - 2026-12-30

### Fixed

- Run: on a phone or in a narrow pane, a note you opened could start further down, with its name and the way back out of sight. Now it starts at its top.
- Run: a note open at the side jumped back to its top whenever the board was drawn again (a scene added on another device, another note changed). Now it stays where you were, also in stat blocks that another plugin draws.
- Run: going back from a note that was slow to open put its text below the lists.

## [0.9.0] - 2026-12-28

### Added

- Prep, step 1: "Since last time" shows the previous session's recap and what is still open: the players' wishes, unplayed scenes, open quests, and what comes next on each front. One press turns a line into a scene or a secret.
- Prep: the NPCs and Locations steps offer what the previous session listed, one press to add. An NPC marked as dead isn't offered.
- End session asks what has changed, after the recap: quests finished, rewards handed out, NPCs who died, and portents that came true (folded, in case the players can see your screen). A loose end you type there becomes a secret for the next session or a quest. All of it can be skipped.
- Rewards can be ticked as handed out, in Prep and when you end the session. Those left over show up in "Since last time", one press to add them again. Rewards from before this version aren't brought up until you tick one of them or end their session.
- Rewards can have detail below them, as scenes do: properties, value, where it lies. Run shows it with the reward.
- Tables: a search field above the list. Your own tables now come first, before the built-in ones.
- Prep: an Add button below or beside every list you can add to, in session zero and the six truths as well. Enter still works.
- World: each NPC and location says which sessions you prepped it for. It comes from the lists in your session notes, so it can't tell whether the players ever met them.
- A short explanation of fronts, grim portents and doom, where you create them.

### Changed

- Prep: long scenes, secrets, rewards and truths wrap, so all of the text shows. Secrets look like the other lists, and "Remove" is now an ×.
- "Start session 1" is one press from the dashboard, the Sessions tab and Run.
- The commands "New session" and "Create campaign" open Strong Start instead of the note they made. So does "Quick create".
- With no campaigns yet, the top of the view has a "New campaign…" button instead of a list with nothing else in it.

### Fixed

- Prep: picking a suggested NPC, location or monster adds a link to its note. It used to add just the name, and for an NPC or location a "Create note" button that made a second note. On NPCs and locations added that way before, the button now says "Link note".
- Prep: typing the full name of an NPC, location or monster and pressing Enter adds that one. It used to add the first in the list that had those words in its name.
- Prep: the previous session's fields disappear as soon as you pick another session. While its note was slow to load, or couldn't be read, they stayed open, and what you typed was saved in the previous session. Prep now says when a note can't be read, and tries again.
- On a phone: swiping a dialog down with something filled in, then choosing "Keep editing", left it off the screen with no way back. Such a dialog now stays where it is; its buttons still let you leave.
- Dialogs can't be changed while they are saving, and say so if it takes a moment. What you typed in that moment was lost.
- Prep: rewards with points below them keep those points. Changing anything in the list used to turn them into rewards of their own. "Copy session sheet" did the same.
- A new note whose name starts with dots ("...and who paid?") gets a name without them. Obsidian hid the note.
- Prep and Run: when two campaigns have a note of the same name, a session's NPCs, locations and monsters lead to its own campaign's.
- Prep: when a change to a session couldn't be saved, going to another session and back could show the text from before it, and your next edit then replaced it. A scene that couldn't be saved is now always tried again when its note changes.
- Prep, on an iPhone or iPad: what you are typing in a secret is kept when the session's note changes meanwhile, by a sync for example.
- Prep: the field for a new secret stays in sight as the list grows. A rolled truth no longer sticks out of the page.
- Dashboard: the cards no longer touch each other.
- Links to notes work wherever Strong Start shows a note's text: the strong start, scene details and opened notes in Run, and the pitch, house rules and session zero on Home. Clicking one did nothing.

## [0.8.0] - 2026-12-26

### Added

- Scene carry-over: mark scenes as played in Prep as well as in Run, and use "Bring over unplayed" in the Scenes step to add what the previous session didn't get to. With "Carry unplayed scenes" switched on in settings (it's off by default), every new session starts with those scenes. The whole feature can be switched off too. Thanks to [Kerdude](https://github.com/Kerdude) ([#2](https://github.com/leethobbit/obsidian-strong-start-plugin/pull/2)).
- Everything in Strong Start can be used from the keyboard, including secrets in Run and the steps in Prep, and shows where the focus is.
- Prep: Alt+1 to Alt+8 (Option on a Mac) jump to a step. Ctrl/Cmd+1 to 8, which Help listed before, are taken by Obsidian's own "Go to tab" unless you change those.
- The search in Obsidian's settings finds Strong Start's settings (Obsidian 1.13 and later).
- Screen readers hear the result of a roll, which step, tab or filter is chosen, and what a button belongs to ("Remove Tilly", not just "Remove").

### Changed

- Narrow panes: the menu on the left shrinks to icons, and Tables shows either the list or the table you opened, with "All tables" to go back.
- Run: scenes and secrets are stacked unless there is room for them side by side. In a small pane, the open log takes up less than half of it.
- Prep: "New session…" has moved from the session list to a "+" button next to it. In the list, one press of an arrow key too many created a note.
- Small grey text is easier to read, in dark and light themes.
- Run: the session clock no longer starts when you open Run. It starts when you tap it, or when you first tick a scene, reveal a secret or log something. Tap it again to pause. It keeps going when Obsidian restarts, and from one hour on it reads `2h 52m`. "Reset clock" is in the "⋯" menu.
- Ending a session now opens the list of sessions. The dashboard shows open secrets, and your players may still be looking.

### Fixed

**At the table**

- A clock left running, for example overnight, no longer counts up to 172 hours: after six hours without a tap or a key in Run, it goes back to the last one and stops there.
- The prep timer only counts while you are working in the window. It used to add the hours your computer was asleep.
- A peeked secret turns face-down when you move Strong Start to another window, press Escape, leave Run or switch to another tab. In a separate window, clicking elsewhere works again too.
- Escape no longer switches from Strong Start to another open tab, which could be the session note with every secret in it.
- Safety card: Escape closes it, long lists scroll, and it no longer tells players to tap an X that isn't there.
- On phones, "End session" and the "⋯" menu in Run are no longer off the screen.

**Working without losing your place**

- Prep: when the note was changed elsewhere while you were typing, Enter no longer puts your next words into the scene or secret below, and Tab no longer loses the cursor.
- The panel no longer jumps to the top, and the cursor stays where it was, when you tick, roll, reveal, add or move something, or when a note changes on another device.
- Holding Enter a moment too long no longer presses a button several times, for example removing one row and then adding new ones.

**Phones and tablets**

- The tab bar at the bottom stays right above Obsidian's toolbar. It used to move further up each time that toolbar was hidden.
- Prep: the "⋯" menu is no longer off the screen. "Open session note" is in it.
- Tables: the credits no longer cover the list.
- The page no longer scrolls sideways, and buttons are large enough to tap.
- With the phone on its side, there is room for the content.
- On tablets, tables of your own that replace a built-in one no longer show their name one letter per line.

**Narrow panes**

- Dice and the other pop-ups in Run are no longer cut off at the edge.
- The result of a roll in Tables is on the screen, not below it.
- Long names, filters and rows wrap instead of being cut off.
- Run: an NPC or location you open starts at its top, not somewhere in the middle.

**Notes edited by hand**

- Safety lines, veils, secrets, NPCs, locations and monsters typed straight into a note's properties now show up even if they aren't in the plugin's own format: a single value instead of a list (`lines: spiders`), a line with a colon and no quotes (`- Violence: off-screen only`), a link without quotes (`- [[Ann]]`), a number, or a secret that is just text without an `id`.
- Saving no longer removes what the plugin can't read from such a list, or your own fields from a secret. Only the entry you changed is rewritten.

**Notes with the same name**

- A location, NPC or other note named after its campaign no longer empties the lists it belongs to.
- Two campaigns with the same name no longer show each other's sessions, characters and notes.
- Renaming a campaign, a location or another note in the plugin no longer moves notes to the wrong campaign when two of them have the same name. A campaign with a `#` in its name, which old versions allowed, takes its notes along too.
- A note whose link leads to no campaign is still listed if it is in a campaign's own folders, for example after a folder was renamed outside Obsidian.
- New notes link to their campaign by its path when its name isn't unique. Links the plugin makes to NPCs, locations and monsters do the same, and links with an alias open the right note from Prep and Run.
- Campaign wizard: characters are no longer lost if the campaign's name has a `:`, `#` or `?` in it.
- "New session" works even if a note called "Session 4" is already there. The new one is then named after its campaign, too. Clicking twice no longer shows an error.

**Tables**

- Percentile tables that end in `00` (`96-00`) load. One such row used to hide the whole table.
- Tables with names in other alphabets no longer replace each other. You can also write a custom table's name in the braces: `{{Rumors at the inn}}`.
- Renaming a table no longer breaks the tables that refer to it.
- A copied table note is listed next to the original, even if both have the same `tableId`.
- The solo and stress tables are in the Tables panel, where Help sends you.
- Table editor: the `d6` at the top of a die table follows the number of entries. Notes under a bullet move with it, and you are asked before they are deleted along with it.

**Monsters**

- Changing a monster's armor class, hit points or other numbers now updates the stat block in its note. If you have reworked the stat block, or it came from a preset, only armor class and hit points are replaced, and you are told if something in it no longer matches.

## [0.7.0] - 2026-12-25

### Fixed

**Changes made elsewhere are kept**

- The plugin now saves only what you changed, on top of what the note says at that moment. Several screens used to write back their own remembered copy, which could undo an edit made on another device, in a split pane or by hand. This covers session zero, prep secrets, NPC, location and monster links, step ticks, End session, campaign settings, and the entity and monster editors.
- If a section you are typing in also changes on another device, the two are merged line by line. When both sides rewrote the same line, both versions are kept and you are told.
- An edit from elsewhere that lands right after one of your own saves now shows up. The board used to take it for its own save and ignore it.
- Session zero: adding a line, veil or tick no longer erases safety lines that arrived from another device.
- Session zero: if the note itself arrives from another device while you are typing, your text is added to it. It used to replace what the note said.
- Run mode: ticking a scene changes only that line. Scenes added elsewhere stay, and so do your bullet style and indented notes.
- Session zero: switching campaigns while typing can't put one campaign's text into another campaign's note. Two campaigns kept in one folder each get their own session zero note.
- Entity and monster editors: the note's text is only written if you edited it, and you are warned if it also changed on disk.

**Secrets**

- Revealing, hiding, retiring or restoring a secret in an older session now sticks. If a later session held a copy of that secret, the change was ignored everywhere except the older note.
- Run mode: double-clicking "Mark revealed" no longer breaks Undo. Undo takes back the reveal in every session it changed, even if saving it took two tries, and leaves other reveals alone.
- Secrets ledger: if a reveal can't be saved, the dialog stays open with your note in it.

**Typing and clicking**

- Escape, a click outside the dialog, or Cancel now asks before discarding unsaved work in the entity, monster and table editors, End session and the campaign wizard.
- The first click after typing works. Saving the text used to redraw the button under the mouse, so the click did nothing.
- If a save fails, what you typed stays on screen and is saved with your next edit. This now covers prep text, pitch, house rules, session zero and the system field.
- End session: trying again after a failed save no longer adds the recap twice.
- If creating a session, campaign, character or table note fails, no half-made note is left behind.
- Renaming or moving the open session note keeps Prep and Run on that session, along with the last thing you typed. They used to jump to the newest session.
- A half-typed log line, secret, line, veil or link survives a refresh.
- Entity and monster editors: you can save after the note was renamed elsewhere, and the new name is kept.
- Generators: sending a quest to the Scenes step keeps a scene's indented bullets with it instead of making each one a scene.

## [0.6.2] - 2026-12-24

### Fixed

**Lost or misplaced notes**

- Prep board: text you type is saved before the board refreshes. Previously, when another campaign note changed while you were typing (a sync, a split pane, a table edit), text could disappear from the board and then be erased from the note by your next keystrokes.
- "Prep session N", the Prep dropdown's "New session…" and the New session command now always open the session they just created. Previously the board could open the session before it, so prep went into the wrong note.
- Table editor: saving a table replaces only its rows. Prose, headings and other tables in a hand-written table note used to be deleted, even if you changed nothing. Die tables stay die tables, with their columns, blank rows and gaps in the numbering; new entries fill blank rows first. If the note changed on disk while the editor was open, you are now warned before saving over it.
- Foundation: editing a front changes only the line you edited. Text the plugin doesn't recognize in the Fronts section (an introduction, a table, a second `**Doom:**` line) stays where it is, and an edit made on another device is no longer overwritten. If a save fails, what you typed stays in the field and is saved with your next edit.
- Typing a line that starts with `## ` in a text box no longer adds another copy of that section to the note on every autosave; it is saved as a `### ` heading. A code fence you leave open is closed when saved, so it can't swallow the sections after it.
- A `## heading` inside a code fence is no longer mistaken for the start of a new section. As a last safeguard, a save that would change any other section of the note is refused with a message.
- End session adds to the note's Recap and Stars and wishes sections instead of replacing what is already there, so ending a session twice keeps both recaps.
- Session zero: a `Session zero.md` the plugin can't link to its campaign (no plugin frontmatter, or a broken link) shows its text instead of empty editors, whose first save replaced what was there.
- NPC, location and monster chips, prep step ticks and dashboard portent pips are applied to the note as it is now, not to a remembered copy, so quick or simultaneous changes don't undo each other.
- Editing a managed note's body outside the plugin (a split-pane hand edit, a sync client) now refreshes open panels; previously only frontmatter changes did, and a stale panel's next write could revert the hand edit.
- Hand-written or newer-version fields under `lazyCampaign` frontmatter are preserved when the plugin writes a note — previously any field a codec didn't recognize was silently deleted on the first write.
- A retired (archived) secret hand-edited to an empty text no longer loses its tombstone — which previously let the next carry-over resurrect it.
- Secrets ledger actions now read the note's current state when they save, so two quick actions can't undo each other.
- Run mode: a log entry whose save fails is rolled back and its text handed back to the input instead of showing a phantom entry.
- Custom tables: a disabled (`0x`-weighted) row survives an editor round-trip instead of silently reverting to weight 1; table notes with a BOM or an empty frontmatter block no longer lose their frontmatter when edited through the table editor.
- Note names strip Obsidian link-breaking characters (`# ^ [ ]`), Windows-reserved names, and trailing dots, so `[[wikilink]]` joins can't silently break.
- Campaign wizard: double-clicking "Create campaign" no longer creates duplicate campaigns.
- "Create starter campaign" / "Create demo campaign" refuse to run when the campaign already exists instead of building a half-duplicated folder.

**Layout**

- Run mode: long scenes no longer run across the Secrets column and the sidebar ([#1](https://github.com/leethobbit/obsidian-strong-start-plugin/issues/1)). The same fix removes the grey blocks behind section headers, tabs and icon buttons.
- Run mode no longer scrolls sideways, and the closed 5e drawer can't be reached with the Tab key.
- The recap box in End session is full width, and the level +/− buttons are no longer slivers a few pixels wide.

**Other**

- 5e Monster Builder: setting "Attacks per round" away from the table default and back no longer corrupts damage-per-attack at CR 1/8, 9, 16, and 17; the preview title now updates as you type the name.
- 5e benchmark card: fractional CRs render as 1/8, 1/4, 1/2, and the "single monster may be deadly" line rounds a mixed-level party's average to a real CR instead of printing "CR 3.5".
- The ribbon icon and commands now land on the requested tab even when the view was restored with the workspace (deferred views).
- The session clock, dice toasts, undo window and prep timer keep working in a pop-out window.
- Long sessions no longer accumulate detached UI trees: re-rendered regions (header, prep board, run scenes/secrets, tables) release their old listeners instead of holding them until the view closes.
- Help panel: the "Reset tips" link is now labeled "Reset tips and welcome" to match what it does.

## [0.6.1] - 2026-07-14

### Fixed

- Community-store review feedback, no visible changes: the scene-row `:has()` selector and the dice toast's reduced-motion `!important` declarations were replaced with equivalent CSS, and two inline lint-rule disables were removed in favor of lint-config exemptions.

## [0.6.0] - 2026-07-14

### Added

- Revealed secrets can be re-hidden after the undo window passes: run-mode cards carry a quiet eye-off button, and the Secrets ledger's revealed rows gain Hide and Retire actions. Re-hiding returns the secret to in-play (it carries forward again) and keeps any reveal note.
- Funding link (GitHub Sponsors) in the plugin manifest and the repo sidebar.

### Fixed

- Monster Builder: switching Role now re-suggests the proficient-ability chips (and clears them on None) as long as you haven't hand-edited them — previously the suggestion only ever applied once. A customized chip set still survives role swaps untouched.
- Tables Roll view: the table list no longer jumps back to the top when you pick a table (and the result pane holds its place on Reroll), and long table names wrap instead of clipping — Obsidian's own button styling had been overriding the list's flat rows, rendering them as centered single-line pills.

### Changed

- Run mode UI pass: Scenes and Secrets sit side by side as equal-width columns (stacking again on narrow panes), every collapsible section header (run sections, glance sidebar, World groups, 5e drawer) is a couple of sizes larger, and a scene's detail chevron is overlaid on the scene bar itself — full pill height, no chrome of its own — instead of a detached button beside it.

## [0.5.0] - 2026-07-14

First public release (BRAT beta) — everything below shipped between M0 and this tag.

### Added

- 5e Monster Builder (M18, with the 5e module): build a custom monster from the Lazy GM's 5e Monster Builder Resource Document's statistics-by-CR table — pick a CR (or let the party's levels suggest one), start from one of the seven general-use stat blocks (Minion through Champion), tune AC/HP/attacks with automatic damage re-splits, tag a tactical role, and toggle the document's ten monster features with a live stat-block preview. Saves as a new `type: monster` campaign note (readable markdown stat block, freeform notes section) with rename-safe editing from the World tab, the prep Monsters step (which links the new note as a chip), and the run-mode 5e drawer.
- Boss-and-minions pairing table (filterable) and monsters-by-adventure-location encounter tables in the prep Monsters step and the run-mode 5e drawer.

- The prep board's Scenes step can author per-scene detail: a toggle on each row opens an indented textarea (accented when detail exists) writing the scene's detail block.
- Run mode's Scenes and Secrets sections are collapsible and much more compact — hidden secrets are one-line masked rows (peek/reveal/undo unchanged), and a scene with a detail block gains a chevron that expands its rendered detail in place.
- Run mode's glance sidebar is now master-detail: tapping an NPC, location, monster, or reward link opens a focus pane in the sidebar — key fields (NPC role/location/status, location aspects) plus the rendered note body — with back, edit-in-modal, and open-note actions, instead of leaving run mode for a new leaf. Inline `[[links]]` inside reward rows are tappable too.
- Run mode's log bar grows into a collapsible Log/Notes pane: the `## Log` history is finally visible (rolling, timestamped, auto-scrolling) above the append input, and a Notes tab holds a free-form scratchpad saved to the session's `## Notes` section. Pinned, debounced writes — typing then instantly switching sessions can't lose keystrokes or write to the wrong note.
- Session notes gain a `## Notes` scratchpad section (scaffolded on new sessions; older notes gain it on first write) — the home of run mode's Notes tab.
- The Whitesparrow starter seeds a sample party of four (rogue/fighter/cleric/ranger, level 3, backstories hooked into the adventure) — the Characters prep step and the 5e benchmark card light up out of the box, and session 1 arrives with all eight steps done. Every sample body opens with a "swap in your table's real party" line.
- The Whitesparrow starter campaign is now discoverable in the UI, not just the command palette: the no-campaign Dashboard empty state gains a "Start with Whitesparrow" button, and the campaign wizard's first step links to it.

- Full in-plugin editing (M17) — prep a whole game without opening a raw note:
  - A shared entity editor for characters, NPCs, locations, and quests: every frontmatter field (player/role/level, NPC role/location/status, quest status) plus the whole note body, with rename-on-save that updates links everywhere and a guard against overwriting notes changed on disk mid-edit.
  - A new **World** tab on Home listing the campaign's party, NPCs, locations, and quests — row tap to edit, one-tap quest done/reopen toggle, and per-group "New …" creation with all fields up front.
  - Pencil buttons on the prep board's roster rows and NPC/location chips opening the same editor (chip label click still opens the note).
  - Session zero's Expectations and Logistics prose is now editable in place.
  - Foundation gains a House rules editor and a campaign details card for the advisory `system` label.
  - Sessions list rows gain "Edit date" (the session number stays the stable key).

- Starter campaign (M16): the "Create starter campaign" command builds the document's own CC-BY village of Whitesparrow and "The Night Blade" adventure — foundation, a sample party of four (clearly marked replace-me characters, so the Characters step and 5e benchmark work out of the box), eight NPC notes, five location notes, a quest, and session 1 prepped through all eight steps.
- Stress effects (M16, with the 5e module): the document's stress-check procedure in the run-mode 5e drawer — consent caveat first — plus rollable trigger and result tables.
- Stars and wishes (M16): two optional prompts in the end-session flow, saved to their own section so player-facing recap exports never include table feedback.
- Phone shell (M12): bottom tab bar (Run · Prep · Home · More) replacing the desktop rail on phones, a native "More" sheet (quick roll, Tables, Secrets, Help), prep as a step-list → full-screen step editor drill-down with a back header, soft-keyboard handling so the run-mode log bar rides above the keyboard, and a compact run top bar on narrow widths.
- Prep timer (M13): a quiet "Prep: N min" toolbar counter (counts only while the board is visible) and a congratulatory toast when all eight steps are done under thirty minutes — never a guilt trip when over.
- Sessions sub-tab on Home (M13): every session with date, prep/played status, and recap presence at a glance, plus per-row continue-prep/run/rename/open actions.
- Rename session note (M13): the title is free text; the session number stays the stable key.
- Alt+R (M13): roll inspiration for the step you're working on, even while typing.
- Dice tumble on roll chips and a card-flip on secret reveals in run mode (M13) — both disabled under reduced-motion; advantage/disadvantage rolls now get the nat-20/nat-1 garnish when the kept die earns it.
- More first-use hints (M13): run-mode secret peeking, foundation editing, generator rerolls.
- Wilderness travel & exploration reference (M15): travel roles, group stealth, and the journey framework as a section in the run-mode 5e drawer.
- Lazy Solo 5e module (M15, feature-toggleable): the document's solo oracle tables (chamber events, monument effects, treasures) in the tables panel plus the full procedure in Help.
- "Copy player recap" command (M15): a shareable campaign recap built from played sessions' recaps and revealed secrets only — unrevealed and retired secrets are excluded by construction.
- "Copy session zero guide" command (M15): pitch, truths, expectations, and lines/veils as a hand-to-players page.
- Quest notes (M15): the quest generator's "Save as note" now creates a managed, linkable `type: quest` entity under the campaign's Quests folder.
- "Create demo campaign" command (M14): a fully populated example campaign (played session, mid-prep session with carried secrets, party, NPCs, locations, session zero) for first-run evaluation.

### Changed

- The plugin is now **Strong Start** (id `strong-start`, previously the working title "Lazy GM's campaign manager" / `lazy-campaign`): manifest, view type, and CSS class prefix all renamed. Notes are untouched — the `lazyCampaign` frontmatter namespace is part of the frozen schema contract and keeps its name. Anyone on a pre-rename build must reinstall under the new plugin folder (`.obsidian/plugins/strong-start/`) and re-enable; settings carry over by copying `data.json` across.
- The run drawer's "Quick monster stats" section is now "Monster stats by CR", backed by the Monster Builder document's fuller per-CR table (HP ranges, attack counts, per-attack dice) instead of the older resource document's rough formulas — the two documents disagree, and the newer table wins everywhere monsters are built.
- Run mode's dice popover now composes any pool — dice-count stepper, die-type buttons (d4–d100), and a modifier stepper replace the fixed presets; the toast shows the per-die breakdown, and the popover stays open for rerolls. Natural-20/1 garnish now keys off the natural die, so 1d20+5 rolling a 20 still earns it (multi-die pools never do).
- Scene checklists understand per-scene detail: indented lines under a scene bullet in `## Scenes` parse as that scene's detail block and round-trip through prep edits and run-mode toggles. (Previously, indented sub-bullets silently flattened into top-level scenes on the next write.)
- Navigation rail now shows a text label beside each destination icon (wider rail) instead of icons alone.
- SCHEMA.md is frozen at contract 1.0 — additive-only from here (M14).
- README rewritten with the weekly loop, feature overview, screenshots, and install instructions (M14).
- Feature toggles in settings now refresh open plugin views immediately instead of waiting for the next re-render.

### Fixed

- A plugin view restored on app startup never subscribed to the campaign store (the store didn't exist yet), leaving the campaign switcher stuck on "New campaign…" and the whole view blind to note changes until closed and reopened.
- Switching to the prep board after an entity rename (or any external frontmatter change made while the board was hidden) showed stale chips/secrets from the previously cached session model (M17).
- Run mode's top bar no longer clips the End button behind a horizontal scrollbar in narrow panes.
- Icon buttons across the plugin rendered blank: Obsidian's default button padding squeezed the icon SVG to zero width inside fixed-size buttons.
- The 5e reference drawer closed itself when clicking the manual party size/level steppers.
- Campaign options menu was a stub — it now offers rename (link-safe, folder-aware), archive/unarchive, open note, and new campaign; archived campaigns are labeled in the switcher.
- Typing then switching sessions within the save window could write prose into the wrong session's note; writes are now pinned to the note they were typed against, and pending edits are flushed (not dropped) on any switch or view close.
- Tapping two grim-portent pips quickly (dashboard or foundation) silently reverted the first toggle; fronts writes are now serialized.
- Dashboard's "Continue prep" opened whatever session the prep board last had open instead of the session the card describes.
- Ctrl/Cmd+1–8 no longer switches prep steps while typing in a field.
- Enter while confirming an IME composition candidate no longer submits forms or commits rows early.

### Added (v1, M0–M11)

- Initial scaffold.
- Campaign manager view: single host view with icon-rail navigation (Home, Prep, Run, Secrets, Tables, Help).
- Create campaign: quick-create form (name + optional system) that scaffolds a campaign note and folder.
- Sessions: auto-numbered session notes with a managed body scaffold (no secret carry-over yet).
- Dashboard: next-session card and recent-sessions list, with a zero-campaign empty state.
- Prep board: the eight-step master→detail workspace (Characters, Strong start, Scenes, Secrets, Locations, NPCs, Monsters, Rewards), replacing the placeholder panel.
  - Master list: state circles (not started / has content / manually marked done), per-row live summaries, click-to-select, and Ctrl/Cmd+1–8 keyboard step jumps.
  - Toolbar: session selector (with "New session…"), "Open note", a "Run" button (Notice stub until run mode lands), and "N of 8" progress.
  - Strong start: a section-backed textarea with idle-debounced + blur-flushed writes.
  - Scenes/Rewards: a shared one-line-row list editor over bullet-list body sections (add/remove/reorder).
  - Secrets: frontmatter CRUD (add/edit/remove) with a progress count toward 10.
  - Locations/NPCs: a shared link-chip editor with vault-note typeahead and a "Create note" affordance that converts an unresolved chip to a wikilink.
  - Monsters: the same chip editor without note-creation, suggesting from any vault note.
  - Characters: a read-only roster scanned from `type: pc` notes, plus a "Create character note" form.
  - Focus-preserving re-renders: the plugin's own frontmatter/section writes take a "soft" path that skips rebuilding the active editor, and an external write to the open session note defers the rebuild until the field loses focus — the caret survives either way.
- Dashboard: the next-session card's primary action now opens the Prep board directly ("Continue prep"/"Prep session N") instead of the raw note, with 8-dot step progress; "Open note" stays as a secondary action.
- Rolling engine: seedable dice roller (full `NdM±K`, bare `dM`, constants), weighted table rolls, and `{{...}}` template expansion (dice or nested table references, recursion-capped and cycle-safe).
- Built-in tables: the four "Example strong starts" lists (cities and towns/sewers/wilderness/dungeons), the four "Secrets and clues" prompt categories, and the NPC generator's first/last name lists — vendored from the Lazy GM's Resource Document (CC-BY 4.0), with a combined `npc-names` table demonstrating template expansion.
- Uniform inspiration-roll chip (result + Insert/Reroll/Dismiss; rolls never auto-insert) wired into the Strong start step (environment picker), the Secrets step (category picker, inserts as a new secret), and the NPCs step ("Roll a name", fills the add-NPC input without creating a note).
- Tables panel: replaces the placeholder — category-grouped table list, roll button, a session-only result stack with Copy/Reroll and an expandable "How this rolled" trace, and a CC-BY attribution footer.
- Command: "Roll on a table" — fuzzy-pick any registered table and roll it once as a Notice.
- Settings: an About section with the Lazy GM's Resource Document attribution and source link.
- Secret carry-over: new sessions now seed their `secrets[]` from every unrevealed, non-retired secret in prior sessions, always taking the latest-edited copy of each.
- Prep board Secrets step: a "Carried over" strip (hourglass, origin session tag, aged tint that deepens the longer a secret has ridden along) with a single Retire action, separated from a "New this session" list; a "Sync carried" button re-runs carry-over additively and reports how many secrets it brought in; a "Show retired" toggle reveals tombstoned rows with a Restore action. Deletes now route through one helper that tombstones (`archived: true`) instead of removing a row whenever an earlier session would otherwise resurrect it.
- Secrets ledger panel: replaces the Secrets placeholder — a stat line, filter chips (All/In play/Revealed/Retired) plus a text filter, and a grouped list (In play/Revealed/Retired) with carried-count badges, aged tint, and Reveal (optional "how did they learn it?" note)/Retire/Restore/Open session actions. Reveal and retire/restore always write to whichever session note holds the authoritative copy, not necessarily the newest one.
- Dashboard: a "Secrets in play" card — count, the three most-carried in-play secrets, an hourglass staleness hint once any secret has carried three or more sessions, and an "All secrets →" link to the ledger.
- Custom tables: a "New table" button and "My tables" group in the Tables panel — paste a plain list (optionally with `3x ` weight prefixes) or write a die-range markdown table into a note under `<campaignRoot>/Tables/`, and it rolls alongside the built-in tables. A user table whose id matches a built-in one shadows (replaces) it; the built-in row shows a muted "hidden — replaced by your table" badge with a peek-and-restore hint instead of disappearing outright.
- Table editor modal: name + one big textarea, a live "dN · N entries" footer, and a "Preview roll" button that rolls the draft in place (including any `{{...}}` references to real tables) before you save.
- Built-in tables: the remaining Lazy GM's Resource Document tranche — NPC generator's ancestry/worldview/appearance & mannerisms/profession lists; character/group connections (20 each); the ten quest templates; the "Core Adventure Generators" section's patron/quest/location/monument/item/condition/description/origin/chamber/discovery/wall-decoration/dungeon-monster/trap/treasure/spell tables; the treasure generator's consumable and magical item lists; random traps (flavor/type/trigger); random monuments (origin/condition/unusual effect/100 structures); random underground connectors; all fifteen "Random Chambers" dungeon-type room lists; random items (weapon/origin/condition/armor/mundane/spell effect/potions of healing); random town events (sentiment/mundane/weather/fantastic); and the ten CR-banded "Random Dungeon Monsters" lists — 80 core tables in total now, all rollable from the Tables panel.
- Generators: one-click NPC, Treasure, Quest, Trap, and Monument generators (`src/generators/`) that compose several core tables into a structured result, each line tracking its source table id for a per-line reroll.
- Tables panel: a Roll/Generators sub-tab strip — Generators shows a card per generator with a Generate button; the composed result card offers per-line reroll dice, Copy, Save as note (NPC → an NPC note with the roll under "Generator notes"; Trap/Monument → a location note with the aspects under "## Aspects"; Treasure/Quest → a plain note in the active campaign's folder), and a "Send to prep ▾" menu that inserts into whichever session Prep currently has selected.
- Prep board: NPCs step gains a "Generate NPC" button (preview card + "Use this name" fills the add-NPC input, same as "Roll a name"); Rewards step gains a "Roll treasure" one-liner chip; Locations step gains a "Roll a monument" one-liner chip.
- Run mode: replaces the placeholder — a read-optimized, big-type, at-the-table panel showing the same session Prep has selected (or the latest, or a "Go to prep" empty state with none prepped yet).
  - Top bar: session label, an elapsed timer (starts the first time the panel shows a session, in-memory only), a d20 quick-roll button with a chevron popover (d4/d6/d8/d10/d12/d100/2d6 presets plus advantage/disadvantage), a safety-tools button, and an End session button; an overflow menu holds a three-step text-size stepper (persisted).
  - Strong start renders as rendered Markdown at the largest read-aloud size.
  - Scenes: a one-tap checklist — tapping a scene toggles strikethrough/done and sinks it below the undone ones (visual order only); persists as `- [ ]`/`- [x]` task syntax. Scenes/Rewards' shared list editor in Prep now round-trips that done flag without ever exposing a checkbox itself.
  - Secrets: face-down cards (a redacted-pattern mask + lock icon, never low-contrast text) that peek open on tap, offer "Mark revealed" (writes `revealed: true` on the open session's copy, one-tap, no note), and show a transient ~5s Undo; revealed cards stay open with an unlock icon.
  - Glance column: collapsible NPCs/Locations/Monsters/Rewards sections — wikilinked entries open the note in a new leaf and show an NPC's `role` as a muted suffix when resolvable; Rewards is a read-only bullet list.
  - A d20 roll shows as a large transient toast (gold ring on a natural 20, a shake on a natural 1 — that toast only), respecting `prefers-reduced-motion`.
  - A full-screen safety-tools overlay (X-card explainer + the campaign's session-zero lines/veils, if any) closes on any tap.
  - The sticky log bar is the only editable surface: Enter appends a `- HH:MM <text>` bullet to `## Log`.
  - End session opens a modal with tallies, an optional recap (appended to `## Recap`), and a carry-forward notice, then marks the session `played` and returns to Home; "Keep running" cancels safely.
  - Bullet-list parsing gained task-row (`- [ ]`/`- [x]`) support; a new pure `run-derive.ts` computes end-session tallies and a `format-elapsed.ts` helper formats the timer/log timestamps.
- Built-in tables: campaign pitches (20), starting locations (10), campaign fronts (20), and local adventure locations (20) from the "Spiral Campaign Development" section, plus a composed (not verbatim) "Six truths inspiration" seed table.
- Home: a Dashboard/Foundation/Session zero sub-tab strip (Session zero still a placeholder — M9's); `setMode("home", subtab)` selects one.
- Guided campaign creation wizard: a full-body, five-step flow replacing the Home panel's content while active (Name & pitch → Six truths → Fronts → The party → Done), each step with inspiration-roll dice (never auto-inserting) and only the name required to finish. Reachable from the dashboard's zero-state CTA and the header's "New campaign…" option; the previous quick-create form stays available as a "Quick create" link on the wizard's first step. State is in-memory only — closing the view mid-wizard loses the draft (a deliberate deviation from the plan's persistent draft banner).
- Foundation sub-tab: a read/edit view of the campaign note's pitch/truths/fronts sections — a pitch card (rendered prose with a pencil-to-edit textarea + inspiration dice), a Six truths list editor (reusing the Scenes/Rewards list editor, now with an optional per-empty-row dice affordance) and a Fronts editor (name/goal/doom fields, tappable grim-portent checkboxes, add/remove front with a two-step confirm on delete).
- Dashboard: a Fronts card showing each front's name and grim-portent pips — tapping a pip toggles it, the dashboard's only editable element, via a new byte-preserving targeted-line toggle (`src/campaigns/fronts.ts`) that leaves every other line of the section untouched.
- Feature toggles: a lossless on/off registry (`src/features.ts`, every feature on by default until its id is switched off in Settings → Features) — registers `session-zero` (this release) and `dnd5e` (M10) ids.
- Home / Session zero sub-tab: replaces the placeholder — four collapsible sections (Pitch & expectations, Safety tools, Characters, Logistics) over a `Session zero.md` note created lazily on first edit. Pitch & expectations shows the campaign's pitch read-only with a link to the Foundation tab; Safety tools has reference cards (sensitive topics, hard lines & veils, "pause for a second") plus tappable-chip hard-lines/veils lists; Characters shows the party roster with an "Add character" form; Logistics has an "Open note" link for the freeform body. Every section also lists its share of the session zero checklist as tap-to-toggle rows, with a "N of 7 done" progress line up top. Hidden entirely when the `session-zero` feature is off.
- Dashboard: a quiet "Session zero: N of 7 →" line under the next-session card whenever a session-zero note exists and isn't finished yet.
- Run mode's safety card now reflects whatever lines/veils are added on the new Session zero sub-tab (it already read the same `sessionZeroOf` store lookup — M6's plumbing, M9's UI).
- 5e module (feature-gated on `dnd5e`, zero UI when off): the lazy encounter benchmark, improvised DCs/damage, quick monster statistics by CR, and monster difficulty dials, vendored verbatim from the Lazy GM's Resource Document's "Tools for 5e Improvisation" and "Lazy Combat Encounter Building for 5e" sections.
  - Prep board's Monsters step gains an encounter benchmark card: a party summary from PC notes' new optional `level` field (levels/level-range, or an empty-state prompt), a plain-English deadly-benchmark readout, and a manual party-size/level override (in-memory only) for campaigns without leveled PC notes.
  - Characters step: roster rows gain an inline level stepper (1-20), writing straight to that PC's own note.
  - Run mode gains a "5e reference" drawer (top-bar sword icon) — the same benchmark card plus collapsible Improvised DCs, Improvised damage, Quick monster stats, and Difficulty dials sections; closes on outside click or Escape, never steals focus from the log bar.
  - `campaign.system` stays advisory-only (SCHEMA.md) — it doesn't gate anything; the `dnd5e` feature toggle alone decides whether 5e UI shows.
- Welcome modal: a one-time first-run guide ("Prep less. Run better.") shown from `onLayoutReady` the first time the plugin loads — a positioning line, a card grid of the five rail destinations, the CC-BY attribution, and a "Get started" button that jumps straight to Home. Replayable any time via a new "Show welcome" command or the Help panel's "Replay welcome" link; dismissing it (any way — the CTA, Escape, backdrop click) records it once via the same `hints.dismissed` list every other tip uses.
- Dismissible hints framework (`src/help/hint.ts`): a subtle, closeable callout row that persists its dismissal through `hints.dismissed` and never reappears once closed. Wired to three spots: the prep board ("work top to bottom or skip around…"), the secrets ledger ("secrets are born in prep and revealed in run mode…"), and the Tables panel's Roll tab ("your own table notes shadow built-ins with the same id…"). Settings gains a "Reset tips and welcome" button (under Features) that clears `hints.dismissed` so every tip and the welcome modal show again.
- Help panel: replaces the placeholder — the weekly loop in five lines, the eight prep steps with one-line descriptions, a short keyboard-shortcuts list (Ctrl/Cmd+1–8, Enter-to-add-row), and links to the source attribution, "Replay welcome", and "Reset tips".
- "Copy session sheet": a pure `sessions/session-sheet.ts` builder plus a command and a Prep board toolbar overflow action, producing a clean one-page markdown prep sheet (strong start, scenes, secrets with unrevealed ones checkbox-marked, locations/NPCs/monsters, rewards) for the current session straight to the clipboard.
- Generator result lines (Tables → Generators) no longer overflow their card on long text — `lazy-campaign-generator-line-text` now wraps instead of forcing the card wider.
- Empty-state audit: Prep, Run, Secrets, Foundation, and Session zero all used to dead-end on a plain "Create a campaign from Home first." message with no way forward from that screen. All five now show the same "No campaign yet" card with a "Create your campaign" button that jumps to Home and opens the campaign creation wizard directly.
