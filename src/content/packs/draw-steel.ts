// Pure — no `obsidian` import. Draw Steel: rules to look up, encounters by level and
// treasures by echelon.
//
// The cards and treasures are from Draw Steel: Heroes and Draw Steel: Monsters, under
// the DRAW STEEL Creator License, shortened and rearranged. It wants its notice where
// the plugin is offered (the README) and in the plugin, and none of MCDM's art or
// logos. The encounters are the plugin's own, made of monsters in the second book and
// checked against its rules for them (`tests/draw-steel-pack.test.ts`): add one there
// as well.

import type { BuiltInNote, BuiltInPack } from "../../tables/built-in-packs";
import { tableNote } from "./table-note";

/** For five heroes, by encounter value. Not in there: the game's named villains, what
 * turns heroes to stone at the first levels, and what needs a host. If a leader brings
 * others along without Malice, they still fit the budget. */
const ENCOUNTERS: readonly BuiltInNote[] = [
	tableNote("Encounters", "monsters", "Level 1 encounters", [
		"A goblin underboss, a goblin cursespitter, 4 goblin warriors and 8 goblin spinecleavers",
		"2 lizardfolk scaletooths, a lizardfolk bloodeye and 8 lizardfolk shellguards",
		"2 wode elf greenskeepers, a wode elf green seer and 8 wode elf yeomen", "An angulotl daybringer, 3 angulotl slinks and 8 angulotl darts",
		"4 war dog eviscerites, 2 war dog crucibites, a war dog neuronite and 8 war dog conscripts",
		"A goblin monarch, 2 goblin assassins, 2 goblin warriors and 8 goblin snipers",
		"A kobold centurion, 2 kobold legionaries, 2 kobold adepti and 8 kobold veles",
		"2 human brawlers, a human trickshot, a human scoundrel and 8 human raiders",
		"2 dwarf trappers, a dwarf gunner, a dwarf reel winch and 8 dwarf axethrowers", "Undead: a ghost, 2 soulwights, 8 shades and 8 crawling claws",
		"A radenwight maestro, 2 radenwight bruxers and 8 radenwight redeyes", "An arixx",
	]),
	tableNote("Encounters", "monsters", "Level 2 encounters", [
		"A war dog subcommander, 4 war dog amalgamites, 2 war dog phosphorites and 8 war dog conscripts", "A werewolf",
		"An ogre goon, 4 goblin warriors, a goblin cursespitter and 8 goblin snipers",
		"A high elf palinode, 2 brambleguards, 2 high elf zephyrs and 8 high elf quivers",
		"A tusker demon, a gnoll cackler, 12 gnoll wildlings and 8 abyssal hyenas",
		"A human death cultist, 2 human knaves, 4 zombies and 8 human death acolytes",
		"2 orc ramparts, an orc terranova, an orc eye of Grole, an orc godcaller and 8 orc blitzers", "2 griffons and 2 human trickshots",
		"A bugbear channeler and 2 bugbear roughnecks", "A thorn dragon", "A fossil cryptic", "A bredbeddle",
	]),
	tableNote("Encounters", "monsters", "Level 3 encounters", [
		"A war dog ground commander, a war dog pestilite, 4 war dog amalgamites and 8 war dog tetherites",
		"Rivals: a rival fury, a rival shadow and a rival talent", "Demons: a chorogaunt, 3 mucerons, 2 bendraks and 8 frenzieds",
		"A time raider nemesis, 2 time raider armigers, a time raider cannonfall and 8 time raider archons",
		"A human bandit chief, 2 human knaves, a human storm mage and 8 human archers",
		"An orc warleader, 2 orc juggernauts, an orc terranova and 8 orc bloodsparks",
		"A dwarf marauder, 2 dwarf shieldwalls, a dwarf stone whisperer and 8 dwarf axethrowers", "A minotaur sunderer and 2 minotaurs",
		"Elementals: a crux of fire, an essence of storms and a force of earth", "A chimera", "A wode hag", "A manticore",
	]),
	tableNote("Encounters", "monsters", "Level 4 encounters", [
		"2 shadow elf knightfells, a shadow elf luminator and 8 shadow elf snipers", "Undead: a mummy lord, 3 mummies and 8 ghoul cravers",
		"A devil jurist, 8 devil scriveners and 8 devil clerks",
		"2 hobgoblin hell troopers, a hobgoblin burning witch, a hobgoblin death captain and 8 hobgoblin lancers",
		"Demons: 4 fanglings, 2 gunges, 8 grulqins and 8 orliq",
		"3 war dog equivites, 3 war dog hypokrites, 8 war dog sparkslingers and 8 war dog sweepers",
		"A hobgoblin war mage, a slaughter demon and 8 hobgoblin recruits", "A troll glutton, a troll butcher and 8 troll whelps",
		"A wyvern lurker and 2 wyvern predators", "A gloom dragon", "An ashen hoarder", "A shambling mound",
	]),
	tableNote("Encounters", "monsters", "Level 5 encounters", [
		"Undead: 6 vampire spawn, 2 wraiths and 8 ghoul cravers", "Undead: 2 giant zombies and 8 hollowbone launchers",
		"Demons: 4 fiktin, 2 bale eyes, 8 grulqins and 8 orliq",
		"A war dog war doc, 4 war dog mischievites, 3 war dog doomthieves and 2 war dog tormentites",
		"2 shadow elf knightfells, a shadow elf duskcaller, 2 shadow elf moondancers and 8 shadow elf nightstrikes",
		"Voiceless talkers: a voiceless talker invader, a mindkiller and 8 mindkiller whelps",
		"A hobgoblin war mage, 2 hobgoblin smokebinders, a hobgoblin firerunner and 8 hobgoblin recruits",
		"A devil legate, a devil jurist, 8 devil notaries and 8 devil clerks", "2 troll gluttons and a troll butcher",
		"Rivals: a rival null, a rival tactician and a rival elementalist", "A medusa", "A crucible dragon",
	]),
	tableNote("Encounters", "monsters", "Level 6 encounters", [
		"A troll glutton, a troll butcher and 8 troll whelps", "A war dog tetrarch, 3 war dog arachnites, a war dog thanatite and 8 war dog sweepers",
		"Demons: a lumbering egress, 4 tormenauks and 2 bale eyes",
		"Voiceless talkers: a voiceless talker evolutionist, a hulking brain and 8 voiceless talker graywarpers",
		"A shadow elf eclipse, 2 shadow elf mournblades and a shadow elf noctis mage", "A shambling mound", "2 hill giant clobberers and 8 ogre tantrums",
		"Undead: a vampire lord, 4 waxens and 8 blood-starved vampires",
		"A hobgoblin bloodlord, 2 hobgoblin grandguards, a hobgoblin redglare and 8 hobgoblin lancers",
		"A devil high judge, a devil magistrate, 8 devil scriveners and 8 devil clerks", "An olothec", "A kingfissure worm",
	]),
	tableNote("Encounters", "monsters", "Level 7 encounters", [
		"A hill giant clobberer, 8 ogre blue bloods and 8 ogre tantrums", "Undead: 4 waxens, 2 dirt mournlings and 8 mummy rotwraps",
		"Voiceless talkers: 2 hulking brains and 8 voiceless talker graywarpers",
		"Undead: a vampire lord, 2 vampires, 2 waxens and 8 blood-starved vampires",
		"A shadow elf eclipse, 3 shadow elf assassins and a shadow elf mournblade", "A devil high judge, a devil adjudicator and a devil magistrate",
		"A crucible dragon", "Demons: 5 soulraker praetorians, 2 blight phages, 8 soulraker stingers and 8 soulraker soldiers",
		"A granite stone giant, a basalt stone giant and 8 sand stone giants",
		"A war dog breaker, 4 war dog blackcaps, 8 war dog shriketroops and 8 war dog draconites", "A kingfissure worm",
		"A frost giant storm hurler and 2 frost giant wind sprinters",
	]),
	tableNote("Encounters", "monsters", "Level 8 encounters", [
		"Undead: a vampire lord, 4 waxens and 8 blood-starved vampires",
		"Demons: 4 soulraker praetorians, 2 blight phages, 8 soulraker stingers and 8 soulraker scouts",
		"A frost giant storm hurler, a frost giant wind sprinter and 8 frost giant snowblasters",
		"A war dog iron priest, 3 war dog prismites, 3 war dog ballistites, 8 war dog draconites and 8 war dog saboteurs",
		"Demons: a soulraker hivequeen, 5 soulraker praetorians and 8 soulraker soldiers", "A kingfissure worm",
		"A fire giant lightbearer, a fire giant red fist and 8 fire giant fireballers",
		"A granite stone giant, a marble stone giant and a basalt stone giant", "Rivals: a rival conduit, a rival fury and a rival shadow",
		"An omen dragon", "A fire giant chief and 2 fire giant red fists",
		"A war dog taxiarch, a war dog breaker, 4 war dog ballistites and 8 war dog draconites",
	]),
	tableNote("Encounters", "monsters", "Level 9 encounters", [
		"Undead: 2 lithgekh, 2 bonecages, 8 skeleton knights and 8 giant shambler zombies", "2 frost giant wind sprinters and 8 troll crack troopers",
		"Demons: 5 vicisitators, 2 izyaks and 8 unguloids", "Demons: a soulraker hivequeen, 4 soulraker praetorians, 2 styrichs and 8 soulraker scouts",
		"An omen dragon", "2 frost giant storm hurlers and a frost giant wind sprinter", "Rivals: a rival tactician, a rival null and a rival talent",
		"A war dog taxiarch, 4 war dog prismites, 2 war dog geomancers and 8 war dog draconites", "A fire giant lightbearer and 2 fire giant red fists",
		"Valok: a multivok chief, a multivok bodyguard and a servok miner",
		"A granite stone giant, a marble stone giant, a basalt stone giant and 8 sand stone giants", "A meteor dragon",
	]),
	tableNote("Encounters", "monsters", "Level 10 encounters", [
		"Demons: 4 vicisitators, 2 izyaks and 8 tyburakis", "2 frost giant storm hurlers and 8 troll ravagers",
		"A granite stone giant, a marble stone giant and 8 cyclopses",
		"Undead: 2 bonecages, 2 lithgekh, 8 skeleton knights, 8 wraith skulkers and 8 giant shambler zombies", "An omen dragon",
		"Demons: a soulraker hivequeen, 4 soulraker praetorians, 2 styrichs and 8 unguloids",
		"A war dog taxiarch, 4 war dog aerocites, 2 war dog firestarters and 8 war dog hunter-killers", "Valok: a multivok chief and 2 servok war engines",
		"Rivals: a rival conduit, a rival fury and a rival elementalist", "A meteor dragon", "A lich",
		"A fire giant chief, 2 fire giant red fists and 8 fire giant fireballers",
	]),
];

/** All but the three artifacts. */
const TREASURE: readonly BuiltInNote[] = [
	tableNote("Treasure", "items", "1st-echelon treasures", [
		"Black Ash Dart (consumable)", "Blood Essence Vial (consumable)", "Buzz Balm (consumable)", "Catapult Dust (consumable)",
		"Color Cloak (Blue, trinket)", "Color Cloak (Red, trinket)", "Color Cloak (Yellow, trinket)", "Deadweight (trinket)",
		"Displacing Replacement Bracer (trinket)", "Divine Vine (trinket)", "Flameshade Gloves (trinket)", "Gecko Gloves (trinket)",
		"Giant's-Blood Flame (consumable)", "Growth Potion (consumable)", "Healing Potion (consumable)", "Hellcharger Helm (trinket)",
		"Imp's Tongue (consumable)", "Lachomp Tooth (consumable)", "Mask of the Many (trinket)", "Mirror Token (consumable)",
		"Pocket Homunculus (consumable)", "Portable Cloud (consumable)", "Professor Veratismo's Quaff 'n Huff Snuff (consumable)",
		"Quantum Satchel (trinket)", "Snapdragon (consumable)", "Unbinder Boots (trinket)",
	]),
	tableNote("Treasure", "items", "2nd-echelon treasures", [
		"Bastion Belt (trinket)", "Breath of Dawn (consumable)", "Bull Shot (consumable)", "Chocolate of Immovability (consumable)",
		"Concealment Potion (consumable)", "Evilest Eye (trinket)", "Float Powder (consumable)", "Insightful Crown (trinket)", "Key of Inquiry (trinket)",
		"Mediator's Charm (trinket)", "Necklace of the Bayou (trinket)", "Purified Jelly (consumable)", "Scannerstone (trinket)",
		"Scroll of Resurrection (consumable)", "Stop-'n-Go Coin (trinket)", "Telemagnet (consumable)", "Vial of Ethereal Attack (consumable)",
	]),
	tableNote("Treasure", "items", "3rd-echelon treasures", [
		"Anamorphic Larva (consumable)", "Bottled Paradox (consumable)", "Bracers of Strife (trinket)", "G'Allios Visiting Card (consumable)",
		"Mask of Oversight (trinket)", "Mirage Band (trinket)", "Nullfield Resonator Ring (trinket)", "Personal Effigy (consumable)",
		"Shifting Ring (trinket)", "Stygian Liquor (consumable)", "Timesplitter (consumable)", "Ward Token (consumable)", "Wellness Tonic (consumable)",
	]),
	tableNote("Treasure", "items", "4th-echelon treasures", [
		"Breath of Creation (consumable)", "Elixir of Saint Elspeth (consumable)", "Gravekeeper's Lantern (trinket)",
		"Page From the Infinite Library: Solaris (consumable)", "Psi Blade (trinket)", "Restorative of the Bright Court (consumable)",
	]),
	tableNote("Treasure", "items", "Leveled treasures", [
		"Abjurer's Bastion (implement)", "Adaptive Second Skin of Toxins (light armor)", "Authority's End (whip)", "Blade of Quintessence (medium weapon)",
		"Blade of the Luxurious Fop (light weapon)", "Bloodbound Band (ring)", "Bloody Hand Wraps (worn on the hands)", "Brittlebreaker (wand)",
		"Chain of the Sea and Sky (heavy armor)", "Chaldorb (implement)", "Displacer (medium weapon)", "Ether-Fueled Vessel (implement)",
		"Executioner's Blade (heavy weapon)", "Foesense Lenses (implement)", "Grand Scarab (medium armor)", "Icemaker Maul (heavy weapon)",
		"King's Roar (shield)", "Knife of Nine (light weapon)", "Kuran'zoi Prismscale (medium armor)", "Lance of the Sundered Star (polearm)",
		"Lightning Treads (worn on the feet)", "Molten Constrictor (net)", "Onerous Bow (bow)", "Paper Trappings (light armor)",
		"Revenger's Wrap (worn around the neck)", "Shrouded Memory (light armor)", "Spiny Turtle (heavy armor)", "Star-Hunter (heavy armor)",
		"Steeltongue (whip)", "Telekinetic Bulwark (shield)", "Thief of Joy (worn around the neck)", "Third Eye Seeker (bow)",
		"Thunderhead Bident (medium weapon)", "Wetwork (polearm)", "Words Become Wonders at Next Breath (implement)",
	]),
];

const BUDGET = `A hero is worth 4, and 2 more for each level. All of them together are the party's **encounter strength**. Count retainers and others who fight along as heroes, and one more hero for every 2 Victories that the heroes have on average.

The encounter values (EV) of the creatures, added up, for five heroes without Victories:

| Level | One hero | Easy | Standard | Hard |
| --- | --- | --- | --- | --- |
| 1 | 6 | 24-29 | 30-36 | 37-48 |
| 2 | 8 | 32-39 | 40-48 | 49-64 |
| 3 | 10 | 40-49 | 50-60 | 61-80 |
| 4 | 12 | 48-59 | 60-72 | 73-96 |
| 5 | 14 | 56-69 | 70-84 | 85-112 |
| 6 | 16 | 64-79 | 80-96 | 97-128 |
| 7 | 18 | 72-89 | 90-108 | 109-144 |
| 8 | 20 | 80-99 | 100-120 | 121-160 |
| 9 | 22 | 88-109 | 110-132 | 133-176 |
| 10 | 24 | 96-119 | 120-144 | 145-192 |

- **Easy.** Up to one hero less than the encounter strength. Worth 1 Victory.
- **Standard.** The encounter strength, up to one hero more. Uses up some Stamina and Recoveries, and a hero can die. Worth 1 Victory.
- **Hard.** Up to three heroes more. They have to play smart to survive. Worth 2 Victories.

For creatures of the heroes' level, one hero is worth 8 minions, 2 horde creatures or 1 platoon creature. An elite or a leader is worth two heroes, a solo six.

- **Level.** No more than 2 above the heroes, a solo no more than 1.
- **Minions.** Four at a time, and better eight than four.
- **Number.** Up to eight creatures for each hero. With more than three for each, at least half should be minions. No more than six different stat blocks.
- **Roles.** Mix them. One leader or support, no more than two controllers, and a solo is best alone.
- **Turns.** Without a solo, put them in about as many groups as there are heroes, each worth one to two heroes.
- **Dynamic terrain.** One or two objects, for a hard fight two or three. They cost EV too.
- **Read the stat blocks first.** A few creatures do lasting harm, like the werewolf, the zombie, the medusa and the olothec. Giants need a very large map: even their minions are size 4.

The encounter tables of this pack are made with this budget for five heroes without Victories, from easy to hard, and no higher than standard at level 1. With more or fewer heroes, add or leave out what one hero is worth. A solo can stay as it is for four to six heroes. Give it some minions against seven or more; for three or fewer, consider retainers. The game's named villains aren't in them.
`;

const CONDITIONS = `### Bleeding

- While a creature is bleeding, whenever they use a main action, use a triggered action, or make a test or ability roll using Might or Agility, they lose Stamina equal to 1d6 + their level after the main action, triggered action, or power roll is resolved. This Stamina loss can't be prevented in any way, and only happens once per action.
- You take damage from this condition when you use a main action off your turn.

### Dazed

- A creature who is dazed can do only one thing on their turn: use a main action, use a maneuver, or use a move action. A dazed creature also can't use triggered actions, free triggered actions, or free maneuvers.

### Frightened

- When a creature is frightened, any ability roll they make against the source of their fear takes a bane. If that source is a creature, their ability rolls made against the frightened creature gain an edge. A frightened creature can't willingly move closer to the source of their fear if they know the location of that source. If a creature gains the frightened condition from one source while already frightened by a different source, the new condition replaces the old one.

### Grabbed

- A creature who is grabbed has speed 0, can't be force moved except by a creature, object, or effect that has them grabbed, can't use the Knockback maneuver, and takes a bane on abilities that don't target the creature, object, or effect that has them grabbed. If a creature is grabbed by another creature and that creature moves, they bring the grabbed creature with them. If a creature's size is equal to or less than the size of a creature they have grabbed, their speed is halved while they have that creature grabbed.
- A creature who has another creature grabbed can use a maneuver to move the grabbed creature into an unoccupied space adjacent to them.
- A creature can release a creature they have grabbed at any time to end that condition (no action required). A grabbed creature can attempt to escape being grabbed using the Escape Grab maneuver. If a grabbed creature teleports, or if either the grabbed creature or the creature grabbing them is force moved so that both creatures are not adjacent to each other, that creature is no longer grabbed.
- A creature can grab only creatures of their size or smaller. If a creature's Might score is 2 or higher, they can grab any creature larger than them with a size equal to or less than their Might score.
- Unless otherwise indicated, a creature can grab only one creature at a time.

### Prone

- While a creature is prone, they are flat on the ground, any strike they make takes a bane, and melee abilities used against them gain an edge. A prone creature must crawl to move along the ground, which costs 1 additional square of movement for every square crawled. A creature can't climb, jump, swim, or fly while prone. If they are climbing, flying, or jumping when knocked prone, they fall.
- Unless the ability or effect that imposed the prone condition says otherwise, a prone creature can stand up using the Stand Up maneuver. A creature adjacent to a willing prone creature can likewise use the Stand Up maneuver to make that creature stand up.

### Restrained

- A creature who is restrained has speed 0, can't use the Stand Up maneuver, and can't be force moved. A restrained creature takes a bane on ability rolls and on Might and Agility tests, and abilities used against them gain an edge.
- If a creature teleports while restrained, that condition ends.

### Slowed

- A creature who is slowed has speed 2 unless their speed is already lower, and they can't shift.

### Taunted

- A creature who is taunted has a double bane on ability rolls for any ability that doesn't target the creature who taunted them, as long as they have line of effect to that creature. If a creature gains the taunted condition from one source while already taunted by a different source, the new condition replaces the old one.

### Weakened

- A creature who is weakened takes a bane on power rolls.
`;

const MONTAGE = `For a goal that takes the whole group and some time, with something at stake and pressure: a chase, a race, a siege to prepare for.

### Before it starts

- Pick a difficulty. Write down challenges, at least as many as the successes they need, and what each of the three outcomes looks like.
- Have a twist ready for after the first round: a quick fight, a negotiation, a trap or more challenges.

| Difficulty | Successes to win | Failures to lose |
| --- | --- | --- |
| Easy | 5 | 5 |
| Moderate | 6 | 4 |
| Hard | 7 | 3 |

That is for five heroes. For each hero fewer, both are 1 lower, but at least 2. For each hero more, both are 1 higher.

### Running it

- It lasts two rounds. In each, every hero does one thing: a test, helping with someone's test, an ability or item that fits, or nothing.
- A hero can't use the same skill twice, and each test should be about a new challenge.
- You set the difficulty of each test. A clever idea, or an ability that fits, can be a success without a roll, or more than one.
- Not sure about a consequence or reward? Take 2 extra Malice at the start of the next fight, or give a hero token.

| Roll | Easy test | Medium test | Hard test |
| --- | --- | --- | --- |
| ≤11 | Success with a consequence | Failure | Failure with a consequence |
| 12-16 | Success | Success with a consequence | Failure |
| 17+ | Success with a reward | Success | Success |
| Natural 19 or 20 | Success with a reward | Success with a reward | Success with a reward |

A success with a consequence is a success, and counts as one.

### How it ends

| Outcome | When | Victories |
| --- | --- | --- |
| **Total success** | They reach the successes first | 1, or 2 if it was hard |
| **Partial success:** they do it, at a cost or with a complication | The failures or the rounds run out, with at least two more successes than failures | 1, or none if it was easy |
| **Total failure:** they don't do it, but the story goes on | The failures or the rounds run out otherwise | None |
`;

const NEGOTIATION = `For when an NPC could change the course of the adventure and is torn about helping. The heroes make one argument after another, and after each the NPC says what they offer now.

### Before it starts

- **Interest** (0 to 5) is how eager they are to make a deal, **patience** (0 to 5) how long they listen.
- Give them at least two **motivations** and at least one **pitfall**, and decide what they offer or ask for at interest 5, 3, 2 and 0.
- If a hero speaks their native language (not Caelian), patience is 1 higher, or 2 with three or more heroes who do, up to 5.
- To stop a fight and talk, a hero uses a maneuver for a hard Presence test. It only works if the other side is willing.

| Attitude | Interest | Patience |
| --- | --- | --- |
| Hostile | 1 | 2 |
| Suspicious | 2 | 2 |
| Neutral | 2 | 3 |
| Open | 3 | 3 |
| Friendly | 3 | 4 |
| Trusting | 3 | 5 |

### An argument

One hero makes a Reason, Intuition or Presence test. An excellent argument can count as 17+ without a roll.

| Roll | Appeals to a motivation | No motivation or pitfall |
| --- | --- | --- |
| ≤11 | Patience −1 | Interest −1, patience −1 |
| 12-16 | Interest +1, patience −1 | Patience −1 |
| 17+ | Interest +1 | Interest +1, patience −1 (not on a natural 19 or 20) |

- **It uses a pitfall.** It fails without a roll: interest −1, patience −1.
- **A motivation that has worked already.** Patience −1. Each works only once.
- **The same argument again,** without a motivation: counts as ≤11.
- **A lie** that doesn't raise interest can be noticed: another interest −1.
- **To read the NPC,** a hero makes a Reason, Intuition or Presence test. ≤11: patience −1. 17+: they learn a motivation or a pitfall, whichever they want. Not again until the next argument.

### What they offer

| Interest | Answer | Offer |
| --- | --- | --- |
| 5 | Yes, and… | All that was asked, and something more. The final offer |
| 4 | Yes | What was asked, for what the heroes offered |
| 3 | Yes, but… | What was asked, for a favor or payment on top |
| 2 | No, but… | Something smaller, for what the heroes offered |
| 1 | No | Nothing |
| 0 | No, and… | Nothing. They end it and seek to harm the heroes |

It ends when the heroes accept or walk away. At interest 5 or patience 0 the NPC makes a final offer, by the interest they have then. At interest 0 there is none.

Each hero earns 1 Victory for a deal at interest 3 or higher, if that is at least 2 more than at the start.

### Motivations and pitfalls

|  | As a motivation | As a pitfall |
| --- | --- | --- |
| **Benevolence** | To share with others, or only with their own people | Nobody has a right to anything just for being alive |
| **Discovery** | New lore, forgotten places, experiments | They fear the unknown, or it has cost them before |
| **Freedom** | No authority above them, and none over others | Without authority there is only chaos |
| **Greed** | Wealth and resources above almost anything else | Trying to buy them is an insult |
| **Higher authority** | To be loyal to someone or something greater | They answer to nobody |
| **Justice** | The righteous rewarded and the wicked punished, as they see it | There is no such thing as justice |
| **Legacy** | Fame while alive and long after | Leaving a mark is vain and a waste of time |
| **Peace** | Calm, and to be left alone with what is theirs | The status quo bores them: they want drama and danger |
| **Power** | More influence, and to keep what they rule | They hate the thought of ruling over others |
| **Protection** | Someone or something kept safe at any cost | Others can fend for themselves |
| **Revelry** | Fun, parties and thrills with people they like | A waste of time: only work and self-improvement count |
| **Vengeance** | To harm someone who has hurt them | Revenge solves nothing |

### Renown

An NPC who has heard of a hero is impressed if the hero's Renown is at least their Impression, which is their level if they have one. A famous hero then has an edge on arguments that Flirt, Lead or Persuade could apply to, an infamous one where Brag, Interrogate or Intimidate could.

| Impression | For example |
| --- | --- |
| 1 | Brigand leader, commoner, shop owner |
| 2 | Knight, local guildmaster, professor |
| 3 | Cult leader, locally known mage, noble lord |
| 4 | Assassin, baron, locally famous entertainer |
| 5 | Captain of the watch in a large city, high priest, viscount |
| 6 | Count, warlord |
| 7 | Marquis, world-renowned entertainer |
| 8 | Duke, spymaster |
| 9 | Archmage, prince |
| 10 | Demon lord, monarch |
| 11 | Archdevil, archfey, demigod |
| 12 | Deity, titan |
`;

const HANDING_OUT = `| Echelon | Levels | Heroes who start here have |
| --- | --- | --- |
| 1st | 1-3 | A 1st-echelon trinket, if they start at level 2 or 3 |
| 2nd | 4-6 | A leveled treasure and a 1st-echelon trinket |
| 3rd | 7-9 | Two leveled treasures, a 1st- and a 2nd-echelon trinket |
| 4th | 10 | Two leveled treasures, a 1st-, a 2nd- and a 3rd-echelon trinket |

The players choose those, and can swap any of them for a consumable of the hero's echelon or lower.

- **Consumables.** One to three for the party at each level, of their echelon or lower.
- **Trinkets.** One for each hero in each echelon, of their echelon or lower.
- **Leveled treasures.** Two for each hero by level 10. They get better at levels 5 and 9, so they suit every echelon. If a second one wouldn't help a hero, give a trinket. Nobody can safely carry more than three.
- **Useful ones.** Ask the players what their heroes want: a bow is no reward for a party without an archer.
- **In the wrong hands.** Enemies who have a treasure use it in the fight.
`;

const names = (tables: readonly BuiltInNote[]): string[] => tables.map(({ name }) => name);

export const DRAW_STEEL: BuiltInPack = {
	id: "draw-steel",
	name: "Draw Steel",
	about:
		"Rules to look up, encounters by level and treasures by echelon, for Draw Steel. The rules and treasures are from Draw Steel: Heroes and Draw Steel: Monsters, shortened and rearranged. The encounters are Strong Start's own, made of monsters from the second book.",
	licence: {
		notice:
			"Strong Start is an independent product published under the DRAW STEEL Creator License and is not affiliated with MCDM Productions, LLC. DRAW STEEL © 2026 MCDM Productions, LLC.",
		changes: "Rules and treasures shortened and rearranged for this plugin; the encounters are Strong Start's own.",
		title: "DRAW STEEL Creator License",
		url: "https://mcdm.gg/DS-license",
	},
	says: { maxLevel: 10, encounterTables: names(ENCOUNTERS), treasureTables: names(TREASURE) },
	monsters: { game: "draw-steel" },
	isSystem: (system) => /\bdraw[\s-]*steel\b/i.test(system),
	notes: [
		...ENCOUNTERS,
		...TREASURE,
		{ name: "Conditions", folder: "Rules", fm: { type: "card" }, body: CONDITIONS },
		{ name: "Montage tests", folder: "Rules", fm: { type: "card" }, body: MONTAGE },
		{ name: "Negotiation", folder: "Rules", fm: { type: "card" }, body: NEGOTIATION },
		{ name: "Encounter budget", folder: "Rules", fm: { type: "card", showIn: ["monsters"] }, body: BUDGET },
		{ name: "Handing out treasure", folder: "Rules", fm: { type: "card", showIn: ["rewards"] }, body: HANDING_OUT },
	],
};
