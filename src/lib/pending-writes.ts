// Pure — no `obsidian` import. The saves one panel still owes the note: the
// debounced editors holding unsaved keystrokes, and the writes already on
// their way. A panel that re-reads its note without settling these first
// rebuilds its editors from older text, and the next keystroke then saves that
// older text over what the GM typed.

export interface PendingEditor {
	cancel(): void;
	/** Save now if there is anything unsaved (obsidian's `Debouncer.run`). */
	run(): unknown;
}

export class PendingWrites {
	private editors: PendingEditor[] = [];
	private readonly inFlight = new Set<Promise<unknown>>();

	add(editor: PendingEditor): void {
		this.editors.push(editor);
	}

	/** Register a write the panel has just started. */
	track<T>(write: Promise<T>): Promise<T> {
		const settled: Promise<unknown> = write.then(
			() => this.inFlight.delete(settled),
			() => this.inFlight.delete(settled)
		);
		this.inFlight.add(settled);
		return write;
	}

	/** True while a write is on its way. */
	get busy(): boolean {
		return this.inFlight.size > 0;
	}

	/** Start saving everything typed so far. The editors stay registered. */
	flush(): void {
		for (const editor of this.editors) editor.run();
	}

	/** `flush()`, then forget the editors — their DOM is about to go. Never
	 * drops keystrokes: writes are pinned to the note they were typed in, so
	 * one that lands late still lands in the right place. */
	release(): void {
		this.flush();
		this.editors = [];
	}

	/** Read the note with none of the panel's saves half done. Leaves unsaved
	 * keystrokes alone. */
	async readBetweenSaves<T>(read: () => Promise<T>): Promise<T> {
		for (;;) {
			while (this.busy) await Promise.all(this.inFlight);
			const value = await read();
			if (!this.busy) return value;
		}
	}

	/** Read the note once every keystroke is in it, reading again if more was
	 * typed meanwhile. */
	async readSettled<T>(read: () => Promise<T>): Promise<T> {
		for (;;) {
			this.flush();
			while (this.busy) {
				await Promise.all(this.inFlight);
				this.flush();
			}
			const value = await read();
			this.flush();
			if (!this.busy) return value;
		}
	}
}
