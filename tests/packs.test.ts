import { describe, expect, it } from "vitest";
import { packName, packOf, sortPacks, tableKey } from "../src/tables/packs";
import { buildRegistry } from "../src/tables/registry";
import { rollTable } from "../src/tables/roll";
import type { RollTable } from "../src/tables/types";

const DARK = "Packs/Dark/Dark.md";
const SEA = "Packs/Sea/Sea.md";

const core = (id: string, text = `built-in ${id}`): RollTable => ({ id, name: id, category: "plots", source: "core", rows: [{ text }] });
const own = (id: string, text: string, name = id): RollTable => ({ id, name, source: "user", path: `Tables/${name}.md`, rows: [{ text }] });
const packed = (pack: string, id: string, text: string, name = id): RollTable => ({
	...own(id, text, name),
	pack,
	path: `${pack.slice(0, pack.lastIndexOf("/"))}/${name}.md`,
});

function setup(coreTables: RollTable[], user: RollTable[], inUse: string[] = []) {
	const packs = [...inUse];
	const registry = buildRegistry(coreTables, user, undefined, () => packs);
	const roll = (id: string): string | undefined => rollTable(id, registry, () => 0)?.text;
	const find = (key: string): RollTable => user.find((table) => tableKey(table) === key)!;
	const open = (...paths: string[]): void => void packs.splice(0, packs.length, ...paths);
	return { registry, roll, find, open, listed: () => registry.all().map(tableKey) };
}

describe("packOf", () => {
	it("is the nearest pack at or above the table", () => {
		const packs = ["Packs/Dark/Dark.md", "Packs/Dark/Extra/Extra.md", "Packs/Sea/Sea.md"];
		expect(packOf(packs, "Packs/Dark/Encounters.md")).toBe("Packs/Dark/Dark.md");
		expect(packOf(packs, "Packs/Dark/Wilds/Deep/Encounters.md")).toBe("Packs/Dark/Dark.md");
		expect(packOf(packs, "Packs/Dark/Extra/Encounters.md")).toBe("Packs/Dark/Extra/Extra.md");
		expect(packOf([...packs].reverse(), "Packs/Dark/Extra/Encounters.md")).toBe("Packs/Dark/Extra/Extra.md");
		for (const path of ["Packs/Encounters.md", "Packs/Darkness/Encounters.md", "Encounters.md"]) expect(packOf(packs, path)).toBeUndefined();
	});

	it("doesn't take the whole vault for a pack", () => {
		expect(packOf(["Dark.md"], "Tables/Encounters.md")).toBeUndefined();
	});

	it("goes by the shorter name, then by path, if two pack notes are in one folder", () => {
		for (const packs of [["P/B.md", "P/A.md"], ["P/A.md", "P/B.md"]]) expect(packOf(packs, "P/T.md")).toBe("P/A.md");
		for (const packs of [["P/B.md", "P/An.md"], ["P/An.md", "P/B.md"]]) expect(packOf(packs, "P/T.md")).toBe("P/B.md");
	});

	it("stays with the original when its note is copied, by hand or by a sync", () => {
		for (const copy of ["Copy of Dark", "(1) Dark", "Dark 1", "Dark (1)", "Dark copy", "Dark-DESKTOP", "Dark (conflict 2026-12-29)", "Dark.sync-conflict-1"]) {
			for (const packs of [[DARK, `Packs/Dark/${copy}.md`], [`Packs/Dark/${copy}.md`, DARK]]) expect(packOf(packs, "Packs/Dark/T.md")).toBe(DARK);
		}
	});

	it("is called what its note is called", () => {
		expect(packName("Packs/Dark/Dark (v1.2).md")).toBe("Dark (v1.2)");
		expect(packName("Dark.md")).toBe("Dark");
	});
});

describe("sortPacks", () => {
	it("goes by name, whether in capitals or not, then by path", () => {
		const sorted = ["A/Ash.md", "A/Dark.md", "B/dark.md", "C/Dark.md", "A/Dark 2.md", "A/Dark 10.md"];
		expect(sortPacks([...sorted].reverse())).toEqual(sorted);
	});
});

describe("two packs with a table of the same name", () => {
	const tables = [packed(DARK, "encounters", "ghoul"), packed(SEA, "encounters", "shark")];

	it("work side by side: the open campaign's pack counts, without a rebuild", () => {
		const { roll, open, listed } = setup([core("weather")], tables, [DARK]);
		expect(roll("encounters")).toBe("ghoul");
		expect(listed()).toEqual(["weather", "Packs/Dark/encounters.md"]);
		open(SEA);
		expect(roll("encounters")).toBe("shark");
		expect(listed()).toEqual(["weather", "Packs/Sea/encounters.md"]);
		open();
		expect(listed()).toEqual(["weather"]);
	});

	it("are both listed where both are used, and each rolls its own rows", () => {
		const { registry, roll, open, listed } = setup([], tables, [SEA, DARK]);
		expect(listed()).toEqual(["Packs/Sea/encounters.md", "Packs/Dark/encounters.md"]);
		expect(registry.all().map((table) => rollTable(table, registry, () => 0)?.text)).toEqual(["shark", "ghoul"]);
		expect(roll("encounters")).toBe("shark"); // the first of the campaign's list
		open(DARK, SEA);
		expect(roll("encounters")).toBe("ghoul");
	});

	it("keep their ids, whichever path comes first", () => {
		const { registry } = setup([], [...tables].reverse(), [DARK, SEA]);
		expect(registry.all().map((table) => table.id)).toEqual(["encounters", "encounters"]);
	});
});

describe("a name in braces", () => {
	it("means the same pack's table first, whatever else has that id", () => {
		const { registry, find } = setup(
			[core("encounters")],
			[
				own("encounters", "mine"),
				packed(DARK, "encounters", "ghoul"),
				packed(DARK, "road", "You meet a {{encounters}}"),
				packed(SEA, "encounters", "shark"),
			],
			[SEA]
		);
		expect(rollTable(find("Packs/Dark/road.md"), registry, () => 0)?.text).toBe("You meet a ghoul");
	});

	it("means the same pack's table by its name too, ahead of an id elsewhere", () => {
		const { registry, find } = setup(
			[],
			[own("encounters", "mine"), packed(DARK, "dk-enc", "ghoul", "Encounters"), packed(DARK, "road", "{{encounters}} or {{Encounters}}")],
			[DARK]
		);
		expect(rollTable(find("Packs/Dark/road.md"), registry, () => 0)?.text).toBe("ghoul or ghoul");
	});

	it("then the GM's own, the campaign's packs, the built-in, and last a pack that isn't used here", () => {
		const row = "{{a}} {{b}} {{c}} {{d}}";
		const { roll, open } = setup(
			[core("a"), core("b"), core("c")],
			[
				own("road", row),
				own("a", "my a"),
				...["a", "b"].map((id) => packed(DARK, id, `dark ${id}`)),
				...["a", "b", "c", "d"].map((id) => packed(SEA, id, `sea ${id}`)),
			],
			[DARK]
		);
		expect(roll("road")).toBe("my a dark b built-in c sea d");
		open(DARK, SEA);
		expect(roll("road")).toBe("my a dark b sea c sea d");
		open();
		expect(roll("road")).toBe("my a built-in b built-in c sea d");
	});

	it("follows the pack it has come to, not the one it started from", () => {
		const { registry, find } = setup(
			[],
			[packed(DARK, "road", "{{harbour}}"), packed(DARK, "fish", "blind fish"), packed(SEA, "harbour", "smells of {{fish}}"), packed(SEA, "fish", "cod")],
			[DARK, SEA]
		);
		expect(rollTable(find("Packs/Dark/road.md"), registry, () => 0)?.text).toBe("smells of cod");
	});

	// Else a pack that lacks a table works for its author, who has the other
	// pack too, and not for those it is passed on to.
	it("in a pack, never means a pack that isn't used here", () => {
		const { registry, find, roll, open } = setup(
			[core("names", "Tilly")],
			[
				own("mine", "my {{pearls}}"),
				own("chest", "{{loot}}"),
				packed(DARK, "loot", "{{pearls}} for {{names}}, {{mine}}"),
				packed(SEA, "pearls", "a pearl"),
			],
			[DARK]
		);
		const loot = (): string | undefined => rollTable(find("Packs/Dark/loot.md"), registry, () => 0)?.text;
		// A table of the GM's own still finds it, whatever asked for that one.
		expect(loot()).toBe("{{pearls}} for Tilly, my a pearl");
		expect(roll("chest")).toBe(loot());
		open(DARK, SEA);
		expect(loot()).toBe("a pearl for Tilly, my a pearl");
		open(); // the GM's own table still finds the pack, but the pack no other
		expect(roll("chest")).toBe("{{pearls}} for Tilly, my a pearl");
	});

	it("isn't a circle if the other table only has the same id", () => {
		const { registry, find } = setup(
			[],
			[own("encounters", "in the wild, {{wilds}}"), packed(DARK, "wilds", "{{encounters}}"), packed(DARK, "encounters", "a ghoul")],
			[DARK]
		);
		expect(rollTable("encounters", registry, () => 0)?.text).toBe("in the wild, a ghoul");
		const circle = setup([], [packed(DARK, "a", "a{{b}}"), packed(DARK, "b", "b{{a}}")], [DARK]);
		expect(circle.roll("a")).toBe("ab{{a}}");
		expect(rollTable(find("Packs/Dark/wilds.md"), registry, () => 0)?.text).toBe("a ghoul");
	});
});

describe("a pack and the built-in tables", () => {
	it("replaces one only in the campaigns that use it", () => {
		const { registry, roll, open } = setup([core("npc-names", "Tilly")], [packed(DARK, "npc-names", "Vorn")], [DARK]);
		expect(roll("npc-names")).toBe("Vorn");
		expect(registry.all().map((table) => table.source)).toEqual(["user"]);
		open(SEA);
		expect(roll("npc-names")).toBe("Tilly");
		expect(registry.all().map((table) => table.source)).toEqual(["core"]);
	});

	it("doesn't replace one by its name alone, as with the GM's own tables", () => {
		const { roll } = setup([core("npc-names", "Tilly")], [packed(DARK, "dk-names", "Vorn", "NPC names")], [DARK]);
		expect(roll("npc-names")).toBe("Tilly");
		expect(roll("NPC names")).toBe("Vorn");
	});

	it("can bring back one that belongs to a hidden feature", () => {
		const spells: RollTable = { ...core("spells", "Fireball"), feature: "dnd5e" };
		const registry = buildRegistry([spells], [packed(DARK, "spells", "Shadow dance")], () => new Set(["dnd5e"]), () => [DARK]);
		expect(registry.all().map((table) => table.source)).toEqual(["user"]);
		expect(rollTable("spells", registry, () => 0)?.text).toBe("Shadow dance");
	});
});

describe("a snapshot", () => {
	it("answers the same, but keeps to the campaign that was open", () => {
		const { registry, open } = setup([core("weather")], [packed(DARK, "encounters", "ghoul"), packed(SEA, "encounters", "shark")], [DARK]);
		const now = registry.snapshot();
		open(SEA);
		expect(now.get("encounters")?.pack).toBe(DARK);
		expect(now.all().map(tableKey)).toEqual(["weather", "Packs/Dark/encounters.md"]);
		expect(registry.get("encounters")?.pack).toBe(SEA);
	});

	it("works out the campaign's packs once, however much is asked", () => {
		let asked = 0;
		const registry = buildRegistry([core("a")], [packed(DARK, "b", "b")], undefined, () => (asked++, [DARK]));
		const now = registry.snapshot();
		for (let i = 0; i < 50; i++) now.get("b");
		now.all();
		expect(asked).toBe(1);
	});
});

describe("one id twice in a pack", () => {
	it("goes to the one named like it, and the other is listed under its name", () => {
		const user = [packed(DARK, "weather", "copy", "Weather copy"), packed(DARK, "weather", "rain", "Weather"), own("weather", "sun", "Weather")];
		const { registry, listed } = setup([], user, [DARK]);
		expect(listed()).toEqual(["weather", "Packs/Dark/Weather.md", "Packs/Dark/Weather copy.md"]);
		expect(registry.all().map((table) => table.id)).toEqual(["weather", "weather", "weather-copy"]);
	});
});
