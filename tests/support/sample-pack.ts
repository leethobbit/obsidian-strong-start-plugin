import type { BuiltInPack } from "../../src/tables/built-in-packs";

/** A made-up built-in pack with one of everything. */
export const SAMPLE_PACK: BuiltInPack = {
	id: "sea-of-fire",
	name: "Sea of Fire",
	about: "Tables for a game that doesn't exist.",
	licence: { notice: "Sea of Fire is © nobody.", title: "The Fire Licence", url: "https://example.com/fire" },
	says: { monstersName: "Adversaries", levelName: "Rank", maxLevel: 10, encounterTables: ["Rank 1", "Rank 2"], treasureTables: ["hoard"] },
	isSystem: (system) => /\bsea of fire\b/i.test(system),
	notes: [
		{ name: "Rank 1", folder: "Encounters", fm: { type: "table", category: "monsters" }, body: "- {{1d4+1}} imps in {{Weather}}\n- 3x {{1d6}} salamanders\n" },
		{ name: "Rank 2", folder: "Encounters", fm: { type: "table", category: "monsters" }, body: "| d6 | Foes |\n| --- | --- |\n| 1-4 | A drake, and {{rank-1}} |\n| 5-6 | {{2d4}} drakes |\n" },
		{ name: "Weather", fm: { type: "table" }, body: "- Ash\n- Embers\n- Smoke\n" },
		{ name: "Hoard", fm: { type: "table", category: "items" }, body: "- {{2d6}} gold and {{Gem}}\n- {{Gem}}\n" },
		{ name: "Precious stones", fm: { type: "table", tableId: "gem" }, body: "- a ruby\n- a garnet\n- an opal\n" },
		{ name: "Tavern", folder: "Places", fm: { type: "generator", makes: "location" }, body: "- Name: The {{Weather}} Inn\n- Guests: {{1d6}} smiths\n" },
		{ name: "Dying", folder: "Rules", fm: { type: "card", showIn: ["run", "monsters"] }, body: "# Dying\n\nRoll a d10.\n" },
	],
};
