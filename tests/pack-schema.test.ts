import { describe, expect, it } from "vitest";
import { CampaignStore } from "../src/campaigns/campaign-store";
import { applyLazyPatch, withEdits } from "../src/lib/frontmatter";
import { pruneEmpty } from "../src/lib/lazy-list";
import { PACK_CODEC, readPackFm, STEP_TABLES, writePackFm, type PackFm, type StepTable } from "../src/tables/pack-schema";
import { firstSaid, namedTables, nameInPack, tableLabel, withTicked, type PackNote } from "../src/tables/packs";
import { buildRegistry } from "../src/tables/registry";
import type { RollTable } from "../src/tables/types";
import { fakeVault } from "./support/fake-vault";

const DARK = "Packs/Dark/Dark.md";
const SEA = "Packs/Sea/Sea.md";

/** What the reader makes of one field. */
const reading = <K extends keyof PackFm>(field: K) => (value: unknown): PackFm[K] => readPackFm({ type: "pack", [field]: value })?.[field];

describe("what a pack note says", () => {
	it("is nothing for a note that only says it is a pack", () => {
		expect(pruneEmpty(writePackFm(readPackFm({ type: "pack" })!))).toEqual({ type: "pack" });
		expect(readPackFm(null)).toBeNull();
	});

	it("comes back as it was written", () => {
		const says: PackFm = { monstersName: "Adversaries", levelName: "Rank", maxLevel: 10, encounterTables: ["encounters", "Level 2"], treasureTables: ["treasure"], copyOf: "built-in:draw-steel" };
		expect(readPackFm(pruneEmpty(writePackFm(says)))).toEqual(says);
	});

	it("reads names on one line, and numbers as text", () => {
		expect([" Adversaries ", "Foes\nand friends", 5, "", "  ", null, {}].map(reading("monstersName"))).toEqual(["Adversaries", "Foes and friends", "5", undefined, undefined, undefined, undefined]);
	});

	it("reads a highest level from 1 to 99", () => {
		expect([10, "10", 1, 99, 0, -3, 100, "ten", null, undefined].map(reading("maxLevel"))).toEqual([10, 10, 1, 99, ...Array(6).fill(undefined)]);
	});

	it.each(STEP_TABLES)("reads a table's name in %s as it is written elsewhere too", (what) => {
		const read = reading(what);
		expect(["encounters", "Encounters", "{{encounters}}", "{{ encounters }}"].map(read)).toEqual([["encounters"], ["Encounters"], ["encounters"], ["encounters"]]);
		// Without quotes, YAML makes a list in a list of a link.
		for (const link of ["[[Encounters]]", [["Encounters"]], "[[Packs/Dark/Encounters|here]]", "[[Packs/Dark/Encounters.md]]"]) expect(read(link)).toEqual(["Encounters"]);
		expect(["", null, [], {}].map(read)).toEqual(Array(4).fill(undefined));
	});

	it.each(STEP_TABLES)("reads one table or several in %s, each written in any of those ways", (what) => {
		const read = reading(what);
		expect(["encounters", ["encounters"], ["{{level-1}}", "[[P/Level 2]]", [["Level 3"]], "", null, 4]].map(read)).toEqual([["encounters"], ["encounters"], ["level-1", "Level 2", "Level 3", "4"]]);
		expect(["", [], [""], null, undefined].map(read)).toEqual(Array(5).fill(undefined));
	});

	it("reads which built-in pack it is a copy of", () => {
		const read = reading("copyOf");
		expect(["built-in:draw-steel", " Built-in: Draw-Steel ", "draw-steel", "[[Draw Steel]]", ""].map(read)).toEqual(["built-in:draw-steel", "built-in:draw-steel", undefined, undefined, undefined]);
	});

	it("keeps what an edit didn't touch as the GM wrote it", () => {
		const note = { lazyCampaign: { type: "pack", encounterTables: "[[Encounters]]", maxLevel: "10", mine: "yes" } as Record<string, unknown> };
		const before = readPackFm(note.lazyCampaign)!;
		applyLazyPatch(note, PACK_CODEC, (fm) => withEdits(fm, before, { ...before, monstersName: "Foes" }));
		expect(note.lazyCampaign).toEqual({ type: "pack", encounterTables: "[[Encounters]]", maxLevel: "10", mine: "yes", monstersName: "Foes" });
		applyLazyPatch(note, PACK_CODEC, (fm) => withEdits(fm, { ...before, monstersName: "Foes" }, { ...before, encounterTables: undefined }));
		expect(note.lazyCampaign).toEqual({ type: "pack", maxLevel: "10", mine: "yes" });
	});
});

const table = (pack: string | undefined, name: string, id = name.toLowerCase()): RollTable => ({
	id,
	name,
	source: "user",
	path: `${pack?.slice(0, pack.lastIndexOf("/")) ?? "Tables"}/${name}.md`,
	pack,
	rows: [{ text: `${name} of ${pack ?? "the GM"}` }],
});

describe("a campaign with several packs", () => {
	const [dark, sea, own] = [table(DARK, "Encounters"), table(SEA, "Encounters"), table(undefined, "Encounters")];
	const registry = buildRegistry([], [dark, sea, own], undefined, () => [DARK, SEA]);
	const pack = (path: string, says: PackFm) => ({ path, says });
	const named = (packs: PackNote[], what: StepTable, tables = registry) => namedTables(packs, what, tables)[0]?.table;

	it("goes by the first that says something, for each thing on its own", () => {
		const packs = [pack(DARK, { levelName: "Rank" }), pack(SEA, { levelName: "Tier", maxLevel: 5 })];
		expect([firstSaid(packs, "levelName"), firstSaid(packs, "maxLevel"), firstSaid(packs, "monstersName")]).toEqual(["Rank", 5, undefined]);
	});

	it("rolls on the table of the pack that names it, not on another's or the GM's with that name", () => {
		const says = { encounterTables: ["encounters"] };
		expect(named([pack(SEA, says), pack(DARK, says)], "encounterTables", registry)?.path).toBe(sea.path);
		expect(named([pack(DARK, says)], "encounterTables", registry)?.path).toBe(dark.path);
		expect(named([pack(DARK, says)], "treasureTables", registry)).toBeUndefined();
	});

	it("has all the encounter tables of the first pack that names any that are there, each once", () => {
		const loot = table(DARK, "Loot");
		const tables = buildRegistry([], [dark, sea, loot], undefined, () => [DARK, SEA]);
		const packs = [pack(DARK, { encounterTables: ["Loot", "gone", "encounters", "Encounters"] }), pack(SEA, { encounterTables: ["encounters"] })];
		expect(namedTables(packs, "encounterTables", tables)).toEqual([{ name: "Loot", table: loot }, { name: "encounters", table: dark }]);
	});

	it("passes over a pack whose table isn't there", () => {
		const packs = [pack(DARK, { encounterTables: ["gone"] }), pack(SEA, { encounterTables: ["Encounters"] })];
		expect(named(packs, "encounterTables", registry)?.path).toBe(sea.path);
	});

	it("doesn't take another pack's table for one that isn't there, whichever packs are in use", () => {
		const user = [table(SEA, "Encounters"), table(SEA, "Loot"), table(DARK, "Other")];
		for (const inUse of [[], [DARK], [DARK, SEA]]) {
			const tables = buildRegistry([], user, undefined, () => inUse);
			expect(named([pack(DARK, { encounterTables: ["encounters"] })], "encounterTables", tables)).toBeUndefined();
			const packs = [pack(DARK, { encounterTables: ["encounters"] }), pack(SEA, { encounterTables: ["loot"] })];
			expect(named(packs, "encounterTables", tables)?.name).toBe("Loot");
		}
	});

	it("can name a table of the GM's own, or a built-in", () => {
		const builtIn: RollTable = { id: "plots", name: "Plots", source: "core", rows: [] };
		const tables = buildRegistry([builtIn], [own, table(SEA, "Plots")], undefined, () => [SEA]);
		expect(named([pack(DARK, { encounterTables: ["Encounters"] })], "encounterTables", tables)).toBe(own);
		expect(named([pack(DARK, { encounterTables: ["plots"] })], "encounterTables", tables)).toBe(builtIn);
	});

	it("tells tables with the same name apart by their folder", () => {
		const inTier = (tier: string): RollTable => ({ ...dark, path: `Packs/Dark/${tier}/Encounters.md` });
		const tables = [dark, inTier("Tier 1"), inTier("Deep/Tier 2"), table(DARK, "Loot")];
		expect(tables.map((t) => nameInPack(t, tables))).toEqual(["Encounters", "Encounters (Tier 1)", "Encounters (Deep/Tier 2)", "Loot"]);
		expect(nameInPack(inTier("Tier 1"), [inTier("Tier 1")].slice(1))).toBe("Encounters");
	});

	it("says which pack a table is from", () => {
		expect([tableLabel(dark), tableLabel(own)]).toEqual(["Encounters (Dark)", "Encounters"]);
	});
});

describe("the store", () => {
	it("asks the campaign's own packs only, in its order", () => {
		const vault = fakeVault({
			[DARK]: { lazy: { type: "pack", monstersName: "Foes" } },
			[SEA]: { lazy: { type: "pack", monstersName: "Fish", levelName: "Depth" } },
			"C/Both/Both.md": { lazy: { type: "campaign", id: "c-1", packs: ["[[Sea]]", "[[Dark]]"] } },
			"C/None/None.md": { lazy: { type: "campaign", id: "c-2" } },
		});
		const store = new CampaignStore(vault.app);
		store.onload();
		const [both, none] = ["C/Both/Both.md", "C/None/None.md"].map((path) => store.campaigns().find((c) => c.path === path)!);
		expect([store.packSays(both, "monstersName"), store.packSays(both, "levelName")]).toEqual(["Fish", "Depth"]);
		expect(store.packSays(none, "monstersName")).toBeUndefined();
		expect(store.packNotes().map(({ path }) => path)).toEqual([DARK, SEA]);
	});
});

describe("ticking tables in the dialog", () => {
	const names = ["One", "Two", "Three"];
	const after = (said: string[], ...changed: [string, boolean][]) => withTicked(said, names, new Map(changed));

	it("leaves a list alone without a click, whatever its order", () => {
		for (const said of [[], ["Two"], ["Three", "One"], ["Two", "of another device"]]) expect(after(said)).toEqual(said);
	});

	it("puts a table back in its place", () => {
		expect(after(["Two", "Three"], ["One", true])).toEqual(["One", "Two", "Three"]);
		expect(after(["One", "Two", "Three"], ["Two", false])).toEqual(["One", "Three"]);
		expect(after([], ["Three", true], ["One", true])).toEqual(["One", "Three"]);
	});

	it("keeps an order of the GM's own, and what another device added", () => {
		expect(after(["Three", "Two"], ["One", true])).toEqual(["Three", "Two", "One"]);
		expect(after(["One", "of another device"], ["Two", true])).toEqual(["One", "of another device", "Two"]);
		expect(after(["One", "of another device"], ["One", false])).toEqual(["of another device"]);
		expect(after(["of another device"], ["One", true])).toEqual(["of another device", "One"]);
	});

	it("goes by the order from before the clicks", () => {
		expect(after(["Three", "One"], ["One", false], ["Two", true])).toEqual(["Three", "Two"]);
	});

	it("doesn't name one twice", () => {
		expect(after(["One"], ["One", true])).toEqual(["One"]);
	});
});
