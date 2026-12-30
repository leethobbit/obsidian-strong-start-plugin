import { describe, expect, it } from "vitest";
import type { CampaignModel } from "../src/campaigns/types";
import { baselineBuildFor, deriveMonster } from "../src/dnd5e/monster-build";
import { openMonsterBuilder } from "../src/dnd5e/monster-builder-modal";
import { monsterStatBlockMarkdown, seededMonsterBody } from "../src/dnd5e/monster-markdown";
import { writeMonsterFm, type MonsterBuildFields } from "../src/dnd5e/monster-schema";
import { CORE_TABLES } from "../src/content";
import { noteRenamed } from "../src/lib/find-note";
import { replaceSection } from "../src/lib/sections";
import { parseUserTableBody } from "../src/tables/parse-user-table";
import { buildRegistry } from "../src/tables/registry";
import type { RollTable, TableRow } from "../src/tables/types";
import { DEFAULT_SETTINGS } from "../src/settings/settings";
import { GeneratorEditorModal } from "../src/views/tables/generator-editor-modal";
import { PickTableModal } from "../src/views/tables/roll-table-modal";
import { TableEditorModal } from "../src/views/tables/table-editor-modal";
import { fakeVault } from "./support/fake-vault";
import { Modal, notices } from "./support/obsidian";

// What the editors save, without their forms: these set what the fields set,
// and call what the buttons call.

const mill: CampaignModel = { id: "c-1", name: "Mill", path: "C/Mill/Mill.md", status: "active" };
const PATH = "C/Mill/Monsters/Ogre.md";

interface Builder {
	body: string;
	build: MonsterBuildFields;
	statBlockOf: MonsterBuildFields | null;
	snapshot: unknown;
	saveExisting(path: string, name: string, snapshot: unknown): Promise<boolean>;
	saveNew(name: string): Promise<unknown>;
}

async function builder(existing?: MonsterBuildFields) {
	const note = existing && {
		lazy: JSON.parse(JSON.stringify(writeMonsterFm({ ...existing, campaign: "[[Mill]]" }))) as Record<string, unknown>,
		body: seededMonsterBody(deriveMonster(existing)),
	};
	const vault = fakeVault({ [mill.path]: { lazy: { type: "campaign", id: "c-1" } }, ...(note ? { [PATH]: note } : {}) });
	await openMonsterBuilder(vault.app, { campaign: mill, existingPath: note ? PATH : undefined });
	const modal = Modal.opened as unknown as Builder;
	/** The "Refresh stat block" button. */
	const refresh = (): void => {
		const block = monsterStatBlockMarkdown(deriveMonster(modal.build));
		modal.body = modal.body.length > 0 ? replaceSection(modal.body, "Stat block", block) : seededMonsterBody(deriveMonster(modal.build));
		modal.statBlockOf = { ...modal.build };
	};
	const save = () => (note ? modal.saveExisting(PATH, "Ogre", modal.snapshot) : modal.saveNew("Ogre"));
	return { vault, modal, refresh, save };
}

describe("the monster builder", () => {
	const ogre = baselineBuildFor(5)!;

	it("saves the last numbers, also after a refresh of the stat block", async () => {
		for (const existing of [ogre, undefined]) {
			const { vault, modal, refresh, save } = await builder(existing);
			modal.build = { ...modal.build, hp: 100 };
			refresh();
			modal.build = { ...modal.build, hp: 110, ac: 18 };
			const shown = notices.length;
			await save();
			expect(vault.lazy(PATH)).toMatchObject({ hp: 110, ac: 18 });
			expect(vault.body(PATH)).toMatch(/\*\*Armor Class\*\* 18 · \*\*Hit Points\*\* 110 /);
			expect(notices.length).toBe(shown);
		}
	});

	it("leaves a stat block the GM wrote alone in a new note", async () => {
		const { vault, modal, save } = await builder();
		modal.body = "## Stat block\n\nAC 12, HP 7\n";
		modal.build = { ...modal.build, hp: 40 };
		await save();
		expect(vault.body(PATH)).toBe("## Stat block\n\nAC 12, HP 7\n");
	});
});

describe("the table editor", () => {
	const body = "- A\n  - note A\n- B\n  - note B\n- C\n";
	const rows = (...texts: string[]): TableRow[] => texts.map((text) => ({ text }));

	it("asks before each entry that takes notes with it", async () => {
		const vault = fakeVault({ "T.md": { lazy: { type: "table" }, body } });
		const target = { path: "T.md", name: "T", rows: parseUserTableBody(body) };
		const modal = new TableEditorModal(vault.app, {} as never, target) as unknown as {
			saveExisting(existing: typeof target, rows: TableRow[]): Promise<boolean>;
		};
		expect(await modal.saveExisting(target, rows("B", "C"))).toBe(false);
		expect(notices.at(-1)).toContain('"A"');
		// A is back, now B goes: that is another question.
		expect(await modal.saveExisting(target, rows("A", "C"))).toBe(false);
		expect(notices.at(-1)).toContain('"B"');
		expect(vault.body("T.md")).toBe(body);
		expect(await modal.saveExisting(target, rows("A", "C"))).toBe(true);
		expect(vault.body("T.md")).toBe("- A\n  - note A\n- C\n");
	});
});

describe("the picker of a table to name in a generator", () => {
	const foes = (path: string, pack?: string): RollTable => ({ id: "foes", name: "Foes", source: "user", rows: [{ text: path }], path, pack });
	const [DARK, SEA] = ["P/Dark/Dark.md", "P/Sea/Sea.md"];
	const builtIn = CORE_TABLES.slice(0, 2);
	const offered = (userTables: RollTable[], pack?: string): string[] => {
		const plugin = {
			tables: buildRegistry(builtIn, userTables, undefined, () => [DARK, SEA]),
			tableStore: { userTables: () => userTables },
			hiddenBuiltIns: () => new Set(),
		};
		const modal = new PickTableModal({} as never, plugin as never, pack, () => {});
		return modal.getItems().map((table) => `${modal.getItemText(table)} {{${table.id}}}`);
	};
	const builtIns = builtIn.map(({ name, id }) => `${name} {{${id}}}`);

	it("has each table that its name leads to from there, its own pack's first", () => {
		const tables = [foes("P/Dark/Foes.md", DARK), foes("P/Sea/Foes.md", SEA)];
		expect(offered(tables)).toEqual([...builtIns, "Foes (Dark) {{foes}}"]);
		expect(offered(tables, SEA)).toEqual(["Foes (Sea) {{foes}}", ...builtIns]);
	});

	it("has none that goes by a number, but one with an id of its own", () => {
		const twins = [foes("P/Dark/A/Foes.md", DARK), foes("P/Dark/B/Foes.md", DARK)];
		expect(offered(twins, DARK)).toEqual(["Foes (Dark) {{foes}}", ...builtIns]);
		expect(offered([twins[0], { ...twins[1], id: "foes-b" }], DARK)).toEqual(["Foes (A) (Dark) {{foes}}", "Foes (B) (Dark) {{foes-b}}", ...builtIns]);
	});

	it("has none that goes by a number though its name leads to it", () => {
		// Foes says it's "monsters", which Monsters is, and Beasts says it's "foes".
		const named = (name: string, id: string): RollTable => ({ ...foes(`T/${name}.md`), name, id });
		const crossed = [named("Foes", "monsters"), named("Monsters", "monsters"), named("Beasts", "foes")];
		expect(offered(crossed)).toEqual(expect.arrayContaining(["Monsters {{monsters}}", "Beasts {{foes}}"]));
		expect(offered(crossed)).toHaveLength(builtIns.length + 2);
	});

	it("has none whose name is dice", () => {
		expect(offered([{ ...foes("T/d20.md"), id: "d20", name: "d20" }])).toEqual(builtIns);
	});
});

describe("the generator editor", () => {
	interface Editor {
		makes: string | undefined;
		saveNew(name: string, rows: TableRow[]): Promise<{ path: string }>;
		saveExisting(existing: unknown, rows: TableRow[]): Promise<boolean>;
	}
	const plugin = { settings: DEFAULT_SETTINGS } as never;
	const lines: TableRow[] = [{ text: "Name: {{npc-names}}" }, { text: "Drink: {{drinks}}", weight: 2 }];

	it("makes a note that reads as a generator, in a folder of its own or the pack's", async () => {
		const vault = fakeVault({ "P/Dark/Dark.md": { lazy: { type: "pack" } } });
		const own = new GeneratorEditorModal(vault.app, plugin) as unknown as Editor;
		expect((await own.saveNew("Tavern: a", lines)).path).toBe("Campaigns/Generators/Tavern a.md");
		expect(vault.lazy("Campaigns/Generators/Tavern a.md")).toEqual({ type: "generator" });
		expect(vault.body("Campaigns/Generators/Tavern a.md")).toBe("# Tavern a\n\n- Name: {{npc-names}}\n- 2x Drink: {{drinks}}\n");

		const inPack = new GeneratorEditorModal(vault.app, plugin, undefined, "P/Dark/Dark.md") as unknown as Editor;
		inPack.makes = "npc";
		expect((await inPack.saveNew("Foe", lines)).path).toBe("P/Dark/Foe.md");
		expect(vault.lazy("P/Dark/Foe.md")).toEqual({ type: "generator", makes: "npc" });
	});

	it("changes only the lines, and what it makes only if that was changed", async () => {
		const body = "Prose.\n\n* **Name:** {{npc-names}}\n  - my note\n* Mood: {{moods}}\n\nMore prose.\n";
		const vault = fakeVault({ "G.md": { lazy: { type: "generator", makes: "dungeon", later: 1 }, body } });
		const target = { path: "G.md", name: "G", rows: parseUserTableBody(body) };
		const modal = new GeneratorEditorModal(vault.app, plugin, target) as unknown as Editor;
		expect(await modal.saveExisting(target, [target.rows[0], { text: "Mood: {{d6}}" }, lines[1]])).toBe(true);
		expect(vault.body("G.md")).toBe("Prose.\n\n* **Name:** {{npc-names}}\n  - my note\n* Mood: {{d6}}\n- 2x Drink: {{drinks}}\n\nMore prose.\n");
		expect(vault.lazy("G.md")).toEqual({ type: "generator", makes: "dungeon", later: 1 });
		modal.makes = "location";
		await modal.saveExisting(target, lines.slice(0, 1));
		expect(vault.lazy("G.md")).toEqual({ type: "generator", makes: "location", later: 1 });
	});

	it("leaves a die table in the note alone", async () => {
		const table = "| d2 | Idea |\n|---|---|\n| 1 | a fight |\n| 2 | a song |\n";
		const vault = fakeVault({ "G.md": { lazy: { type: "generator" }, body: `${table}\n- Name: Ann\n` } });
		const target = { path: "G.md", name: "G", rows: [{ text: "Name: Ann" }] };
		const modal = new GeneratorEditorModal(vault.app, plugin, target) as unknown as Editor;
		expect(await modal.saveExisting(target, [...target.rows, { text: "Mood: grim", weight: 0 }])).toBe(true);
		expect(vault.body("G.md")).toBe(`${table}\n- Name: Ann\n- 0x Mood: grim\n`);
	});

	it("saves to a note that was renamed meanwhile", async () => {
		const vault = fakeVault({ "Editor/New.md": { lazy: { type: "generator" }, body: "- Name: Ann\n" } });
		noteRenamed("Editor/Old.md", "Editor/New.md");
		const target = { path: "Editor/Old.md", name: "Old", rows: [{ text: "Name: Ann" }] };
		const modal = new GeneratorEditorModal(vault.app, plugin, target) as unknown as Editor;
		modal.makes = "npc";
		expect(await modal.saveExisting(target, [{ text: "Name: Bo" }])).toBe(true);
		expect(vault.body("Editor/New.md")).toBe("- Name: Bo\n");
		expect(vault.lazy("Editor/New.md")).toEqual({ type: "generator", makes: "npc" });
	});
});
