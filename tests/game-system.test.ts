import { describe, expect, it } from "vitest";
import { campaignHas5e, is5e } from "../src/campaigns/game-system";

const FIFTH = [
	"5e", "5E", " 5e ", "5 e", "5.5e", "5.5", "5.24", "5e24", "5e (2014)", "A5E", "DnD5e", "D&D 5e", "d&d5", "DD5", "D&D 5",
	"5th edition", "5th ed.", "5th-edition", "Fifth Edition", "D&D 5. Edition", "D&D 5ª edición", "5a edizione", "D&D 5e édition",
	"D&D", "D & D", "DnD", "D and D", "Dungeons & Dragons", "Dungeons and Dragons", "Donjons & Dragons", "One D&D", "D&D 2024",
	"D&D Beyond", "SRD 5.2", "Tales of the Valiant", "Level Up: Advanced 5th Edition", "Homebrew 5e", "5e / Ravenloft", "Symbaroum (5e)",
	"5", "5th", "5.0", "5e2024", "5e 2024", "OneDnD", "One DnD", "OneD&D", "D&D Basic Rules", "D&D 5.0", "D&D 2014", "Dungeons & Dragons 5", "Dungeons & Dragons (2014)",
];

const OTHERS = [
	"Shadowdark", "Shadowdark RPG", "Daggerheart", "Draw Steel", "Pathfinder", "Pathfinder 2e", "PF2e", "Cairn", "Cairn 2e", "Dolmenwood",
	"Dungeon World", "Dungeon Crawl Classics", "13th Age", "Call of Cthulhu 7e", "GURPS 4e", "Ironsworn", "Mörk Borg", "Mork Borg",
	"OSE", "Old-School Essentials", "Basic D&D", "D&D B/X", "BECMI", "AD&D", "AD&D 2e", "OD&D", "Advanced Dungeons & Dragons",
	"D&D 3.5", "D&D 3.5e", "3.5e", "D&D 3e", "D&D 4e", "D&D 4th edition", "D&D 1st ed", "D&D second edition", "Vampire V5", "2d20",
	"15e", "2.5e", "Five Torches Deep", "5 elements", "Homebrew", "My own game", "Savage Worlds", "Blades in the Dark", "Nimble",
	"D&D 3", "D&D 3.0", "D&D 4", "D&D 2nd", "DnD 3rd", "3.5", "2", "50", "5 Torches", "Basic Rules",
	"Dungeons & Dragons 4", "Dungeons and Dragons 2nd", "D&D v4", "D&D (4)", "D&D 3.0 homebrew",
];

describe("is5e", () => {
	it.each(FIFTH)("%s is", (system) => expect(is5e(system)).toBe(true));
	it.each(OTHERS)("%s isn't", (system) => expect(is5e(system)).toBe(false));
});

describe("campaignHas5e", () => {
	it("holds where nothing is said", () => {
		expect([null, {}, { system: "" }, { system: " " }].map(campaignHas5e)).toEqual([true, true, true, true]);
	});

	it("follows the system, unless the campaign has its own choice", () => {
		expect(campaignHas5e({ system: "Shadowdark" })).toBe(false);
		expect(campaignHas5e({ system: "Shadowdark", dnd5e: "show" })).toBe(true);
		expect(campaignHas5e({ dnd5e: "hide" })).toBe(false);
	});
});
