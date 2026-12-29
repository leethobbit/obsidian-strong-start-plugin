import { describe, expect, it } from "vitest";
import { isNamed, matchesId, matchesSearch } from "../src/lib/text-search";

describe("matchesSearch", () => {
	it("finds parts of words, whatever the case and the order", () => {
		expect(matchesSearch("trap", "Traps Items")).toBe(true);
		expect(matchesSearch("ITEM trap", "Traps Items")).toBe(true);
		expect(matchesSearch("  trap   item ", "Traps Items")).toBe(true);
	});

	it("needs every word", () => {
		expect(matchesSearch("trap monster", "Traps Items")).toBe(false);
	});

	it("ignores accents, on either side", () => {
		expect(matchesSearch("cafe", "Café names")).toBe(true);
		expect(matchesSearch("café", "Cafe names")).toBe(true);
	});

	it("matches everything when nothing is typed", () => {
		expect(matchesSearch("", "Traps")).toBe(true);
		expect(matchesSearch("  ", "Traps")).toBe(true);
	});

	it("takes the query as text, not as a pattern", () => {
		expect(matchesSearch("(", "Traps (dungeon)")).toBe(true);
		expect(matchesSearch(".*", "Traps")).toBe(false);
	});
});

describe("isNamed", () => {
	it("wants the whole name, whatever the case and the accents", () => {
		expect(isNamed(" taverns ", "Taverns")).toBe(true);
		expect(isNamed("cafes", "Cafés")).toBe(true);
		expect(isNamed("taverns", "Bad taverns")).toBe(false);
	});
});

describe("matchesId", () => {
	it("finds an id typed as one: with a dash, or in braces", () => {
		expect(["npc-names", "NPC-na", " {{npc-names}} ", "{{names", "-"].map((query) => matchesId(query, "npc-names"))).toEqual(Array(5).fill(true));
		expect(matchesId("{{pitch}}", "pitch")).toBe(true);
	});

	it("leaves plain words to the names, and an empty search to everything", () => {
		expect(["npc", "names", "", "  ", "{{}}", "npc-traits"].map((query) => matchesId(query, "npc-names"))).toEqual(Array(6).fill(false));
	});
});
