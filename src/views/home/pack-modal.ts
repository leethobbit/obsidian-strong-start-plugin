import { Notice, Setting, type App, type TFile } from "obsidian";
import { dropdownField, textField } from "../../lib/form-fields";
import { FormModal } from "../../lib/form-modal";
import { asLazy, noteTypeOf, patchOrDropLazyFrontmatter, withEdits } from "../../lib/frontmatter";
import { NoticeError, tryFileOp } from "../../lib/notify";
import { MAX_LEVEL, readLevel } from "../../roster/entity-schema";
import { PACK_CODEC, readPackFm, type PackFm } from "../../tables/pack-schema";
import { nameInPack, withLastingId } from "../../tables/packs";
import type { TableRegistry } from "../../tables/registry";
import type { RollTable } from "../../tables/types";
import { renderBoxRow } from "../panel-kit";
import type LazyCampaignPlugin from "../../../main";

export function isPack(app: App, note: TFile): boolean {
	return noteTypeOf(app, note) === "pack";
}

/** What a pack says about the prep steps: names, the highest level, and the
 * tables behind two roll buttons. */
export class PackModal extends FormModal {
	/** What the note says, as the form opened with it. */
	private readonly before: PackFm;
	private readonly form: Record<"monstersName" | "levelName" | "maxLevel" | "treasureTable", string>;
	/** The boxes of the encounter tables that were ticked or unticked, by what the
	 * note calls the table. */
	private readonly encounters = new Map<string, boolean>();
	/** All of those tables, in the order of the list. */
	private encounterNames: string[] = [];

	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin,
		private readonly note: TFile
	) {
		super(app);
		this.before = readPackFm(asLazy(app.metadataCache.getFileCache(note)?.frontmatter)) ?? {};
		const { monstersName = "", levelName = "", maxLevel = "", treasureTable = "" } = this.before;
		this.form = { monstersName, levelName, maxLevel: String(maxLevel), treasureTable };
	}

	protected render(): void {
		const { contentEl } = this;
		this.setTitle(`Pack: ${this.note.basename}`);
		contentEl.createEl("p", {
			cls: "strong-start-hint",
			text: "What prep shows in the campaigns that use this pack. Leave a field empty to keep it as it is without the pack.",
		});

		this.registerFirstInput(this.text("monstersName", "Name for monsters", "Adversaries", "The name of step 7."));
		this.encounterTables();
		this.treasureTable();
		this.text("levelName", "Name for level", "Rank", "Beside each character on step 1.");
		this.text("maxLevel", "Highest level", "10");

		this.renderButtons(contentEl, { ctaText: "Save", onSubmit: () => this.handleSubmit() });
	}

	private text(field: "monstersName" | "levelName" | "maxLevel", name: string, example: string, desc?: string): HTMLInputElement {
		const input = textField(this.contentEl, {
			name,
			desc,
			placeholder: example,
			value: this.form[field],
			onChange: (value) => {
				this.form[field] = value;
			},
		});
		this.bindEnterToSubmit(input, () => this.handleSubmit());
		return input;
	}

	/** The tables to pick from for a step, by what the note calls them or would
	 * call them: the pack's own, and what it names already. `hint` says why one
	 * can be missing. */
	private tablesToName(named: readonly string[]): { options: Map<string, string>; hint: string } {
		const pack = this.note.path;
		// As in a campaign that uses only this pack.
		const registry: TableRegistry = this.plugin.registryFor(() => [pack]);
		const own = registry.all().filter((table) => table.pack === pack);
		const lasting = withLastingId(own, this.plugin.tableStore?.userTables() ?? []);
		// A table it names keeps the words the note has for it.
		const words = new Map<RollTable, string>();
		for (const name of [...named].reverse()) {
			const table = registry.inPack(name, pack);
			if (table) words.set(table, name);
		}
		const options = new Map<string, string>();
		for (const table of [...own].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
			const name = words.get(table) ?? (lasting.includes(table) ? table.id : undefined);
			if (name !== undefined) options.set(name, nameInPack(table, own));
		}
		for (const name of named) {
			const table = registry.inPack(name, pack);
			if (!table) options.set(name, `${name} (not found)`);
			else if (!options.has(name)) options.set(name, own.includes(table) ? `${nameInPack(table, own)} (named twice)` : `${table.name} (not in this pack)`);
		}
		const hint =
			own.length === 0
				? " This pack has no tables yet."
				: lasting.length < own.length
					? " Of tables with the same name only one is listed. Rename the others to pick them."
					: "";
		return { options, hint };
	}

	private encounterTables(): void {
		const { options, hint } = this.tablesToName(this.before.encounterTables ?? []);
		this.encounterNames = [...options.keys()];
		new Setting(this.contentEl)
			.setName("Encounter tables")
			.setDesc(`Put a roll button on step 7. If you tick several, you pick one of them there.${hint}`);
		if (options.size === 0) return;
		const list = this.contentEl.createDiv({ cls: "strong-start-make-pack-list", attr: { role: "group", "aria-label": "Encounter tables" } });
		for (const [value, name] of options) {
			const { box } = renderBoxRow(list, { name });
			box.checked = this.before.encounterTables?.includes(value) === true;
			box.addEventListener("change", () => this.encounters.set(value, box.checked));
		}
	}

	private treasureTable(): void {
		const named = this.form.treasureTable;
		const { options, hint } = this.tablesToName(named === "" ? [] : [named]);
		dropdownField(this.contentEl, {
			name: "Treasure table",
			desc: `What “Roll treasure” on step 8 rolls on.${hint}`,
			options: new Map([["", "Built-in generator"], ...options]),
			value: named,
			onChange: (value) => {
				this.form.treasureTable = value;
			},
		});
	}

	/** The note's list as it is by now, with what the GM ticked and unticked. */
	private withTicked(names: readonly string[]): string[] {
		const kept = names.filter((name) => this.encounters.get(name) !== false);
		const added = this.encounterNames.filter((name) => this.encounters.get(name) === true && !kept.includes(name));
		return [...kept, ...added];
	}

	private async handleSubmit(): Promise<void> {
		const { form } = this;
		const maxLevel = readLevel(form.maxLevel) || undefined;
		if (form.maxLevel.trim() !== "" && maxLevel === undefined) {
			new Notice(`The highest level has to be a number from 1 to ${MAX_LEVEL}.`);
			return;
		}
		// On top of what this form has no field for, so that it counts as unchanged.
		const after = readPackFm({ ...this.before, ...form, maxLevel }) ?? {};
		const saved = await tryFileOp(
			() =>
				patchOrDropLazyFrontmatter(this.app, this.note.path, PACK_CODEC, (fm) => {
					// Changed on another device, or by hand.
					if (fm === null) throw new NoticeError(`${this.note.basename} isn't a pack any more, so nothing was saved.`);
					const names = this.withTicked(fm.encounterTables ?? []);
					return { ...withEdits(fm, this.before, after), encounterTables: names.length > 0 ? names : undefined };
				}),
			"Couldn't save that change — check the console for details."
		);
		if (saved) this.finish();
	}
}
