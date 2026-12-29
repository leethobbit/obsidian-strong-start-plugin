import { describe, expect, it } from "vitest";
import { slugify } from "../src/lib/slug";
import { buildRegistry } from "../src/tables/registry";
import { rollTable } from "../src/tables/roll";
import type { RollTable } from "../src/tables/types";

function table(id: string, name: string, source: "core" | "user" = "core"): RollTable {
	return { id, name, category: "plots", source, rows: [{ text: "row" }] };
}

describe("buildRegistry", () => {
	it("looks up core tables by id", () => {
		const registry = buildRegistry([table("a", "Table A")]);
		expect(registry.get("a")?.name).toBe("Table A");
		expect(registry.get("missing")).toBeUndefined();
	});

	it("lists every table via all()", () => {
		const registry = buildRegistry([table("a", "Table A"), table("b", "Table B")]);
		expect(registry.all().map((t) => t.id).sort()).toEqual(["a", "b"]);
	});

	it("a user table shadows a core table of the same id", () => {
		const registry = buildRegistry([table("a", "Core A")], [table("a", "User A", "user")]);
		const found = registry.get("a");
		expect(found?.name).toBe("User A");
		expect(found?.source).toBe("user");
		expect(registry.all()).toHaveLength(1);
	});

	it("a user table with a new id is added alongside core tables", () => {
		const registry = buildRegistry([table("a", "Core A")], [table("b", "User B", "user")]);
		expect(registry.all().map((t) => t.id).sort()).toEqual(["a", "b"]);
	});

	it("defaults to no user tables", () => {
		const registry = buildRegistry([table("a", "Core A")]);
		expect(registry.all()).toHaveLength(1);
	});

	it("a user table restores the built-in once it's dropped from a later rebuild (M5 invalidation)", () => {
		// Simulates `TableStore`/`refreshRegistry()`: the same core list, rebuilt
		// once with the shadowing user table present and once after it's gone
		// (deleted/renamed away from the shared id).
		const core = [table("a", "Core A")];
		const shadowed = buildRegistry(core, [table("a", "User A", "user")]);
		expect(shadowed.get("a")?.source).toBe("user");

		const restored = buildRegistry(core, []);
		expect(restored.get("a")).toEqual({ id: "a", name: "Core A", category: "plots", source: "core", rows: [{ text: "row" }] });
	});
});

describe("user tables by name", () => {
	const user = (id: string, name: string): RollTable => ({ ...table(id, name, "user"), path: `${name}.md` });

	it("finds a table by its id, its name, and the id 0.7.0 gave it", () => {
		const registry = buildRegistry([], [user("слухи", "Слухи"), user("rumors", "Tavern gossip"), user("café-menu", "Café menu")]);
		expect(registry.get("слухи")?.name).toBe("Слухи");
		expect(registry.get("Слухи")?.name).toBe("Слухи");
		for (const id of ["rumors", "tavern-gossip", "Tavern gossip"]) expect(registry.get(id)?.name).toBe("Tavern gossip");
		expect(registry.get("caf-menu")?.name).toBe("Café menu");
		for (const id of ["???", "", "untitled", "tavern"]) expect(registry.get(id)).toBeUndefined();
	});

	it("doesn't let a name take a built-in's id", () => {
		const registry = buildRegistry([table("tavern-gossip", "Built-in")], [user("rumors", "Tavern gossip")]);
		expect(registry.get("tavern-gossip")?.name).toBe("Built-in");
	});

	it("finds a table by the name it had before, which is its id now", () => {
		const registry = buildRegistry([table("traps", "Traps")], [user("rumors-at-the-inn", "Gossip")]);
		expect(registry.get("Rumors at the inn")?.name).toBe("Gossip");
		expect(buildRegistry([], [user("café", "Tea house")]).get("caf")?.name).toBe("Tea house");
		// Not a built-in: braces with a word in them can be a GM's own blank.
		expect(registry.get("Traps")).toBeUndefined();
	});

	it("still replaces a built-in if only its other letters and signs tell them apart, as in 0.7.0", () => {
		for (const name of ["NPC names (имена)", "NPC names ñ", "🗡️ NPC names", "NPC names ✍️"]) {
			const registry = buildRegistry([table("npc-names", "NPC names")], [user(slugify(name), name)]);
			expect(registry.get("npc-names")?.name).toBe(name);
			expect(registry.all()).toHaveLength(1);
		}
		const both = buildRegistry([table("npc-names", "NPC names")], [user("npc-names-ñ", "NPC names ñ"), user("npc-names", "NPC names")]);
		expect(both.get("npc-names")?.path).toBe("NPC names.md");
		expect(both.get("npc-names-ñ")?.name).toBe("NPC names ñ");
	});

	it("gives a shared id to the original, not to its copy, and takes none that a table was given", () => {
		const copies = buildRegistry([], [user("weather", "Skies 1"), user("weather", "Skies")]);
		expect(copies.get("weather")?.name).toBe("Skies");
		const given = buildRegistry([], [user("alpha", "Alpha"), user("alpha", "Foes"), user("foes", "My enemies")]);
		expect(given.get("foes")?.name).toBe("My enemies");
		expect(given.all()).toHaveLength(3);
	});

	it("means, of two tables of one name, the one in a built-in's place, as in 0.9.0", () => {
		const first: RollTable = { ...user("a-weather", "Weather"), path: "A/Weather.md" };
		const inPlace: RollTable = { ...user("skies", "Weather"), path: "B/Weather.md" };
		expect(buildRegistry([table("skies", "Skies")], [first, inPlace]).get("Weather")?.path).toBe("B/Weather.md");
	});

	it("shows every table, even if two claim one id", () => {
		const tables = [user("rumors", "Rumors copy"), user("rumors", "Rumors"), user("untitled", "!!!"), user("untitled", "???")];
		for (const order of [tables, [...tables].reverse()]) {
			const registry = buildRegistry([], order);
			expect(registry.all()).toHaveLength(4);
			expect(registry.get("rumors")?.name).toBe("Rumors");
			expect(registry.get("rumors-copy")?.name).toBe("Rumors copy");
			for (const found of registry.all()) expect(registry.get(found.id)).toBe(found);
		}
	});
});

describe("tables of a hidden feature", () => {
	const spells: RollTable = { ...table("spells", "Spells"), feature: "dnd5e" };

	it("aren't listed, but a GM's own table can still use them", () => {
		const hidden = new Set<string>();
		const mine: RollTable = { ...table("loot", "Loot", "user"), rows: [{ text: "Scroll: {{spells}}" }] };
		const registry = buildRegistry([spells, table("names", "Names")], [mine], () => hidden);
		expect(registry.all().map((t) => t.id)).toEqual(["spells", "names", "loot"]);

		hidden.add("dnd5e"); // another campaign was opened: no rebuild needed
		expect(registry.all().map((t) => t.id)).toEqual(["names", "loot"]);
		expect(registry.snapshot().all().map((t) => t.id)).toEqual(["names", "loot"]);
		expect(rollTable("loot", registry, () => 0)?.text).toBe(`Scroll: ${spells.rows[0].text}`);
	});

	it("are listed if the GM has replaced them", () => {
		const registry = buildRegistry([spells], [table("spells", "Spells", "user")], () => new Set(["dnd5e"]));
		expect(registry.all().map((t) => t.source)).toEqual(["user"]);
	});
});
