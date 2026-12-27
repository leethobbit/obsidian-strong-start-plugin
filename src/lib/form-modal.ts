import { Modal, Platform, type App } from "obsidian";
import { confirmDiscard } from "./confirm-discard";

export interface FormModalButtonsOptions {
	ctaText: string;
	onSubmit: () => void | Promise<void>;
	cancelText?: string;
	/** What the submit button says while it is saving. Its own text by default. */
	busyText?: string;
}

/**
 * Base class for single-purpose data-entry modals (create campaign, etc).
 * Subclasses implement `render()` to build fields into `this.contentEl`,
 * calling `registerFirstInput` on the field that should receive initial focus
 * and `renderButtons` once at the end.
 *
 * `Modal` has no `Component` lifecycle (no `registerDomEvent`), so its button
 * row and Enter-to-submit binding use plain `addEventListener` — this is the
 * documented exception to the house "never bare addEventListener" rule: the
 * elements and their listeners are torn down together with `contentEl` on
 * close, there is nothing to leak.
 */
export abstract class FormModal extends Modal {
	private submitting = false;
	private firstInput: HTMLInputElement | HTMLTextAreaElement | null = null;
	/** Set by the editors that hold real work (a note body, a recap): closing
	 * one with unsaved changes asks first. Escape and a click outside the modal
	 * both arrive at `close()`, and used to throw the work away silently. */
	protected readonly guardsDraft: boolean = false;
	private openedWith = "";
	private asking = false;
	/** Where the GM was typing. A click outside has already taken the focus
	 * away by the time `close()` runs, so "Keep editing" gives it back. */
	private lastFocused: HTMLElement | null = null;

	constructor(app: App) {
		super(app);
	}

	onOpen(): void {
		this.submitting = false;
		this.contentEl.empty();
		this.contentEl.addClass("strong-start-form-modal");
		this.contentEl.addEventListener("focusin", (evt) => {
			this.lastFocused = evt.target as HTMLElement;
		});
		this.render();
		this.openedWith = JSON.stringify(this.draftState());
		this.firstInput?.focus();
		this.firstInput?.select();
	}

	onClose(): void {
		this.contentEl.empty();
		this.firstInput = null;
		this.lastFocused = null;
	}

	close(): void {
		void this.closeUnlessKept();
	}

	/** Close without asking: for a submit handler that has saved everything. */
	protected finish(): void {
		super.close();
	}

	/** Obsidian asks this before a swipe down or a click outside takes a dialog
	 * away (not in its typings). On a phone the dialog has slid off the screen by
	 * the time `close()` runs: asking there would leave it open but out of sight.
	 * So it doesn't move, and the buttons do the asking. */
	canDismiss(): boolean {
		return !Platform.isPhone || !this.guardsDraft || !(this.submitting || this.hasDraft());
	}

	private hasDraft(): boolean {
		return JSON.stringify(this.draftState()) !== this.openedWith;
	}

	/** `close()`, asking first if that would lose something. Resolves false if
	 * the form stays open. */
	protected async closeUnlessKept(): Promise<boolean> {
		// A save on its way closes the form itself, or leaves it open if it fails.
		if (this.guardsDraft && this.submitting) return false;
		if (this.guardsDraft && this.hasDraft()) {
			if (this.asking) return false;
			this.asking = true;
			const discard = await confirmDiscard(this.app, this.discardWarning());
			this.asking = false;
			if (!discard) {
				this.lastFocused?.focus();
				return false;
			}
		}
		super.close();
		return true;
	}

	/** What the question before closing says. */
	protected discardWarning(): string | undefined {
		return undefined;
	}

	/** What closing would lose. The text in the form's fields by default. */
	protected draftState(): unknown {
		const fields = this.contentEl.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select");
		return Array.from(fields, (field) => field.value);
	}

	/** Build the form's fields and button row. */
	protected abstract render(): void;

	/** Call once, on the field that should be focused + text-selected on open. */
	protected registerFirstInput(input: HTMLInputElement | HTMLTextAreaElement): void {
		if (!this.firstInput) this.firstInput = input;
	}

	/** Enter anywhere in the form submits, once, consuming the event so it
	 * doesn't also insert a newline or fire a second handler. Shift+Enter is
	 * left alone for any future multi-line field. */
	protected bindEnterToSubmit(el: HTMLElement, onSubmit: () => void | Promise<void>): void {
		el.addEventListener("keydown", (evt: KeyboardEvent) => {
			// IME users press Enter to confirm a composition candidate —
			// that must never submit the form mid-word.
			if (evt.isComposing) return;
			if (evt.key !== "Enter" || evt.shiftKey) return;
			evt.preventDefault();
			void this.submit(onSubmit);
		});
	}

	/** Idempotent submit guard: a second Enter/click while a submit is still
	 * in flight (e.g. a slow vault write) is a no-op rather than a double-fire.
	 * The form can't be changed meanwhile either: that wouldn't be saved. */
	protected async submit(onSubmit: () => void | Promise<void>): Promise<void> {
		if (this.submitting) return;
		this.submitting = true;
		const { contentEl } = this;
		const focused = contentEl.ownerDocument.activeElement;
		contentEl.inert = true;
		try {
			await onSubmit();
		} finally {
			this.submitting = false;
			contentEl.inert = false;
			// Being inert took the focus away.
			if (focused?.instanceOf(HTMLElement) && contentEl.contains(focused)) focused.focus();
		}
	}

	/** CTA + cancel button row. */
	protected renderButtons(contentEl: HTMLElement, options: FormModalButtonsOptions): void {
		const row = contentEl.createDiv({ cls: "strong-start-form-modal-buttons" });
		const cancel = row.createEl("button", { text: options.cancelText ?? "Cancel" });
		cancel.addEventListener("click", () => this.close());
		const cta = row.createEl("button", { text: options.ctaText, cls: "mod-cta" });
		cta.addEventListener("click", () => {
			void this.submit(async () => {
				if (options.busyText) cta.setText(options.busyText);
				try {
					await options.onSubmit();
				} finally {
					cta.setText(options.ctaText);
				}
			});
		});
	}
}
