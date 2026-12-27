import { describe, expect, it } from "vitest";
import { asciiSlug, noteNameFor, slugify, toSafeFilename } from "../src/lib/slug";

describe("toSafeFilename", () => {
	it("strips characters invalid in filenames", () => {
		expect(toSafeFilename("Greenhollow: The Sunken City?")).toBe("Greenhollow The Sunken City");
	});

	it("falls back to a placeholder when nothing survives", () => {
		expect(toSafeFilename("///")).toBe("Untitled");
	});

	it("collapses whitespace but preserves casing", () => {
		expect(toSafeFilename("  Greenhollow   Reborn  ")).toBe("Greenhollow Reborn");
	});

	it("strips Obsidian link-syntax characters that break [[wikilink]] joins", () => {
		expect(toSafeFilename("Adventure #2")).toBe("Adventure 2");
		expect(toSafeFilename("The [Fallen] King^s")).toBe("The Fallen Kings");
	});

	it("strips trailing dots (Windows rejects them)", () => {
		expect(toSafeFilename("To be continued...")).toBe("To be continued");
		// Obsidian doesn't show such a file.
		expect(toSafeFilename("...and who paid the guards?")).toBe("and who paid the guards");
		expect(toSafeFilename(". . .")).toBe("Untitled");
		expect(toSafeFilename("Greenhollow ...")).toBe("Greenhollow");
	});

	it("defuses Windows reserved device names", () => {
		expect(toSafeFilename("CON")).toBe("CON note");
		expect(toSafeFilename("nul")).toBe("nul note");
		expect(toSafeFilename("Console")).toBe("Console"); // prefix only, not reserved
	});
});

describe("noteNameFor", () => {
	it("keeps a short text and cuts a long one between words", () => {
		expect(noteNameFor("Who paid Krek?")).toBe("Who paid Krek");
		const name = noteNameFor("The baker saw them leave by the north gate, long after the bells, with a cart that nobody has asked about");
		expect(name).toBe("The baker saw them leave by the north gate, long after the bells, with a cart");
	});

	it("cuts one without spaces, but not through an emoji", () => {
		expect(noteNameFor("酒".repeat(100))).toHaveLength(80);
		expect(noteNameFor("a" + "🗡".repeat(60))).toBe("a" + "🗡".repeat(39));
	});
});

describe("slugify", () => {
	it("lowercases and dash-separates", () => {
		expect(slugify("Rumors at the Inn")).toBe("rumors-at-the-inn");
	});

	it("falls back to a placeholder when nothing survives", () => {
		expect(slugify("???")).toBe("untitled");
	});

	it("keeps the letters of every alphabet, however accents are stored", () => {
		expect(slugify("Слухи в таверне")).toBe("слухи-в-таверне");
		expect(slugify("酒場の噂 2")).toBe("酒場の噂-2");
		expect(slugify("Cafe\u0301 rumors")).toBe(slugify("Caf\u00e9 rumors"));
	});

	it("drops the invisible mark some emoji come with", () => {
		expect(slugify("🗡️ Loot ✍️")).toBe("loot");
	});

	it("still knows the slugs of 0.7.0", () => {
		expect(asciiSlug("Café rumors")).toBe("caf-rumors");
		expect(asciiSlug("Слухи")).toBe("");
	});
});
