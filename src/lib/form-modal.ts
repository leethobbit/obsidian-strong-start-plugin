import { Modal, Platform, type App } from "obsidian";
import { confirmDiscard, type DiscardQuestion } from "./confirm-discard";

export interface FormModalButtonsOptions {
	ctaText: string;
	onSubmit: () => void | Promise<void>;
	cancelText?: string;
}

/** A note that is still in the cloud can keep a save waiting for good. */
const STUCK_MS = 10_000;

const LEAVE_WHILE_SAVING: DiscardQuestion = {
	title: "Leave while this is being saved?",
	warning: "It may still turn up in your notes. Look there before you type it again.",
	keep: "Wait",
	discard: "Leave",
};

interface ButtonRow {
	el: HTMLElement;
	/** Says that it takes long. */
	status: HTMLElement;
	cancel: HTMLElement;
	cancelText: string;
	cta: HTMLElement;
	ctaText: string;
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
	/** It has been saving for so long that the GM can leave. */
	private isStuck = false;
	private isLeaving = false;
	private buttons: ButtonRow | null = null;
	/** What can't be used while it saves. */
	private locked: HTMLElement[] = [];
	private firstInput: HTMLInputElement | HTMLTextAreaElement | null = null;
	/** Set by the editors that hold real work (a note body, a recap): closing
	 * one with unsaved changes asks first. Escape and a click outside the modal
	 * both arrive at `close()`, and used to throw the work away silently. */
	protected readonly guardsDraft: boolean = false;
	private openedWith = "";
	/** Open while the GM is asked whether to leave. */
	private question: AbortController | null = null;
	/** Where the GM was typing. A click outside has already taken the focus
	 * away by the time `close()` runs, so "Keep editing" gives it back. */
	private lastFocused: HTMLElement | null = null;

	constructor(app: App) {
		super(app);
		// While it saves nothing in the form can have the focus, and Tab would go
		// on to the buttons behind it.
		this.scope.register(null, "Tab", () => (this.submitting && !this.isStuck ? false : undefined));
	}

	onOpen(): void {
		this.submitting = false;
		this.isStuck = false;
		this.isLeaving = false;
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

	/** Close without asking: for a submit handler that has saved everything.
	 * False if the GM left while it was saving: they are busy with something else
	 * by now, so tell them, but don't take them anywhere. */
	protected finish(): boolean {
		if (this.isLeaving) return false;
		this.isLeaving = true;
		super.close();
		return true;
	}

	/** The GM left, or it is done. */
	protected get isClosed(): boolean {
		return this.isLeaving;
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
		if (this.guardsDraft && this.submitting && !this.isStuck) return false;
		if (this.guardsDraft && this.hasDraft()) {
			if (this.question) return false;
			this.question = new AbortController();
			const warning = this.discardWarning();
			const discard = await confirmDiscard(this.app, this.isStuck ? LEAVE_WHILE_SAVING : warning ? { warning } : {}, this.question.signal);
			this.question = null;
			if (!discard) {
				this.lastFocused?.focus();
				return false;
			}
		}
		this.finish();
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
	 * doesn't also insert a newline or fire a second handler. Not on a button,
	 * which it presses: "Cancel" would submit. Shift+Enter is left alone for any
	 * future multi-line field. */
	protected bindEnterToSubmit(el: HTMLElement, onSubmit: () => void | Promise<void>): void {
		el.addEventListener("keydown", (evt: KeyboardEvent) => {
			// IME users press Enter to confirm a composition candidate —
			// that must never submit the form mid-word.
			if (evt.isComposing) return;
			if (evt.key !== "Enter" || evt.shiftKey) return;
			if ((evt.target as HTMLElement).closest("button")) return;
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
		const { contentEl, buttons } = this;
		const focused = contentEl.ownerDocument.activeElement;
		this.lock([contentEl]);
		// Most saves are done before anyone could read it.
		const slow = window.setTimeout(() => buttons?.cta.setText("Saving…"), 200);
		const stuck = window.setTimeout(() => this.offerToLeave(), STUCK_MS);
		try {
			await onSubmit();
		} finally {
			window.clearTimeout(slow);
			window.clearTimeout(stuck);
			this.isStuck = false;
			buttons?.cta.setText(buttons.ctaText);
			buttons?.cancel.setText(buttons.cancelText);
			buttons?.status.empty();
			this.submitting = false;
			this.lock([]);
			// Saved, or it can be tried again: either way the answer is out of date.
			this.question?.abort();
			// Being inert took the focus away. A closed form is still there while a
			// phone slides it off the screen, and Obsidian has moved the focus on.
			if (!this.isLeaving && focused?.instanceOf(HTMLElement) && contentEl.contains(focused)) {
				this.lastFocused = focused;
				focused.focus({ preventScroll: true });
			}
		}
	}

	private lock(els: HTMLElement[]): void {
		for (const el of this.locked) el.inert = false;
		this.locked = els;
		for (const el of els) el.inert = true;
	}

	/** The form can't be changed while it saves, but the GM can go. */
	private offerToLeave(): void {
		this.isStuck = true;
		const { buttons } = this;
		if (!buttons || this.isLeaving) return;
		const rest = Array.from(this.contentEl.children).filter((el): el is HTMLElement => el !== buttons.el && el.instanceOf(HTMLElement));
		this.lock([...rest, buttons.cta]);
		buttons.cta.setText("Still saving…");
		buttons.cancel.setText("Close");
		buttons.status.setText("This is taking long. You can close this and carry on.");
		// Nothing has had the focus since it began to save.
		buttons.cancel.focus({ preventScroll: true });
	}

	/** CTA + cancel button row. */
	protected renderButtons(contentEl: HTMLElement, options: FormModalButtonsOptions): void {
		const row = contentEl.createDiv({ cls: "strong-start-form-modal-buttons" });
		const status = row.createDiv({ cls: "strong-start-form-modal-status", attr: { role: "status" } });
		const { ctaText, cancelText = "Cancel" } = options;
		const cancel = row.createEl("button", { text: cancelText });
		cancel.addEventListener("click", () => this.close());
		const cta = row.createEl("button", { text: ctaText, cls: "mod-cta" });
		cta.addEventListener("click", () => void this.submit(options.onSubmit));
		this.buttons = { el: row, status, cancel, cancelText, cta, ctaText };
	}
}
