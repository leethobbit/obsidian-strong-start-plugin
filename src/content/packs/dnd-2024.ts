// Pure — no `obsidian` import. D&D 2024: rules to look up, encounters by level and
// magic items by rarity, for every campaign that shows the 5e tools.
//
// The cards, magic items and trinkets are from the System Reference Document 5.2.1
// (CC-BY 4.0), shortened and rearranged; nothing in them is from any other book. The
// encounters are the plugin's own, made of monsters in that document and checked
// against its XP budget (`tests/dnd-2024-pack.test.ts`): add one there as well.
//
// It names no `treasureTable`: "Roll treasure" was there before this pack was. The
// rules have "2024" in their names because a 5e campaign can play by those of 2014.

import type { BuiltInNote, BuiltInPack } from "../../tables/built-in-packs";

const table = (folder: string, category: "items" | "monsters", name: string, rows: readonly string[]): BuiltInNote => ({
	name,
	folder,
	fm: { type: "table", category },
	body: rows.map((row) => `- ${row}\n`).join(""),
});

/** For four characters, by XP. Not in there: what brings more of its kind (a
 * treant's trees are worth their XP too), or kills too fast at that level. */
const ENCOUNTERS: readonly BuiltInNote[] = [
	table("Encounters", "monsters", "Level 1 encounters", [
		"{{1d2+4}} giant rats", "{{1d2+4}} stirges", "{{1d3+2}} kobold warriors and a giant lizard", "{{1d4+3}} cultists and a priest acolyte",
		"{{1d3+2}} bandits and a tough", "{{1d3+2}} skeletons", "{{1d3+2}} zombies", "{{1d3+2}} wolves",
		"{{1d3+1}} goblin minions and {{1d2+1}} goblin warriors", "A giant spider", "A bugbear warrior", "{{1d2+1}} giant wasps",
	]),
	table("Encounters", "monsters", "Level 2 encounters", [
		"{{1d4+4}} skeletons", "{{1d2+2}} hobgoblin warriors", "An ankheg", "A gelatinous cube", "A goblin boss and {{1d4+3}} goblin warriors",
		"{{1d3+1}} gnoll warriors and a giant hyena", "{{1d2+1}} harpies", "{{1d2+1}} dire wolves", "{{1d2+1}} giant spiders",
		"An ogre and {{1d4+1}} goblin minions", "A cultist fanatic and {{1d4+1}} cultists", "A bandit captain and {{1d3+2}} bandits",
	]),
	table("Encounters", "monsters", "Level 3 encounters", [
		"A mimic", "An ettercap and a giant spider", "{{1d2+2}} ghouls", "An owlbear", "A manticore", "A doppelganger and {{1d3+2}} bandits",
		"A bugbear stalker and {{1d3+1}} goblin warriors", "A wight and {{1d3+1}} skeletons", "A werewolf and {{1d4+1}} wolves",
		"A hobgoblin captain and {{1d2+1}} hobgoblin warriors", "{{1d2+1}} ogres", "A green hag and an ogre",
	]),
	table("Encounters", "monsters", "Level 4 encounters", [
		"A knight and {{1d4+2}} guards", "2 gricks", "A mummy and {{1d4+2}} skeletons", "An ettin", "A ghost", "A black pudding",
		"A red dragon wyrmling and {{1d4+4}} kobold warriors", "A wereboar and {{1d4+1}} boars", "A tough boss and {{1d3+1}} toughs",
		"A bearded devil and {{1d4+1}} imps", "2 minotaurs of Baphomet", "{{1d2+2}} gargoyles",
	]),
	table("Encounters", "monsters", "Level 5-6 encounters", [
		"An otyugh and {{1d4+1}} swarms of rats", "A vampire spawn and {{1d4+2}} zombies", "A salamander and {{1d4+2}} magma mephits",
		"A night hag and a nightmare", "A bulette and 2 ankhegs", "A young black dragon", "A wraith and {{1d4+3}} specters",
		"A hill giant and {{1d2+1}} ogres", "A drider and a phase spider", "A mage and {{1d2+2}} suits of animated armor", "2 trolls",
		"A gladiator and {{1d3+2}} berserkers",
	]),
	table("Encounters", "monsters", "Level 7-8 encounters", [
		"A stone giant", "A pirate captain and {{1d4+4}} pirates", "A tyrannosaurus rex", "A hydra", "2 invisible stalkers",
		"A chain devil and a hell hound", "An oni and {{1d2+1}} doppelgangers", "2 shambling mounds and {{1d2+1}} awakened trees",
		"An assassin and {{1d4+2}} spies", "A spirit naga and {{1d2+1}} cultist fanatics", "A young green dragon and {{1d4+1}} ettercaps",
		"A frost giant and {{1d2+1}} winter wolves",
	]),
	table("Encounters", "monsters", "Level 9-10 encounters", [
		"2 chimeras", "2 wraiths and {{1d4+1}} wights", "A bone devil and a barbed devil", "An aboleth and a chuul in a flooded cavern",
		"A cloud giant and {{1d4+2}} griffons", "A roc", "A behir", "A medusa and a clay golem", "A fire giant and {{1d3+2}} hell hounds",
		"An efreeti and a fire elemental", "A young red dragon and 2 half-dragons", "A glabrezu and 2 vrocks",
	]),
	table("Encounters", "monsters", "Level 11-12 encounters", [
		"A remorhaz", "A horned devil and {{1d2+1}} bearded devils", "{{1d2+1}} frost giants", "An adult white dragon", "An erinyes and a barbed devil",
		"A stone golem and a clay golem", "A rakshasa and {{1d4+2}} spies", "An archmage and a shield guardian", "{{1d2+1}} fire giants",
		"A nalfeshnee and a hezrou", "2 efreet", "A vampire and {{1d2+1}} vampire spawn",
	]),
	table("Encounters", "monsters", "Level 13-14 encounters", [
		"2 young blue dragons", "A purple worm", "An adult green dragon", "An archmage and 2 invisible stalkers", "2 cloud giants and 2 wyverns",
		"An adult black dragon and a hydra", "A mummy lord and {{1d4+1}} mummies", "A rakshasa and 2 oni", "An ice devil and a bone devil", "2 erinyes",
		"3 fire giants and {{1d3+2}} hell hounds", "2 vampires",
	]),
	table("Encounters", "monsters", "Level 15-16 encounters", [
		"An ice devil", "A dragon turtle at sea", "{{1d2+1}} behirs", "{{1d2+1}} horned devils", "A marilith and a hezrou",
		"A vampire and {{1d4+3}} vampire spawn", "An adult blue dragon and a young blue dragon", "2 adult white dragons",
		"An adult green dragon and 2 spirit nagas", "A mummy lord and {{1d4+2}} wraiths", "An archmage and an iron golem",
		"An adult red dragon and 2 fire giants",
	]),
	table("Encounters", "monsters", "Level 17-18 encounters", [
		"An adult red dragon", "2 rakshasas", "2 adult black dragons", "A dragon turtle and {{1d4+1}} water elementals at sea", "A storm giant and 2 rocs",
		"A marilith and {{1d2+1}} hezrous", "{{1d2+1}} vampires", "A balor and {{1d2+1}} vrocks", "2 erinyes and an ice devil", "2 adult blue dragons",
		"{{1d2+1}} purple worms", "{{1d2+1}} iron golems",
	]),
	table("Encounters", "monsters", "Level 19-20 encounters", [
		"A balor", "2 mariliths", "An ancient black dragon", "An ancient white dragon and an adult white dragon", "A rakshasa and 3 erinyes",
		"2 adult red dragons", "A lich and {{1d4+1}} wraiths", "A pit fiend and 2 horned devils", "An ancient green dragon", "A kraken at sea",
		"An ancient blue dragon", "A balor and 2 mariliths",
	]),
];

const TREASURE: readonly BuiltInNote[] = [
	table("Treasure", "items", "Common magic items", [
		"Bead of Nourishment", "Potion of Climbing", "Potion of Healing", "Spell Scroll (cantrip)", "Spell Scroll (level 1)",
	]),
	table("Treasure", "items", "Uncommon magic items", [
		"Adamantine Armor", "+1 Ammunition", "Amulet of Proof against Detection and Location", "Bag of Holding", "Bag of Tricks", "Boots of Elvenkind",
		"Boots of Striding and Springing", "Boots of the Winterlands", "Bracers of Archery", "Brooch of Shielding", "Broom of Flying",
		"Circlet of Blasting", "Cloak of Elvenkind", "Cloak of Protection", "Cloak of the Manta Ray", "Decanter of Endless Water", "Deck of Illusions",
		"Dust of Disappearance", "Dust of Dryness", "Dust of Sneezing and Choking", "Efficient Quiver", "Elemental Gem", "Eversmoking Bottle",
		"Eyes of Charming", "Eyes of Minute Seeing", "Eyes of the Eagle", "Feather Token (anchor)", "Feather Token (fan)", "Feather Token (tree)",
		"Figurine of Wondrous Power (silver raven)", "Gauntlets of Ogre Power", "Gem of Brightness", "Gloves of Missile Snaring",
		"Gloves of Swimming and Climbing", "Gloves of Thievery", "Goggles of Night", "Hat of Disguise", "Headband of Intellect",
		"Helm of Comprehending Languages", "Helm of Telepathy", "Immovable Rod", "Javelin of Lightning", "Lantern of Revealing", "Medallion of Thoughts",
		"Mithral Armor", "Necklace of Adaptation", "Oil of Slipperiness", "Pearl of Power", "Periapt of Health", "Periapt of Wound Closure",
		"Philter of Love", "Pipes of Haunting", "Pipes of the Sewers", "Potion of Animal Friendship", "Potion of Giant Strength (hill)",
		"Potion of Growth", "Potion of Healing (greater)", "Potion of Poison", "Potion of Resistance", "Potion of Water Breathing", "Ring of Jumping",
		"Ring of Mind Shielding", "Ring of Swimming", "Ring of Warmth", "Ring of Water Walking", "Robe of Useful Items", "Rope of Climbing",
		"Sending Stones", "Sentinel Shield", "+1 Shield", "Slippers of Spider Climbing", "Spell Scroll (level 2)", "Spell Scroll (level 3)",
		"Staff of the Python", "Stone of Good Luck (Luckstone)", "Trident of Fish Command", "Wand of Magic Detection", "Wand of Magic Missiles",
		"Wand of Secrets", "+1 Wand of the War Mage", "Wand of Web", "Weapon of Warning", "+1 Weapon", "Wind Fan", "Winged Boots",
	]),
	table("Treasure", "items", "Rare magic items", [
		"+2 Ammunition", "Amulet of Health", "Armor of Resistance", "Armor of Vulnerability", "+1 Armor", "Arrow-Catching Shield", "Bag of Beans",
		"Bead of Force", "Belt of Dwarvenkind", "Belt of Giant Strength (hill)", "Berserker Axe", "Boots of Levitation", "Boots of Speed",
		"Bowl of Commanding Water Elementals", "Bracers of Defense", "Brazier of Commanding Fire Elementals", "Cape of the Mountebank",
		"Censer of Controlling Air Elementals", "Chime of Opening", "Cloak of Displacement", "Cloak of the Bat", "Cube of Force", "Dagger of Venom",
		"Dimensional Shackles", "Dragon Slayer", "Elixir of Health", "Elven Chain", "Feather Token (bird)", "Feather Token (swan boat)",
		"Feather Token (whip)", "Figurine of Wondrous Power (bronze griffon)", "Figurine of Wondrous Power (ebony fly)",
		"Figurine of Wondrous Power (golden lions)", "Figurine of Wondrous Power (ivory goats)", "Figurine of Wondrous Power (marble elephant)",
		"Figurine of Wondrous Power (onyx dog)", "Figurine of Wondrous Power (serpentine owl)", "Flame Tongue", "Folding Boat", "Gem of Seeing",
		"Giant Slayer", "Glamoured Studded Leather", "Handy Haversack", "Helm of Teleportation", "Horn of Blasting", "Horn of Valhalla (brass)",
		"Horn of Valhalla (silver)", "Horseshoes of Speed", "Instant Fortress", "Ioun Stone (awareness)", "Ioun Stone (protection)",
		"Ioun Stone (reserve)", "Ioun Stone (sustenance)", "Iron Bands", "Mace of Disruption", "Mace of Smiting", "Mace of Terror",
		"Mantle of Spell Resistance", "Necklace of Fireballs", "Necklace of Prayer Beads", "Oil of Etherealness", "Periapt of Proof against Poison",
		"Portable Hole", "Potion of Clairvoyance", "Potion of Diminution", "Potion of Gaseous Form", "Potion of Giant Strength (fire)",
		"Potion of Giant Strength (frost or stone)", "Potion of Healing (superior)", "Potion of Heroism", "Potion of Invisibility",
		"Potion of Invulnerability", "Potion of Mind Reading", "Ring of Animal Influence", "Ring of Evasion", "Ring of Feather Falling",
		"Ring of Free Action", "Ring of Protection", "Ring of Resistance", "Ring of Spell Storing", "Ring of the Ram", "Ring of X-ray Vision",
		"Robe of Eyes", "Rod of Rulership", "Rope of Entanglement", "Shield of Missile Attraction", "+2 Shield", "Spell Scroll (level 4)",
		"Spell Scroll (level 5)", "Staff of Charming", "Staff of Healing", "Staff of Swarming Insects", "Staff of the Woodlands", "Staff of Withering",
		"Stone of Controlling Earth Elementals", "Sun Blade", "Sword of Life Stealing", "Sword of Wounding", "Vicious Weapon", "Wand of Binding",
		"Wand of Enemy Detection", "Wand of Fear", "Wand of Fireballs", "Wand of Lightning Bolts", "Wand of Paralysis", "+2 Wand of the War Mage",
		"Wand of Wonder", "+2 Weapon", "Wings of Flying",
	]),
	table("Treasure", "items", "Very rare magic items", [
		"Ammunition of Slaying", "+3 Ammunition", "Amulet of the Planes", "Animated Shield", "+2 Armor", "Bag of Devouring",
		"Belt of Giant Strength (fire)", "Belt of Giant Strength (frost or stone)", "Candle of Invocation", "Carpet of Flying", "Cloak of Arachnida",
		"Crystal Ball", "Dancing Sword", "Demon Armor", "Dragon Scale Mail", "Dwarven Plate", "Dwarven Thrower", "Efreeti Bottle", "Energy Bow",
		"Figurine of Wondrous Power (obsidian steed)", "Frost Brand", "Hat of Many Spells", "Helm of Brilliance", "Horn of Valhalla (bronze)",
		"Horseshoes of a Zephyr", "Ioun Stone (absorption)", "Ioun Stone (agility)", "Ioun Stone (fortitude)", "Ioun Stone (insight)",
		"Ioun Stone (intellect)", "Ioun Stone (leadership)", "Ioun Stone (strength)", "Manual of Bodily Health", "Manual of Gainful Exercise",
		"Manual of Golems", "Manual of Quickness of Action", "Marvelous Pigments", "Mirror of Life Trapping", "Nine Lives Stealer", "Oathbow",
		"Oil of Sharpness", "Potion of Flying", "Potion of Giant Strength (cloud)", "Potion of Healing (supreme)", "Potion of Longevity",
		"Potion of Speed", "Potion of Vitality", "Quarterstaff of the Acrobat", "Ring of Regeneration", "Ring of Shooting Stars", "Ring of Telekinesis",
		"Robe of Scintillating Colors", "Robe of Stars", "Rod of Absorption", "Rod of Alertness", "Rod of Security", "Scimitar of Speed",
		"Shield of the Cavalier", "+3 Shield", "Spell Scroll (level 6)", "Spell Scroll (level 7)", "Spell Scroll (level 8)", "Spellguard Shield",
		"Staff of Fire", "Staff of Frost", "Staff of Power", "Staff of Striking", "Staff of Thunder and Lightning", "Sword of Sharpness",
		"Thunderous Greatclub", "Tome of Clear Thought", "Tome of Leadership and Influence", "Tome of Understanding", "Wand of Polymorph",
		"+3 Wand of the War Mage", "+3 Weapon",
	]),
	table("Treasure", "items", "Legendary magic items", [
		"Apparatus of the Crab", "Armor of Invulnerability", "+3 Armor", "Belt of Giant Strength (cloud)", "Belt of Giant Strength (storm)",
		"Cloak of Invisibility", "Crystal Ball of Mind Reading", "Crystal Ball of Telepathy", "Crystal Ball of True Seeing", "Cubic Gate", "Defender",
		"Hammer of Thunderbolts", "Holy Avenger", "Horn of Valhalla (iron)", "Ioun Stone (greater absorption)", "Ioun Stone (mastery)",
		"Ioun Stone (regeneration)", "Iron Flask", "Luck Blade", "Mysterious Deck", "Plate Armor of Etherealness", "Potion of Giant Strength (storm)",
		"Ring of Djinni Summoning", "Ring of Elemental Command", "Ring of Invisibility", "Ring of Spell Turning", "Ring of Three Wishes",
		"Robe of the Archmagi", "Rod of Lordly Might", "Rod of Resurrection", "Scarab of Protection", "Sovereign Glue", "Spell Scroll (level 9)",
		"Sphere of Annihilation", "Staff of the Magi", "Talisman of Pure Good", "Talisman of the Sphere", "Talisman of Ultimate Evil", "Universal Solvent",
		"Vorpal Sword", "Well of Many Worlds",
	]),
	table("Treasure", "items", "Trinkets", [
		"A mummified goblin hand", "A crystal that faintly glows in moonlight", "A gold coin minted in an unknown land",
		"A diary written in a language you don't know", "A brass ring that never tarnishes", "An old chess piece made from glass",
		"A pair of knucklebone dice, each with a skull symbol on the side that would normally show six pips",
		"A small idol depicting a nightmarish creature that gives you unsettling dreams when you sleep near it", "A lock of someone's hair",
		"The deed for a parcel of land in a realm unknown to you", "A 1-ounce block made from an unknown material",
		"A small cloth doll skewered with needles", "A tooth from an unknown beast", "An enormous scale, perhaps from a dragon", "A bright-green feather",
		"An old divination card bearing your likeness", "A glass orb filled with moving smoke", "A 1-pound egg with a bright-red shell",
		"A pipe that blows bubbles", "A glass jar containing a bit of flesh floating in pickling fluid",
		"A gnome-crafted music box that plays a song you dimly remember from your childhood", "A wooden statuette of a smug halfling",
		"A brass orb etched with strange runes", "A multicolored stone disk", "A silver icon of a raven",
		"A bag containing forty-seven teeth, one of which is rotten", "A shard of obsidian that always feels warm to the touch",
		"A dragon's talon strung on a leather necklace", "A pair of old socks",
		"A blank book whose pages refuse to hold ink, chalk, graphite, or any other marking", "A silver badge that is a five-pointed star",
		"A knife that belonged to a relative", "A glass vial filled with nail clippings",
		"A rectangular metal device with two tiny metal cups on one end that throws sparks when wet", "A white, sequined glove sized for a human",
		"A vest with one hundred tiny pockets", "A weightless stone", "A sketch of a goblin", "An empty glass vial that smells of perfume",
		"A gemstone that looks like a lump of coal when examined by anyone but you", "A scrap of cloth from an old banner",
		"A rank insignia from a lost legionnaire", "A silver bell without a clapper", "A mechanical canary inside a lamp",
		"A miniature chest carved to look like it has numerous feet on the bottom", "A dead sprite inside a clear glass bottle",
		"A metal can that has no opening but sounds as if it is filled with liquid, sand, spiders, or broken glass (your choice)",
		"A glass orb filled with water, in which swims a clockwork goldfish", "A silver spoon with an M engraved on the handle",
		"A whistle made from gold-colored wood", "A dead scarab beetle the size of your hand", "Two toy soldiers, one missing a head",
		"A small box filled with different-sized buttons", "A candle that can't be lit", "A miniature cage with no door", "An old key",
		"An indecipherable treasure map", "A hilt from a broken sword", "A rabbit's foot", "A glass eye", "A cameo of a hideous person",
		"A silver skull the size of a coin", "An alabaster mask", "A cone of sticky black incense that stinks",
		"A nightcap that gives you pleasant dreams when you wear it", "A single caltrop made from bone", "A gold monocle frame without the lens",
		"A 1-inch cube, each side a different color", "A crystal doorknob", "A packet filled with pink dust",
		"A fragment of a beautiful song, written as musical notes on two pieces of parchment", "A silver teardrop earring containing a real teardrop",
		"An eggshell painted with scenes of misery in disturbing detail", "A fan that, when unfolded, shows a sleepy cat", "A set of bone pipes",
		"A four-leaf clover pressed inside a book discussing manners and etiquette", "A sheet of parchment upon which is drawn a mechanical contraption",
		"An ornate scabbard that fits no blade you have found", "An invitation to a party where a murder happened",
		"A bronze pentacle with an etching of a rat's head in its center", "A purple handkerchief embroidered with the name of an archmage",
		"Half a floor plan for a temple, a castle, or another structure", "A bit of folded cloth that, when unfolded, turns into a stylish cap",
		"A receipt of deposit at a bank in a far-off city", "A diary with seven missing pages",
		"An empty silver snuffbox bearing the inscription \"dreams\" on its lid", "An iron holy symbol devoted to an unknown god",
		"A book about a legendary hero's rise and fall, with the last chapter missing", "A vial of dragon blood", "An ancient arrow of elven design",
		"A needle that never bends", "An ornate brooch of dwarven design",
		"An empty wine bottle bearing a pretty label that says, \"The Wizard of Wines Winery, Red Dragon Crush, 331422-W\"",
		"A mosaic tile with a multicolored, glazed surface", "A petrified mouse", "A black pirate flag adorned with a dragon's skull and crossbones",
		"A tiny mechanical crab or spider that moves about when it's not being observed",
		"A glass jar containing lard with a label that reads, \"Griffon Grease\"",
		"A wooden box with a ceramic bottom that holds a living worm with a head on each end of its body", "A metal urn containing the ashes of a hero",
	]),
];

const CONDITIONS = `### Blinded

- **Can't See.** You can't see and automatically fail any ability check that requires sight.
- **Attacks Affected.** Attack rolls against you have Advantage, and your attack rolls have Disadvantage.

### Charmed

- **Can't Harm the Charmer.** You can't attack the charmer or target the charmer with damaging abilities or magical effects.
- **Social Advantage.** The charmer has Advantage on any ability check to interact with you socially.

### Deafened

- **Can't Hear.** You can't hear and automatically fail any ability check that requires hearing.

### Exhaustion

- **Exhaustion Levels.** This condition is cumulative. Each time you receive it, you gain 1 Exhaustion level. You die if your Exhaustion level is 6.
- **D20 Tests Affected.** When you make a D20 Test, the roll is reduced by 2 times your Exhaustion level.
- **Speed Reduced.** Your Speed is reduced by a number of feet equal to 5 times your Exhaustion level.
- **Removing Exhaustion Levels.** Finishing a Long Rest removes 1 of your Exhaustion levels. When your Exhaustion level reaches 0, the condition ends.

### Frightened

- **Ability Checks and Attacks Affected.** You have Disadvantage on ability checks and attack rolls while the source of fear is within line of sight.
- **Can't Approach.** You can't willingly move closer to the source of fear.

### Grappled

- **Speed 0.** Your Speed is 0 and can't increase.
- **Attacks Affected.** You have Disadvantage on attack rolls against any target other than the grappler.
- **Movable.** The grappler can drag or carry you when it moves, but every foot of movement costs it 1 extra foot unless you are Tiny or two or more sizes smaller than it.

### Incapacitated

- **Inactive.** You can't take any action, Bonus Action, or Reaction.
- **No Concentration.** Your Concentration is broken.
- **Speechless.** You can't speak.
- **Surprised.** If you're Incapacitated when you roll Initiative, you have Disadvantage on the roll.

### Invisible

- **Surprise.** If you're Invisible when you roll Initiative, you have Advantage on the roll.
- **Concealed.** You aren't affected by any effect that requires its target to be seen unless the effect's creator can somehow see you. Any equipment you are wearing or carrying is also concealed.
- **Attacks Affected.** Attack rolls against you have Disadvantage, and your attack rolls have Advantage. If a creature can somehow see you, you don't gain this benefit against that creature.

### Paralyzed

- **Incapacitated.** You have the Incapacitated condition.
- **Speed 0.** Your Speed is 0 and can't increase.
- **Saving Throws Affected.** You automatically fail Strength and Dexterity saving throws.
- **Attacks Affected.** Attack rolls against you have Advantage.
- **Automatic Critical Hits.** Any attack roll that hits you is a Critical Hit if the attacker is within 5 feet of you.

### Petrified

- **Turned to Inanimate Substance.** You are transformed, along with any nonmagical objects you are wearing and carrying, into a solid inanimate substance (usually stone). Your weight increases by a factor of ten, and you cease aging.
- **Incapacitated.** You have the Incapacitated condition.
- **Speed 0.** Your Speed is 0 and can't increase.
- **Attacks Affected.** Attack rolls against you have Advantage.
- **Saving Throws Affected.** You automatically fail Strength and Dexterity saving throws.
- **Resist Damage.** You have Resistance to all damage.
- **Poison Immunity.** You have Immunity to the Poisoned condition.

### Poisoned

- **Ability Checks and Attacks Affected.** You have Disadvantage on attack rolls and ability checks.

### Prone

- **Restricted Movement.** Your only movement options are to crawl or to spend an amount of movement equal to half your Speed (round down) to right yourself and thereby end the condition. If your Speed is 0, you can't right yourself.
- **Attacks Affected.** You have Disadvantage on attack rolls. An attack roll against you has Advantage if the attacker is within 5 feet of you. Otherwise, that attack roll has Disadvantage.

### Restrained

- **Speed 0.** Your Speed is 0 and can't increase.
- **Attacks Affected.** Attack rolls against you have Advantage, and your attack rolls have Disadvantage.
- **Saving Throws Affected.** You have Disadvantage on Dexterity saving throws.

### Stunned

- **Incapacitated.** You have the Incapacitated condition.
- **Saving Throws Affected.** You automatically fail Strength and Dexterity saving throws.
- **Attacks Affected.** Attack rolls against you have Advantage.

### Unconscious

- **Inert.** You have the Incapacitated and Prone conditions, and you drop whatever you're holding. When this condition ends, you remain Prone.
- **Speed 0.** Your Speed is 0 and can't increase.
- **Attacks Affected.** Attack rolls against you have Advantage.
- **Saving Throws Affected.** You automatically fail Strength and Dexterity saving throws.
- **Automatic Critical Hits.** Any attack roll that hits you is a Critical Hit if the attacker is within 5 feet of you.
- **Unaware.** You're unaware of your surroundings.
`;

const TRAVEL = `| Pace | Minute | Hour | Day |
| --- | --- | --- | --- |
| Fast | 400 feet | 4 miles | 30 miles |
| Normal | 300 feet | 3 miles | 24 miles |
| Slow | 200 feet | 2 miles | 18 miles |

- **Fast.** Disadvantage on Wisdom (Perception or Survival) and Dexterity (Stealth) checks.
- **Normal.** Disadvantage on Dexterity (Stealth) checks.
- **Slow.** Advantage on Wisdom (Perception or Survival) checks.

The terrain sets the fastest pace, and how far away others are when they are met:

| Terrain | Fastest pace | Encounter distance | Foraging DC | Navigation DC | Search DC |
| --- | --- | --- | --- | --- | --- |
| Arctic | Fast (with skis or the like) | 6d6 × 10 feet | 20 | 10 | 10 |
| Coastal | Normal | 2d10 × 10 feet | 10 | 5 | 15 |
| Desert | Normal | 6d6 × 10 feet | 20 | 10 | 10 |
| Forest | Normal | 2d8 × 10 feet | 10 | 15 | 15 |
| Grassland | Fast | 6d6 × 10 feet | 15 | 5 | 15 |
| Hill | Normal | 2d10 × 10 feet | 15 | 10 | 15 |
| Mountain | Slow | 4d10 × 10 feet | 20 | 15 | 20 |
| Swamp | Slow | 2d8 × 10 feet | 10 | 15 | 20 |
| Underdark | Normal | 2d6 × 10 feet | 20 | 10 | 20 |
| Urban | Normal | 2d6 × 10 feet | 20 | 15 | 15 |
| Waterborne | As the vessel | 6d6 × 10 feet | 15 | 10 | 15 |

- **Good roads.** The fastest pace is one step higher.
- **Flying, or ignoring Difficult Terrain.** Fast pace in any terrain. With magic that keeps up a high Speed, Speed ÷ 10 is the miles per hour.
- **Slower travelers.** Slow pace if anyone's Speed is reduced to half or less.
- **More than 8 hours a day.** After each hour beyond 8, everyone must succeed on a Constitution saving throw or gain 1 Exhaustion level. The DC is 10, plus 1 for each hour past 8.
- **Mounts.** Twice the distance for 1 hour, then they need a Short or Long Rest before they can do that again.
- **Vehicles.** Land vehicles choose a pace as usual. A vessel goes at its own speed, for up to 24 hours a day with the right crew.
`;

const XP_BUDGET = `Multiply the number for the party's level by the number of characters: that is how much XP the monsters can be worth together. It's OK to leave some unspent.

| Level | Low | Moderate | High |
| --- | --- | --- | --- |
| 1 | 50 | 75 | 100 |
| 2 | 100 | 150 | 200 |
| 3 | 150 | 225 | 400 |
| 4 | 250 | 375 | 500 |
| 5 | 500 | 750 | 1,100 |
| 6 | 600 | 1,000 | 1,400 |
| 7 | 750 | 1,300 | 1,700 |
| 8 | 1,000 | 1,700 | 2,100 |
| 9 | 1,300 | 2,000 | 2,600 |
| 10 | 1,600 | 2,300 | 3,100 |
| 11 | 1,900 | 2,900 | 4,100 |
| 12 | 2,200 | 3,700 | 4,700 |
| 13 | 2,600 | 4,200 | 5,400 |
| 14 | 2,900 | 4,900 | 6,200 |
| 15 | 3,300 | 5,400 | 7,800 |
| 16 | 3,800 | 6,100 | 9,800 |
| 17 | 4,500 | 7,200 | 11,700 |
| 18 | 5,000 | 8,700 | 14,200 |
| 19 | 5,500 | 10,700 | 17,200 |
| 20 | 6,400 | 13,200 | 22,000 |

- **Low.** One or two scary moments, but the characters should win with no casualties.
- **Moderate.** Without healing and other resources it could go badly. There's a slim chance that characters die.
- **High.** Could be lethal for one or more characters.

What a monster is worth, by its Challenge Rating (its stat block can say more for one in its lair):

| CR | XP | CR | XP |
| --- | --- | --- | --- |
| 0 | 0 or 10 | 14 | 11,500 |
| 1/8 | 25 | 15 | 13,000 |
| 1/4 | 50 | 16 | 15,000 |
| 1/2 | 100 | 17 | 18,000 |
| 1 | 200 | 18 | 20,000 |
| 2 | 450 | 19 | 22,000 |
| 3 | 700 | 20 | 25,000 |
| 4 | 1,100 | 21 | 33,000 |
| 5 | 1,800 | 22 | 41,000 |
| 6 | 2,300 | 23 | 50,000 |
| 7 | 2,900 | 24 | 62,000 |
| 8 | 3,900 | 25 | 75,000 |
| 9 | 5,000 | 26 | 90,000 |
| 10 | 5,900 | 27 | 105,000 |
| 11 | 7,200 | 28 | 120,000 |
| 12 | 8,400 | 29 | 135,000 |
| 13 | 10,000 | 30 | 155,000 |

- **Many creatures.** With more than two for each character, use ones that are quickly defeated, above all at levels 1 and 2.
- **Powerful creatures.** One with a CR above the party's level can take out a character with a single action.
- **Unusual features.** If lower-level characters can't easily overcome what a monster does, keep it for a party whose level is at least its CR.
- **Stat blocks.** More than two or three different ones are a lot to run.

The encounter tables of this pack are made with this budget for four characters, from low to high difficulty, and no higher than moderate at levels 1 and 2. Those for two levels keep to the budget of the lower one. With more or fewer characters, add or leave out monsters.
`;

export const DND_2024: BuiltInPack = {
	id: "dnd-2024",
	name: "D&D 2024",
	about:
		"Rules to look up, encounters by level and magic items by rarity, for D&D by the rules of 2024. The rules, magic items and trinkets are from the System Reference Document, shortened and rearranged. The encounters are Strong Start's own, made of its monsters.",
	licence: {
		notice:
			'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.',
		changes: "Shortened and rearranged for this plugin; the encounters are Strong Start's own.",
		title: "System Reference Document 5.2.1",
		url: "https://www.dndbeyond.com/srd",
	},
	says: { encounterTables: ENCOUNTERS.map(({ name }) => name) },
	feature: "dnd5e",
	notes: [
		...ENCOUNTERS,
		...TREASURE,
		{ name: "Conditions (2024)", folder: "Rules", fm: { type: "card" }, body: CONDITIONS },
		{ name: "Travel pace (2024)", folder: "Rules", fm: { type: "card" }, body: TRAVEL },
		{ name: "XP budget (2024)", folder: "Rules", fm: { type: "card", showIn: ["monsters"] }, body: XP_BUDGET },
	],
};
