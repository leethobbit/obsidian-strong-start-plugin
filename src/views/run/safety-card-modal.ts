// Obsidian glue — the card behind run mode's shield button, meant to be shown
// to the table. A `Modal`, so Escape, the close button, a click outside and
// scrolling a long list all work as everywhere else in the app.

import { Modal, type App } from "obsidian";

export class SafetyCardModal extends Modal {
	constructor(
		app: App,
		private readonly lines: readonly string[],
		private readonly veils: readonly string[]
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle("Safety tools");
		this.contentEl.addClass("strong-start-run-safety-card");
		// The tool session zero introduces (`content/session-zero.ts`).
		this.contentEl.createEl("p", {
			text: "Anyone can say “pause for a second”, at any time. The scene changes, no questions asked.",
		});

		this.renderList("Lines", this.lines);
		this.renderList("Veils", this.veils);
		if (this.lines.length === 0 && this.veils.length === 0) {
			this.contentEl.createEl("p", {
				cls: "strong-start-hint",
				text: "No lines or veils recorded yet — add them during session zero.",
			});
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private renderList(heading: string, items: readonly string[]): void {
		if (items.length === 0) return;
		this.contentEl.createEl("h3", { text: heading });
		const list = this.contentEl.createEl("ul");
		for (const item of items) list.createEl("li", { text: item });
	}
}
