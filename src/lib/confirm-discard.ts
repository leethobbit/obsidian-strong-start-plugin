import { Modal, type App } from "obsidian";

export interface DiscardQuestion {
	title: string;
	/** What is lost. */
	warning: string;
	keep: string;
	discard: string;
}

const QUESTION: DiscardQuestion = {
	title: "Discard your changes?",
	warning: "What you typed hasn't been saved.",
	keep: "Keep editing",
	discard: "Discard",
};

/** Ask before throwing away something typed. Resolves true for "Discard"; Escape
 * and a click outside mean "Keep editing", and so does `signal`: there is nothing
 * left to ask. */
export function confirmDiscard(app: App, question: Partial<DiscardQuestion> = {}, signal?: AbortSignal): Promise<boolean> {
	return new Promise((resolve) => {
		const modal = new ConfirmDiscardModal(app, { ...QUESTION, ...question }, resolve);
		signal?.addEventListener("abort", () => modal.close());
		modal.open();
	});
}

/** Plain `addEventListener`: same exception as `FormModal`. */
class ConfirmDiscardModal extends Modal {
	private discard = false;

	constructor(
		app: App,
		private readonly question: DiscardQuestion,
		private readonly onAnswer: (discard: boolean) => void
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(this.question.title);
		this.contentEl.addClass("strong-start-form-modal");
		this.contentEl.createEl("p", { text: this.question.warning });

		const row = this.contentEl.createDiv({ cls: "strong-start-form-modal-buttons" });
		// First, because Obsidian gives the focus to a dialog's first button and
		// Enter right after Escape must not be what loses the text.
		const keep = row.createEl("button", { text: this.question.keep, cls: "mod-cta" });
		keep.addEventListener("click", () => this.close());
		const discard = row.createEl("button", { text: this.question.discard, cls: "mod-warning" });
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
