import { describe, expect, it } from "vitest";
import {
	addLink,
	addNoteLink,
	convertToWikilink,
	displayText,
	isWikilink,
	linksToOffer,
	linkTargets,
	removeLink,
	tokenizeWikilinks,
} from "../src/sessions/link-list";

describe("addLink", () => {
	it("appends a trimmed value", () => {
		expect(addLink([], "  The Sunken Mill  ")).toEqual(["The Sunken Mill"]);
	});

	it("ignores an empty value", () => {
		expect(addLink(["a"], "   ")).toEqual(["a"]);
	});

	it("does not add a duplicate", () => {
		expect(addLink(["a"], "a")).toEqual(["a"]);
	});
});

describe("addNoteLink", () => {
	const add = (links: readonly string[], there: readonly string[] = []) => addNoteLink(links, "Tilly", "[[Tilly]]", (link) => there.includes(link));

	it("adds the link", () => {
		expect(add(["Krek"])).toEqual(["Krek", "[[Tilly]]"]);
	});

	it("turns a plain entry of that name into the link, where it stands", () => {
		expect(add(["tilly ", "Krek", "Tilly"])).toEqual(["[[Tilly]]", "Krek"]);
	});

	it("adds nothing when another link leads to the same note", () => {
		expect(add(["[[NPCs/Tilly|Tilly]]", "Tilly"], ["[[NPCs/Tilly|Tilly]]"])).toEqual(["[[NPCs/Tilly|Tilly]]"]);
	});

	it("adds the link next to one of the same name that leads elsewhere", () => {
		expect(add(["[[Other/Tilly|Tilly]]"])).toEqual(["[[Other/Tilly|Tilly]]", "[[Tilly]]"]);
	});

	it("does the same when it is applied twice", () => {
		for (const links of [[], ["Tilly"], ["Krek", "tilly"]]) expect(add(add(links))).toEqual(add(links));
	});
});

describe("linksToOffer", () => {
	const notes: Record<string, string> = { "[[Tilly]]": "NPCs/Tilly.md", "[[NPCs/Tilly|Tilly]]": "NPCs/Tilly.md", "[[Other/Tilly|Tilly]]": "Other/Tilly.md" };
	const names = (earlier: string[], current: string[]) => linksToOffer(earlier, current, (entry) => notes[entry] ?? null).map((offer) => offer.entry);

	it("offers what this session doesn't have, each once", () => {
		expect(names(["[[Tilly]]", "Krek", "krek ", "[[NPCs/Tilly|Tilly]]"], [])).toEqual(["[[Tilly]]", "Krek"]);
	});

	it("knows the same note by another link", () => {
		expect(names(["[[Tilly]]"], ["[[NPCs/Tilly|Tilly]]"])).toEqual([]);
	});

	it("goes by name when one of them has no note", () => {
		expect(names(["[[Tilly]]", "Krek"], ["tilly", "[[Krek]]"])).toEqual([]);
	});

	it("tells two notes of one name apart", () => {
		expect(names(["[[Tilly]]"], ["[[Other/Tilly|Tilly]]"])).toEqual(["[[Tilly]]"]);
	});
});

describe("removeLink", () => {
	it("removes an exact match", () => {
		expect(removeLink(["a", "b"], "a")).toEqual(["b"]);
	});
});

describe("convertToWikilink", () => {
	it("replaces the plain chip with a wikilink to the created note", () => {
		expect(convertToWikilink(["The Docks", "Krek"], "The Docks", "[[The Docks]]")).toEqual(["[[The Docks]]", "Krek"]);
	});
});

describe("isWikilink / displayText", () => {
	it("recognizes a wikilink and extracts its display text", () => {
		expect(isWikilink("[[The Sunken Mill]]")).toBe(true);
		expect(displayText("[[The Sunken Mill]]")).toBe("The Sunken Mill");
	});

	it("extracts the alias when present", () => {
		expect(displayText("[[The Sunken Mill|the mill]]")).toBe("the mill");
	});

	it("finds the note behind an alias, a path and a heading", () => {
		expect(linkTargets("[[The Sunken Mill|the mill]]")).toEqual(["The Sunken Mill"]);
		expect(linkTargets("[[Camp/Locations/Mill#Cellar|the mill]]")).toEqual(["Camp/Locations/Mill#Cellar", "Camp/Locations/Mill"]);
		expect(linkTargets("[[Goblin #1]]")).toEqual(["Goblin #1", "Goblin"]);
		expect(linkTargets("The Sunken Mill")).toEqual(["The Sunken Mill"]);
		expect(linkTargets("[[#Cellar]]")).toEqual(["#Cellar"]);
	});

	it("passes plain strings through unchanged", () => {
		expect(isWikilink("Krek the ferryman")).toBe(false);
		expect(displayText("Krek the ferryman")).toBe("Krek the ferryman");
	});
});

describe("tokenizeWikilinks", () => {
	it("splits prose around an inline wikilink", () => {
		expect(tokenizeWikilinks("Nightculler — see [[The Lost Throne]] later")).toEqual([
			{ kind: "text", display: "Nightculler — see " },
			{ kind: "link", display: "The Lost Throne", target: "The Lost Throne" },
			{ kind: "text", display: " later" },
		]);
	});

	it("uses the alias for display but keeps the target for resolution", () => {
		expect(tokenizeWikilinks("[[Ralavaz the Night Blade|Ralavaz]]")).toEqual([
			{ kind: "link", display: "Ralavaz", target: "Ralavaz the Night Blade" },
		]);
	});

	it("handles multiple links and returns plain text as one token", () => {
		expect(tokenizeWikilinks("[[A]] and [[B]]")).toEqual([
			{ kind: "link", display: "A", target: "A" },
			{ kind: "text", display: " and " },
			{ kind: "link", display: "B", target: "B" },
		]);
		expect(tokenizeWikilinks("no links here")).toEqual([{ kind: "text", display: "no links here" }]);
	});

	it("returns no tokens for an empty string", () => {
		expect(tokenizeWikilinks("")).toEqual([]);
	});
});
