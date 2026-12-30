import type { App } from "obsidian";
import { generate, missingHint } from "../../generators/generate";
import { GENERATOR_CODEC, readMakes, writeGeneratorFm, type Makes } from "../../generators/generator-schema";
import { addLine, lineFor, ownGenerator } from "../../generators/own";
import type { Generator } from "../../generators/types";
import { dropdownField } from "../../lib/form-fields";
import { patchLazyFrontmatter } from "../../lib/frontmatter";
import { isPhone } from "../../lib/platform";
import { ownGeneratorsFolder } from "../../settings/settings";
import type { TableRow } from "../../tables/types";
import { EntriesModal, type EntriesTarget } from "./entries-modal";
import { PickTableModal } from "./roll-table-modal";
import type LazyCampaignPlugin from "../../../main";

const WORDS = {
	what: "generator",
	help: "One line for each part of the result: a label, a colon, and what to roll, like Weapon: {{weapons}}. There can be more around it: {{2d6}} gold and a {{gems}}.",
	line: "line",
	lines: "Lines",
	exampleName: "Tavern",
};

const MAKES_OPTIONS: Record<Makes | "", string> = { "": "Anything", npc: "NPC", location: "Location", quest: "Quest", treasure: "Treasure" };

/** Creates or edits one of the GM's own generators. */
export class GeneratorEditorModal extends EntriesModal {
	protected readonly rowsIn = "list";
	private readonly makesBefore: Makes | undefined;
	private makes: Makes | undefined;

	constructor(
		app: App,
		plugin: LazyCampaignPlugin,
		existing?: EntriesTarget & { makes?: Makes },
		pack?: string
	) {
		super(app, plugin, WORDS, existing, pack);
		this.makes = existing?.makes;
		this.makesBefore = existing?.makes;
	}

	protected renderFields(): void {
		dropdownField(this.contentEl, {
			name: "Makes",
			desc: "What kind of note a result is saved as, and which prep step it goes to.",
			options: MAKES_OPTIONS,
			value: this.makes ?? "",
			onChange: (value) => {
				this.makes = readMakes(value);
			},
		});
	}

	protected renderBelow(container: HTMLElement): void {
		const button = container.createEl("button", { text: "Add a table…" });
		button.addEventListener("click", () => {
			new PickTableModal(this.app, this.plugin, this.pack, (table) => {
				const { textarea } = this;
				const { text, caret } = addLine(textarea.value, textarea.selectionEnd, lineFor(table));
				textarea.value = text;
				if (!isPhone(this.app)) textarea.focus();
				textarea.setSelectionRange(caret, caret);
				this.takeDraft();
			}).open();
		});
	}

	protected about(rows: readonly TableRow[]): string {
		const count = `${rows.length} ${rows.length === 1 ? "line" : "lines"}`;
		const registry = this.plugin.tables?.snapshot();
		const missing = registry ? missingHint(this.draftOf(rows), registry) : "";
		return missing.length > 0 ? `${count}. ${missing}` : count;
	}

	protected preview(rows: TableRow[]): string | null {
		const registry = this.plugin.tables;
		if (!registry) return null;
		const { lines } = generate(this.draftOf(rows), registry, this.plugin.rng);
		return lines.length === 0 ? null : lines.map(({ label, text }) => (label ? `${label}: ${text}` : text)).join("\n");
	}

	private draftOf(rows: readonly TableRow[]): Generator {
		return ownGenerator({ name: "Draft", rows: [...rows], pack: this.pack }, { makes: this.makes });
	}

	protected ownFolder(): string {
		return ownGeneratorsFolder(this.plugin.settings);
	}

	protected frontmatter(): Record<string, unknown> {
		return writeGeneratorFm({ makes: this.makes });
	}

	protected async saveFields(path: string): Promise<void> {
		const { makes } = this;
		if (makes !== this.makesBefore) await patchLazyFrontmatter(this.app, path, GENERATOR_CODEC, (fm) => ({ ...fm, makes }));
	}
}
