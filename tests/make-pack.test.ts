import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setBuiltInsHidden, setPackUsed } from "../src/campaigns/campaign-files";
import { CampaignStore } from "../src/campaigns/campaign-store";
import { CORE_TABLES } from "../src/content";
import { TREASURE } from "../src/generators/built-in";
import { generate } from "../src/generators/generate";
import { makePackNote, markAsTables, scanFolder } from "../src/tables/make-pack";
import { buildRegistry, withoutHidden } from "../src/tables/registry";
import { rollTable } from "../src/tables/roll";
import { TableStore } from "../src/tables/table-store";
import { fakeVault } from "./support/fake-vault";

const list = { body: "- Rain\n- Sun\n" };
const pack = { lazy: { type: "pack" } };

beforeEach(() => void vi.stubGlobal("window", globalThis));
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function setup(notes: Parameters<typeof fakeVault>[0]) {
	const vault = fakeVault(notes);
	const store = (): CampaignStore => {
		const fresh = new CampaignStore(vault.app);
		fresh.onload();
		return fresh;
	};
	const scan = (folder: string) => scanFolder(vault.app, store().packs(), folder);
	return { vault, store, scan };
}

describe("looking for tables in a folder", () => {
	it("offers the notes with a table or list in it and below, and no others", async () => {
		const { scan } = setup({
			"P/Dark/Weather 10.md": list,
			"P/Dark/Weather 2.md": list,
			"P/Dark/Wilds/Gear.md": { body: "Take:\n- Rope\n- Torch" },
			"P/Dark/Rules.md": { body: "No table." },
			"P/Dark/Done.md": { lazy: { type: "table" }, ...list },
			"P/Dark/Dying.md": { lazy: { type: "card" }, ...list },
			"P/Dark/Tavern.md": { lazy: { type: "generator" }, ...list },
			"P/Dark/Ann.md": { lazy: { type: "npc", campaign: "[[Mill]]" }, ...list },
			"P/Darker/Other.md": list,
		});
		const found = await scan("P/Dark");
		expect(found.candidates.map(({ path, isMeant }) => [path, isMeant])).toEqual([
			["P/Dark/Weather 2.md", true],
			["P/Dark/Weather 10.md", true],
			["P/Dark/Wilds/Gear.md", false],
		]);
		expect(found).toMatchObject({ pack: undefined, tables: 1, generators: 1, cards: 1, unreadable: [] });
	});

	it("says which built-in a note's name would replace", async () => {
		const found = await setup({ "P/NPC names.md": list, "P/NPC names (имена).md": list, "P/Weather.md": list }).scan("P");
		expect(Object.fromEntries(found.candidates.map(({ name, replaces }) => [name, replaces !== undefined]))).toEqual({
			"NPC names": true,
			"NPC names (имена)": true,
			Weather: false,
		});
	});

	it("knows the pack the folder is in, and leaves packs inside it alone", async () => {
		const { scan } = setup({ "P/Dark/Dark.md": pack, "P/Dark/Wilds/A.md": list, "P/Dark/Sea/Sea.md": pack, "P/Dark/Sea/B.md": list, "P/C.md": list });
		expect(await scan("P/Dark/Wilds")).toMatchObject({ pack: "P/Dark/Dark.md", candidates: [{ path: "P/Dark/Wilds/A.md" }] });
		expect((await scan("P/Dark")).candidates.map(({ path }) => path)).toEqual(["P/Dark/Wilds/A.md"]);
		expect(await scan("P")).toMatchObject({ pack: undefined, candidates: [{ path: "P/C.md" }] });
	});

	it("names the notes it can't read, and doesn't wait for one forever", async () => {
		vi.useFakeTimers();
		const { vault, scan } = setup(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`P/${i}.md`, list])));
		const read = vault.app.vault.cachedRead;
		vault.app.vault.cachedRead = (file) => (file.path === "P/7.md" ? Promise.reject(new Error("locked")) : file.path === "P/9.md" ? new Promise(() => {}) : read(file));
		const scanning = scan("P");
		await vi.advanceTimersByTimeAsync(10_000);
		const found = await scanning;
		expect(found.unreadable).toEqual(["7", "9"]);
		expect(found.candidates).toHaveLength(48);
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("making a pack", () => {
	it("turns a folder of plain notes into one that rolls, without touching their text", async () => {
		const encounters = "| d2 | What |\n| --- | --- |\n| 1-2 | A {{Foe}} |\n";
		const { vault, store, scan } = setup({ "C/Mill/Mill.md": { lazy: { type: "campaign", id: "c-1" } }, "P/Dark/Encounters.md": { body: encounters }, "P/Dark/Foe.md": { body: "- ghoul\n- ghoul\n" } });
		const paths = (await scan("P/Dark")).candidates.map(({ path }) => path);
		const made = await makePackNote(vault.app, "P/Dark", "Dark", paths);
		expect(made).toBe("P/Dark/Dark.md");
		expect(vault.lazy(made)).toEqual({ type: "pack" });
		expect(await markAsTables(vault.app, paths)).toEqual([]);
		expect(vault.lazy("P/Dark/Encounters.md")).toEqual({ type: "table" });
		expect(vault.body("P/Dark/Encounters.md")).toBe(encounters);

		const campaigns = store();
		await setPackUsed(vault.app, campaigns, campaigns.campaigns()[0], made, true);
		expect(store().packsOf(store().campaigns()[0])).toEqual([made]);
		const tables = new TableStore(vault.app, store());
		await tables.ensureFresh();
		const registry = buildRegistry([], tables.userTables(), undefined, () => [made]);
		expect(rollTable("encounters", registry, () => 0)?.text).toBe("A ghoul");
	});

	it("isn't linked twice if the campaign still names a pack that was there before", async () => {
		const link = "[[P/Dark/Dark|Dark]]";
		const { vault, store } = setup({ "C/Mill/Mill.md": { lazy: { type: "campaign", id: "c-1", packs: [link] } }, "P/Dark/A.md": list });
		const before = store(); // knows nothing of the new pack yet
		const made = await makePackNote(vault.app, "P/Dark", "Dark", ["P/Dark/A.md"]);
		await setPackUsed(vault.app, before, before.campaigns()[0], made, true);
		expect(vault.lazy("C/Mill/Mill.md")?.packs).toEqual([link]);
	});

	it("takes the folder's own note as the pack's, and keeps its text and properties", async () => {
		const { vault } = setup({ "P/Dark/Dark.md": { body: "About this." }, "P/Dark/A.md": list });
		expect(await makePackNote(vault.app, "P/Dark", "Dark", ["P/Dark/A.md"])).toBe("P/Dark/Dark.md");
		expect([vault.lazy("P/Dark/Dark.md"), vault.body("P/Dark/Dark.md")]).toEqual([{ type: "pack" }, "About this."]);
	});

	it("finds that note however its name is capitalised", async () => {
		const { vault } = setup({ "P/Dark/dark.md": { body: "About this." } });
		expect(await makePackNote(vault.app, "P/Dark", "Dark", [])).toBe("P/Dark/dark.md");
	});

	it("prefers the one with the very name, where both can exist", async () => {
		const { vault } = setup({ "P/Dark/dark.md": { body: "Draft." }, "P/Dark/Dark.md": { body: "About it." } });
		expect(await makePackNote(vault.app, "P/Dark", "Dark", [])).toBe("P/Dark/Dark.md");
		expect(vault.lazy("P/Dark/dark.md")).toBeFalsy();
	});

	it("makes another note if that one is a table, or something else of the plugin's", async () => {
		const asTable = setup({ "P/Dark/Dark.md": list });
		expect(await makePackNote(asTable.vault.app, "P/Dark", "Dark", ["P/Dark/Dark.md"])).toBe("P/Dark/Dark pack.md");
		const campaign = setup({ "C/Mill/Mill.md": { lazy: { type: "campaign", id: "c-1" } } });
		expect(await makePackNote(campaign.vault.app, "C/Mill", "Mill", [])).toBe("C/Mill/Mill pack.md");
		expect(campaign.vault.lazy("C/Mill/Mill.md").type).toBe("campaign");
	});

	it("marks the others if one can't be written to, and can be tried again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { vault } = setup({ "P/A.md": list, "P/B.md": { lazy: { type: "table", tableId: "old", category: "items" }, ...list }, "P/C.md": list, "P/D.md": { lazy: { type: "npc" } } });
		vault.state.failFor = "P/A.md";
		expect(await markAsTables(vault.app, ["P/A.md", "P/B.md", "P/C.md", "P/D.md", "P/Gone.md"])).toEqual(["P/A.md", "P/D.md", "P/Gone.md"]);
		expect(vault.lazy("P/B.md")).toEqual({ type: "table", tableId: "old", category: "items" });
		expect(vault.lazy("P/D.md")).toEqual({ type: "npc" });
		vault.state.failFor = null;
		expect(await markAsTables(vault.app, ["P/A.md"])).toEqual([]);
		expect(vault.lazy("P/A.md")).toEqual({ type: "table" });
	});
});

describe("hiding built-in tables", () => {
	it("changes only the categories that were chosen", async () => {
		const { vault, store } = setup({ "C/Mill/Mill.md": { lazy: { type: "campaign", id: "c-1", hiddenBuiltIns: ["Plots", "spells", "items"] } } });
		const set = (...choices: [("characters" | "places" | "plots" | "items" | "monsters"), boolean][]) =>
			setBuiltInsHidden(vault.app, store().campaigns()[0], new Map(choices));
		await set(["characters", true], ["items", false]);
		expect(vault.lazy("C/Mill/Mill.md").hiddenBuiltIns).toEqual(["Plots", "spells", "characters"]);
		await set(["characters", true]);
		expect(store().campaigns()[0].hiddenBuiltIns).toEqual(["plots", "characters"]);
		await set(["characters", false], ["plots", false]);
		expect(vault.lazy("C/Mill/Mill.md").hiddenBuiltIns).toEqual(["spells"]);
	});

	it("leaves the GM's own tables listed, and what the generators roll", () => {
		const mine = { id: "loot", name: "Loot", source: "user" as const, category: "items" as const, rows: [{ text: "x" }] };
		const registry = buildRegistry(CORE_TABLES, [mine]);
		const listed = withoutHidden(registry.all(), new Set(["items"] as const));
		expect(listed.filter((table) => table.category === "items")).toEqual([mine]);
		expect(listed.length).toBeLessThan(registry.all().length);
		expect(generate(TREASURE, registry, () => 0).lines).toHaveLength(5);
	});
});
