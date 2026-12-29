import { describe, expect, it } from "vitest";
import { CampaignStore } from "../src/campaigns/campaign-store";
import { applyLazyPatch, withEdits } from "../src/lib/frontmatter";
import { pruneEmpty } from "../src/lib/lazy-list";
import { PACK_CODEC, readPackFm, writePackFm, type PackFm } from "../src/tables/pack-schema";
import { firstSaid, namedTable, nameInPack, tableLabel } from "../src/tables/packs";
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
		const says: PackFm = { monstersName: "Adversaries", levelName: "Rank", maxLevel: 10, encounterTable: "encounters", treasureTable: "treasure" };
		expect(readPackFm(pruneEmpty(writePackFm(says)))).toEqual(says);
	});

	it("reads names on one line, and numbers as text", () => {
		expect([" Adversaries ", "Foes\nand friends", 5, "", "  ", null, {}].map(reading("monstersName"))).toEqual(["Adversaries", "Foes and friends", "5", undefined, undefined, undefined, undefined]);
	});

	it("reads a highest level from 1 to 99", () => {
		expect([10, "10", 1, 99, 0, -3, 100, "ten", null, undefined].map(reading("maxLevel"))).toEqual([10, 10, 1, 99, ...Array(6).fill(undefined)]);
	});

	it("reads a table's name as it is written elsewhere too", () => {
		const read = reading("encounterTable");
		expect(["encounters", "Encounters", "{{encounters}}", "{{ encounters }}"].map(read)).toEqual(["encounters", "Encounters", "encounters", "encounters"]);
		// Without quotes, YAML makes a list in a list of a link.
		for (const link of ["[[Encounters]]", [["Encounters"]], "[[Packs/Dark/Encounters|here]]", "[[Packs/Dark/Encounters.md]]"]) expect(read(link)).toBe("Encounters");
		expect(["", null, [], {}].map(read)).toEqual(Array(4).fill(undefined));
	});

	it("keeps what an edit didn't touch as the GM wrote it", () => {
		const note = { lazyCampaign: { type: "pack", encounterTable: "[[Encounters]]", maxLevel: "10", mine: "yes" } as Record<string, unknown> };
		const before = readPackFm(note.lazyCampaign)!;
		applyLazyPatch(note, PACK_CODEC, (fm) => withEdits(fm, before, { ...before, monstersName: "Foes" }));
		expect(note.lazyCampaign).toEqual({ type: "pack", encounterTable: "[[Encounters]]", maxLevel: "10", mine: "yes", monstersName: "Foes" });
		applyLazyPatch(note, PACK_CODEC, (fm) => withEdits(fm, { ...before, monstersName: "Foes" }, { ...before, encounterTable: undefined }));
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

	it("goes by the first that says something, for each thing on its own", () => {
		const packs = [pack(DARK, { levelName: "Rank" }), pack(SEA, { levelName: "Tier", maxLevel: 5 })];
		expect([firstSaid(packs, "levelName"), firstSaid(packs, "maxLevel"), firstSaid(packs, "monstersName")]).toEqual(["Rank", 5, undefined]);
	});

	it("rolls on the table of the pack that names it, not on another's or the GM's with that name", () => {
		const says = { encounterTable: "encounters" };
		expect(namedTable([pack(SEA, says), pack(DARK, says)], "encounterTable", registry)?.path).toBe(sea.path);
		expect(namedTable([pack(DARK, says)], "encounterTable", registry)?.path).toBe(dark.path);
		expect(namedTable([pack(DARK, says)], "treasureTable", registry)).toBeUndefined();
	});

	it("passes over a pack whose table isn't there", () => {
		const packs = [pack(DARK, { encounterTable: "gone" }), pack(SEA, { encounterTable: "Encounters" })];
		expect(namedTable(packs, "encounterTable", registry)?.path).toBe(sea.path);
	});

	it("doesn't take another pack's table for one that isn't there, whichever packs are in use", () => {
		const user = [table(SEA, "Encounters"), table(SEA, "Loot"), table(DARK, "Other")];
		for (const inUse of [[], [DARK], [DARK, SEA]]) {
			const tables = buildRegistry([], user, undefined, () => inUse);
			expect(namedTable([pack(DARK, { encounterTable: "encounters" })], "encounterTable", tables)).toBeUndefined();
			const packs = [pack(DARK, { encounterTable: "encounters" }), pack(SEA, { encounterTable: "loot" })];
			expect(namedTable(packs, "encounterTable", tables)?.name).toBe("Loot");
		}
	});

	it("can name a table of the GM's own, or a built-in", () => {
		const builtIn: RollTable = { id: "plots", name: "Plots", source: "core", rows: [] };
		const tables = buildRegistry([builtIn], [own, table(SEA, "Plots")], undefined, () => [SEA]);
		expect(namedTable([pack(DARK, { encounterTable: "Encounters" })], "encounterTable", tables)).toBe(own);
		expect(namedTable([pack(DARK, { encounterTable: "plots" })], "encounterTable", tables)).toBe(builtIn);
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
