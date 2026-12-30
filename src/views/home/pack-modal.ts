import { Notice, Setting, type App, type TFile } from "obsidian";
import { textField } from "../../lib/form-fields";
import { FormModal } from "../../lib/form-modal";
import { asLazy, noteTypeOf, patchOrDropLazyFrontmatter, withEdits } from "../../lib/frontmatter";
import { NoticeError, tryFileOp } from "../../lib/notify";
import { MAX_LEVEL, readLevel } from "../../roster/entity-schema";
import { PACK_CODEC, readPackFm, STEP_TABLES, type PackFm, type StepTable } from "../../tables/pack-schema";
import { nameInPack, tablesSaid, withLastingId, withTicked } from "../../tables/packs";
import type { TableRegistry } from "../../tables/registry";
import type { RollTable, TableCategory } from "../../tables/types";
import { renderBoxRow } from "../panel-kit";
import type LazyCampaignPlugin from "../../../main";

/** The tables of this kind are at the top of a step's list. */
const CATEGORY: Record<StepTable, TableCategory> = { encounterTables: "monsters", treasureTables: "items" };

export function isPack(app: App, note: TFile): boolean {
	return noteTypeOf(app, note) === "pack";
}

/** What a pack says about the prep steps: names, the highest level, and the
 * tables behind two roll buttons. */
export class PackModal extends FormModal {
	/** What the note says, as the form opened with it. */
	private readonly before: PackFm;
	private readonly form: Record<"monstersName" | "levelName" | "maxLevel", string>;
	/** For each step: the pack's own tables in the order of the list, by what the
	 * note calls them, and the boxes that were ticked or unticked. */
	private readonly tables: Record<StepTable, { names: string[]; changed: Map<string, boolean> }> = {
		encounterTables: { names: [], changed: new Map() },
		treasureTables: { names: [], changed: new Map() },
	};

	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin,
		private readonly note: TFile
	) {
		super(app);
		this.before = readPackFm(asLazy(app.metadataCache.getFileCache(note)?.frontmatter)) ?? {};
		const { monstersName = "", levelName = "", maxLevel = "" } = this.before;
		this.form = { monstersName, levelName, maxLevel: String(maxLevel) };
	}

	protected render(): void {
		const { contentEl } = this;
		this.setTitle(`Pack: ${this.note.basename}`);
		contentEl.createEl("p", {
			cls: "strong-start-hint",
			text: "What prep shows in the campaigns that use this pack. Leave a field empty to keep it as it is without the pack.",
		});

		this.registerFirstInput(this.text("monstersName", "Name for monsters", "Adversaries", "The name of step 7."));
		this.tableBoxes("encounterTables", "Encounter tables", "Put a roll button on step 7. If you tick several, you pick one of them there.");
		this.tableBoxes("treasureTables", "Treasure tables", "What “Roll treasure” on step 8 rolls on, instead of the built-in generator. If you tick several, you pick one of them there.");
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
	private tablesToName(what: StepTable, named: readonly string[]): { options: Map<string, string>; names: string[]; hint: string } {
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
		const isOther = ({ category }: RollTable): number => Number(category !== CATEGORY[what]);
		for (const table of [...own].sort((a, b) => isOther(a) - isOther(b) || a.name.localeCompare(b.name, undefined, { numeric: true }))) {
			const name = words.get(table) ?? (lasting.includes(table) ? table.id : undefined);
			if (name !== undefined) options.set(name, nameInPack(table, own));
		}
		const names = [...options.keys()];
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
		return { options, names, hint };
	}

	private tableBoxes(what: StepTable, title: string, desc: string): void {
		const named = tablesSaid(this.before, what);
		const { options, names, hint } = this.tablesToName(what, named);
		const { changed } = this.tables[what];
		this.tables[what].names = names;
		new Setting(this.contentEl).setName(title).setDesc(`${desc}${hint}`);
		if (options.size === 0) return;
		const list = this.contentEl.createDiv({ cls: "strong-start-make-pack-list", attr: { role: "group", "aria-label": title } });
		if (options.size <= 20) list.addClass("strong-start-step-tables");
		for (const [value, name] of options) {
			const { box } = renderBoxRow(list, { name });
			box.checked = named.includes(value);
			box.addEventListener("change", () => changed.set(value, box.checked));
		}
	}

	/** The note's list as it is by now, with what the GM ticked and unticked. */
	private listOf(fm: PackFm, what: StepTable): string[] | undefined {
		const { names, changed } = this.tables[what];
		const list = withTicked(tablesSaid(fm, what), names, changed);
		return list.length > 0 ? list : undefined;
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
					const tables = Object.fromEntries(STEP_TABLES.map((what) => [what, this.listOf(fm, what)]));
					return { ...withEdits(fm, this.before, after), ...tables };
				}),
			"Couldn't save that change — check the console for details."
		);
		if (saved) this.finish();
	}
}
