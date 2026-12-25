import { describe, expect, it } from "vitest";
import { replaceSection, sectionContent } from "../src/lib/sections";
import { GENERAL_USE_MONSTERS } from "../src/content/monster-builder-presets";
import { baselineBuildFor, deriveMonster } from "../src/dnd5e/monster-build";
import {
	MONSTER_NOTES_HEADING,
	MONSTER_STAT_BLOCK_HEADING,
	monsterStatBlockMarkdown,
	retuneStatBlock,
	seededMonsterBody,
} from "../src/dnd5e/monster-markdown";

function cr5Derived(extra: Partial<Parameters<typeof deriveMonster>[0]> = {}) {
	const base = baselineBuildFor(5);
	if (!base) throw new Error("missing CR 5");
	return deriveMonster({ ...base, flavor: "Large fiend", damageTypes: "slashing", ...extra });
}

describe("monsterStatBlockMarkdown", () => {
	it("renders the core lines", () => {
		const markdown = monsterStatBlockMarkdown(cr5Derived());
		expect(markdown).toContain("*Large fiend*");
		expect(markdown).toContain("**Armor Class** 15 · **Hit Points** 95 (range 71–119) · **CR** 5");
		expect(markdown).toContain("**Attacks** 3 attacks, +7 to hit, 12 (3d6 + 2) slashing damage each — 36 damage per round");
		expect(markdown).toContain("**Save DC** 15");
	});

	it("renders proficient abilities and feature paragraphs with resolved damage", () => {
		const markdown = monsterStatBlockMarkdown(
			cr5Derived({ abilities: ["str", "con"], features: ["damaging-burst", "misty-step"] })
		);
		expect(markdown).toContain("**Proficient** Strength, Constitution +7");
		expect(markdown).toContain("***Damaging Burst.***");
		expect(markdown).toContain("About 18 damage.");
		expect(markdown).toContain("***Misty Step.***");
	});

	it("flags the all-features-no-attacks edge", () => {
		const markdown = monsterStatBlockMarkdown(
			cr5Derived({ attacks: 1, features: ["damaging-aura", "damage-reflection"] })
		);
		expect(markdown).toContain("**Attacks** none");
	});
});

describe("seededMonsterBody", () => {
	it("seeds both managed headings with the rendered block", () => {
		const body = seededMonsterBody(cr5Derived());
		expect(sectionContent(body, MONSTER_STAT_BLOCK_HEADING)).toContain("**Armor Class** 15");
		expect(sectionContent(body, MONSTER_NOTES_HEADING)).toBe("");
	});

	it("uses a preset's verbatim block when provided", () => {
		const body = seededMonsterBody(cr5Derived(), "**Armor Class** 11\n**Hit Points** 9 (2d8)");
		expect(sectionContent(body, MONSTER_STAT_BLOCK_HEADING)).toContain("9 (2d8)");
	});

	it("survives a Refresh-stat-block round-trip without touching notes", () => {
		const body = seededMonsterBody(cr5Derived()) + "user prose after seed\n";
		const withNotes = replaceSection(body, MONSTER_NOTES_HEADING, "My custom lore.");
		const refreshed = replaceSection(
			withNotes,
			MONSTER_STAT_BLOCK_HEADING,
			monsterStatBlockMarkdown(cr5Derived({ ac: 17 }))
		);
		expect(sectionContent(refreshed, MONSTER_STAT_BLOCK_HEADING)).toContain("**Armor Class** 17");
		expect(sectionContent(refreshed, MONSTER_NOTES_HEADING)).toBe("My custom lore.");
	});
});

describe("retuneStatBlock", () => {
	const before = { ...baselineBuildFor(5)!, flavor: "Large fiend" };
	const after = { ...before, ac: 18, hp: 140, features: ["misty-step"] };
	const write = (build: typeof before) => monsterStatBlockMarkdown(deriveMonster(build));

	it("writes the builder's own stat block again, line endings aside", () => {
		expect(retuneStatBlock(write(before), before, after)).toEqual({ text: write(after), isBehind: false });
		expect(retuneStatBlock(`${write(before).replace(/\n/g, "\r\n")}\r\n`, before, after).text).toBe(write(after));
	});

	it("puts armor class and hit points into a preset's, and leaves the rest of it", () => {
		for (const { build, body } of GENERAL_USE_MONSTERS) {
			const { text, isBehind } = retuneStatBlock(body, build, { ...build, ac: 25, hp: 333 });
			expect(isBehind).toBe(false);
			expect(text).toMatch(/^\*\*Armor Class\*\* 25( \(.*\))?\n\*\*Hit Points\*\* 333\n\*\*Speed/m);
			expect(text.split("\n").slice(2)).toEqual(body.split("\n").slice(2));
			expect(retuneStatBlock(body, build, { ...build })).toEqual({ text: body, isBehind: false });
		}
	});

	it("keeps what the GM wrote, and says when it doesn't match any more", () => {
		const own = `${write(before)}\n\nHates bells.`;
		const tuned = { ...before, ac: 18 };
		expect(retuneStatBlock(own, before, tuned)).toEqual({ text: `${write(tuned)}\n\nHates bells.`, isBehind: false });
		expect(retuneStatBlock(own, before, after)).toMatchObject({ isBehind: true });
		expect(retuneStatBlock(own.replace("Class** 15", "Class** 12"), before, tuned)).toMatchObject({ isBehind: true });
		expect(retuneStatBlock("AC 15, bite", before, tuned)).toEqual({ text: "AC 15, bite", isBehind: true });
	});

	it("knows other ways to write the two numbers, and says so if it finds only the old one", () => {
		const colons = `**Armor class:** ${before.ac}\n**Hit Points**: ${before.hp}`;
		expect(retuneStatBlock(colons, before, { ...before, ac: 21, hp: 123 })).toEqual({
			text: "**Armor class:** 21\n**Hit Points**: 123",
			isBehind: false,
		});
		const short = `AC ${before.ac}, HP ${before.hp}`;
		expect(retuneStatBlock(short, before, { ...before, hp: 123 })).toEqual({ text: short, isBehind: true });
		expect(retuneStatBlock("See the book, page 7", before, { ...before, hp: 123 }).isBehind).toBe(false);
	});

	it("leaves it alone if nothing it shows was edited, or if it isn't there", () => {
		const own = write(before).replace("Class** 15", "Class** 12");
		expect(retuneStatBlock(own, before, { ...before, template: "brute" })).toEqual({ text: own, isBehind: false });
		expect(retuneStatBlock("", before, after)).toEqual({ text: "", isBehind: false });
		expect(retuneStatBlock(write(after), before, after)).toEqual({ text: write(after), isBehind: false });
	});
});
