import { describe, expect, it } from "vitest";
import { BUILT_IN_PACKS } from "../src/content/packs";
import { DND_2024 } from "../src/content/packs/dnd-2024";
import { isNameIn, linkEncounter, linkMonsters, type Encounter } from "../src/sessions/encounter-links";
import { isUnclear, monsterCalled, monstersAmong, singulars, type NoteChoice, type Notes } from "../src/sessions/note-choice";
import { SRD_MONSTERS } from "./support/srd-monsters";

/** Marks the names in `text` that are among `names`, singular or plural. */
function marked(text: string, ...names: string[]): string {
	return linkMonsters(text, (name) => (singulars(name).some((form) => names.includes(form)) ? `<${name}>` : null));
}

describe("linkMonsters", () => {
	it("links each kind of monster, and leaves the rest of the text alone", () => {
		expect(marked("A goblin boss and 5 goblin warriors", "goblin boss", "goblin warrior")).toBe("A <goblin boss> and 5 <goblin warriors>");
		expect(marked("Demons: 4 vicisitators, 2 izyaks and 8 tyburakis", "vicisitator", "izyak", "tyburaki")).toBe(
			"Demons: 4 <vicisitators>, 2 <izyaks> and 8 <tyburakis>"
		);
	});

	it("leaves what isn't known as it is", () => {
		expect(marked("A goblin boss and 5 goblin warriors", "goblin warrior")).toBe("A goblin boss and 5 <goblin warriors>");
		expect(marked("Nothing but wind", "goblin")).toBe("Nothing but wind");
		expect(marked("", "goblin")).toBe("");
	});

	it("takes no part of a name for the name", () => {
		expect(marked("5 goblin warriors and a young black dragon", "goblin", "warrior", "dragon", "black dragon")).toBe(
			"5 goblin warriors and a young black dragon"
		);
	});

	it("knows where a name ends", () => {
		expect(marked("An aboleth and a chuul in a flooded cavern", "aboleth", "chuul")).toBe("An <aboleth> and a <chuul> in a flooded cavern");
		expect(marked("2 wolves (asleep) near an ogre who eats", "wolf", "ogre")).toBe("2 <wolves> (asleep) near an ogre who eats");
	});

	it("takes the longest name", () => {
		expect(marked("2 minotaurs of Baphomet", "minotaur", "minotaur of baphomet")).toBe("2 <minotaurs of Baphomet>");
		expect(marked("A thing with a hat and 2 rats", "thing", "thing with a hat", "rat")).toBe("A <thing with a hat> and 2 <rats>");
	});

	it("looks behind a word for several", () => {
		expect(marked("A mage and 4 suits of animated armor", "mage", "animated armor")).toBe("A <mage> and 4 suits of <animated armor>");
		expect(marked("A pack of wolves", "wolf")).toBe("A pack of <wolves>");
		expect(marked("3 swarms of rats", "swarm of rats", "rat")).toBe("3 <swarms of rats>");
	});

	it("reads other ways to count, or none", () => {
		expect(marked("4 × goblin, 2x ogre, three trolls, 1d4+1 wolves", "goblin", "ogre", "troll", "wolf")).toBe(
			"4 × <goblin>, 2x <ogre>, three <trolls>, 1d4+1 <wolves>"
		);
		expect(marked("Wolves and the **owlbear** - then **2 bears**", "wolf", "owlbear", "bear")).toBe("<Wolves> and the **<owlbear>** - then **2 <bears>**");
	});

	it("doesn't take a label for a monster", () => {
		expect(marked("Undead: a ghost", "undead", "ghost")).toBe("Undead: a <ghost>");
	});

	it("reads a name before dots", () => {
		expect(marked("3 wolves... and an ogre…", "wolf", "ogre")).toBe("3 <wolves>... and an <ogre>…");
	});

	it("reads a count behind the name", () => {
		expect(marked("Cultists x4, wolf ×2 and ogre x 2", "cultist", "wolf", "ogre")).toBe("<Cultists> x4, <wolf> ×2 and <ogre> x 2");
	});

	it("knows a name that starts with an article", () => {
		expect(marked("The Butcher and 4 cultists", "the butcher", "butcher", "cultist")).toBe("<The Butcher> and 4 <cultists>");
		expect(marked("The ogre", "ogre")).toBe("The <ogre>");
	});

	it("doesn't take the second half of a place for a monster", () => {
		expect(marked("4 thugs at the Lion and Unicorn and Bear", "thug", "unicorn", "bear")).toBe("4 <thugs> at the Lion and Unicorn and Bear");
		expect(marked("2 wolves in the woods and a bear and rats", "wolf", "bear", "rat")).toBe("2 <wolves> in the woods and a <bear> and <rats>");
	});

	it("leaves Markdown links and addresses alone", () => {
		for (const text of ["5 [goblin](goblin.md)", "![wolf](wolf.png)", "https://x.org/goblin,wolf.html", "goblin.md", "[the wolf](5e/wolf (1).md)"]) {
			expect(marked(`${text} and a wolf`, "goblin", "wolf")).toBe(`${text} and a <wolf>`);
		}
	});

	it("says whether a name is counted", () => {
		const counted: string[] = [];
		linkMonsters("Ambush! 3 guards, fog and a pack of wolves, rat x2", (name, isCounted) => {
			if (isCounted) counted.push(name);
			return ["guards", "fog", "wolves", "rat"].includes(name) ? name : null;
		});
		expect(counted).toEqual(["3 guards", "guards", "a pack of wolves", "pack of wolves", "wolves", "rat"]);
	});

	it("leaves a link alone, and what belongs to it", () => {
		expect(marked("3 [[Wolf|wolves]] guards and a wolf", "wolf", "guard")).toBe("3 [[Wolf|wolves]] guards and a <wolf>");
		expect(marked("3 [[Wolf]], 2 wolves", "wolf")).toBe("3 [[Wolf]], 2 <wolves>");
	});

	it("can be applied again to its own result", () => {
		const link = (name: string): string => `[[${name}]]`;
		const once = linkMonsters("A wolf, 2 ogres and a pack of rats", link);
		expect(linkMonsters(once, link)).toBe(once);
	});
});

describe("singulars", () => {
	it.each([
		["dire wolves", "dire wolf"],
		["harpies", "harpy"],
		["zombies", "zombie"],
		["goblin bosses", "goblin boss"],
		["cyclopses", "cyclops"],
		["lizardmen", "lizardman"],
		["violet fungi", "violet fungus"],
		["swarms of rats", "swarm of rats"],
		["half-dragons", "half-dragon"],
		["efreet", "efreeti"],
		["Demon Lord’s Aspects", "demon lord's aspect"],
	])("%s", (name, singular) => {
		expect(singulars(name)).toContain(singular);
	});

	it("has the name itself last", () => {
		expect(singulars("Erinyes").at(-1)).toBe("erinyes");
		expect(singulars("ogre")).toEqual(["ogre"]);
	});
});

const monster = (name: string, book: string, path = `5e/${name}-${book}.md`): NoteChoice => ({ name, path, book, game: "5e", fromTool: "monster" });
const vault = (all: NoteChoice[], own: NoteChoice[] = []): Notes => ({ all, own });

describe("monsterCalled", () => {
	const [old, recent] = [monster("Goblin Boss", "MM"), monster("Goblin Boss", "XMM")];

	it("finds one by its plural", () => {
		expect(monsterCalled(vault([old]), "goblin bosses")).toBe(old);
	});

	it("chooses between two books only if one is asked for", () => {
		expect(monsterCalled(vault([old, recent]), "goblin boss")).toBeNull();
		expect(monsterCalled(vault([old, recent]), "goblin bosses", "XMM")).toBe(recent);
		expect(monsterCalled(vault([old]), "goblin boss", "XMM")).toBe(old);
		expect(monsterCalled(vault([old, recent, monster("Goblin Boss", "XMM", "copy/goblin-boss.md")]), "goblin boss", "XMM")).toBeNull();
	});

	it("takes the GM's own first, whatever the book", () => {
		const own: NoteChoice = { name: "Goblin Boss", path: "Monsters/Goblin Boss.md" };
		expect(monsterCalled(vault([recent, own], [own]), "goblin bosses", "XMM")).toBe(own);
	});

	it("takes the singular before a note about all of them", () => {
		const guard = monster("Guard", "XMM");
		expect(monsterCalled(vault([{ name: "Guards", path: "City/Guards.md" }, guard]), "guards")).toBe(guard);
	});

	it("takes a monster before an ordinary note, and that only if it may", () => {
		const [ghost, note]: NoteChoice[] = [monster("Ghost", "XMM"), { name: "Ghost", path: "Code/Ghost.md" }];
		expect(monsterCalled(vault([note, ghost]), "ghosts")).toBe(ghost);
		expect(monsterCalled(vault([note]), "ghosts")).toBe(note);
		expect(monsterCalled(vault([note]), "ghosts", undefined, false)).toBeNull();
		expect(monsterCalled(vault([ghost]), "ghosts", undefined, false)).toBe(ghost);
	});

	it("takes a monster before a note that only a wrong singular leads to", () => {
		const [mage, mag]: NoteChoice[] = [monster("Mage", "XMM"), { name: "Mag", path: "People/Mag.md" }];
		expect(monsterCalled(vault([mag, mage]), "mages")).toBe(mage);
	});

	it("doesn't choose between a tool's and one built for another campaign, but for the book", () => {
		const built: NoteChoice = { name: "Goblin Boss", path: "Other/Monsters/Goblin Boss.md", game: "5e" };
		expect(monsterCalled(vault([built, recent]), "goblin boss")).toBeNull();
		expect(monsterCalled(vault([built, recent]), "goblin boss", "XMM")).toBe(recent);
		expect(monsterCalled(monstersAmong(vault([built]), "draw-steel"), "goblin boss")).toBeNull();
	});

	it("doesn't take what is no monster", () => {
		const npc: NoteChoice = { name: "Medusa", path: "NPCs/Medusa.md", isNoMonster: true };
		const kit: NoteChoice = { name: "Panther", path: "DS/kit/panther.md", fromTool: "other" };
		const notes = monstersAmong(vault([npc, kit, recent]));
		expect(["medusa", "panthers", "goblin boss"].map((name) => monsterCalled(notes, name))).toEqual([null, null, recent]);
	});

	it("takes no monster of another game", () => {
		const ds: NoteChoice = { name: "Medusa", path: "DS/medusa.md", game: "draw-steel", fromTool: "monster" };
		const [dnd, mine]: NoteChoice[] = [monster("Medusa", "MM"), { name: "Ogre", path: "Ogre.md" }];
		const found = (all: NoteChoice[], game?: "5e" | "draw-steel") => monsterCalled(monstersAmong(vault(all), game), "medusas");
		expect([found([ds, dnd], "5e"), found([ds, dnd], "draw-steel"), found([ds, dnd]), found([ds], "5e")]).toEqual([dnd, ds, null, null]);
		expect(monsterCalled(monstersAmong(vault([mine]), "5e"), "ogres")).toBe(mine);
	});
});

describe("linkEncounter", () => {
	const plain = (name: string): NoteChoice => ({ name, path: `Notes/${name}.md` });
	const notes = vault([monster("Goblin Boss", "XMM"), monster("Goblin Warrior", "XMM"), monster("Ogre", "XMM"), plain("Fog"), plain("Owlbear")]);
	const linked = (text: string, rolled = text, source?: Encounter["source"]): string =>
		linkEncounter(text, { text: rolled, source }, notes, ({ path }, shownAs) => `[${path.slice(path.indexOf("/") + 1, -3)}|${shownAs}]`);

	it("links the monsters of the encounter, also after the GM changed their number", () => {
		const rolled = "A goblin boss and 5 goblin warriors";
		expect(linked(rolled)).toBe("A [Goblin Boss-XMM|goblin boss] and 5 [Goblin Warrior-XMM|goblin warriors]");
		expect(linked("2 goblin bosses and a goblin warrior", rolled)).toBe("2 [Goblin Boss-XMM|goblin bosses] and a [Goblin Warrior-XMM|goblin warrior]");
	});

	it("leaves what the GM added, or typed in its place", () => {
		expect(linked("A goblin boss and 2 ogres", "A goblin boss")).toBe("A [Goblin Boss-XMM|goblin boss] and 2 ogres");
		expect(linked("2 ogres and a cage", "A goblin boss")).toBe("2 ogres and a cage");
	});

	it("takes an ordinary note for a monster if it is counted, or all there is", () => {
		expect(linked("2 owlbears, fog and an ogre")).toBe("2 [Owlbear|owlbears], fog and an [Ogre-XMM|ogre]");
		expect(linked("Owlbear")).toBe("[Owlbear|Owlbear]");
	});

	it("keeps to the game of the pack", () => {
		expect(linked("An ogre", undefined, { game: "draw-steel" })).toBe("An ogre");
		expect(linked("Ogre", "An ogre", { game: "5e", book: "XMM" })).toBe("[Ogre-XMM|Ogre]");
	});
});

describe("isNameIn", () => {
	it("tells a name of the encounter from one that only has its letters", () => {
		const isIn = (text: string, rolled: string): boolean => isNameIn({ text: rolled, source: undefined }, text, vault([]));
		expect(isIn("Lich", "A lich")).toBe(true);
		expect(isIn("goblin bosses", "Undead: a ghost, 2 goblin bosses and 3 swarms of rats")).toBe(true);
		expect(isIn("Goblin", "A goblin boss and 5 goblin warriors")).toBe(false);
		expect(isIn("rat", "5 pirates and 6 giant rats")).toBe(false);
		expect(isIn("rat", "")).toBe(false);
	});

	it("knows a monster of the encounter by another number, but only that monster", () => {
		const others = ["Ghost", "Ghosts", "Mag", "Wolfe"].map((name): NoteChoice => ({ name, path: `Lore/${name}.md` }));
		const isIn = (text: string, rolled: string, ...names: string[]): boolean =>
			isNameIn({ text: rolled, source: { game: "5e" } }, text, vault([...others, ...names.map((name) => monster(name, "XMM"))]));
		expect(isIn("Ghost", "2 ghosts", "Ghost")).toBe(true);
		expect(isIn("ghosts", "A ghost", "Ghost")).toBe(true);
		expect(isIn("Swarm of rats", "3 swarms of rats", "Swarm of Rats")).toBe(true);
		expect(isIn("Mag", "4 mages", "Mage")).toBe(false);
		expect(isIn("Wolfe", "5 wolves", "Wolf")).toBe(false);
		expect(isIn("Mag and a mage", "4 mages", "Mage")).toBe(false);
	});
});

describe("isUnclear", () => {
	it("is true for a name that several of a tool's notes have", () => {
		const two = [monster("Goblin Boss", "MM"), monster("Goblin Boss", "XMM")];
		expect(isUnclear(vault(two), "goblin boss")).toBe(true);
		expect(isUnclear(vault(two), "a goblin boss")).toBe(false);
		expect(isUnclear(vault([two[0]]), "goblin boss")).toBe(false);
		expect(isUnclear(vault([...two, { name: "Goblin Boss", path: "Goblin Boss.md" }]), "goblin boss")).toBe(false);
	});
});

describe("the built-in packs", () => {
	it("D&D 2024 has only names that lead to a monster of the document", () => {
		const notes = vault(SRD_MONSTERS.flatMap((name) => [monster(name, "MM"), monster(name, "XMM")]));
		const rows = DND_2024.notes.filter(({ folder }) => folder === "Encounters").flatMap(({ body }) => body.trim().split("\n"));
		const unlinked = rows
			.map((row) => row.slice(2).replace(/\{\{[^}]+\}\}/g, "4"))
			.filter((text) => {
				const linked = linkMonsters(text, (name) => (monsterCalled(notes, name, DND_2024.monsters!.book)?.book === "XMM" ? "#" : null));
				return !/^(?:an?|\d+)(?: suits of)? #(?: and (?:an?|\d+)(?: suits of)? #)?(?: (?:at|in) [a-z ]+)?$/i.test(linked);
			});
		expect(rows).toHaveLength(144);
		expect(unlinked).toEqual([]);
	});

	it("say whose monsters they are made of", () => {
		expect(BUILT_IN_PACKS.filter(({ says }) => says.encounterTables).map(({ id, monsters }) => [id, monsters])).toEqual(
			expect.arrayContaining([
				["dnd-2024", { game: "5e", book: "XMM" }],
				["draw-steel", { game: "draw-steel" }],
			])
		);
	});
});
