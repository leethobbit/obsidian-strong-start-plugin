import { Modal, type App } from "obsidian";

/** Ask before throwing away something typed; `warning` says what is lost.
 * Resolves true for "Discard"; Escape and a click outside mean "Keep editing". */
export function confirmDiscard(app: App, warning = "What you typed hasn't been saved."): Promise<boolean> {
	return new Promise((resolve) => new ConfirmDiscardModal(app, warning, resolve).open());
}

/** Plain `addEventListener`: same exception as `FormModal`. */
class ConfirmDiscardModal extends Modal {
	private discard = false;

	constructor(
		app: App,
		private readonly warning: string,
		private readonly onAnswer: (discard: boolean) => void
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle("Discard your changes?");
		this.contentEl.addClass("strong-start-form-modal");
		this.contentEl.createEl("p", { text: this.warning });

		const row = this.contentEl.createDiv({ cls: "strong-start-form-modal-buttons" });
		// First, because Obsidian gives the focus to a dialog's first button and
		// Enter right after Escape must not be what loses the text.
		const keep = row.createEl("button", { text: "Keep editing", cls: "mod-cta" });
		keep.addEventListener("click", () => this.close());
		const discard = row.createEl("button", { text: "Discard", cls: "mod-warning" });
		discard.addEventListener("click", () => {
			this.discard = true;
			this.close();
		});
	}

	onClose(): void {
		this.contentEl.empty();
		this.onAnswer(this.discard);
	}
}
