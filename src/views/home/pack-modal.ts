import { Notice, type App, type TFile } from "obsidian";
import { dropdownField, textField } from "../../lib/form-fields";
import { FormModal } from "../../lib/form-modal";
import { asLazy, noteTypeOf, patchOrDropLazyFrontmatter, withEdits } from "../../lib/frontmatter";
import { NoticeError, tryFileOp } from "../../lib/notify";
import { MAX_LEVEL, readLevel } from "../../roster/entity-schema";
import { PACK_CODEC, readPackFm, type PackFm, type StepTable } from "../../tables/pack-schema";
import { nameInPack } from "../../tables/packs";
import type LazyCampaignPlugin from "../../../main";

export function isPack(app: App, note: TFile): boolean {
	return noteTypeOf(app, note) === "pack";
}

/** What a pack says about the prep steps: names, the highest level, and the
 * tables behind two roll buttons. */
export class PackModal extends FormModal {
	/** What the note says, as the form opened with it. */
	private readonly before: PackFm;
	private readonly form: Record<"monstersName" | "levelName" | "maxLevel" | StepTable, string>;

	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin,
		private readonly note: TFile
	) {
		super(app);
		this.before = readPackFm(asLazy(app.metadataCache.getFileCache(note)?.frontmatter)) ?? {};
		const { monstersName = "", levelName = "", maxLevel = "", encounterTable = "", treasureTable = "" } = this.before;
		this.form = { monstersName, levelName, maxLevel: String(maxLevel), encounterTable, treasureTable };
	}

	protected render(): void {
		const { contentEl } = this;
		this.setTitle(`Pack: ${this.note.basename}`);
		contentEl.createEl("p", {
			cls: "strong-start-hint",
			text: "What prep shows in the campaigns that use this pack. Leave a field empty to keep it as it is without the pack.",
		});

		this.registerFirstInput(this.text("monstersName", "Name for monsters", "Adversaries", "The name of step 7."));
		this.table("encounterTable", "Encounter table", "Puts a roll button on step 7.", "None");
		this.table("treasureTable", "Treasure table", "What “Roll treasure” on step 8 rolls on.", "Built-in generator");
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

	private table(field: StepTable, name: string, desc: string, none: string): void {
		const pack = this.note.path;
		// As in a campaign that uses only this pack.
		const registry = this.plugin.registryFor(() => [pack]);
		const own = registry.all().filter((table) => table.pack === pack);
		const named = this.form[field];
		const current = named === "" ? undefined : registry.inPack(named, pack);
		// Of two tables with one name the second goes by a number, which a third
		// one would take over.
		const inNotes = new Map(this.plugin.tableStore?.userTables().map(({ path, id }) => [path, id]));
		const lasting = own.filter((table) => [table.name, inNotes.get(table.path)].some((id) => id !== undefined && registry.inPack(id, pack) === table));
		// The table it names keeps the words the note has for it.
		const options = new Map([["", none]]);
		for (const table of own) if (table === current || lasting.includes(table)) options.set(table === current ? named : table.id, nameInPack(table, own));
		if (named !== "" && !options.has(named)) options.set(named, current ? `${current.name} (not in this pack)` : `${named} (not found)`);
		const note =
			own.length === 0
				? " This pack has no tables yet."
				: lasting.length < own.length
					? " Of tables with the same name only one is listed. Rename the others to pick them."
					: "";
		dropdownField(this.contentEl, {
			name,
			desc: desc + note,
			options,
			value: named,
			onChange: (value) => {
				this.form[field] = value;
			},
		});
	}

	private async handleSubmit(): Promise<void> {
		const { form } = this;
		const maxLevel = readLevel(form.maxLevel) || undefined;
		if (form.maxLevel.trim() !== "" && maxLevel === undefined) {
			new Notice(`The highest level has to be a number from 1 to ${MAX_LEVEL}.`);
			return;
		}
		const after = readPackFm({ ...form, maxLevel }) ?? {};
		const saved = await tryFileOp(
			() =>
				patchOrDropLazyFrontmatter(this.app, this.note.path, PACK_CODEC, (fm) => {
					// Changed on another device, or by hand.
					if (fm === null) throw new NoticeError(`${this.note.basename} isn't a pack any more, so nothing was saved.`);
					return withEdits(fm, this.before, after);
				}),
			"Couldn't save that change — check the console for details."
		);
		if (saved) this.finish();
	}
}
