import type { App } from "obsidian";
import { FormModal } from "../../lib/form-modal";
import { textField } from "../../lib/form-fields";

/**
 * Small modal the secrets ledger opens for "Reveal": the secret's text for
 * context, plus an optional "how did they learn it?" note captured onto the
 * authoritative copy alongside `revealed: true`.
 */
export class RevealSecretModal extends FormModal {
	private note = "";

	constructor(
		app: App,
		private readonly secretText: string,
		/** False keeps the dialog open, with what was typed. */
		private readonly onSubmit: (note: string) => Promise<boolean>
	) {
		super(app);
	}

	protected render(): void {
		this.setTitle("Reveal secret");
		this.contentEl.createEl("p", { cls: "strong-start-hint", text: this.secretText });

		const input = textField(this.contentEl, {
			name: "How did they learn it?",
			desc: "Optional — shown as a note in the secrets ledger.",
			placeholder: "Kara recognized the ring",
			onChange: (value) => {
				this.note = value;
			},
		});
		this.registerFirstInput(input);

		this.bindEnterToSubmit(this.contentEl, () => this.handleSubmit());
		this.renderButtons(this.contentEl, {
			ctaText: "Reveal",
			onSubmit: () => this.handleSubmit(),
		});
	}

	private async handleSubmit(): Promise<void> {
		if (await this.onSubmit(this.note.trim())) this.finish();
	}
}
