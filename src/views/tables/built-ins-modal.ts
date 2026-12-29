import { Notice, type App } from "obsidian";
import { setBuiltInsHidden } from "../../campaigns/campaign-files";
import type { CampaignModel } from "../../campaigns/types";
import { FormModal } from "../../lib/form-modal";
import { tryFileOp } from "../../lib/notify";
import { CATEGORY_LABELS, TABLE_CATEGORIES, type RollTable, type TableCategory } from "../../tables/types";
import { renderBoxRow } from "../panel-kit";

/** Which of the built-in tables a campaign lists, by category: a GM with packs
 * or tables of their own may not want to look past a hundred others. */
export class BuiltInsModal extends FormModal {
	private readonly boxes = new Map<TableCategory, HTMLInputElement>();

	constructor(
		app: App,
		private readonly campaign: CampaignModel,
		/** Those that its features allow. */
		private readonly tables: readonly RollTable[]
	) {
		super(app);
	}

	protected render(): void {
		const { contentEl } = this;
		this.setTitle(`Built-in tables in ${this.campaign.name}`);
		contentEl.createEl("p", {
			cls: "strong-start-hint",
			text: "Untick what you don't want listed in this campaign. The roll buttons in prep, the generators, and your own tables can still use them.",
		});
		for (const category of TABLE_CATEGORIES) {
			const count = this.tables.filter((table) => table.category === category).length;
			if (count === 0) continue;
			const { box } = renderBoxRow(contentEl, { name: CATEGORY_LABELS[category], hint: `${count} ${count === 1 ? "table" : "tables"}` });
			box.checked = !this.isHidden(category);
			this.boxes.set(category, box);
		}
		this.renderButtons(contentEl, { ctaText: "Save", onSubmit: () => this.handleSubmit() });
	}

	private isHidden(category: TableCategory): boolean {
		return this.campaign.hiddenBuiltIns?.includes(category) === true;
	}

	private async handleSubmit(): Promise<void> {
		const changed = [...this.boxes].map(([category, box]) => [category, !box.checked] as const).filter(([category, hide]) => hide !== this.isHidden(category));
		if (changed.length > 0) {
			const saved = await tryFileOp(
				() => setBuiltInsHidden(this.app, this.campaign, new Map(changed)),
				"Couldn't save that change — check the console for details."
			);
			if (!saved) return;
		}
		if (!this.finish()) new Notice(`Saved which built-in tables ${this.campaign.name} lists.`);
	}
}
