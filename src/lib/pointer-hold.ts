// Pure DOM — no `obsidian` import. A browser sends a click only if the mouse
// is pressed and released on the same element. Pressing a button also takes the
// focus out of whatever was being typed, which saves it, which redraws the
// panel: the button is replaced mid-press and the click never arrives. So
// redraws nobody asked for wait here until the pointer is up again.

/** A release can go missing (a drag that ends in another window). */
const MAX_HOLD_MS = 3000;
/** Nothing inside the view can keep a press from being seen. */
const CAPTURE = { capture: true };

export class PointerHold {
	private waiting: Array<() => void> = [];
	private end: (() => void) | null = null;

	/** Watch presses inside `el`. Returns the cleanup. */
	attach(el: HTMLElement): () => void {
		const onDown = (): void => this.press(el.ownerDocument);
		el.addEventListener("pointerdown", onDown, CAPTURE);
		return () => {
			el.removeEventListener("pointerdown", onDown, CAPTURE);
			this.waiting = [];
			this.end?.();
		};
	}

	get held(): boolean {
		return this.end !== null;
	}

	/** Run now, or once the current press is over. */
	whenFree(run: () => void): void {
		if (this.held) this.waiting.push(run);
		else run();
	}

	/** Wait out the current press. Resolves true if there was one, so the
	 * caller knows time has passed. */
	async settle(): Promise<boolean> {
		if (!this.held) return false;
		await new Promise<void>((resolve) => this.whenFree(resolve));
		return true;
	}

	private press(doc: Document): void {
		if (this.held) return; // a second finger
		// The window the press is in, which can be a pop-out.
		const win = doc.defaultView ?? window;
		// The click is sent right after the release, so let it through first.
		const onUp = (): void => void win.setTimeout(end, 0);
		const end = (): void => {
			if (this.end !== end) return;
			this.end = null;
			win.clearTimeout(timer);
			doc.removeEventListener("pointerup", onUp, CAPTURE);
			doc.removeEventListener("pointercancel", onUp, CAPTURE);
			const waiting = this.waiting;
			this.waiting = [];
			for (const run of waiting) run();
		};
		const timer = win.setTimeout(end, MAX_HOLD_MS);
		doc.addEventListener("pointerup", onUp, CAPTURE);
		doc.addEventListener("pointercancel", onUp, CAPTURE);
		this.end = end;
	}
}
