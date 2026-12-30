import type { App } from "obsidian";
import { dropdownField } from "../../lib/form-fields";
import { patchLazyFrontmatter } from "../../lib/frontmatter";
import { ownTablesFolder } from "../../settings/settings";
import { rollTable, tableSize } from "../../tables/roll";
import { readCategory, TABLE_CODEC, writeTableFm } from "../../tables/table-schema";
import { CATEGORY_LABELS, type RollTable, type TableCategory, type TableRow } from "../../tables/types";
import { EntriesModal, type EntriesTarget } from "./entries-modal";
import type LazyCampaignPlugin from "../../../main";

const WORDS = {
	what: "table",
	help: "One entry per line. Start a line with 3x to weight it. Use {{table-id}} or {{1d6}} to compose.",
	line: "entry",
	lines: "Entries",
	exampleName: "Rumors at the inn",
};

/** Only a pack's tables are listed by category. */
const CATEGORY_OPTIONS: Record<string, string> = { "": "None", ...CATEGORY_LABELS };

/** Creates or edits a custom table. */
export class TableEditorModal extends EntriesModal {
	private readonly categoryBefore: TableCategory | undefined;
	private category: TableCategory | undefined;

	constructor(
		app: App,
		plugin: LazyCampaignPlugin,
		existing?: EntriesTarget & { category?: TableCategory },
		pack?: string
	) {
		super(app, plugin, WORDS, existing, pack);
		this.category = existing?.category;
		this.categoryBefore = existing?.category;
	}

	protected renderFields(): void {
		if (this.pack === undefined) return;
		dropdownField(this.contentEl, {
			name: "Category",
			desc: "The heading it goes under in the pack's list.",
			options: CATEGORY_OPTIONS,
			value: this.category ?? "",
			onChange: (value) => {
				this.category = readCategory(value);
			},
		});
	}

	protected about(rows: readonly TableRow[]): string {
		return tableSize(rows);
	}

	protected preview(rows: TableRow[]): string | null {
		// With its pack, so that a name in braces means here what it will mean.
		const draft: RollTable = { id: "draft", name: "Draft", source: "user", rows, pack: this.pack };
		const registry = this.plugin.tables;
		return (registry && rollTable(draft, registry, this.plugin.rng)?.text) ?? null;
	}

	protected ownFolder(): string {
		return ownTablesFolder(this.plugin.settings);
	}

	protected frontmatter(): Record<string, unknown> {
		return writeTableFm({ category: this.category });
	}

	protected async saveFields(path: string): Promise<void> {
		const { category } = this;
		if (category !== this.categoryBefore) await patchLazyFrontmatter(this.app, path, TABLE_CODEC, (fm) => ({ ...fm, category }));
	}
}
