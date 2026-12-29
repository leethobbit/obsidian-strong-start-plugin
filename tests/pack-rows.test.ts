import { describe, expect, it } from "vitest";
import { packChoices } from "../src/views/home/pack-rows";
import type LazyCampaignPlugin from "../main";

const choices = (packs: string[], tables: string[] = [], cards: string[] = []) =>
	packChoices({ store: { packs: () => packs, cards: () => cards.map((pack) => ({ pack })) }, tableStore: { userTables: () => tables.map((pack) => ({ pack })) } } as unknown as LazyCampaignPlugin);

describe("the boxes for packs", () => {
	it("say how many tables a pack has, and where it is if that isn't clear", () => {
		expect(choices(["P/Dark/Dark.md", "P/Sea/Sea.md"], ["P/Dark/Dark.md", "P/Dark/Dark.md"]).map((c) => c.hint)).toEqual(["2 tables", "No tables in P/Sea"]);
		expect(choices(["P/A/Pack.md", "P/B/pack.md"], ["P/A/Pack.md", "P/B/pack.md"]).map((c) => c.hint)).toEqual(["1 table in P/A", "1 table in P/B"]);
		expect(choices(["Dark.md"])[0].hint).toMatch(/^Not in a folder/);
		expect(choices(["P/Dark/Dark.md"], ["P/Dark/Dark.md"], ["P/Dark/Dark.md", "P/Dark/Dark.md"])[0].hint).toBe("1 table, 2 reference cards");
		expect(choices(["P/Dark/Dark.md", "P/Sea/Sea.md"], ["P/Dark/Dark.md"], ["P/Sea/Sea.md"]).map((c) => c.hint)).toEqual(["1 table", "1 reference card"]);
	});

	it("can't be ticked if no link can tell the pack from another", () => {
		const scrolls = choices(["P/Cursed Scroll #1/Pack.md", "P/Cursed Scroll #2/Pack.md", "P/Dark/Pack.md"]);
		expect(scrolls.map((c) => c.cannotLink)).toEqual([true, true, false]);
		expect(scrolls[0].hint).toMatch(/Rename/);
		expect(choices(["P/Cursed Scroll #1/Scroll 1.md"])[0].cannotLink).toBe(false);
	});
});
