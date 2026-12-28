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
