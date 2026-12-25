import { describe, expect, it } from "vitest";
import type { CampaignModel } from "../src/campaigns/types";
import { baselineBuildFor, deriveMonster } from "../src/dnd5e/monster-build";
import { openMonsterBuilder } from "../src/dnd5e/monster-builder-modal";
import { monsterStatBlockMarkdown, seededMonsterBody } from "../src/dnd5e/monster-markdown";
import { writeMonsterFm, type MonsterBuildFields } from "../src/dnd5e/monster-schema";
import { replaceSection } from "../src/lib/sections";
import { parseUserTableBody } from "../src/tables/parse-user-table";
import type { TableRow } from "../src/tables/types";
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
