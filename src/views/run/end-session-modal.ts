import { Notice, type App } from "obsidian";
import { FormModal } from "../../lib/form-modal";
import { newId } from "../../lib/id";
import type { RunTallies } from "../../sessions/run-derive";
import { PORTENTS_HEADING, type LooseEnd, type ReviewGroup, type ReviewTick } from "./end-review";

/** What was filled in. All of it can be empty. */
export interface EndSessionInput {
	recap: string;
	stars: string;
	wishes: string;
	ticks: readonly ReviewTick[];
	looseEnds: readonly LooseEnd[];
}

export interface EndSessionModalOptions {
	tallies: RunTallies;
	/** The session number that would come next — for the carry-forward notice. */
	nextSessionNumber: number;
	/** Unplayed scenes that will seed the next session — 0 when scene carry
	 * is off or this isn't the latest session (scene-carryover.ts). */
	sceneCarryCount: number;
	review: readonly ReviewGroup[];
	/** Takes reading the campaign's note. Null when that failed. */
	portents: Promise<ReviewGroup | null>;
	/** False keeps the dialog open. The same ticks and loose ends come back with
	 * the next try, marked with what has been saved. */
	onSubmit: (input: EndSessionInput) => Promise<boolean>;
	/** It has ended, and the GM was still in the dialog. */
	onEnded: () => void;
}

interface LooseEndRow {
	end: LooseEnd;
	input: HTMLInputElement;
	kind: HTMLSelectElement;
}

/**
 * The end-session flow: tallies, an optional "what happened?" recap, what has
 * changed in the campaign (end-review.ts), and a carry-forward notice. "Keep
 * running" is just the base modal's cancel button relabeled — closing without
 * ending is always safe (docs/plan.md: "Closing without ending is safe"), but
 * asks first if something has been filled in.
 */
export class EndSessionModal extends FormModal {
	protected readonly guardsDraft = true;
	private recap = "";
	private stars = "";
	private wishes = "";
	private readonly ticks: ReviewTick[] = [];
	private readonly looseEnds: LooseEnd[] = [];
	private readonly looseEndRows: LooseEndRow[] = [];
	private hasTried = false;
	private looseEndsEl: HTMLElement | null = null;

	constructor(
		app: App,
		private readonly options: EndSessionModalOptions
	) {
		super(app);
	}

	protected render(): void {
		this.setTitle("End session");
		this.modalEl.addClass("strong-start-end-session");
		const t = this.options.tallies;

		this.contentEl.createEl("p", {
			cls: "strong-start-hint",
			text: `${t.scenesDone} of ${t.scenesTotal} scenes played · ${t.secretsRevealed} secret${
				t.secretsRevealed === 1 ? "" : "s"
			} revealed`,
		});

		// Bare `addEventListener` here and below mirrors `form-modal.ts`'s
		// documented exception: the elements and their listeners are torn down
		// together with `contentEl` on close, so there's nothing to leak.
		const recapInput = this.textArea("What happened? Leave blank to skip the recap.", 5, (text) => (this.recap = text));
		this.registerFirstInput(recapInput);

		// Stars and wishes (docs/plan.md M16, doc: "Stars and Wishes") — two
		// optional prompts asked while the table's reactions are still fresh.
		this.textArea("Stars — what did the players enjoy? Leave blank to skip.", 2, (text) => (this.stars = text));
		this.textArea("Wishes — what do they want more of? Leave blank to skip.", 2, (text) => (this.wishes = text));

		this.renderReview();
		this.renderLooseEnds();
		this.renderCarryHints();

		// No Enter-to-submit here (unlike other form modals): the recap is
		// multi-line prose and an accidental Enter must never end the session.
		this.renderButtons(this.contentEl, {
			ctaText: "End session",
			cancelText: "Keep running",
			onSubmit: () => this.handleSubmit(),
		});
	}

	private textArea(placeholder: string, rows: number, onInput: (text: string) => void): HTMLTextAreaElement {
		const textarea = this.contentEl.createEl("textarea", {
			cls: "strong-start-end-session-textarea",
			attr: { rows: String(rows), placeholder },
		});
		textarea.addEventListener("input", () => onInput(textarea.value));
		return textarea;
	}

	private renderReview(): void {
		for (const group of this.options.review) {
			if (group.ticks.length > 0) this.renderTicks(this.groupEl(group.heading), group);
		}
		// Folded: the players are still at the table, and a front isn't theirs to see.
		// There from the start, so that nothing moves once they have been read.
		const portentsEl = this.contentEl.createEl("details", { cls: "strong-start-end-review-group" });
		portentsEl.createEl("summary", { cls: "strong-start-end-review-heading", text: PORTENTS_HEADING });
		void this.options.portents.then((group) => {
			if (!portentsEl.isConnected) return;
			if (group === null) {
				portentsEl.createEl("p", { cls: "strong-start-hint", text: "The campaign's note couldn't be read, so its portents are missing here." });
				portentsEl.open = true;
			} else if (group.ticks.length === 0) portentsEl.remove();
			else this.renderTicks(portentsEl, group);
		});
	}

	private groupEl(heading: string): HTMLElement {
		const groupEl = this.contentEl.createDiv({ cls: "strong-start-end-review-group", attr: { role: "group", "aria-label": heading } });
		groupEl.createEl("h4", { cls: "strong-start-end-review-heading", text: heading });
		return groupEl;
	}

	private renderTicks(container: HTMLElement, group: ReviewGroup): void {
		for (const tick of group.ticks) {
			this.ticks.push(tick);
			const label = container.createEl("label", { cls: "strong-start-end-review-tick" });
			const box = label.createEl("input", { type: "checkbox" });
			box.checked = tick.isTicked;
			box.addEventListener("change", () => (tick.isTicked = box.checked));
			const textEl = label.createDiv({ text: tick.label });
			if (tick.from) textEl.createSpan({ cls: "strong-start-thread-from", text: tick.from });
		}
	}

	private renderLooseEnds(): void {
		const groupEl = this.groupEl("Loose ends");
		groupEl.createEl("p", {
			cls: "strong-start-hint",
			text: `Anything left hanging? A secret carries to session ${this.options.nextSessionNumber}, a quest gets its own note.`,
		});
		this.looseEndsEl = groupEl.createDiv({ cls: "strong-start-loose-ends" });
		this.addLooseEnd("secret");
	}

	/** There is always an empty one at the end. */
	private addLooseEnd(kind: LooseEnd["kind"]): void {
		const end: LooseEnd = { id: newId("s"), text: "", kind, isSaved: false };
		this.looseEnds.push(end);
		this.drawLooseEnd(end);
	}

	private drawLooseEnd(end: LooseEnd): void {
		if (!this.looseEndsEl) return;
		const row = this.looseEndsEl.createDiv({ cls: "strong-start-loose-end" });
		const input = row.createEl("input", { type: "text", attr: { placeholder: "A loose end…", "aria-label": "Loose end" } });
		const kind = row.createEl("select", { cls: "dropdown", attr: { "aria-label": "Keep it as" } });
		kind.createEl("option", { text: "Secret", value: "secret" });
		kind.createEl("option", { text: "Quest", value: "quest" });
		kind.value = end.kind;
		this.looseEndRows.push({ end, input, kind });

		input.addEventListener("input", () => {
			end.text = input.value;
			if (end === this.looseEnds[this.looseEnds.length - 1] && end.text.trim().length > 0) this.addLooseEnd(end.kind);
		});
		input.addEventListener("keydown", (evt) => {
			if (evt.isComposing || evt.key !== "Enter") return;
			evt.preventDefault();
			row.nextElementSibling?.querySelector("input")?.focus();
		});
		kind.addEventListener("change", () => (end.kind = kind.value === "quest" ? "quest" : "secret"));
	}

	private renderCarryHints(): void {
		const { tallies, nextSessionNumber, sceneCarryCount } = this.options;
		const hint = (count: number, what: string): void => {
			if (count === 0) return;
			this.contentEl.createEl("p", {
				cls: "strong-start-hint",
				text: `${count} ${what}${count === 1 ? "" : "s"} will carry to session ${nextSessionNumber}.`,
			});
		};
		hint(tallies.carryCount, "unrevealed secret");
		hint(sceneCarryCount, "unplayed scene");
	}

	protected discardWarning(): string {
		return this.hasTried
			? "Part of this may be in your notes already. That stays there, the rest is lost."
			: "What you filled in hasn't been saved.";
	}

	protected draftState(): unknown {
		return [
			this.recap,
			this.stars,
			this.wishes,
			this.ticks.filter((tick) => tick.isTicked).map((tick) => tick.label),
			this.looseEnds.filter((end) => end.text.trim().length > 0).map((end) => end.text),
		];
	}

	private async handleSubmit(): Promise<void> {
		const { ticks, looseEnds } = this;
		const isDone = await this.options.onSubmit({
			recap: this.recap.trim(),
			stars: this.stars.trim(),
			wishes: this.wishes.trim(),
			ticks,
			looseEnds,
		});
		if (isDone) {
			if (this.finish()) this.options.onEnded();
			else new Notice("The session has ended, and what you filled in is saved.");
			return;
		}
		this.hasTried = true;
		// Those aren't saved again, so changing them would do nothing.
		for (const { end, input, kind } of this.looseEndRows) {
			input.disabled = end.isSaved;
			kind.disabled = end.isSaved;
		}
	}
}
