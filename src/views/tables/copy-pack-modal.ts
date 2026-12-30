import { Notice, type App } from "obsidian";
import { usePackCopy } from "../../campaigns/campaign-files";
import type { CampaignModel } from "../../campaigns/types";
import { currentPath } from "../../lib/find-note";
import { FormModal } from "../../lib/form-modal";
import { parentPath } from "../../lib/new-note";
import { tryFileOp } from "../../lib/notify";
import { isTaken, planCopy, writeCopy, type PackCopy } from "../../tables/copy-pack";
import type { BuiltInPack } from "../../tables/built-in-packs";
import { builtInEntryAt, packName } from "../../tables/packs";
import { packContents } from "../home/pack-rows";
import { renderBoxRow } from "../panel-kit";
import type LazyCampaignPlugin from "../../../main";

/** "Copy to my vault…" for the built-in pack at `path`. `campaign`: as it is when
 * the button is pressed, because what was drawn can be out of date by then. */
export function renderCopyPackButton(
	container: HTMLElement,
	plugin: LazyCampaignPlugin,
	path: string,
	campaign: () => CampaignModel | null,
	onClick: (button: HTMLElement, open: () => void) => void
): void {
	const button = container.createEl("button", {
		cls: "strong-start-tables-new-button",
		text: "Copy to my vault…",
		attr: { type: "button", "aria-label": `Copy ${packName(path)} to my vault`, "data-key": `copy-pack-${path}` },
	});
	onClick(button, () => {
		const pack = plugin.builtInPacks.at(path);
		if (pack) new CopyPackModal(plugin.app, plugin, path, pack, campaign()).open();
	});
}

const countOf = (count: number): string => `${count} ${count === 1 ? "note" : "notes"}`;

/**
 * Makes ordinary notes of a built-in pack. The plugin puts no notes in the vault
 * without being asked, so this says first how many there will be, and where.
 */
export class CopyPackModal extends FormModal {
	private readonly copy: PackCopy;
	/** Paths of the notes it has made: if others failed, it can be tried again. */
	private readonly made = new Set<string>();
	private useBox: HTMLInputElement | null = null;

	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin,
		private readonly path: string,
		private readonly pack: BuiltInPack,
		private readonly campaign: CampaignModel | null
	) {
		super(app);
		this.copy = planCopy(app, plugin.settings, pack);
	}

	protected render(): void {
		const { contentEl, copy, pack } = this;
		const count = countOf(copy.notes.length);
		this.setTitle(`Copy ${pack.name} to my vault`);

		const warning = contentEl.createEl("p");
		warning.appendText("This adds ");
		warning.createEl("strong", { text: `${count}` });
		warning.appendText(" to your vault, in a new folder: ");
		warning.createEl("strong", { text: copy.folder });
		warning.appendText(".");
		const contents = packContents(this.plugin)(this.path);
		contentEl.createEl("p", { cls: "strong-start-hint", text: `${[...contents, "the note of the pack itself"].join(", ")}.` });
		contentEl.createEl("p", {
			cls: "strong-start-hint",
			text: "They are ordinary notes, yours to change, move or delete. Updates of the plugin correct the built-in pack, but not your copy.",
		});
		const earlier = this.earlierCopies();
		if (earlier.length > 0) {
			contentEl.createEl("p", { cls: "strong-start-hint", text: `You have a copy already: ${earlier.join(", ")}. This makes another one.` });
		}
		this.renderUseBox();
		this.renderButtons(contentEl, { ctaText: `Add ${count}`, onSubmit: () => this.handleSubmit() });
	}

	/** Their folders, or the name of one that is in none. */
	private earlierCopies(): string[] {
		const packs = this.plugin.store?.packNotes() ?? [];
		return packs.filter(({ says }) => says.copyOf === builtInEntryAt(this.path)).map(({ path }) => parentPath(path) || packName(path));
	}

	/** Ticked if the campaign has the built-in pack now: who changes a copy wants
	 * to see the change. */
	private renderUseBox(): void {
		const { campaign } = this;
		if (!campaign) return;
		const isUsed = this.plugin.store?.packsOf(campaign).includes(this.path) === true;
		const hint = `${isUsed ? "In the place of the built-in pack. " : ""}Other campaigns can choose it on their Foundation tab.`;
		this.useBox = renderBoxRow(this.contentEl, { name: `Use the copy in ${campaign.name}`, hint }).box;
		this.useBox.checked = isUsed;
	}

	private async handleSubmit(): Promise<void> {
		const { app, copy } = this;
		// A sync, or a second window, can have put something there since.
		if (this.made.size === 0 && isTaken(app, copy.folder)) {
			new Notice(`There is something at ${copy.folder} by now. Close this and start again.`);
			return;
		}
		await writeCopy(app, copy, this.made);
		if (this.made.size < copy.notes.length) {
			new Notice(this.whatFailed());
			return;
		}
		if (!(await this.useInCampaign())) return;
		new Notice(`Added ${countOf(copy.notes.length)} to ${copy.folder}.`);
		this.finish();
	}

	private whatFailed(): string {
		const { copy, made, isClosed } = this;
		if (made.size === 0) return `Couldn't add any notes to ${copy.folder}.${isClosed ? "" : " Press the button to try again."}`;
		const next = isClosed ? "Delete that folder and copy the pack again." : "Press the button to try the rest again.";
		return `Only ${made.size} of ${countOf(copy.notes.length)} could be added to ${copy.folder}. ${next}`;
	}

	/** False if that couldn't be saved. */
	private async useInCampaign(): Promise<boolean> {
		const { campaign, useBox } = this;
		const { store } = this.plugin;
		if (!useBox?.checked || !campaign || !store) return true;
		const saved = await tryFileOp(
			() => usePackCopy(this.app, store, campaign, this.path, currentPath(this.app, this.copy.pack)),
			`The copy is in ${this.copy.folder}, but couldn't have ${campaign.name} use it. Try again, or tick it on the Foundation tab.`
		);
		return saved !== null;
	}
}
