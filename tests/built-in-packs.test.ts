import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renameCampaign } from "../src/campaigns/campaign-actions";
import { dropPackLink, setPackUsed, usePackCopy } from "../src/campaigns/campaign-files";
import { CampaignStore } from "../src/campaigns/campaign-store";
import { createCampaignNote } from "../src/campaigns/create-campaign";
import type { CampaignModel } from "../src/campaigns/types";
import { cardPlaces, readCardFm } from "../src/cards/card-schema";
import { cardsIn, cardText } from "../src/cards/cards";
import { CORE_TABLES } from "../src/content";
import { BUILT_IN_PACKS } from "../src/content/packs";
import { generate } from "../src/generators/generate";
import { createRng } from "../src/lib/rng";
import { slugify, toSafeFilename } from "../src/lib/slug";
import { renameEntityNote } from "../src/roster/entity-files";
import { BuiltInPacks, pathInPack, type BuiltInPack } from "../src/tables/built-in-packs";
import { planCopy, writeCopy } from "../src/tables/copy-pack";
import { parseDice } from "../src/tables/dice";
import { readPackFm, STEP_TABLES, writePackFm } from "../src/tables/pack-schema";
import { namedTables, packTitle, tableLabel, tablesSaid } from "../src/tables/packs";
import { buildRegistry } from "../src/tables/registry";
import { placeholders, rollTable } from "../src/tables/roll";
import { TableStore } from "../src/tables/table-store";
import type { RollTable } from "../src/tables/types";
import { fakeVault } from "./support/fake-vault";
import { SAMPLE_PACK } from "./support/sample-pack";

const FIRE = "built-in:sea-of-fire/Sea of Fire.md";
const COPY = "Campaigns/Packs/Sea of Fire/Sea of Fire.md";
const DARK = "Packs/Dark/Dark.md";
const MILL = "C/Mill/Mill.md";
const SETTINGS = { campaignRoot: "Campaigns" };
/** As the D&D pack is: on where 5e shows. */
const FOR_5E: BuiltInPack = { ...SAMPLE_PACK, feature: "dnd5e", isSystem: undefined };

const campaign = (packs?: unknown, more = {}) => ({ lazy: { type: "campaign", id: "c-1", ...(packs === undefined ? {} : { packs }), ...more }, body: "Text" });

/** `is5eOff`: the 5e tools are off in the settings. */
function setup(notes: Parameters<typeof fakeVault>[0], { packs = [SAMPLE_PACK], is5eOff = false }: { packs?: BuiltInPack[]; is5eOff?: boolean } = {}) {
	const vault = fakeVault({ [DARK]: { lazy: { type: "pack" } }, ...notes });
	const builtIn = new BuiltInPacks(packs, (_, campaign) => !is5eOff && (campaign === null || campaign.dnd5e !== "hide"));
	const store = (): CampaignStore => {
		const fresh = new CampaignStore(vault.app, builtIn);
		fresh.onload();
		return fresh;
	};
	const model = (path = MILL): CampaignModel => store().campaigns().find((c) => c.path === path)!;
	const packsOf = (path = MILL) => store().packsOf(model(path));
	const tableStore = async (): Promise<TableStore> => {
		const tables = new TableStore(vault.app, store());
		tables.onload();
		await tables.ensureFresh();
		return tables;
	};
	return { vault, builtIn, store, model, packsOf, tableStore };
}

/** All that a campaign with only this pack gets from it, for many rolls. */
async function yields({ store, tableStore, vault, builtIn }: ReturnType<typeof setup>, pack: string) {
	const tables = await tableStore();
	const registry = buildRegistry(CORE_TABLES, tables.userTables(), undefined, () => [pack]);
	const seeds = Array.from({ length: 40 }, (_, seed) => seed);
	const note = { path: pack, says: store().packNotes([pack])[0].says };
	const inPack = <T extends { pack?: string }>(all: readonly T[]): T[] => all.filter((each) => each.pack === pack);
	const byName = (a: { name: string }, b: { name: string }): number => (a.name < b.name ? -1 : 1);
	return {
		tables: inPack(registry.all())
			.map((table) => ({ name: table.name, id: table.id, category: table.category, rolls: seeds.map((seed) => rollTable(table, registry, createRng(seed))) }))
			.sort(byName),
		generators: inPack(tables.generators()).map((generator) => ({
			label: generator.label,
			makes: generator.makes,
			rolls: seeds.map((seed) => generate(generator, registry, createRng(seed)).lines),
		})),
		cards: cardsIn("run", store().cards(), [pack]).map(({ path, label }) => ({ label, text: cardText(builtIn.noteAt(path)?.body ?? vault.body(path), label) })),
		says: { ...note.says, copyOf: undefined },
		forSteps: STEP_TABLES.map((what) => namedTables([note], what, registry).map(({ name, table }) => [name, table.name])),
	};
}

describe("a pack in the plugin's code", () => {
	it("works in a campaign that names it as one in the vault does", async () => {
		const all = setup({ [MILL]: campaign(["[[Dark]]", "built-in:sea-of-fire"]) });
		expect(all.packsOf()).toEqual([DARK, FIRE]);
		expect(all.store().packSays(all.model(), "monstersName")).toBe("Adversaries");
		expect(all.store().cardsOf(all.model(), "monsters")).toEqual([{ path: "built-in:sea-of-fire/Rules/Dying.md", label: "Dying", startsClosed: true }]);

		const { tables, generators, cards, forSteps } = await yields(all, FIRE);
		expect(tables.map(({ name, id }) => [name, id])).toEqual([["Hoard", "hoard"], ["Precious stones", "gem"], ["Rank 1", "rank-1"], ["Rank 2", "rank-2"], ["Weather", "weather"]]);
		const texts = tables.flatMap(({ rolls }) => rolls.map((roll) => roll?.text ?? ""));
		expect(texts.filter((text) => text === "" || /[{}]/.test(text))).toEqual([]);
		expect(generators.map(({ label, makes }) => [label, makes])).toEqual([["Tavern", "location"]]);
		expect(cards).toEqual([{ label: "Dying", text: "Roll a d10." }]);
		expect(forSteps).toEqual([[["Rank 1", "Rank 1"], ["Rank 2", "Rank 2"]], [["hoard", "Hoard"]]]);
	});

	it("isn't there for a campaign that doesn't name it", async () => {
		const all = setup({ [MILL]: campaign(["[[Dark]]"]) });
		expect(all.packsOf()).toEqual([DARK]);
		expect(all.store().packSays(all.model(), "monstersName")).toBeUndefined();
		expect(all.store().cardsOf(all.model(), "run")).toEqual([]);
		const registry = buildRegistry(CORE_TABLES, (await all.tableStore()).userTables(), undefined, () => [DARK]);
		expect(registry.all().filter(({ pack }) => pack === FIRE)).toEqual([]);
		for (const from of [undefined, { pack: DARK }]) expect(registry.get("weather", from)).toBeUndefined();
	});

	it("is found by its id however that is written, and never by a link to a note", () => {
		for (const entry of ["built-in:sea-of-fire", "Built-in: Sea-of-fire", "[[built-in:sea-of-fire]]", "[[built-in:sea-of-fire|Sea of Fire]]"]) expect(setup({ [MILL]: campaign([entry]) }).packsOf()).toEqual([FIRE]);
		for (const entry of ["[[Sea of Fire]]", "sea-of-fire", "built-in:", "built-in:gone"]) expect(setup({ [MILL]: campaign([entry]) }).packsOf()).toEqual([]);
	});

	it("is offered by the System field only as its own game", () => {
		const { builtIn } = setup({}, { packs: [SAMPLE_PACK, { ...FOR_5E, id: "fifth", name: "Fifth" }] });
		expect(builtIn.forSystem("Sea of Fire, 2nd edition")).toEqual([FIRE]);
		expect(builtIn.forSystem("Seas of fire")).toEqual([]);
	});

	it("is ticked and unticked like any other", async () => {
		const { vault, store, model, packsOf } = setup({ [MILL]: campaign(["[[Dark]]"]) });
		await setPackUsed(vault.app, store(), model(), FIRE, true);
		await setPackUsed(vault.app, store(), model(), FIRE, true);
		expect(vault.lazy(MILL).packs).toEqual(["[[Dark]]", "built-in:sea-of-fire"]);
		await setPackUsed(vault.app, store(), model(), DARK, false);
		expect(packsOf()).toEqual([FIRE]);
		await setPackUsed(vault.app, store(), model(), FIRE, false);
		expect(vault.lazy(MILL).packs ?? []).toEqual([]);
	});

	it("goes into the note of a new campaign", async () => {
		const { vault, packsOf } = setup({});
		const { file } = await createCampaignNote(vault.app, "C", "Mill", "", { packs: [DARK, FIRE] });
		expect(vault.lazy(file.path).packs).toEqual(["[[Packs/Dark/Dark|Dark]]", "built-in:sea-of-fire"]);
		expect(packsOf(file.path)).toEqual([DARK, FIRE]);
	});

	it("keeps its entry when packs and campaigns are renamed, and one of a newer version stays too", async () => {
		const packs = ["built-in:sea-of-fire", "[[Dark]]", "built-in:from-the-future"];
		const { vault, store, model } = setup({ [MILL]: campaign(packs), "Packs/Sea of Fire/sea-of-fire.md": { lazy: { type: "pack" } } });
		await renameEntityNote(vault.app, DARK, "Darker");
		await renameEntityNote(vault.app, "Packs/Sea of Fire/sea-of-fire.md", "from-the-future");
		await renameCampaign(vault.app, model(), "Dale");
		const [note] = store().campaigns();
		expect(vault.lazy(note.path).packs).toEqual(["built-in:sea-of-fire", "[[Darker]]", "built-in:from-the-future"]);
		await dropPackLink(vault.app, note, "built-in:from-the-future");
		expect(vault.lazy(note.path).packs).toEqual(["built-in:sea-of-fire", "[[Darker]]"]);
	});
});

describe("a pack that comes with the 5e tools", () => {
	const packs = [FOR_5E];

	it("is on where they show, after what the GM picked, and nowhere else", () => {
		expect(setup({ [MILL]: campaign(["[[Dark]]"]) }, { packs }).packsOf()).toEqual([DARK, FIRE]);
		expect(setup({ [MILL]: campaign(["[[Dark]]"], { dnd5e: "hide" }) }, { packs }).packsOf()).toEqual([DARK]);
		expect(setup({ [MILL]: campaign(["built-in:sea-of-fire", "[[Dark]]"]) }, { packs }).packsOf()).toEqual([FIRE, DARK]);
	});

	it("can be picked for a campaign that doesn't show them", () => {
		expect(setup({ [MILL]: campaign(["built-in:sea-of-fire"], { dnd5e: "hide" }) }, { packs }).packsOf()).toEqual([FIRE]);
	});

	it("is gone with them from the settings, also where it was picked", () => {
		const { builtIn, packsOf } = setup({ [MILL]: campaign(["built-in:sea-of-fire", "[[Dark]]"]) }, { packs, is5eOff: true });
		expect(packsOf()).toEqual([DARK]);
		expect(builtIn.paths()).toEqual([]);
		expect(builtIn.all()).toHaveLength(1);
	});

	it("makes way for a copy that the campaign uses, not for one that it doesn't", () => {
		const copy = { lazy: { type: "pack", copyOf: "built-in:sea-of-fire" } };
		expect(setup({ [MILL]: campaign(["[[Mine]]"]), "P/Mine/Mine.md": copy }, { packs }).packsOf()).toEqual(["P/Mine/Mine.md"]);
		expect(setup({ [MILL]: campaign([]), "P/Mine/Mine.md": copy }, { packs }).packsOf()).toEqual([FIRE]);
	});
});

describe("a copy of a built-in pack", () => {
	beforeEach(() => void vi.stubGlobal("window", globalThis));
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("is as many notes as announced, all in the folder that was announced", async () => {
		const { vault } = setup({});
		const copy = planCopy(vault.app, SETTINGS, SAMPLE_PACK);
		expect([copy.folder, copy.pack, copy.notes.length]).toEqual(["Campaigns/Packs/Sea of Fire", COPY, SAMPLE_PACK.notes.length + 1]);
		expect(vault.state.writes).toBe(0);
		const before = vault.app.vault.getMarkdownFiles().map(({ path }) => path);
		await writeCopy(vault.app, copy, new Set());
		const added = vault.app.vault.getMarkdownFiles().map(({ path }) => path).filter((path) => !before.includes(path));
		expect(added).toEqual(copy.notes.map(({ path }) => path));
		expect(added.filter((path) => !path.startsWith(`${copy.folder}/`))).toEqual([]);
		expect(vault.text(COPY)).toContain("Sea of Fire is © nobody.");
		expect(vault.text(COPY)).toContain("[The Fire Licence](https://example.com/fire)");
		expect(vault.lazy(COPY).copyOf).toBe("built-in:sea-of-fire");
	});

	it("gives the same rolls, generators and cards", async () => {
		const all = setup({});
		await writeCopy(all.vault.app, planCopy(all.vault.app, SETTINGS, SAMPLE_PACK), new Set());
		expect(await yields(all, COPY)).toEqual(await yields(all, FIRE));
	});

	it("has its cards closed at first, like the original, and leaves the GM's own open", async () => {
		const all = setup({ "P/Dark/Dark.md": { lazy: { type: "pack" } }, "P/Dark/Hex.md": { lazy: { type: "card" } }, "House rules.md": { lazy: { type: "card" } } });
		await writeCopy(all.vault.app, planCopy(all.vault.app, SETTINGS, SAMPLE_PACK), new Set());
		const shown = cardsIn("run", all.store().cards(), ["P/Dark/Dark.md", COPY, FIRE]);
		expect(shown.map(({ label, startsClosed }) => [label, startsClosed === true])).toEqual([
			["House rules", false],
			["Hex", false],
			["Dying (Sea of Fire)", true],
			["Dying (Sea of Fire · built in)", true],
		]);
	});

	it("never goes into a folder with something in it, whatever its case", async () => {
		const { vault } = setup({ "campaigns/packs/sea of fire/Mine.md": { body: "Mine" } });
		const second = planCopy(vault.app, SETTINGS, SAMPLE_PACK);
		expect([second.folder, second.pack]).toEqual(["campaigns/packs/Sea of Fire 2", "campaigns/packs/Sea of Fire 2/Sea of Fire 2.md"]);
		await writeCopy(vault.app, second, new Set());
		expect(planCopy(vault.app, SETTINGS, SAMPLE_PACK).folder).toBe("campaigns/packs/Sea of Fire 3");
		expect(planCopy(vault.app, { campaignRoot: "" }, SAMPLE_PACK).folder).toBe("Packs/Sea of Fire");
	});

	it("makes only what is missing when it is tried again", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const all = setup({});
		const { vault } = all;
		const copy = planCopy(vault.app, SETTINGS, SAMPLE_PACK);
		const made = new Set<string>();
		vault.state.failFor = copy.notes[3].path;
		await writeCopy(vault.app, copy, made);
		expect(copy.notes.map(({ path }) => path).filter((path) => !made.has(path))).toEqual([copy.notes[3].path]);
		vault.state.failFor = null;
		const writes = vault.state.writes;
		await writeCopy(vault.app, copy, made);
		expect(made.size).toBe(copy.notes.length);
		expect(vault.state.writes).toBe(writes + 1);
		expect(await yields(all, COPY)).toEqual(await yields(all, FIRE));
	});

	it("makes nothing without the pack's own note: the tables would show in every campaign", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { vault } = setup({});
		const copy = planCopy(vault.app, SETTINGS, SAMPLE_PACK);
		const made = new Set<string>();
		vault.state.failFor = copy.pack;
		await writeCopy(vault.app, copy, made);
		expect([made.size, vault.state.writes]).toEqual([0, 0]);
		// Deleted before the others are tried again.
		vault.state.failFor = copy.notes[1].path;
		await writeCopy(vault.app, { ...copy, notes: copy.notes.slice(0, 2) }, made);
		vault.state.failFor = null;
		vault.remove(copy.pack);
		const { writes } = vault.state;
		await writeCopy(vault.app, copy, made);
		expect(vault.state.writes).toBe(writes);
	});

	it("takes no note that came from elsewhere for one of its own", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { vault } = setup({});
		const copy = planCopy(vault.app, SETTINGS, SAMPLE_PACK);
		await vault.app.vault.create(copy.pack, "Mine");
		const made = new Set<string>();
		for (let i = 0; i < 2; i++) await writeCopy(vault.app, copy, made);
		expect([made.size, vault.state.writes, vault.text(copy.pack)]).toEqual([0, 1, "Mine"]);
	});

	it("has a name of its own if its folder can't be part of a link", async () => {
		const settings = { campaignRoot: "Games #1" };
		const { vault, store, model, packsOf } = setup({ [MILL]: campaign(["built-in:sea-of-fire"]), "Packs/sea of fire/sea of fire.md": { lazy: { type: "pack" } } });
		const copy = planCopy(vault.app, settings, SAMPLE_PACK);
		expect(copy.pack).toBe("Games #1/Packs/Sea of Fire 2/Sea of Fire 2.md");
		await writeCopy(vault.app, copy, new Set());
		await usePackCopy(vault.app, store(), model(), FIRE, copy.pack);
		expect(packsOf()).toEqual([copy.pack]);
		expect(planCopy(setup({}).vault.app, settings, SAMPLE_PACK).folder).toBe("Games #1/Packs/Sea of Fire");
	});

	it("takes the place of the built-in pack in the campaign, once", async () => {
		const { vault, store, model, packsOf } = setup({ [MILL]: campaign(["[[Built-in: sea-of-fire]]", "[[Dark]]", "built-in:sea-of-fire"]) });
		await writeCopy(vault.app, planCopy(vault.app, SETTINGS, SAMPLE_PACK), new Set());
		for (let i = 0; i < 2; i++) {
			await usePackCopy(vault.app, store(), model(), FIRE, COPY);
			expect(vault.lazy(MILL).packs).toEqual(["[[Campaigns/Packs/Sea of Fire/Sea of Fire|Sea of Fire]]", "[[Dark]]"]);
		}
		expect(packsOf()).toEqual([COPY, DARK]);
	});

	it("takes the place of one that was on by itself: last", async () => {
		const { vault, store, model, packsOf } = setup({ [MILL]: campaign(["[[Dark]]"]) }, { packs: [FOR_5E] });
		expect(packsOf()).toEqual([DARK, FIRE]);
		await writeCopy(vault.app, planCopy(vault.app, SETTINGS, FOR_5E), new Set());
		expect(packsOf()).toEqual([DARK, FIRE]);
		for (let i = 0; i < 2; i++) await usePackCopy(vault.app, store(), model(), FIRE, COPY);
		expect(packsOf()).toEqual([DARK, COPY]);
	});

	it("is made of the same monsters as the original", async () => {
		const { vault, store } = setup({}, { packs: [{ ...SAMPLE_PACK, monsters: { game: "5e", book: "SOF" } }] });
		await writeCopy(vault.app, planCopy(vault.app, SETTINGS, SAMPLE_PACK), new Set());
		expect([FIRE, COPY, DARK].map((path) => store().monstersIn(path)?.book)).toEqual(["SOF", "SOF", undefined]);
	});

	it("can be told from the original where both are used", async () => {
		const { vault, store } = setup({});
		await writeCopy(vault.app, planCopy(vault.app, SETTINGS, SAMPLE_PACK), new Set());
		expect(store().copiedIn([COPY, FIRE, DARK])).toEqual([FIRE]);
		const tables = [COPY, FIRE].map((pack) => ({ name: "Hoard", pack }) as RollTable);
		expect(tables.map(tableLabel)).toEqual(["Hoard (Sea of Fire)", "Hoard (Sea of Fire · built in)"]);
		expect(cardsIn("run", store().cards(), [COPY, FIRE]).map(({ label }) => label)).toEqual(["Dying (Sea of Fire)", "Dying (Sea of Fire · built in)"]);
		expect([packTitle(COPY), packTitle(FIRE)]).toEqual(["Sea of Fire", "Sea of Fire · built in"]);
	});
});

// The content itself. The made-up pack goes along: it has some of everything.
describe.each([SAMPLE_PACK, ...BUILT_IN_PACKS])("the pack $name", (pack) => {
	const builtIn = new BuiltInPacks([pack]);
	const path = [...builtIn.paths()][0];
	const registry = buildRegistry(CORE_TABLES, builtIn.tables(), undefined, () => [path]);

	it("has an id that lasts, and names that can be files", () => {
		expect(pack.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
		const names = [pack.name, ...pack.notes.flatMap(({ name, folder }) => [name, ...(folder?.split("/") ?? [])])];
		expect(names.filter((name) => toSafeFilename(name) !== name || /[#^|[\]]/.test(name))).toEqual([]);
		const paths = [`${pack.name}.md`, ...pack.notes.map(pathInPack)].map((each) => each.toLowerCase());
		expect(new Set(paths).size).toBe(paths.length);
	});

	it("has notes that say only what their type knows", () => {
		for (const { fm, name } of pack.notes) {
			const known = { table: ["type", "tableId", "category"], generator: ["type", "makes"], card: ["type", "showIn"] }[String(fm.type)];
			expect(known, name).toBeDefined();
			expect(Object.keys(fm).filter((key) => !known?.includes(key)), name).toEqual([]);
		}
		for (const table of builtIn.tables()) expect(table.category, table.name).toBe(pack.notes.find(({ name }) => name === table.name)?.fm.category);
		for (const { fm, name } of pack.notes) if (fm.type === "card") expect(cardPlaces(readCardFm(fm)!), name).toEqual(fm.showIn ?? ["run"]);
		for (const generator of builtIn.generators()) expect(generator.makes, generator.label).toBe(pack.notes.find(({ name }) => name === generator.label)?.fm.makes);
		expect(readPackFm(writePackFm(pack.says))).toEqual({ ...readPackFm({ type: "pack" }), ...pack.says });
	});

	it("has no two tables with one id, and none with the id of a built-in table", () => {
		const ids = builtIn.tables().map(({ id }) => id);
		expect(ids.filter((id, i) => ids.indexOf(id) !== i || CORE_TABLES.some((table) => table.id === id))).toEqual([]);
		expect(ids.filter((id) => slugify(id) !== id || parseDice(id) !== null)).toEqual([]);
	});

	it("has something in every table and generator, and nothing in braces that isn't there", () => {
		const all = [...builtIn.tables().map((table) => ({ of: table, name: table.name, texts: table.rows.map(({ text }) => text) })), ...builtIn.generators().map((generator) => ({ of: generator, name: generator.label, texts: generator.lines.map(({ from }) => from ?? "") }))];
		for (const { of, name, texts } of all) {
			expect(texts.length, name).toBeGreaterThan(0);
			const missing = texts.flatMap(placeholders).filter((inBraces) => parseDice(inBraces) === null && !registry.get(inBraces, of));
			expect(missing, name).toEqual([]);
		}
	});

	it("has no links to other notes", () => {
		expect(pack.notes.filter(({ body }) => /\[\[/.test(body)).map(({ name }) => name)).toEqual([]);
	});

	it("names tables for the steps that are its own", () => {
		for (const what of STEP_TABLES) {
			const names = tablesSaid(pack.says, what);
			const found = namedTables([{ path, says: pack.says }], what, registry);
			expect(found.map(({ name }) => name)).toEqual(names);
			expect(found.filter(({ table }) => table.pack !== path)).toEqual([]);
		}
	});
});

describe("the packs in this version", () => {
	it("each have an id and a name of their own", () => {
		for (const what of ["id", "name"] as const) expect(new Set(BUILT_IN_PACKS.map((pack) => pack[what])).size).toBe(BUILT_IN_PACKS.length);
	});

	it("have their notice in the README", () => {
		const readme = readFileSync("README.md", "utf8").replace(/\s+/g, " ");
		for (const { licence, name } of BUILT_IN_PACKS) {
			expect(readme, name).toContain(licence.notice);
			expect(readme, name).toContain(licence.url);
		}
	});
});
