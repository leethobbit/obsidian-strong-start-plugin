import { describe, expect, it } from "vitest";
import { readToolNote } from "../src/lib/tool-notes";

// The properties as the tools write them: TTRPG Convert CLI 3.3.9, Draw Steel
// Elements 7.1.0.
const goblinWarrior = {
	obsidianUIMode: "preview",
	cssclasses: ["json5e-monster"],
	tags: ["compendium/src/5e/xmm", "monster/cr/1-4", "monster/environment/forest", "monster/size/small", "monster/type/fey/goblinoid"],
	aliases: ["Goblin Warrior"],
};
const goblinAssassin = {
	ev: "3",
	file_basename: "goblin-assassin",
	file_dpath: "monster/goblin/statblock",
	item_id: "goblin-assassin",
	item_name: "Goblin Assassin",
	level: 1,
	name: "Goblin Assassin",
	organization: "Horde",
	role: "Ambusher",
	scc: "mcdm.monsters.v1/monster.goblin.statblock/goblin-assassin",
	type: "statblock",
};

describe("readToolNote: TTRPG Convert CLI", () => {
	it("reads a monster's name, challenge rating and book", () => {
		expect(readToolNote("goblin-warrior-xmm", goblinWarrior)).toEqual({
			name: "Goblin Warrior",
			isRenamed: false,
			monster: { game: "5e", level: "CR 1/4", book: "XMM" },
		});
	});

	it("reads tags that start with the GM's own prefix", () => {
		const note = { ...goblinWarrior, tags: goblinWarrior.tags.map((tag) => `ttrpg-cli/${tag}`) };
		expect(readToolNote("goblin-warrior-xmm", note)?.monster).toEqual({ game: "5e", level: "CR 1/4", book: "XMM" });
	});

	it("knows a monster by its style or by its tag: a template can leave either out", () => {
		expect(readToolNote("goblin-warrior", { ...goblinWarrior, cssclasses: undefined })?.monster?.level).toBe("CR 1/4");
		expect(readToolNote("goblin-warrior", { ...goblinWarrior, tags: undefined })).toEqual({
			name: "Goblin Warrior",
			isRenamed: false,
			monster: { game: "5e", level: undefined, book: undefined },
		});
	});

	it("reads whole ratings, and none from a tag that has no number", () => {
		const rated = (cr: string): string | undefined =>
			readToolNote("x", { ...goblinWarrior, tags: [`monster/cr/${cr}`] })?.monster?.level;
		expect(rated("0")).toBe("CR 0");
		expect(rated("30")).toBe("CR 30");
		expect(rated("unknown")).toBeUndefined();
	});

	it("knows the style of its older versions", () => {
		expect(readToolNote("bless", { cssclass: "json5e-spell", aliases: ["Bless"] })).toEqual({ name: "Bless", isRenamed: false });
	});

	it("reads properties that are a line instead of a list", () => {
		expect(
			readToolNote("goblin-warrior", { cssclasses: "wide json5e-monster", tags: "npc, monster/cr/2", aliases: "Goblin Warrior" })
		).toEqual({ name: "Goblin Warrior", isRenamed: false, monster: { game: "5e", level: "CR 2", book: undefined } });
	});

	it("reads the name of its other notes, which are no monsters", () => {
		const bag = { cssclasses: ["json5e-item"], tags: ["compendium/src/5e/xdmg", "item/rarity/uncommon"], aliases: ["Bag of Holding"] };
		expect(readToolNote("bag-of-holding-xdmg", bag)).toEqual({ name: "Bag of Holding", isRenamed: false });
	});

	it("leaves its lists of notes with the name of their file", () => {
		expect(readToolNote("fey", { cssclasses: ["json5e-note", "json5e-index"] })).toEqual({ name: "fey", isRenamed: false });
	});
});

describe("readToolNote: Draw Steel Elements", () => {
	it("reads a monster's name and level", () => {
		expect(readToolNote("goblin-assassin", goblinAssassin)).toEqual({
			name: "Goblin Assassin",
			isRenamed: false,
			monster: { game: "draw-steel", level: "Level 1", book: undefined },
		});
	});

	it("reads a level written as text, and does without one", () => {
		expect(readToolNote("goblin-assassin", { ...goblinAssassin, level: "10" })?.monster?.level).toBe("Level 10");
		expect(readToolNote("ensnarer", { ...goblinAssassin, level: undefined })?.monster).toEqual({ game: "draw-steel", level: undefined, book: undefined });
	});

	it("reads the name of a note whose file has only a part of it, if it is no monster", () => {
		const trait = { type: "feature", item_name: "Signature Trait: Big!", scc: "mcdm.heroes.v1/feature.trait.hakaan/big" };
		expect(readToolNote("big", trait)).toEqual({ name: "Signature Trait: Big!", isRenamed: false });
	});

	it("reads the name of its other notes, which are no monsters", () => {
		const fire = { type: "ability", name: "Dragon's Fire", item_name: "Dragon's Fire", scc: "mcdm.heroes.v1/feature.ability.treasure/dragons-fire", level: 3 };
		expect(readToolNote("dragons-fire", fire)).toEqual({ name: "Dragon's Fire", isRenamed: false });
	});
});

describe("readToolNote: a file the GM renamed", () => {
	it("goes by the name the GM gave it, and is still a monster", () => {
		expect(readToolNote("Gruk the Goblin", goblinWarrior)).toEqual({
			name: "Gruk the Goblin",
			isRenamed: true,
			monster: { game: "5e", level: "CR 1/4", book: "XMM" },
		});
		for (const name of ["gruk the assassin", "gruk", "哥布林", "müller", "goblin-assassin 1", "Goblin-Assassin"]) {
			expect(readToolNote(name, goblinAssassin)).toMatchObject({ name, isRenamed: true });
		}
		const bag = { cssclasses: ["json5e-item"], aliases: ["Bag of Holding"] };
		expect(readToolNote("Tilly's bag", bag)).toEqual({ name: "Tilly's bag", isRenamed: true });
	});

	it("knows the tools' own ways to name a file", () => {
		const named = (file: string, name: string): boolean | undefined => readToolNote(file, { ...goblinAssassin, name, item_name: name })?.isRenamed;
		expect(named("demon-lords-aspect", "Demon Lord's Aspect")).toBe(false);
		expect(named("1-shield-xdmg", "+1 Shield")).toBe(false);
		expect(named("kuo-toa-monitor-mm", "Kuo-toa (Monitor)")).toBe(false);
		expect(named("seance", "Séance")).toBe(false);
		// The converter goes by the computer's language: ö becomes oe on a German one.
		expect(named("hoellenhund-hb", "Höllenhund")).toBe(false);
		expect(named("greek-zeus", "Zeus")).toBe(false);
		expect(named("goblin-assassin-2", "Goblin Assassin")).toBe(false);
	});
});

describe("readToolNote: notes that no tool made", () => {
	it("finds nothing in them", () => {
		for (const note of [
			undefined,
			null,
			"text",
			{},
			{ aliases: ["The Warrens"], tags: ["location"] },
			{ type: "statblock" },
			{ type: "statblock", name: "My Ogre", level: 3 },
			{ statblock: true, name: "My Ogre", cr: 2 },
			{ lazyCampaign: { type: "monster", cr: 2 } },
			{ tags: ["monster", "monster/crab", "my/monster/crew/5"] },
			{ cssclasses: ["not-json5e-monster"] },
		]) {
			expect(readToolNote("warrens", note)).toBeNull();
		}
	});

	it("isn't put off by properties of the wrong kind", () => {
		expect(readToolNote("goblin", { cssclasses: [null, 3, "json5e-monster"], tags: { a: 1 }, aliases: [7, "", "  Goblin  "] })).toEqual({
			name: "Goblin",
			isRenamed: false,
			monster: { game: "5e", level: undefined, book: undefined },
		});
		expect(readToolNote("goblin", { ...goblinAssassin, item_name: 5, name: [] })?.name).toBe("goblin");
	});
});
