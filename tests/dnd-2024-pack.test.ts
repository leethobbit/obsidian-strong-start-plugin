import { describe, expect, it } from "vitest";
import { CORE_TABLES } from "../src/content";
import { DND_2024 } from "../src/content/packs/dnd-2024";
import { GENERATORS } from "../src/generators/built-in";
import { generate } from "../src/generators/generate";
import { createRng } from "../src/lib/rng";
import { BuiltInPacks } from "../src/tables/built-in-packs";
import { parseDice } from "../src/tables/dice";
import { buildRegistry } from "../src/tables/registry";
import { placeholders, rollTable } from "../src/tables/roll";
import { CHALLENGE_RATINGS } from "./support/srd-monsters";

const PATH = "built-in:dnd-2024/D&D 2024.md";
const PARTY = 4;

/** The number cells of the tables in a card. */
function cells(card: string): string[][] {
	const { body } = DND_2024.notes.find(({ name }) => name === card)!;
	return body
		.split("\n")
		.filter((line) => /^\| \d/.test(line))
		.map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
}
const number = (text: string): number => Number(text.replace(/,/g, ""));

const card = cells("XP budget (2024)");
/** For each character: low, moderate, high. */
const budget = new Map(card.slice(0, 20).map(([level, ...xp]) => [Number(level), xp.map(number)]));
const xpOf = new Map(card.slice(20).flatMap(([cr, xp, cr2, xp2]) => [[cr, number(xp)], [cr2, number(xp2)]] as [string, number][]));

/** "{{1d4+1}} wolves" → the fewest, the most, and what they are. */
function read(part: string): { min: number; max: number; name: string } {
	const [, count, name] = /^(an?|\d+|\{\{[^}]+\}\}) (.+)$/i.exec(part) ?? [];
	const dice = parseDice(/^an?$/i.test(count) ? "1" : count.replace(/[{}]/g, ""))!;
	return { min: dice.count + dice.modifier, max: dice.count * dice.sides + dice.modifier, name };
}

const encounters = new BuiltInPacks([DND_2024]).tables().filter(({ category }) => category === "monsters");

describe("the encounters of the D&D pack", () => {
	it("are there for every level, one table each", () => {
		const levels = DND_2024.says.encounterTables!.flatMap((name) => {
			const [first, last = first] = /^Level (\d+)(?:-(\d+))? encounters$/.exec(name)!.slice(1).filter(Boolean).map(Number);
			return Array.from({ length: last - first + 1 }, (_, i) => first + i);
		});
		expect(levels).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
		expect(encounters.map(({ name }) => name)).toEqual(DND_2024.says.encounterTables);
	});

	it.each(encounters.map((table) => [table.name, table] as const))("%s: keep to the XP budget", (name, { rows }) => {
		const level = Number(/\d+/.exec(name));
		const [low, moderate, high] = budget.get(level)!.map((xp) => xp * PARTY);
		const averages = rows.map(({ text }) => {
			const parts = text.replace(/ (?:at|in) (?!.* and ).+$/, "").split(" and ").map(read);
			const xp = (count: "min" | "max"): number => parts.reduce((sum, part) => sum + part[count] * xpOf.get(CHALLENGE_RATINGS[part.name])!, 0);
			expect(parts.filter((part) => !(part.name in CHALLENGE_RATINGS)), text).toEqual([]);
			expect(xp("max"), text).toBeLessThanOrEqual(level <= 2 ? moderate : high);
			expect(xp("min"), text).toBeGreaterThanOrEqual(low * 0.6);
			// "1 wolves" can't come up.
			expect(parts.filter(({ min, max }) => max > 1 && min < 2), text).toEqual([]);
			return (xp("min") + xp("max")) / 2;
		});
		expect(averages).toEqual([...averages].sort((a, b) => a - b));
		expect(averages.filter((xp) => xp > moderate).length).toBeLessThanOrEqual(4);
		expect(new Set(rows.map(({ text }) => text)).size).toBe(12);
	});
});

describe("the D&D pack", () => {
	it("leaves \"Roll treasure\" as it was, and the names of the steps", () => {
		expect(Object.keys(DND_2024.says)).toEqual(["encounterTables"]);
	});

	it("changes nothing about the built-in tables and generators", () => {
		const before = buildRegistry(CORE_TABLES, []);
		const after = buildRegistry(CORE_TABLES, new BuiltInPacks([DND_2024]).tables(), undefined, () => [PATH]);
		const named = [
			...CORE_TABLES.flatMap(({ id, name, rows }) => [id, name, ...rows.flatMap(({ text }) => placeholders(text))]),
			...GENERATORS.flatMap(({ lines }) => lines.flatMap(({ text }) => placeholders(text))),
		];
		expect(named.filter((name) => before.get(name) !== after.get(name))).toEqual([]);
		for (let seed = 0; seed < 20; seed++) {
			for (const table of CORE_TABLES) expect(rollTable(table, after, createRng(seed))).toEqual(rollTable(table, before, createRng(seed)));
			for (const generator of GENERATORS) expect(generate(generator, after, createRng(seed))).toEqual(generate(generator, before, createRng(seed)));
		}
	});

	it("has its rows as they are written, none weighted by accident", () => {
		for (const { name, rows } of new BuiltInPacks([DND_2024]).tables()) {
			const { body } = DND_2024.notes.find((note) => note.name === name)!;
			expect(rows).toEqual(body.trim().split("\n").map((line) => ({ text: line.slice(2) })));
		}
	});

	it("goes with the 5e tools", () => {
		const packs = new BuiltInPacks([DND_2024], (feature, campaign) => feature === "dnd5e" && campaign?.dnd5e !== "hide");
		expect(packs.onIn({ dnd5e: "show" })).toEqual([PATH]);
		expect(packs.onIn({ dnd5e: "hide" })).toEqual([]);
		expect(packs.forSystem("D&D 2024")).toEqual([]);
	});

	it("has each magic item in one rarity only", () => {
		const items = DND_2024.notes.filter(({ name }) => name.endsWith("magic items")).flatMap(({ body }) => body.trim().split("\n"));
		expect(items).toHaveLength(316);
		expect(new Set(items).size).toBe(items.length);
	});
});
