import { Notice, type App, type TFile } from "obsidian";
import { setCardPlaces } from "../cards/card-files";
import { CARD_PLACES, cardPlaces, readCardFm, type CardPlace } from "../cards/card-schema";
import { FormModal } from "../lib/form-modal";
import { asLazy, noteTypeOf } from "../lib/frontmatter";
import { tryFileOp } from "../lib/notify";
import { packName, packOf } from "../tables/packs";
import { renderBoxRow } from "./panel-kit";
import type LazyCampaignPlugin from "../../main";

const PLACES: Record<CardPlace, { name: string; hint: string }> = {
	run: { name: "Run", hint: "In the reference drawer, the book button at the top" },
	monsters: { name: "Prep, monsters step", hint: "Below the list of monsters" },
	rewards: { name: "Prep, rewards step", hint: "Below the list of rewards" },
};

/** An ordinary note, or a card already. The plugin's other notes are something
 * else, and a note can only be one thing. */
export function canBeCard(app: App, note: TFile | null): note is TFile {
	if (note?.extension !== "md") return false;
	const type = noteTypeOf(app, note);
	return type === undefined || type === "card";
}

export function isCard(app: App, note: TFile): boolean {
	return noteTypeOf(app, note) === "card";
}

/** Makes a reference card of a note, or changes where it shows. The note's text
 * stays as it is. */
export class CardModal extends FormModal {
	private readonly boxes = new Map<CardPlace, HTMLInputElement>();
	/** Where it shows now; null if it isn't a card yet. */
	private readonly before: readonly CardPlace[] | null;

	constructor(
		app: App,
		private readonly plugin: LazyCampaignPlugin,
		private readonly note: TFile
	) {
		super(app);
		const card = isCard(app, note) ? readCardFm(asLazy(app.metadataCache.getFileCache(note)?.frontmatter)) : null;
		this.before = card && cardPlaces(card);
	}

	protected render(): void {
		const { contentEl, before } = this;
		this.setTitle(`Reference card: ${this.note.basename}`);
		contentEl.createEl("p", { cls: "strong-start-hint", text: "Show this note's text where you need to look it up." });
		for (const place of CARD_PLACES) {
			const { box } = renderBoxRow(contentEl, this.about(place));
			box.checked = before ? before.includes(place) : place === "run";
			this.boxes.set(place, box);
		}
		contentEl.createEl("p", { cls: "strong-start-hint", text: this.whichCampaigns() });
		if (before) contentEl.createEl("p", { cls: "strong-start-hint", text: "Untick all of them to make it an ordinary note again." });
		this.renderButtons(contentEl, { ctaText: before ? "Save" : "Make card", onSubmit: () => this.handleSubmit() });
	}

	/** The open campaign can have another name for monsters. */
	private about(place: CardPlace): { name: string; hint: string } {
		const campaign = place === "monsters" ? this.plugin.activeCampaign() : null;
		const name = campaign && this.plugin.store?.packSays(campaign, "monstersName");
		return name ? { name: `Prep, ${name}`, hint: `Below the list of ${name}` } : PLACES[place];
	}

	private whichCampaigns(): string {
		const { store } = this.plugin;
		const pack = packOf(store?.packs() ?? [], this.note.path);
		if (pack === undefined) return "It shows in every campaign. For some campaigns only, move it into the folder of a pack that they use.";
		const inPack = `It is in the folder of ${packName(pack)}, so it shows in the campaigns that use this pack.`;
		const campaign = this.plugin.activeCampaign();
		return campaign && !store?.packsOf(campaign).includes(pack)
			? `${inPack} ${campaign.name} doesn't yet: tick it on the Foundation tab.`
			: inPack;
	}

	private async handleSubmit(): Promise<void> {
		const { app, note, before } = this;
		const choices = new Map([...this.boxes].map(([place, box]) => [place, box.checked]));
		const showsNowhere = ![...choices.values()].includes(true);
		if (showsNowhere && !before) {
			new Notice("Tick where it should show first.");
			return;
		}

		// What the GM left alone can have been changed on another device.
		const changed = new Map([...choices].filter(([place, show]) => !before || show !== before.includes(place)));
		if (changed.size > 0) {
			const places = await tryFileOp(
				() => setCardPlaces(app, note.path, changed),
				"Couldn't save that change — check the console for details."
			);
			if (!places) return;
			if (places.length === 0) new Notice(`${note.basename} is an ordinary note again.`);
			else if (!before) new Notice(`${note.basename} is a reference card now.`);
			else if (showsNowhere) new Notice(`${note.basename} is still a reference card: it got another place on another device.`);
		}
		this.finish();
	}
}
