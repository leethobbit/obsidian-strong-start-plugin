import { describe, expect, it } from "vitest";
import { createRng } from "../src/lib/rng";
import { buildRegistry } from "../src/tables/registry";
import { CORE_TABLES } from "../src/content";
import { GENERATORS } from "../src/generators";
import { generateTreasure } from "../src/generators/treasure";
import type { RollTable } from "../src/tables/types";
import { renderMarkdown, renderBullets, oneLiner } from "../src/generators/types";

const registry = buildRegistry(CORE_TABLES);

describe("GENERATORS", () => {
	it("has one entry per docs/plan.md generator (NPC, Treasure, Quest, Trap, Monument)", () => {
		expect(GENERATORS.map((g) => g.id)).toEqual(["npc", "treasure", "quest", "trap", "monument"]);
	});

	for (const generator of GENERATORS) {
		describe(generator.id, () => {
			it("is deterministic under a seeded rng", () => {
				const a = generator.run(registry, createRng(1234));
				const b = generator.run(registry, createRng(1234));
				expect(a).toEqual(b);
			});

			it("produces at least one line, each with non-empty text", () => {
				const result = generator.run(registry, createRng(1));
				expect(result.lines.length).toBeGreaterThan(0);
				for (const line of result.lines) {
					expect(line.label.length).toBeGreaterThan(0);
					expect(line.text.length).toBeGreaterThan(0);
				}
			});

			it("every line's tableId (when present) resolves in the registry", () => {
				const result = generator.run(registry, createRng(7));
				for (const line of result.lines) {
					if (line.tableId === undefined) continue;
					expect(registry.get(line.tableId), `"${line.tableId}" doesn't resolve`).toBeDefined();
				}
			});

			it("renderMarkdown starts with a bold title line followed by one bullet per line", () => {
				const result = generator.run(registry, createRng(99));
				const markdown = renderMarkdown(result);
				const rendered = markdown.split("\n");
				expect(rendered[0]).toBe(`**${result.title}**`);
				expect(rendered.length).toBe(result.lines.length + 1);
				for (let i = 0; i < result.lines.length; i++) {
					expect(rendered[i + 1]).toBe(`- **${result.lines[i].label}:** ${result.lines[i].text}`);
				}
			});

			it("renderBullets omits the title line", () => {
				const result = generator.run(registry, createRng(2));
				expect(renderBullets(result)).toHaveLength(result.lines.length);
			});

			it("oneLiner joins every line's text with an em dash", () => {
				const result = generator.run(registry, createRng(3));
				expect(oneLiner(result)).toBe(result.lines.map((l) => l.text).join(" — "));
			});
		});
	}
});

describe("treasure outside 5e", () => {
	const labels = (user: readonly RollTable[], ...hidden: string[]) =>
		generateTreasure(buildRegistry(CORE_TABLES, user, () => new Set(hidden)), createRng(5)).lines.map((line) => line.label);

	it("has a line of 5e magic items only where the 5e tools show", () => {
		expect(labels([])).toEqual(["Treasure", "Magical item", "Condition", "Description", "Origin"]);
		expect(labels([], "dnd5e", "solo5e")).toEqual(["Treasure", "Condition", "Description", "Origin"]);
	});

	it("keeps that line for a GM who has a table of their own there", () => {
		const mine: RollTable = { id: "treasure-magical", name: "My relics", source: "user", rows: [{ text: "A cursed crown" }] };
		expect(labels([mine], "dnd5e")).toContain("Magical item");
	});

	it("leaves no built-in generator with a line from a table that isn't listed", () => {
		const registry = buildRegistry(CORE_TABLES, [], () => new Set(["dnd5e", "solo5e"]));
		const listed = new Set(registry.all().map((table) => table.id));
		for (const generator of GENERATORS) {
			for (const { tableId } of generator.run(registry, createRng(3)).lines) expect(listed, generator.id).toContain(tableId);
		}
	});
});
