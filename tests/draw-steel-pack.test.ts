import { describe, expect, it } from "vitest";
import { CORE_TABLES } from "../src/content";
import { BUILT_IN_PACKS } from "../src/content/packs";
import { DRAW_STEEL } from "../src/content/packs/draw-steel";
import { GENERATORS } from "../src/generators/built-in";
import { generate } from "../src/generators/generate";
import { createRng } from "../src/lib/rng";
import { BuiltInPacks } from "../src/tables/built-in-packs";
import { buildRegistry } from "../src/tables/registry";
import { placeholders, rollTable } from "../src/tables/roll";
import { DRAW_STEEL_MONSTERS } from "./support/draw-steel-monsters";

const PATH = "built-in:draw-steel/Draw Steel.md";
const PARTY = 5;

const tables = new BuiltInPacks([DRAW_STEEL]).tables();
const encounters = tables.filter(({ category }) => category === "monsters");
const treasures = tables.filter(({ category }) => category === "items");

/** The table in the budget card: level, one hero, easy, standard, hard. */
const budget = new Map(
	DRAW_STEEL.notes
		.find(({ name }) => name === "Encounter budget")!
		.body.split("\n")
		.filter((line) => /^\| \d/.test(line))
		.map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim().split("-").map(Number)))
		.map(([[level], [hero], easy, standard, hard]) => [level, { hero, easy, standard, hard }]),
);

interface Part {
	name: string;
	count: number;
	level: number;
	organization: string;
	role: string;
	ev: number;
}

/** "Undead: a ghost and 8 shades" → what they are, with what all of them cost. */
function read(text: string, level: number): Part[] {
	return text
		.replace(/^[^:]+: /, "")
		.split(/, | and /)
		.map((part) => {
			const [, count, name] = /^(an?|\d+) (.+)$/i.exec(part)!;
			// Rivals are the same at every level that they come in: the nearest below.
			const rival = [10, 8, 5, 2].find((of) => of <= level);
			const monster = DRAW_STEEL_MONSTERS[name.startsWith("rival ") ? `${name} ${rival}` : name];
			expect(monster, `${name} in "${text}"`).toBeDefined();
			const [at, organization, role, ev] = monster;
			const n = /^an?$/i.test(count) ? 1 : Number(count);
			return { name, count: n, level: at, organization, role, ev: organization === "Minion" ? (ev * n) / 4 : ev * n };
		});
}
const sum = (parts: Part[], of: (part: Part) => number): number => parts.reduce((total, part) => total + of(part), 0);

describe("the encounters of the Draw Steel pack", () => {
	it("are there for every level, one table each", () => {
		const names = Array.from({ length: 10 }, (_, i) => `Level ${i + 1} encounters`);
		expect(DRAW_STEEL.says.encounterTables).toEqual(names);
		expect(encounters.map(({ name }) => name)).toEqual(names);
		expect([...budget.keys()]).toEqual(names.map((_, i) => i + 1));
	});

	it("have the budget of five heroes", () => {
		for (const [level, { hero, easy, standard, hard }] of budget) {
			expect(hero).toBe(4 + 2 * level);
			expect([easy, standard, hard]).toEqual([[4 * hero, 5 * hero - 1], [5 * hero, 6 * hero], [6 * hero + 1, 8 * hero]]);
		}
	});

	it("are made of monsters whose value fits their level", () => {
		const times: Record<string, number> = { Minion: 0.5, Horde: 0.5, Platoon: 1, Elite: 2, Leader: 2, Solo: 6 };
		for (const [name, [level, organization, , ev]] of Object.entries(DRAW_STEEL_MONSTERS)) {
			expect(ev, name).toBe(Math.ceil((2 * level + 4) * times[organization]));
		}
	});

	it.each(encounters.map((table) => [table.name, table] as const))("%s: keep to the rules for them", (name, { rows }) => {
		const level = Number(/\d+/.exec(name));
		const { easy, standard, hard } = budget.get(level)!;
		const costs = rows.map(({ text }) => {
			const parts = read(text, level);
			const minions = parts.filter(({ organization }) => organization === "Minion");
			const cost = sum(parts, ({ ev }) => ev);
			const count = sum(parts, (part) => part.count);
			expect(cost, text).toBeGreaterThanOrEqual(easy[0]);
			expect(cost, text).toBeLessThanOrEqual(level === 1 ? standard[1] : hard[1]);
			for (const part of parts) expect(part.level, text).toBeLessThanOrEqual(level + 1);
			// A parasite that needs a host, and "Heroes Beware!" in the book's part on gnolls.
			expect(text).not.toMatch(/handmaiden/);
			if (level <= 3) expect(sum(parts, ({ name, organization, count: n }) => (/^(gnoll|tusker demon)/.test(name) && organization !== "Minion" ? n : 0)), text).toBeLessThanOrEqual(2);
			for (const part of minions) expect(part.count % 4, text).toBe(0);
			expect(count > 3 * PARTY ? sum(minions, (part) => part.count) * 2 : count, text).toBeGreaterThanOrEqual(count);
			expect(parts.length, text).toBeLessThanOrEqual(6);
			const amount = (...roles: string[]): number =>
				sum(parts, (part) => (part.organization !== "Minion" && roles.some((role) => role === part.role || role === part.organization) ? part.count : 0));
			expect(amount("Leader", "Support"), text).toBeLessThanOrEqual(1);
			expect(amount("Controller"), text).toBeLessThanOrEqual(2);
			if (amount("Solo") > 0) expect(count, text).toBe(1);
			return cost;
		});
		expect(costs).toEqual([...costs].sort((a, b) => a - b));
		expect(costs.filter((cost) => cost > standard[1]).length).toBeLessThanOrEqual(3);
		expect(costs.filter((cost) => cost >= standard[0] && cost <= standard[1]).length).toBeGreaterThanOrEqual(6);
		expect(new Set(rows.map(({ text }) => text)).size).toBe(12);
	});
});

describe("the treasures of the Draw Steel pack", () => {
	it("are there for every echelon, each in one table only", () => {
		expect(DRAW_STEEL.says.treasureTables).toEqual(treasures.map(({ name }) => name));
		expect(treasures.map(({ name, rows }) => [name, rows.length])).toEqual([
			["1st-echelon treasures", 26],
			["2nd-echelon treasures", 17],
			["3rd-echelon treasures", 13],
			["4th-echelon treasures", 6],
			["Leveled treasures", 35],
		]);
		expect(new Set(treasures.flatMap(({ rows }) => rows.map(({ text }) => text))).size).toBe(97);
	});

	it("say what each one is", () => {
		for (const { name, rows } of treasures) {
			const kind = name === "Leveled treasures" ? /\([a-z ]+\)$/ : /[(,] ?(?:consumable|trinket)\)$/;
			for (const { text } of rows) expect(text).toMatch(kind);
		}
	});
});

describe("the Draw Steel pack", () => {
	it("says how far levels go, and which card belongs to which step", () => {
		expect(DRAW_STEEL.says.maxLevel).toBe(10);
		const cards = DRAW_STEEL.notes.filter(({ fm }) => fm.type === "card").map(({ name, fm }) => [name, fm.showIn ?? ["run"]]);
		expect(cards).toEqual([
			["Conditions", ["run"]],
			["Montage tests", ["run"]],
			["Negotiation", ["run"]],
			["Encounter budget", ["monsters"]],
			["Handing out treasure", ["rewards"]],
		]);
	});

	it("goes with campaigns of that system, and with no others", () => {
		const packs = new BuiltInPacks(BUILT_IN_PACKS, (feature, campaign) => feature === "dnd5e" && campaign?.dnd5e !== "hide");
		for (const system of ["Draw Steel", "draw steel", "MCDM's Draw Steel!", "DrawSteel", "Draw-Steel"]) expect(packs.forSystem(system), system).toEqual([PATH]);
		for (const system of ["", "D&D 5e (2024)", "Steel", "Drawsteeler", "Shadowdark"]) expect(packs.forSystem(system), system).toEqual([]);
		expect(packs.onIn({ dnd5e: "show" })).not.toContain(PATH);
		expect(packs.onIn({ dnd5e: "hide" })).toEqual([]);
	});

	it("changes nothing about the built-in tables and generators", () => {
		const before = buildRegistry(CORE_TABLES, []);
		const after = buildRegistry(CORE_TABLES, tables, undefined, () => [PATH]);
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
		for (const { name, rows } of tables) {
			const { body } = DRAW_STEEL.notes.find((note) => note.name === name)!;
			expect(rows).toEqual(body.trim().split("\n").map((line) => ({ text: line.slice(2) })));
		}
	});

	it("speaks its own game's language", () => {
		const text = DRAW_STEEL.notes.map(({ name, body }) => `${name}\n${body}`).join("\n");
		for (const word of [/\bXP\b/, /\bDC\b/, /\bAC\b/, /hit points?/i, /saving throw/i, /\bCR\b/, /D&D/, /\bDM\b/]) expect(text).not.toMatch(word);
	});
});
