import { describe, expect, it } from "vitest";
import { packChoices } from "../src/views/home/pack-rows";
import { buildRegistry } from "../src/tables/registry";
import type { PackFm } from "../src/tables/pack-schema";
import type { RollTable } from "../src/tables/types";
import type LazyCampaignPlugin from "../main";
import { BuiltInPacks } from "../src/tables/built-in-packs";
import { SAMPLE_PACK } from "./support/sample-pack";

const builtInPacks = new BuiltInPacks();

const choices = (packs: string[], tables: string[] = [], cards: string[] = [], generators: string[] = []) =>
	packChoices({ builtInPacks, store: { packNotes: () => packs.map((path) => ({ path, says: {} })), cards: () => cards.map((pack) => ({ pack })) }, tableStore: { userTables: () => tables.map((pack) => ({ pack })), generators: () => generators.map((pack) => ({ pack })) } } as unknown as LazyCampaignPlugin);

describe("the boxes for packs", () => {
	it("say how many tables a pack has, and where it is if that isn't clear", () => {
		expect(choices(["P/Dark/Dark.md", "P/Sea/Sea.md"], ["P/Dark/Dark.md", "P/Dark/Dark.md"]).map((c) => c.hint)).toEqual(["2 tables", "No tables in P/Sea"]);
		expect(choices(["P/A/Pack.md", "P/B/pack.md"], ["P/A/Pack.md", "P/B/pack.md"]).map((c) => c.hint)).toEqual(["1 table in P/A", "1 table in P/B"]);
		expect(choices(["Dark.md"])[0].hint).toMatch(/^Not in a folder/);
		expect(choices(["P/Dark/Dark.md"], ["P/Dark/Dark.md"], ["P/Dark/Dark.md", "P/Dark/Dark.md"])[0].hint).toBe("1 table, 2 reference cards");
		expect(choices(["P/Dark/Dark.md"], [], ["P/Dark/Dark.md"], ["P/Dark/Dark.md"])[0].hint).toBe("1 generator, 1 reference card");
		expect(choices(["P/Dark/Dark.md", "P/Sea/Sea.md"], ["P/Dark/Dark.md"], ["P/Sea/Sea.md"]).map((c) => c.hint)).toEqual(["1 table", "1 reference card"]);
	});

	it("tell packs of the same name apart by their folder", () => {
		expect(choices(["P/A/Pack.md", "P/B/pack.md", "P/C/Sea.md"]).map((c) => c.fullName)).toEqual(["Pack in P/A", "pack in P/B", "Sea"]);
		expect(choices(["Dark.md", "P/Dark/Dark.md"]).map((c) => c.fullName)).toEqual(["Dark", "Dark in P/Dark"]);
	});

	it("say if a table that the pack names for a step isn't there", () => {
		const user: RollTable[] = [{ id: "encounters", name: "Encounters", source: "user", pack: "P/Dark/Dark.md", path: "P/Dark/Encounters.md", rows: [] }];
		const hint = (says: PackFm) =>
			packChoices({
				builtInPacks,
				store: { packNotes: () => [{ path: "P/Dark/Dark.md", says }], cards: () => [] },
				tableStore: { userTables: () => user, generators: () => [] },
				tables: buildRegistry([], user),
			} as unknown as LazyCampaignPlugin)[0].hint;
		expect(hint({ encounterTables: ["encounters"] })).toBe("1 table");
		expect(hint({ encounterTables: ["encounters"], treasureTables: ["loot"] })).toBe("1 table. Its treasure table, loot, isn't there");
		expect(hint({ encounterTables: ["encounters", "tier-2", "tier-3"] })).toBe("1 table. 2 of its encounter tables aren't there: tier-2, tier-3");
	});

	it("list the built-in packs last, with their licence", () => {
		const packs = new BuiltInPacks([SAMPLE_PACK]);
		const copy = "Packs/Sea of Fire/Sea of Fire.md";
		const plugin = {
			builtInPacks: packs,
			store: { packNotes: () => [{ path: copy, says: {} }], cards: () => packs.cards() },
			tableStore: { userTables: () => [{ pack: copy }, ...packs.tables()], generators: () => packs.generators() },
		} as unknown as LazyCampaignPlugin;
		expect(packChoices(plugin).map(({ fullName, hint, licence }) => [fullName, hint, licence?.title])).toEqual([
			["Sea of Fire", "1 table", undefined],
			["Sea of Fire · built in", "5 tables, 1 generator, 1 reference card", "The Fire Licence"],
		]);
	});

	it("can't be ticked if no link can tell the pack from another", () => {
		const scrolls = choices(["P/Cursed Scroll #1/Pack.md", "P/Cursed Scroll #2/Pack.md", "P/Dark/Pack.md"]);
		expect(scrolls.map((c) => c.cannotLink)).toEqual([true, true, false]);
		expect(scrolls[0].hint).toMatch(/Rename/);
		expect(choices(["P/Cursed Scroll #1/Scroll 1.md"])[0].cannotLink).toBe(false);
	});
});
