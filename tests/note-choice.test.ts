import { describe, expect, it } from "vitest";
import { isCalled, noteCalled, rankChoices, tellApart, type NoteChoice, type Notes } from "../src/sessions/note-choice";

const mine = (path: string, more: Partial<NoteChoice> = {}): NoteChoice => ({
	name: path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, ""),
	path,
	...more,
});
const monster = (name: string, path: string, level?: string, book?: string): NoteChoice => ({ name, path, level, book, fromTool: "monster" });
const other = (name: string, path: string): NoteChoice => ({ name, path, fromTool: "other" });
const vault = (all: NoteChoice[], own: NoteChoice[] = []): Notes => ({ all, own });

const warrior = monster("Goblin Warrior", "5e/bestiary/fey/goblin-warrior-xmm.md", "CR 1/4", "XMM");

describe("noteCalled", () => {
	it("finds a tool's note by its real name, whatever the case", () => {
		expect(noteCalled(vault([warrior]), " goblin warrior ")).toBe(warrior);
	});

	it("still finds it by the name of its file", () => {
		expect(noteCalled(vault([warrior]), "goblin-warrior-xmm")).toBe(warrior);
	});

	it("takes a word for a name, even if a file is called that", () => {
		expect(noteCalled(vault([other("Goblins", "DS/monster/group/goblin.md")]), "goblin")).toBeNull();
	});

	it("takes the apostrophe that a phone types", () => {
		const aspect = monster("Demon Lord's Aspect", "DS/demon-lords-aspect.md");
		expect(noteCalled(vault([aspect]), "demon lord’s aspect")).toBe(aspect);
	});

	it("doesn't choose between two books", () => {
		const old = monster("Goblin", "5e/bestiary/humanoid/goblin.md", "CR 1/4", "MM");
		const recent = monster("Goblin", "5e/bestiary/fey/goblin-xmm.md", "CR 1/4", "XMM");
		// Also if one has the file name that was typed: that says nothing about the book.
		expect(noteCalled(vault([old, recent]), "goblin")).toBeNull();
	});

	it("takes the GM's own note before a tool's", () => {
		const own = mine("Monsters/Goblin Warrior.md");
		expect(noteCalled(vault([warrior, own]), "goblin warrior")).toBe(own);
	});

	it("takes this campaign's note before the GM's others", () => {
		const own = mine("Greenhollow/Goblin Warrior.md");
		expect(noteCalled(vault([warrior, mine("Old/Goblin Warrior.md"), own], [own]), "goblin warrior")).toBe(own);
	});

	it("takes a tool's monster before the other things it has of that name", () => {
		const panther = monster("Panther", "DS/monster/companion/statblock/panther.md");
		expect(noteCalled(vault([other("Panther", "DS/kit/panther.md"), panther]), "panther")).toBe(panther);
	});

	it("tells two notes apart that differ only in their apostrophe", () => {
		const [straight, curly] = [mine("NPCs/D'Arvit.md"), mine("NPCs/D’Arvit.md")];
		expect(noteCalled(vault([straight, curly]), "d'arvit")).toBe(straight);
		expect(noteCalled(vault([straight, curly]), "D’Arvit")).toBe(curly);
	});

	it("finds a tool's note without its dashes and apostrophes, if it can only be one", () => {
		const book = (id: string): NoteChoice => monster("Yuan-ti Abomination", `5e/yuan-ti-abomination-${id}.md`, "CR 7", id);
		const [old, recent] = [book("mm"), book("xmm")];
		expect(noteCalled(vault([old]), "yuan ti abomination")).toBe(old);
		expect(noteCalled(vault([old, recent]), "yuan ti abomination")).toBeNull();
		expect(noteCalled(vault([old, recent]), "yuan-ti-abomination-xmm")).toBe(recent);
		expect(noteCalled(vault([mine("NPCs/Mary-Ann.md")]), "mary ann")).toBeNull();
		// The first book's file has no ending. That doesn't make it the one that is meant.
		const wisps = ["will-o-wisp", "will-o-wisp-xmm"].map((file) => monster("Will-o'-Wisp", `5e/${file}.md`));
		expect(noteCalled(vault(wisps), "will-o-wisp")).toBeNull();
		expect(noteCalled(vault(wisps), "will-o-wisp-xmm")).toBe(wisps[1]);
		const portent = monster("Dragon's Portent", "DS/statblock/dragons-portent.md");
		expect(noteCalled(vault([other("Dragon's Portent", "DS/group/dragons-portent.md"), portent]), "dragons portent")).toBe(portent);
	});

	it("finds nothing for a part of a name", () => {
		expect(noteCalled(vault([warrior]), "goblin")).toBeNull();
	});
});

describe("isCalled", () => {
	it("is lenient with the names that a tool gave", () => {
		const wisp = monster("Will-o'-Wisp", "5e/will-o-wisp.md");
		expect(["will o wisp", "Will-o’-wisp", "will-o-wisp"].every((text) => isCalled(wisp, text))).toBe(true);
		expect(isCalled(wisp, "2 will o wisp")).toBe(false);
		expect(isCalled(mine("NPCs/Mary-Ann.md"), "mary-ann")).toBe(true);
		expect(isCalled(mine("NPCs/Mary-Ann.md"), "mary ann")).toBe(false);
	});
});

describe("rankChoices", () => {
	const names = (notes: Notes, query: string): string[] => rankChoices(notes, query).map(({ path }) => path);

	it("finds names that start with it, then names that have it", () => {
		const boss = monster("Goblin Boss", "5e/goblin-boss.md");
		const hob = monster("Hobgoblin", "5e/hobgoblin.md");
		expect(names(vault([hob, warrior, boss, mine("Tavern.md")]), "gob")).toEqual([boss.path, warrior.path, hob.path]);
	});

	it("leaves the GM's own in the order they came in", () => {
		const paths = ["NPCs/Émile Bray.md", "NPCs/Zed Bray.md", "NPCs/Ada Bray.md"];
		expect(names(vault(paths.map((path) => mine(path))), "bray")).toEqual(paths);
	});

	it("goes by the alphabet, and by the level among those of one name", () => {
		const rivals = [10, 5, 2].map((level) => monster("Rival Fury", `DS/${level}/rival-fury.md`, `Level ${level}`));
		const talent = monster("Rival Talent", "DS/2/rival-talent.md", "Level 2");
		expect(names(vault([talent, ...rivals]), "rival")).toEqual(["DS/2/rival-fury.md", "DS/5/rival-fury.md", "DS/10/rival-fury.md", talent.path]);
	});

	it("puts the note that the name means first: Enter takes it", () => {
		const own = mine("Monsters/Goblin Warrior.md");
		expect(names(vault([warrior, own]), "goblin warrior")).toEqual([own.path, warrior.path]);
	});

	it("offers the name alone first if it could be several notes: Enter must not choose a book", () => {
		const old = monster("Goblin Warrior", "5e/goblin-warrior-mm.md", "CR 1/4", "MM");
		expect(rankChoices(vault([old, warrior]), "Goblin warrior ")).toEqual([{ name: "Goblin warrior", path: "" }, old, warrior]);
		const [mm, xmm] = ["mm", "xmm"].map((id) => monster("Yuan-ti Abomination", `5e/yuan-ti-abomination-${id}.md`, "CR 7", id));
		expect(names(vault([mm, xmm]), "yuan ti abomination")).toEqual(["", mm.path, xmm.path]);
		// Among the GM's own notes it is as it always was.
		expect(names(vault([mine("A/Krek.md"), mine("B/Krek.md")]), "krek")).toEqual(["A/Krek.md", "B/Krek.md"]);
	});

	it("puts the monsters the GM built for this campaign before all others", () => {
		const king = mine("Greenhollow/Monsters/The Goblin King.md", { level: "CR 4" });
		expect(names(vault([warrior, mine("Goblins.md"), king], [king]), "goblin")).toEqual([king.path, "Goblins.md", warrior.path]);
		// Among them it goes by how well they match, as everywhere.
		const [bandit, vane] = [mine("Greenhollow/Bandit Captain.md"), mine("Greenhollow/Captain Vane.md")];
		expect(names(vault([bandit, vane, mine("Cap.md")], [bandit, vane]), "cap")).toEqual(["Cap.md", vane.path, bandit.path]);
	});

	it("finds a name typed without its dashes and apostrophes", () => {
		const yuan = monster("Yuan-ti Abomination", "5e/yuan-ti-abomination.md");
		const aspect = monster("Demon Lord's Aspect", "DS/demon-lords-aspect.md");
		expect(names(vault([yuan, aspect]), "yuan ti")).toEqual([yuan.path]);
		expect(names(vault([yuan, aspect]), "demon lords")).toEqual([aspect.path]);
	});

	it("finds nothing for text in other letters that only looks like a file's name without them", () => {
		const tool = [
			monster("Goblin Underboss", "DS/goblin-underboss.md"),
			monster("Castellan Hoplon", "DS/castellan-hoplon.md"),
			other("+1 Shield", "5e/1-shield.md"),
		];
		for (const typed of ["1 гоблин", "哥布林 boss", "哥布林", "élan", "-", "’"]) expect(names(vault(tool), typed)).toEqual([]);
	});

	it("finds a tool's note by its file's name too, after those by name", () => {
		const boss = monster("Goblin Boss", "5e/goblin-boss-xmm.md");
		expect(names(vault([boss, mine("XMM notes.md")]), "xmm")).toEqual(["XMM notes.md", boss.path]);
		expect(names(vault([boss]), "goblin-b")).toEqual([boss.path]);
	});

	it("lists the GM's own notes before a tool's, and its monsters before the rest of it", () => {
		const fire = other("Dragon's Fire", "DS/ability/dragons-fire.md");
		const portent = monster("Dragon's Portent", "DS/monster/dragons-portent.md");
		const red = monster("Adult Red Dragon", "5e/adult-red-dragon.md", "CR 17");
		const own = mine("Dragon of the Vale.md");
		const contains = mine("The Vale Dragon.md");
		expect(names(vault([red, contains, portent]), "dragon")).toEqual([portent.path, contains.path, red.path]);
		// Else a book's many spells and items would leave no place for its dragons.
		expect(names(vault([fire, red, portent, own]), "dragon")).toEqual([own.path, portent.path, red.path, fire.path]);
		// But it can be meant.
		expect(names(vault([red, fire]), "dragon's fire")).toEqual([fire.path]);
		const kit = other("Dragon", "DS/kit/dragon.md");
		expect(names(vault([red, kit]), "dragon")).toEqual([kit.path, red.path]);
	});
});

describe("tellApart", () => {
	it("has nothing to add to a name that only one has", () => {
		expect(tellApart([warrior], "Goblin Warrior", warrior.path)).toBeNull();
	});

	it("says the level and the book if that is enough", () => {
		const old = monster("Goblin", "5e/goblin.md", "CR 1/4", "MM");
		const recent = monster("Goblin", "5e/goblin-xmm.md", "CR 1/4", "XMM");
		expect(tellApart([old, recent], "Goblin", recent.path)).toBe("CR 1/4 · XMM");
		const [second, third] = [2, 5].map((level) => monster("Rival Fury", `DS/${level}/rival-fury.md`, `Level ${level}`));
		expect(tellApart([second, third], "Rival Fury", third.path)).toBe("Level 5");
	});

	it("says where it is too if it isn't", () => {
		const [a, b] = ["A", "B"].map((folder) => monster("Goblin", `${folder}/goblin.md`, "CR 1/4", "MM"));
		expect(tellApart([a, b], "Goblin", b.path)).toBe("CR 1/4 · MM · B/goblin");
		const [c, d] = ["C", "D"].map((folder) => mine(`${folder}/Mill.md`));
		expect(tellApart([c, d], "Mill", c.path)).toBe("C/Mill");
	});
});
