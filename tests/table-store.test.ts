import { afterEach, describe, expect, it, vi } from "vitest";
import { CampaignStore } from "../src/campaigns/campaign-store";
import { buildRegistry } from "../src/tables/registry";
import { rollTable } from "../src/tables/roll";
import { TableStore } from "../src/tables/table-store";
import { fakeVault } from "./support/fake-vault";
import { notices } from "./support/obsidian";

const note = (body: string, more = {}) => ({ lazy: { type: "table", ...more }, body });

async function setup(notes: Parameters<typeof fakeVault>[0]) {
	const vault = fakeVault(notes);
	const campaigns = new CampaignStore(vault.app);
	campaigns.onload();
	const store = new TableStore(vault.app, campaigns);
	store.onload();
	await store.ensureFresh();
	const roll = (id: string) => rollTable(id, buildRegistry([], store.userTables()), () => 0)?.text;
	/** Rename a note, and let everything that sets off come to rest. */
	const rename = async (from: string, to: string) => {
		vault.rename(from, to);
		for (let i = 0; i < 20; i++) await Promise.resolve();
		campaigns.onload();
		await store.ensureFresh();
	};
	return { vault, store, roll, rename };
}

describe("user tables", () => {
	it("load from notes with Windows line endings", async () => {
		const { store } = await setup({ "T/Weather.md": note("# Weather\r\n\r\n- Rain\r\n- 2x Sun\r\n") });
		expect(store.userTables()[0].rows).toEqual([{ text: "Rain" }, { text: "Sun", weight: 2 }]);
	});

	it("with names in other alphabets don't replace each other", async () => {
		const { roll } = await setup({
			"T/Слухи.md": note("- В {{Погода}}"),
			"T/Погода.md": note("- дождь"),
			"T/噂.md": note("- {{Слухи}}!"),
		});
		expect(roll("噂")).toBe("В дождь!");
	});
});

describe("a table note that can't be read", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("is one notice for a whole folder of them", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("window", globalThis);
		vi.spyOn(console, "error").mockImplementation(() => {});
		notices.length = 0;
		const { vault, store } = await setup({ "T/A.md": note("- One"), "T/B.md": note("- Two"), "T/C.md": note("- Three") });
		const read = vault.app.vault.cachedRead;
		vault.app.vault.cachedRead = () => Promise.reject(new Error("in the cloud"));
		for (const name of ["A", "B", "C"]) vault.app.vault.getFileByPath(`T/${name}.md`)!.stat.mtime++;
		await store.ensureFresh();
		await store.ensureFresh();
		expect(notices).toEqual(["Couldn't read 3 tables. Trying again every few seconds."]);
		vault.app.vault.cachedRead = read;
		await store.ensureFresh();
		expect(store.userTables()).toHaveLength(3);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("doesn't hide the others, keeps what it said before, and is tried again", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("window", globalThis);
		vi.spyOn(console, "error").mockImplementation(() => {});
		notices.length = 0;
		const { vault, store, roll } = await setup({ "T/A.md": note("- one"), "T/B.md": note("- two") });
		vault.state.unreadable = "T/A.md";
		for (const path of ["T/A.md", "T/B.md"]) {
			await vault.app.vault.process(vault.app.vault.getFileByPath(path)!, (text) => `${text}!`);
		}
		await store.ensureFresh();
		expect([roll("a"), roll("b")]).toEqual(["one", "two!"]);
		await vi.advanceTimersByTimeAsync(20_000);
		expect(notices).toEqual(['Couldn\'t read the table "A". Trying again every few seconds.']);

		vault.state.unreadable = null;
		await vi.advanceTimersByTimeAsync(20_000);
		expect(roll("a")).toBe("one!");
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("tables in a pack", () => {
	const pack = { lazy: { type: "pack" } };
	const packsOf = (store: TableStore) => Object.fromEntries(store.userTables().map(({ path, pack }) => [path, pack]));

	it("belong to it by their folder, also when only the pack note changes", async () => {
		const { vault, store, rename } = await setup({
			"P/Dark/Dark.md": pack,
			"P/Dark/Wilds/Encounters.md": note("- ghoul", { category: "Monsters" }),
			"T/Encounters.md": note("- goblin"),
		});
		expect(packsOf(store)).toEqual({ "P/Dark/Wilds/Encounters.md": "P/Dark/Dark.md", "T/Encounters.md": undefined });
		expect(store.userTables().find((table) => table.pack)?.category).toBe("monsters");

		let refreshed = 0;
		store.setOnRefresh(() => void refreshed++);
		await rename("P/Dark/Dark.md", "P/Dark/Darker.md");
		expect(packsOf(store)["P/Dark/Wilds/Encounters.md"]).toBe("P/Dark/Darker.md");
		await rename("P/Dark/Darker.md", "Elsewhere/Darker.md");
		expect(packsOf(store)["P/Dark/Wilds/Encounters.md"]).toBeUndefined();
		await rename("Elsewhere/Darker.md", "P/Darker.md");
		expect(packsOf(store)["P/Dark/Wilds/Encounters.md"]).toBe("P/Darker.md");
		expect(refreshed).toBe(3);
		await store.ensureFresh();
		expect(refreshed).toBe(3);
		expect(vault.state.writes).toBe(0);
	});

	it("keep their category when an old id is written into them", async () => {
		const { vault, rename } = await setup({
			"P/Dark/Dark.md": pack,
			"P/Dark/Foes.md": note("- ghoul", { category: "monsters" }),
			"P/Dark/Road.md": note("- {{foes}}"),
		});
		await rename("P/Dark/Foes.md", "P/Dark/Enemies.md");
		expect(vault.lazy("P/Dark/Enemies.md")).toEqual({ type: "table", category: "monsters", tableId: "foes" });
	});

	it("named like dice lose that name with a rename: {{d20}} never meant them", async () => {
		const { vault, store, rename } = await setup({ "P/Dark/Dark.md": pack, "P/Dark/d20.md": note("- fumble"), "P/Dark/Road.md": note("- roll {{d20}}") });
		await rename("P/Dark/d20.md", "P/Dark/Fumbles.md");
		expect(vault.lazy("P/Dark/Fumbles.md")).toEqual({ type: "table" });
		expect(store.userTables().map(({ id }) => id).sort()).toEqual(["fumbles", "road"]);
	});

	it.each([["d20 1", "d20-1"], ["d100 (2)", "d100-2"], ["d100!", "d100"]])("keep a name that isn't dice, though its id would be: %s", async (name, id) => {
		const { vault, roll, rename } = await setup({ [`T/${name}.md`]: note("- fumble"), "T/Road.md": note(`- {{${name}}}`) });
		await rename(`T/${name}.md`, "T/Fumbles.md");
		expect(vault.lazy("T/Fumbles.md")).toEqual({ type: "table", tableId: id });
		expect(roll("road")).toBe("fumble");
	});

	it("aren't the GM's own while another note is still being read", async () => {
		const { vault, store } = await setup({ "P/Dark/Dark.md": pack, "P/Dark/A.md": note("- a"), "T/Slow.md": note("- s") });
		const read = vault.app.vault.cachedRead;
		let release = (): void => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		vault.app.vault.cachedRead = async (file) => (file.path === "T/Slow.md" ? held.then(() => read(file)) : read(file));
		for (const path of ["P/Dark/A.md", "T/Slow.md"]) vault.app.vault.getFileByPath(path)!.stat.mtime++;
		const done = store.ensureFresh();
		for (let i = 0; i < 20; i++) await Promise.resolve();
		expect(packsOf(store)["P/Dark/A.md"]).toBe("P/Dark/Dark.md");
		release();
		await done;
	});

	it("become the GM's own when they are moved out", async () => {
		const { store, rename } = await setup({ "P/Dark/Dark.md": pack, "P/Dark/Encounters.md": note("- ghoul") });
		await rename("P/Dark/Encounters.md", "T/Encounters.md");
		expect(packsOf(store)).toEqual({ "T/Encounters.md": undefined });
	});

	it("keep an old id only for the tables that meant them", async () => {
		const notes = {
			"P/Dark/Dark.md": pack,
			"P/Dark/Encounters.md": note("- ghoul"),
			"P/Sea/Sea.md": pack,
			"P/Sea/Encounters.md": note("- shark"),
			"P/Sea/Voyage.md": note("- A {{encounters}}"),
		};
		const first = await setup(notes);
		await first.rename("P/Dark/Encounters.md", "P/Dark/Foes.md");
		expect(first.vault.state.writes).toBe(0); // Sea has its own
		await first.rename("P/Sea/Encounters.md", "P/Sea/Fish.md");
		expect(first.vault.lazy("P/Sea/Fish.md").tableId).toBe("encounters");

		const second = await setup({ ...notes, "T/Road.md": note("- {{Encounters}}") });
		await second.rename("P/Dark/Encounters.md", "P/Dark/Foes.md");
		expect(second.vault.lazy("P/Dark/Foes.md").tableId).toBe("encounters");
	});
});

describe("a table that a pack names for a step", () => {
	const naming = (says: object) => ({ lazy: { type: "pack", ...says } });

	it("keeps its old id when it is renamed", async () => {
		for (const encounterTables of ["encounters", "Encounters", "[[Encounters]]", ["Loot", "[[Encounters]]"]]) {
			const { vault, rename } = await setup({ "P/Dark/Dark.md": naming({ encounterTables }), "P/Dark/Encounters.md": note("- ghoul") });
			await rename("P/Dark/Encounters.md", "P/Dark/Foes.md");
			expect(vault.lazy("P/Dark/Foes.md")).toEqual({ type: "table", tableId: "encounters" });
		}
	});

	it("keeps the id it goes by, if another in the pack has its name", async () => {
		const { vault, store, rename } = await setup({
			"P/Dark/Dark.md": naming({ encounterTables: ["encounters-2"] }),
			"P/Dark/Tier 1/Encounters.md": note("- rat"),
			"P/Dark/Tier 2/Encounters.md": note("- dragon"),
		});
		const rolls = () => buildRegistry([], store.userTables()).inPack("encounters-2", "P/Dark/Dark.md")?.rows[0].text;
		expect(rolls()).toBe("dragon");
		await rename("P/Dark/Tier 2/Encounters.md", "P/Dark/Tier 2/Bosses.md");
		expect(vault.lazy("P/Dark/Tier 2/Bosses.md")).toEqual({ type: "table", tableId: "encounters-2" });
		expect(rolls()).toBe("dragon");
	});

	it("isn't another pack's table of that name", async () => {
		const { vault, rename } = await setup({
			"P/Dark/Dark.md": naming({ treasureTables: "loot" }),
			"P/Dark/Loot.md": note("- a skull"),
			"P/Sea/Sea.md": naming({}),
			"P/Sea/Loot.md": note("- a pearl"),
		});
		await rename("P/Sea/Loot.md", "P/Sea/Pearls.md");
		expect(vault.lazy("P/Sea/Pearls.md")).toEqual({ type: "table" });
	});
});

describe("renaming a table", () => {
	const notes = {
		"T/Weather.md": note("- Rain"),
		"T/Travel.md": note("- Day of {{weather}}"),
		"T/Unused.md": note("- Nothing"),
	};

	it("keeps it available to the tables that use it, under the old name and the new one", async () => {
		const { vault, roll, rename } = await setup(notes);
		await rename("T/Weather.md", "T/Skies.md");
		expect(vault.lazy("T/Skies.md")).toEqual({ type: "table", tableId: "weather" });
		expect(vault.body("T/Skies.md")).toBe("- Rain");
		expect(roll("travel")).toBe("Day of Rain");
		expect(roll("skies")).toBe("Rain");
		await rename("T/Skies.md", "T/Heavens.md");
		expect(roll("travel")).toBe("Day of Rain");
		expect(vault.state.writes).toBe(1);
	});

	it("keeps it available to tables that use its name in braces", async () => {
		const { vault, roll, rename } = await setup({
			"T/Rumors at the inn.md": note("- gossip"),
			"T/Tavern.md": note("- You hear {{Rumors at the inn}}"),
		});
		expect(roll("tavern")).toBe("You hear gossip");
		await rename("T/Rumors at the inn.md", "T/Gossip.md");
		expect(vault.lazy("T/Gossip.md").tableId).toBe("rumors-at-the-inn");
		expect(roll("tavern")).toBe("You hear gossip");
	});

	it("doesn't touch a note in which Obsidian is about to update a link", async () => {
		const { vault, rename } = await setup({ ...notes, "T/Weather.md": note("- Rain, see [[T/Weather#Notes|below]]") });
		await rename("T/Weather.md", "T/Skies.md");
		expect(vault.state.writes).toBe(0);
	});

	it("reads the id from the note, even if the metadata cache is behind", async () => {
		const { vault, store } = await setup({ "T/Weather.md": note("- Rain", { tableId: "skies" }) });
		vault.staleCache("T/Weather.md", { type: "table" });
		vault.app.vault.getFileByPath("T/Weather.md")!.stat.mtime++;
		await store.ensureFresh();
		expect(store.userTables()[0].id).toBe("skies");
	});

	it("gives the name back when a new table takes it", async () => {
		const { vault, store, rename } = await setup(notes);
		await rename("T/Weather.md", "T/Old weather.md");
		await rename("T/Unused.md", "T/Weather.md");
		const registry = buildRegistry([], store.userTables());
		expect(registry.get("weather")?.name).toBe("Weather");
		expect(registry.get("old-weather")?.name).toBe("Old weather");
		expect(vault.lazy("T/Weather.md")).toEqual({ type: "table" });
	});

	it("writes nothing if no table uses it, if it only moved, or if the id is a built-in's", async () => {
		const { vault, rename } = await setup({
			...notes,
			"T/NPC names.md": note("- Bob"),
			"T/People.md": note("- {{npc-names}}"),
		});
		await rename("T/Unused.md", "T/Still unused.md");
		await rename("T/Weather.md", "Other/Weather.md");
		await rename("T/NPC names.md", "T/My names.md");
		expect(vault.state.writes).toBe(0);
	});
});

describe("generator notes", () => {
	const pack = { lazy: { type: "pack" } };
	const generator = (body: string, more = {}) => ({ lazy: { type: "generator", ...more }, body });

	it("are read like tables, but aren't any", async () => {
		const { store, roll } = await setup({
			"P/Dark/Dark.md": pack,
			"P/Dark/Tavern.md": generator("Prose.\n\n- Name: {{names}}\n  - mine\n- 2x Drink: {{drinks}}"),
			"G/Quest 10.md": generator("- What: {{names}}", { makes: "Quest", later: 1 }),
			"G/Quest 2.md": generator("- What: {{names}}", { makes: "dungeon" }),
			"T/Names.md": note("- Ann {{tavern}}"),
		});
		expect(store.userTables().map(({ name }) => name)).toEqual(["Names"]);
		expect(roll("tavern")).toBeUndefined();
		expect(roll("names")).toBe("Ann {{tavern}}");
		expect(store.generators().map(({ label, makes, pack, path }) => [label, makes, pack, path])).toEqual([
			["Quest 2", undefined, undefined, "G/Quest 2.md"],
			["Quest 10", "quest", undefined, "G/Quest 10.md"],
			["Tavern", undefined, "P/Dark/Dark.md", "P/Dark/Tavern.md"],
		]);
		expect(store.generators()[2].lines.map(({ label }) => label)).toEqual(["Name", "Drink", "Drink"]);
		expect(store.generatorNote("G/Quest 10.md")).toEqual({ path: "G/Quest 10.md", name: "Quest 10", rows: [{ text: "What: {{names}}" }], makes: "quest" });
		expect([store.generatorNote("T/Names.md"), store.generatorNote("gone.md")]).toEqual([null, null]);
	});

	it("are only their list, whatever table is in the note", async () => {
		const { store } = await setup({ "G/Tavern.md": generator("| d2 | Idea |\n|---|---|\n| 1-2 | a fight |\n\n- Name: {{names}}") });
		expect(store.generatorNote("G/Tavern.md")?.rows).toEqual([{ text: "Name: {{names}}" }]);
	});

	it("follow their note: into a pack, and into a table", async () => {
		const { vault, store, rename } = await setup({ "P/Dark/Dark.md": pack, "G/Tavern.md": generator("- {{names}}") });
		let refreshed = 0;
		store.setOnRefresh(() => void refreshed++);
		await rename("G/Tavern.md", "P/Dark/Tavern.md");
		expect(store.generators()[0].pack).toBe("P/Dark/Dark.md");
		await rename("P/Dark/Dark.md", "P/Dark.md");
		expect(store.generators()[0]).toMatchObject({ pack: "P/Dark.md", label: "Tavern" });
		expect(refreshed).toBe(2);
		await vault.app.vault.process(vault.app.vault.getFileByPath("P/Dark/Tavern.md")!, (text) => text.replace('"generator"', '"table"'));
		await store.ensureFresh();
		expect([store.generators().length, store.userTables().length]).toEqual([0, 1]);
	});

	it("keep the id of a table they name when it's renamed, and have none themselves", async () => {
		const { vault, store, rename } = await setup({
			"G/Tavern.md": generator("- Name: {{names}}"),
			"T/Names.md": note("- Ann"),
			"T/Road.md": note("- {{tavern}}"),
		});
		await rename("T/Names.md", "T/People.md");
		expect(vault.lazy("T/People.md")).toEqual({ type: "table", tableId: "names" });
		await rename("G/Tavern.md", "G/Inn.md");
		expect(vault.lazy("G/Inn.md")).toEqual({ type: "generator" });
		expect(store.generators().map(({ label }) => label)).toEqual(["Inn"]);
	});

	it("that can't be read are named as what they are", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("window", globalThis);
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { vault, store } = await setup({ "G/Inn.md": generator("- a"), "T/A.md": note("- a"), "T/B.md": note("- b") });
		const read = vault.app.vault.cachedRead;
		const said = async (...paths: string[]) => {
			notices.length = 0;
			vault.app.vault.cachedRead = () => Promise.reject(new Error("in the cloud"));
			for (const path of paths) vault.app.vault.getFileByPath(path)!.stat.mtime++;
			await store.ensureFresh();
			vault.app.vault.cachedRead = read;
			await store.ensureFresh();
			return [...notices];
		};
		expect(await said("G/Inn.md")).toEqual(['Couldn\'t read the generator "Inn". Trying again every few seconds.']);
		expect(await said("G/Inn.md", "T/A.md", "T/B.md")).toEqual(["Couldn't read 3 tables and generators. Trying again every few seconds."]);
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});
});
